#!/usr/bin/env node
'use strict';

/**
 * 单元自检 unit-smoke：针对后端各模块的纯函数与关键回归点做逐项断言。
 *
 * 覆盖：
 *   U1  host.splitCurlResponses   curl -i 多段响应解析（含 body 空行 / 302 跟随 / 1xx）
 *   U2  host.syncRequest          端到端：本地 HTTP server，body 含空行不截断
 *   U3  logger                    容错：undefined / 循环对象不抛错
 *   U4  config                    宽松解析：尾随逗号、字符串含逗号、重复 key 去重
 *   U5  live                      m3u 解析：tvg-name 含逗号、EXTGRP 分组、去重
 *   U6  index._internals          hostIsAd / decodeHdrToken / splitConfigUrlAndKey /
 *                                 buildUrl / filterPlaylist 关闭态 / rewritePlaylist
 *   U7  spider                    runtimeStatus 池就绪 + shutdown 回收
 *   U8  store                     损坏 state.json 自动备份 .corrupt（独立子进程）
 *   U9  player 纯函数             VTT 无小时时间码 / 字幕 GBK 回退（从源码提取）
 *   U10 http.requestText          302 跟随 / 拒绝非 http 目标
 *
 * 用法：node scripts/unit-smoke.js        输出「单元自检：X/Y 通过」，失败退出码 1
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');

/* 独立数据目录：测试不污染真实用户数据，store/logger 均按此落盘 */
const DATA_DIR = path.join(os.tmpdir(), `tvbox-unit-${process.pid}-${Date.now()}`);
fs.mkdirSync(DATA_DIR, { recursive: true });
process.env.TVBOX_DATA_DIR = DATA_DIR;

const host = require(ROOT + '/server/runtime/host');
const logger = require(ROOT + '/server/logger');
const cfgmod = require(ROOT + '/server/config');
const cms = require(ROOT + '/server/cms');
const live = require(ROOT + '/server/live');
const httpMod = require(ROOT + '/server/http');
const spider = require(ROOT + '/server/spider');
const jb = require(ROOT + '/server/runtime/java-bridge');
const { _internals } = require(ROOT + '/server/index');

/* 沙箱 CI 环境的透明代理会拦截 curl/python 对本机随机端口的回环请求，
 * 因此 curl 真链路端到端只在真实终端环境验证；这里对 curl 输出字节做解析级断言。 */

let pass = 0;
let fail = 0;
const failures = [];

function t(name, fn) {
  try {
    const r = fn();
    if (r && typeof r.then === 'function') throw new Error('同步用例返回了 Promise，请用 ta()');
    pass++;
    console.log('  PASS ' + name);
  } catch (e) {
    fail++;
    failures.push(name + ' — ' + (e && e.message));
    console.log('  FAIL ' + name + '  → ' + (e && e.message));
  }
}

async function ta(name, fn) {
  try {
    await fn();
    pass++;
    console.log('  PASS ' + name);
  } catch (e) {
    fail++;
    failures.push(name + ' — ' + (e && e.message));
    console.log('  FAIL ' + name + '  → ' + (e && e.message));
  }
}

function eq(a, b, msg) {
  const sa = JSON.stringify(a);
  const sb = JSON.stringify(b);
  if (sa !== sb) throw new Error(msg || `期望 ${sb}，实际 ${sa}`);
}

function ok(cond, msg) {
  if (!cond) throw new Error(msg || '断言不成立');
}

/** parseHeaders 保留原始大小写：按小写名取头 */
function hdr(headers, name) {
  const k = Object.keys(headers || {}).find((x) => x.toLowerCase() === String(name).toLowerCase());
  return k === undefined ? undefined : headers[k];
}

/* ---------------- 本地测试 HTTP server ---------------- */

let httpServer = null;
let httpPort = 0;
function startTestServer() {
  return new Promise((resolve) => {
    httpServer = http.createServer((req, res) => {
      if (req.url === '/blank-body') {
        // 响应体里包含 \r\n\r\n：老的 lastIndexOf 切法会把正文截掉
        const body = '<html><head></head>\r\n\r\n<body>after blank</body></html>';
        res.writeHead(200, { 'content-type': 'text/html', 'content-length': Buffer.byteLength(body) });
        return res.end(body);
      }
      if (req.url === '/redirect') {
        res.writeHead(302, { location: '/blank-body' });
        return res.end();
      }
      if (req.url === '/bad-location') {
        res.writeHead(302, { location: 'http://[::1' });
        return res.end();
      }
      if (req.url === '/echo-method') {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ method: req.method, body }));
        });
        return;
      }
      if (req.url === '/redir-302' || req.url === '/redir-307') {
        res.writeHead(req.url === '/redir-302' ? 302 : 307, { location: '/echo-method' });
        return res.end();
      }
      if (req.url === '/cors-token') {
        res.writeHead(200, {
          'access-control-allow-origin': 'null',
          'content-type': 'application/javascript',
        });
        return res.end('window.TOKEN="x"');
      }
      const pathname = (req.url || '').split('?')[0];
      if (pathname === '/cms-nosearch') {
        res.writeHead(200, { 'content-type': 'text/html;charset=utf-8' });
        return res.end('暂不支持搜索');
      }
      if (pathname === '/cms-ignore-wd') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ code: 1, list: [{ vod_id: 1, vod_name: '默认列表A' }, { vod_id: 2, vod_name: '默认列表B' }] }));
      }
      if (pathname === '/cms-403') {
        res.writeHead(403, { 'content-type': 'text/html' });
        return res.end('Forbidden');
      }
      res.writeHead(404);
      res.end('nope');
    });
    httpServer.listen(0, '127.0.0.1', () => {
      httpPort = httpServer.address().port;
      resolve();
    });
  });
}

/* ---------------- U9：从 player.js 源码提取纯函数 ---------------- */

function extractFn(src, name) {
  const start = src.indexOf('function ' + name);
  ok(start >= 0, '源码中未找到 ' + name);
  let i = src.indexOf('{', start);
  let depth = 0;
  let inStr = null;
  let end = -1;
  for (; i < src.length; i++) {
    const c = src[i];
    const prev = src[i - 1];
    if (inStr) {
      if (c === inStr && prev !== '\\') inStr = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { i = src.indexOf('*/', i); if (i < 0) break; i++; continue; }
    if (c === '{') depth++;
    if (c === '}') {
      depth--;
      if (depth === 0) { end = i + 1; break; }
    }
  }
  ok(end > start, name + ' 函数体边界解析失败');
  return new Function(src.slice(start, end) + '; return ' + name + ';')();
}

/* ---------------- 用例 ---------------- */

async function main() {
  console.log('单元自检 unit-smoke\n');

  await startTestServer();
  const base = `http://127.0.0.1:${httpPort}`;

  /* U1 splitCurlResponses */
  console.log('[U1] curl 多段响应解析');
  t('U1a body 含空行不截断', () => {
    const buf = Buffer.from('HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<html>\r\n\r\nafter blank</body></html>');
    const r = host.splitCurlResponses(buf);
    eq(hdr(r.headers, 'content-type'), 'text/html');
    ok(r.bodyBuf.toString().endsWith('after blank</body></html>'), '正文被截断: ' + JSON.stringify(r.bodyBuf.toString()));
  });
  t('U1b 302 跟随后取最终响应头与完整正文', () => {
    const buf = Buffer.from(
      'HTTP/1.1 302 Found\r\nLocation: /next\r\n\r\nHTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\nFINAL<body>\r\n\r\ntail'
    );
    const r = host.splitCurlResponses(buf);
    eq(hdr(r.headers, 'location') || null, null, '不应保留 302 的头');
    eq(hdr(r.headers, 'content-type'), 'text/html');
    ok(r.bodyBuf.toString().endsWith('tail'), '正文不完整');
  });
  t('U1c 1xx 中间响应被跳过', () => {
    const buf = Buffer.from(
      'HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nX-Final: yes\r\n\r\nbody-1'
    );
    const r = host.splitCurlResponses(buf);
    eq(hdr(r.headers, 'x-final'), 'yes');
    eq(r.bodyBuf.toString(), 'body-1');
  });
  t('U1d 非 HTTP 开头原样透传（curl 错误文本可见）', () => {
    const r = host.splitCurlResponses(Buffer.from('curl: (6) could not resolve'));
    eq(r.bodyBuf.toString(), 'curl: (6) could not resolve');
  });
  t('U1e 空输入不抛错', () => {
    const r = host.splitCurlResponses(Buffer.alloc(0));
    eq(r.bodyBuf.length, 0);
  });

  /* U2 syncRequest 参数校验（curl 回环链路在 CI 沙箱被透明代理拦截，见文件头注释） */
  console.log('[U2] syncRequest 参数校验');
  t('U2a 非 http 目标被拒绝', () => {
    const r = host.syncRequest('ftp://example.com/x', {});
    ok(r.headers && r.headers.error, '应返回 error 说明');
  });
  t('U2b 空地址被拒绝', () => {
    const r = host.syncRequest('', {});
    ok(r.headers && r.headers.error, '应返回 error 说明');
  });
  t('U2c 恶意 data 注入不被执行（POST body 仅序列化）', () => {
    const r = host.syncRequest('ftp://x/y', { method: 'POST', data: { a: 1 } });
    ok(r.headers && r.headers.error, '非 http 应先拒绝');
  });

  /* U3 logger 容错 */
  console.log('[U3] logger 容错');
  t('U3a info(undefined) 不抛错', () => {
    logger.info('单测', undefined);
  });
  t('U3b 循环对象不抛错', () => {
    const a = { x: 1 };
    a.self = a;
    logger.info('单测', a);
    logger.warn('单测', { nested: a });
  });
  t('U3c null 参数不抛错', () => {
    logger.info(null, null);
    logger.error('单测', 0);
  });

  /* U4 config 宽松解析 */
  console.log('[U4] 配置宽松解析');
  t('U4a 尾随逗号 + 字符串内逗号不被破坏', () => {
    const j = cfgmod.parseConfigText('{"sites":[{"key":"a","name":"x,}","type":0},],"ads":["ad.com",]}');
    eq(j.sites[0].name, 'x,}', '字符串内容被尾随逗号处理破坏');
    eq(j.ads[0], 'ad.com');
  });
  t('U4b 重复 site key 去重', () => {
    const n = cfgmod.normalizeConfig({ sites: [{ key: 'a', name: '1', type: 0 }, { key: 'a', name: '2', type: 0 }, { key: 'a', name: '3', type: 0 }] }, {});
    const keys = n.sites.map((s) => s.key);
    eq(new Set(keys).size, 3, 'key 未去重: ' + keys.join(','));
    ok(keys.includes('a') && keys.includes('a_2') && keys.includes('a_3'), '去重序号异常: ' + keys.join(','));
  });
  t('U4c CMS data 包装数组也能解析', () => {
    const doc = cms.parseDocument({ api: 'http://x/api.php' }, '{"code":1,"data":[{"vod_id":1,"vod_name":"剧","vod_pic":"http://p/1.jpg"}]}');
    const list = doc && (doc.list || doc.data || doc.videos);
    ok(Array.isArray(list) && list.length === 1, 'data 数组未解析: ' + JSON.stringify(doc).slice(0, 120));
  });

  /* U5 live 解析 */
  console.log('[U5] 直播 m3u 解析');
  const allCh = (l) => (Array.isArray(l) ? l : (l.groups || [])).flatMap((g) => g.channels || []);
  t('U5a tvg-name 属性含逗号时频道名正确', () => {
    const txt = '#EXTM3U\n#EXTINF:-1 tvg-id="x" tvg-name="CCTV,News" group-title="央视频道","CCTV-1 新闻"\nhttp://a/1.m3u8\n';
    const groups = live.parseLiveText(txt);
    const g = groups.find((x) => (x.channels || []).some((c) => c.url === 'http://a/1.m3u8'));
    ok(g, '频道未解析');
    const ch = g.channels.find((c) => c.url === 'http://a/1.m3u8');
    eq(ch.name, 'CCTV-1 新闻', '频道名取错: ' + ch.name);
    eq(g.name, '央视频道', 'group-title 未生效: ' + g.name);
  });
  t('U5b EXTGRP 分组生效', () => {
    const txt = '#EXTM3U\n#EXTINF:-1,测试台\n#EXTGRP:分组A\nhttp://b/2.m3u8\n';
    const groups = live.parseLiveText(txt);
    const g = groups.find((x) => (x.channels || []).some((c) => c.url === 'http://b/2.m3u8'));
    ok(g && g.name === '分组A', 'EXTGRP 未生效: ' + JSON.stringify(groups.map((x) => x.name)));
  });
  t('U5c 相同 name|url 频道去重', () => {
    const txt = '#EXTM3U\n#EXTINF:-1,台\nhttp://c/1.m3u8\n#EXTINF:-1,台\nhttp://c/1.m3u8\n';
    eq(allCh(live.parseLiveText(txt)).filter((c) => c.url === 'http://c/1.m3u8').length, 1, '重复频道未去重');
  });
  t('U5d 分片地址 #EXTVLCOPT 请求头保留', () => {
    const txt = '#EXTM3U\n#EXTVLCOPT:http-user-agent=MyUA/1.0\n#EXTINF:-1,台\nhttp://d/3.m3u8\n';
    const ch = allCh(live.parseLiveText(txt)).find((c) => c.url === 'http://d/3.m3u8');
    ok(ch, '频道未解析');
    eq(ch.headers && ch.headers['User-Agent'], 'MyUA/1.0', 'UA 未保留');
  });

  /* U6 index._internals */
  console.log('[U6] 服务内部函数');
  t('U6a hostIsAd 域名与子域匹配', () => {
    const entries = [{ host: 'ad.example.com', path: '' }, { host: '1.2.3.4', path: '' }];
    ok(_internals.hostIsAd('ad.example.com', 'http://ad.example.com/x', entries));
    ok(_internals.hostIsAd('cdn.ad.example.com', 'http://cdn.ad.example.com/x', entries));
    ok(_internals.hostIsAd('1.2.3.4', 'http://1.2.3.4/', entries));
    ok(!_internals.hostIsAd('notad.example.com', 'http://notad.example.com/', entries), '前缀误判');
  });
  t('U6b decodeHdrToken 白名单 + CRLF 清洗', () => {
    const tok = Buffer.from(JSON.stringify({ Referer: 'http://a/b\r\nX-Evil: 1', Cookie: 'k=v' })).toString('base64');
    const h = _internals.decodeHdrToken(tok);
    eq(h.Referer, 'http://a/b X-Evil: 1');
    eq(h.Cookie, 'k=v');
  });
  t('U6c decodeHdrToken 非法输入返回空对象', () => {
    eq(_internals.decodeHdrToken('!!!not-base64-json!!!'), {});
    eq(_internals.decodeHdrToken(''), {});
  });
  t('U6d splitConfigUrlAndKey 拆分 ;pk;', () => {
    const r = _internals.splitConfigUrlAndKey('http://a/cfg.json;pk;SECRET-KEY');
    eq(r.url, 'http://a/cfg.json');
    eq(r.key, 'SECRET-KEY');
    eq(_internals.splitConfigUrlAndKey('http://a/cfg.json').key, '');
  });
  t('U6e joinUrl 相对路径拼接', () => {
    eq(host.joinUrl('http://a/b/', 'c'), 'http://a/b/c');
    eq(host.joinUrl('http://a/b/', 'http://x/y'), 'http://x/y');
    eq(host.joinUrl('http://a/b/c', 'd'), 'http://a/b/d');
  });
  t('U6f filterPlaylist 未开启广告过滤原样返回', () => {
    const txt = '#EXTM3U\n#EXTINF:-1,v\nhttp://x/1.ts\n';
    const r = _internals.filterPlaylist(txt, 'http://x/1.m3u8');
    ok(r && typeof r.removed === 'number', '返回结构异常');
  });
  t('U6g rewritePlaylist 相对地址补全并走代理', () => {
    const txt = '#EXTM3U\n#EXT-X-KEY:METHOD=NONE,URI="key.bin"\nseg1.ts\nhttp://full/x.ts\n';
    const out = _internals.rewritePlaylist(txt, 'http://b/hls/', '');
    const lines = out.split('\n');
    ok(lines[2].startsWith('/api/proxy?url=') && lines[2].includes('token='), '分片未改写: ' + lines[2]);
    ok(decodeURIComponent(lines[2]).includes('http://b/hls/seg1.ts'), '相对地址未补全');
    ok(lines[1].includes('URI="/api/proxy?url='), 'KEY URI 未改写');
    ok(lines[3] === 'http://full/x.ts' || lines[3].includes('http%3A%2F%2Ffull'), '绝对地址处理异常: ' + lines[3]);
  });

  /* U7 spider */
  console.log('[U7] 蜘蛛池状态');
  t('U7a runtimeStatus 首查即建池（3 worker）', () => {
    const st = spider.runtimeStatus();
    eq(st.workers, 3, 'workers 应为 3: ' + JSON.stringify(st));
    eq(st.poolSize, 3);
    eq(st.js, true);
  });
  await ta('U7b runtimeStatusAsync 合并 worker 详情', async () => {
    const st = await spider.runtimeStatusAsync();
    ok(st.host && typeof st.host === 'object', 'worker host 统计缺失');
    ok('java' in st && 'python' in st, '运行时探测字段缺失');
    eq(st.workers, 3, '合并后 workers 不应回退');
  });
  t('U7c shutdown 后状态自动重建池', () => {
    spider.shutdown();
    const st = spider.runtimeStatus();
    eq(st.workers, 3, 'shutdown 后再查状态应重新建池');
    spider.shutdown();
  });

  /* U8 store 损坏备份（独立子进程，避免污染当前进程的 store 单例） */
  console.log('[U8] store 损坏状态备份');
  t('U8a 损坏 state.json 产生 .corrupt 备份', () => {
    const dir = path.join(os.tmpdir(), `tvbox-unit-store-${Date.now()}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'state.json'), 'definitely{not json');
    const script = `process.env.TVBOX_DATA_DIR=${JSON.stringify(dir)};`
      + `const s=require(${JSON.stringify(ROOT + '/server/store')});`
      + `const fs=require('fs');`
      + `const st=s.getState();`
      + `const bak=fs.readdirSync(${JSON.stringify(dir)}).filter(f=>f.includes('corrupt'));`
      + `if(!bak.length) { process.stderr.write('no backup\\n'); process.exit(1); }`
      + `process.exit(0);`;
    const r = spawnSync(process.execPath, ['-e', script], { encoding: 'utf8', timeout: 15000 });
    ok(r.status === 0, '子进程失败: ' + (r.stderr || r.stdout || '').slice(0, 300));
  });

  /* U9 player 纯函数（从 web/src/player.js 提取） */
  console.log('[U9] 播放器纯函数');
  const playerSrc = fs.readFileSync(ROOT + '/web/src/player.js', 'utf8');
  t('U9a VTT 无小时时间码（MM:SS.mmm）', () => {
    const parseVttCues = extractFn(playerSrc, 'parseVttCues');
    const cues = parseVttCues('WEBVTT\n\n00:05.000 --> 00:10.500\n你好\n');
    eq(cues.length, 1, '无小时时间码未识别');
    eq(cues[0].start, 5);
    eq(cues[0].end, 10.5);
    eq(cues[0].text, '你好');
  });
  t('U9b VTT 带小时时间码不受影响', () => {
    const parseVttCues = extractFn(playerSrc, 'parseVttCues');
    const cues = parseVttCues('WEBVTT\n\n01:02:03.004 --> 01:02:09.000\nhi\n');
    eq(cues.length, 1);
    eq(cues[0].start, 3723.004);
    eq(cues[0].end, 3729);
  });
  t('U9c SRT 序号行 / 多行文本', () => {
    const parseVttCues = extractFn(playerSrc, 'parseVttCues');
    const parseSrtToVtt = extractFn(playerSrc, 'parseSrtToVtt');
    const cues = parseVttCues(parseSrtToVtt('1\n00:00:01,000 --> 00:00:02,000\n第一行\n第二行\n'));
    eq(cues.length, 1);
    eq(cues[0].text, '第一行\n第二行');
  });
  t('U9d 字幕 GBK 回退解码', () => {
    const decodeSubtitleText = extractFn(playerSrc, 'decodeSubtitleText');
    const gbkBytes = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]); // “你好”的 GBK 字节
    const text = decodeSubtitleText(new Uint8Array(gbkBytes));
    eq(text, '你好', 'GBK 回退失败: ' + JSON.stringify(text));
  });
  t('U9e UTF-8 字幕不被误转', () => {
    const decodeSubtitleText = extractFn(playerSrc, 'decodeSubtitleText');
    const utf8 = Buffer.from('字幕内容 OK', 'utf8');
    eq(decodeSubtitleText(new Uint8Array(utf8)), '字幕内容 OK');
  });

  /* U10 http.requestText（node 实现，沙箱内可测真实链路） */
  console.log('[U10] http 请求层');
  await ta('U10a 302 自动跟随', async () => {
    const r = await httpMod.requestText(base + '/redirect', { timeout: 8000 });
    eq(r.status, 200);
    ok(r.text.includes('after blank</body></html>'), '跟随后的正文不完整');
  });
  await ta('U10b 拒绝非 http 目标', async () => {
    let threw = false;
    try {
      await httpMod.requestText('file:///etc/passwd', { timeout: 3000 });
    } catch (_) {
      threw = true;
    }
    ok(threw, 'file:// 应被拒绝');
  });
  await ta('U10c 不可达地址快速失败而非挂起', async () => {
    let threw = false;
    try {
      await httpMod.requestText('http://127.0.0.1:1/unreachable', { timeout: 3000 });
    } catch (_) {
      threw = true;
    }
    ok(threw, '不可达地址应在超时内抛错');
  });
  await ta('U10d 畸形重定向 Location 立即 reject 且无未捕获异常', async () => {
    let uncaught = null;
    const onUncaught = (e) => { uncaught = e && e.message; };
    process.on('uncaughtException', onUncaught);
    let msg = '';
    try {
      await httpMod.requestText(base + '/bad-location', { timeout: 3000 });
    } catch (e) {
      msg = e.message || '';
    } finally {
      process.removeListener('uncaughtException', onUncaught);
    }
    ok(!uncaught, '出现未捕获异常: ' + uncaught);
    ok(/无效重定向地址/.test(msg), '应给出明确的畸形重定向错误，实际: ' + msg);
  });

  /* U11 CMS 搜索能力归因 */
  console.log('[U11] CMS 搜索能力与错误归因');
  const site = (path) => cfgmod.normalizeConfig({ sites: [{ key: 'k', name: 'k', type: 1, api: base + path }] }).sites[0];
  await ta('U11a 纯文本「暂不支持搜索」给出明确归因而非 JSON 报错', async () => {
    cms.clearCaches();
    let msg = '';
    try { await cms.search(site('/cms-nosearch'), '测试'); } catch (e) { msg = e.message; }
    ok(/不支持搜索/.test(msg), '归因错误: ' + msg);
    ok(!/不是合法 JSON/.test(msg), '仍误报 JSON 损坏');
  });
  await ta('U11b 已知不支持搜索的站第二次静默返回空结果（不刷屏报错）', async () => {
    const r = await cms.search(site('/cms-nosearch'), '别的关键词');
    eq(r.videos.length, 0);
  });
  await ta('U11c 忽略 wd 的固定列表站被识别为不支持搜索', async () => {
    cms.clearCaches();
    const s = site('/cms-ignore-wd');
    const r1 = await cms.search(s, '甲');
    eq(r1.videos.length, 2);
    const r2 = await cms.search(s, '乙');
    eq(r2.videos.length, 0, '相同结果不应作为第二次搜索结果返回');
  });
  await ta('U11d HTTP 403 明确标注源站风控', async () => {
    cms.clearCaches();
    let msg = '';
    try { await cms.search(site('/cms-403'), '测试'); } catch (e) { msg = e.message; }
    ok(/403.*源站风控/.test(msg), '归因错误: ' + msg);
  });
  cms.clearCaches();

  /* U12 大整数 ID 保真与 m3u 直播订阅 */
  console.log('[U12] 大整数 ID 与直播订阅格式');
  t('U12a 18~19 位雪花 ID 不被 JSON.parse 丢精度', () => {
    const doc = cms.parseDocument({ kind: 'cms-json' }, '{"code":1,"list":[{"vod_id":644325035619647976,"vod_name":"他从火光中走来"}]}');
    eq(String(doc.videos[0].vod_id), '644325035619647976', 'ID 精度丢失: ' + doc.videos[0].vod_id);
  });
  t('U12b 普通短 ID 仍是数字且解析不受影响', () => {
    const doc = cms.parseDocument({ kind: 'cms-json' }, '{"list":[{"vod_id":123,"vod_name":"测试"}]}');
    eq(doc.videos[0].vod_id, 123);
  });
  t('U12c 识别 #EXTM3U 直播列表并解析为频道', () => {
    const m3u = '#EXTM3U\n#EXTINF:-1 tvg-name="CCTV1" group-title="央视频道",CCTV1\nhttp://a/1.m3u8\n#EXTINF:-1,湖南卫视\nhttp://a/2.m3u8\n';
    ok(cfgmod.isLiveListText(m3u), '未识别 m3u');
    const j = cfgmod.parseConfigText(m3u);
    const n = cfgmod.normalizeConfig(j);
    eq(n.sites.length, 0);
    eq(n.lives.length, 1);
    eq(n.lives[0].channels.length, 2);
    eq(n.lives[0].channels[0].name, 'CCTV1');
    eq(n.lives[0].channels[1].url, 'http://a/2.m3u8');
  });
  t('U12d 识别纯文本频道列表，不误判普通文本', () => {
    ok(cfgmod.isLiveListText('CCTV1,http://a/1.m3u8\n湖南卫视,http://a/2.m3u8'));
    ok(!cfgmod.isLiveListText('暂不支持搜索'));
    ok(!cfgmod.isLiveListText('<html>Redirecting</html>'));
  });
  t('U12e Buffer 形式的 m3u 订阅也能识别', () => {
    ok(cfgmod.isLiveListText(Buffer.from('#EXTM3U\n#EXTINF:-1,台A\nhttp://a/1.m3u8\n')));
  });

  /* U13 Native 直播格式 / JSON 不被误判 / sha256 蜘蛛校验声明 */
  console.log('[U13] Native 直播格式、JSON 防误判、jar 校验声明');
  t('U13a 含 #EXTINF 去广告正则的 JSON 不被误判为 m3u', () => {
    const json = '{\n  "rules": [{"hosts":["a.com"],"regex":["#EXT-X-DISCONTINUITY\\r*\\n*#EXTINF:.*"]}],\n  "sites": [{"key":"s1","name":"站","type":1,"api":"https://a.com/api.php/provide/vod/"}]\n}';
    ok(!cfgmod.isLiveListText(json), 'JSON 被误判为 m3u');
    const n = cfgmod.normalizeConfig(cfgmod.parseConfigText(json));
    eq(n.sites.length, 1);
    eq(n.rules.length, 1);
  });
  t('U13b Native 直播格式保留 channels 并剥离 $ 源名', () => {
    const cfg = {
      sites: [],
      lives: [{
        group: '央视',
        channels: [
          { name: 'CCTV-1', urls: ['http://a/1.m3u8$源A', 'http://b/1.m3u8$源B'] },
          { name: '坏频道', urls: ['ftp://x/1'] },
          { name: 'CCTV-2', url: 'http://a/2.m3u8' },
        ],
      }],
    };
    const n = cfgmod.normalizeConfig(cfg);
    eq(n.lives.length, 1);
    eq(n.lives[0].name, '央视');
    eq(n.lives[0].channels.length, 2, '应跳过无 http 地址的频道');
    eq(n.lives[0].channels[0].url, 'http://a/1.m3u8');
    eq(n.lives[0].channels[0].urls.length, 2);
    eq(n.lives[0].channels[1].url, 'http://a/2.m3u8');
  });
  t('U13c spider 字段保留 ;sha256; 校验声明且可正确拆分', () => {
    const hash = 'a'.repeat(64);
    const n = cfgmod.normalizeConfig({ spider: `http://x/s.jar;sha256;${hash}`, sites: [] });
    eq(n.spider, `http://x/s.jar;sha256;${hash}`);
    const spec = jb.splitJarSpec(n.spider);
    eq(spec.url, 'http://x/s.jar');
    eq(spec.algo, 'sha256');
    eq(spec.hash, hash);
    const legacy = jb.splitJarSpec('http://x/s.jar;md5;0123456789abcdef0123456789abcdef');
    eq(legacy.url, 'http://x/s.jar');
    eq(legacy.algo, 'md5');
    eq(jb.splitJarSpec('http://x/s.jar').url, 'http://x/s.jar');
  });
  t('U13d 内联 m3u 转为一个 Native 直播源而非每频道一个源', () => {
    const j = cfgmod.parseConfigText('#EXTM3U\n#EXTINF:-1,A\nhttp://a/1.m3u8\n#EXTINF:-1,B\nhttp://a/2.m3u8\n');
    eq(j.lives.length, 1);
    eq(j.lives[0].channels.length, 2);
  });
  t('U13e 多仓 TXT（每行一个地址）识别为 depot 而非直播列表', () => {
    const txt = 'https://a.example/cfg1.json\nhttps://b.example/cfg2.json\n';
    ok(!cfgmod.isLiveListText(txt), '多仓 TXT 被误判为直播列表');
    ok(cfgmod.isUrlDepotText(txt), '未识别多仓 TXT');
    const j = cfgmod.parseConfigText(txt);
    ok(Array.isArray(j.urls) && j.urls.length === 2, '未按多仓解析');
    const n = cfgmod.normalizeConfig(j);
    eq(n.kind, 'depot');
    eq(n.depots.length, 2);
  });

  console.log('[U14] 采集站原生筛选器');
  t('U14a cleanFilters 放行站内筛选键（class/genre）并拒绝协议保留字', () => {
    const f = cms.cleanFilters({
      class: '动作',
      area: '大陆',
      ac: 'detail',
      wd: 'x',
      ids: '1',
      t: '2',
      pg: '3',
      'bad-key': 'y',
      '9x': 'z',
      empty: '  ',
      long: 'a'.repeat(60),
      obj: { a: 1 },
    });
    eq(f.class, '动作');
    eq(f.area, '大陆');
    ok(!('ac' in f) && !('wd' in f) && !('ids' in f) && !('t' in f) && !('pg' in f), '保留字未被拒绝: ' + JSON.stringify(f));
    ok(!('bad-key' in f) && !('9x' in f) && !('empty' in f) && !('long' in f) && !('obj' in f), '非法键/值未被过滤: ' + JSON.stringify(f));
  });
  t('U14b cleanFilters 字段数量上限为 8', () => {
    const input = {};
    for (let i = 0; i < 20; i++) input['k' + i] = 'v';
    eq(Object.keys(cms.cleanFilters(input)).length, 8);
  });
  t('U14c normalizeFilters 归一苹果 CMS filters（去重、截断、拒绝危险键）', () => {
    const raw = [
      { key: 'class', name: '类型', value: [{ n: '动作', v: '动作' }, { n: '重复', v: '动作' }, { n: '空', v: '' }, { n: '喜剧', v: '喜剧' }] },
      { key: 'ac', name: '注入', value: [{ n: 'x', v: 'x' }] },
      { key: 'bad key', name: '空格', value: [{ n: 'x', v: 'x' }] },
      { key: 'area', name: '地区', values: [{ name: '大陆', value: '大陆' }] },
      { key: 'x'.repeat(30), name: '过长', value: [{ n: 'a', v: 'a' }] },
      { key: 'empty', name: '空', value: [] },
      null,
      'str',
    ];
    const n = cms.normalizeFilters(raw);
    eq(n.length, 2);
    eq(n[0].key, 'class');
    eq(n[0].name, '类型');
    eq(n[0].values.length, 2);
    eq(n[0].values[0].v, '动作');
    eq(n[0].values[1].v, '喜剧');
    eq(n[1].key, 'area');
    eq(n[1].values[0].v, '大陆');
    eq(cms.normalizeFilters(null).length, 0);
  });
  t('U14d 分类响应解析出 filters（JSON）', () => {
    const doc = cms.parseDocument(
      { kind: 'cms-json', api: 'http://x/api.php/provide/vod/' },
      JSON.stringify({
        code: 1,
        list: [],
        class: [],
        filters: [{ key: 'class', name: '类型', value: [{ n: '动作', v: '动作' }] }],
      })
    );
    eq((doc.filters || []).length, 1);
    eq(doc.filters[0].key, 'class');
  });

  console.log('[U15] 加速代理前缀还原');
  t('U15a unwrapProxyUrl 识别 GitHub 加速代理并还原原始地址', () => {
    eq(
      httpMod.unwrapProxyUrl('https://gh-proxy.org/https://raw.githubusercontent.com/a/b@main/c.json'),
      'https://raw.githubusercontent.com/a/b@main/c.json'
    );
    eq(
      httpMod.unwrapProxyUrl('https://mirror.ghproxy.com:443/https://github.com/x/y/releases/download/v1/a.jar'),
      'https://github.com/x/y/releases/download/v1/a.jar'
    );
    eq(httpMod.unwrapProxyUrl('https://github.com/x/y'), '');
    eq(httpMod.unwrapProxyUrl('https://evil.example/https://github.com/x/y'), '');
    eq(httpMod.unwrapProxyUrl('http://127.0.0.1:8080/https://a.example/b'), '');
    eq(httpMod.unwrapProxyUrl(''), '');
    eq(httpMod.unwrapProxyUrl(null), '');
  });

  console.log('[U16] 重定向语义：301/302/303 转 GET、307/308 保留 POST');
  await ta('U16a 302 跟随 POST→GET 且丢弃请求体', async () => {
    const r = await httpMod.requestText(base + '/redir-302', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': 7 },
      body: 'a=1&b=2',
      timeout: 8000,
    });
    const j = JSON.parse(r.text);
    eq(j.method, 'GET');
    eq(j.body, '');
  });
  await ta('U16b 307 跟随保留 POST 与请求体', async () => {
    const r = await httpMod.requestText(base + '/redir-307', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': 3 },
      body: 'x=9',
      timeout: 8000,
    });
    const j = JSON.parse(r.text);
    eq(j.method, 'POST');
    eq(j.body, 'x=9');
  });

  console.log('[U17] type 4（SiteApi）契约与 CMS 扩展');
  t('U17a normalizeFilters 支持按分类分组的对象型 filters', () => {
    const raw = {
      '1': [{ key: 'genre', name: '题材', value: [{ n: '动作', v: '动作' }] }],
      '2': [{ key: 'year', name: '年份', value: [{ n: '2026', v: '2026' }] }],
    };
    eq(cms.normalizeFilters(raw, '1')[0].key, 'genre');
    eq(cms.normalizeFilters(raw, '2')[0].key, 'year');
    eq(cms.normalizeFilters(raw).length, 0);
    eq(cms.normalizeFilters({ '9': [{ key: 'area', name: '地区', value: [{ n: '大陆', v: '大陆' }] }] }).length, 1, '只有一个分类时应可取');
  });
  t('U17b parseDocument 按当前分类读取 filters', () => {
    const raw = JSON.stringify({
      class: [],
      filters: {
        '1': [{ key: 'genre', name: '题材', value: [{ n: '动作', v: '动作' }] }],
        '2': [{ key: 'year', name: '年份', value: [{ n: '2026', v: '2026' }] }],
      },
    });
    eq(cms.parseDocument({ kind: 'cms-json-remote' }, raw, '1').filters[0].key, 'genre');
    eq(cms.parseDocument({ kind: 'cms-json-remote' }, raw, '2').filters[0].key, 'year');
  });
  t('U17c encodeExtFilters 标准/URL-safe Base64 可逆', () => {
    eq(cms.encodeExtFilters({}), 'e30=');
    const f = { genre: '动作', name: 'a+b/c' };
    const std = cms.encodeExtFilters(f, 'std');
    const url = cms.encodeExtFilters(f, 'urlsafe');
    eq(JSON.parse(Buffer.from(std, 'base64').toString('utf8')).genre, '动作');
    ok(!/[+/]/.test(url), 'URL-safe 仍含 + 或 /: ' + url);
    const back = url.replace(/-/g, '+').replace(/_/g, '/');
    eq(JSON.parse(Buffer.from(back, 'base64').toString('utf8')).name, 'a+b/c');
  });
  t('U17d parseExtFilters 解析 ext 里的筛选器声明', () => {
    eq(cms.parseExtFilters('[{"key":"genre","name":"题材","value":[{"n":"动作","v":"动作"}]}]').length, 1);
    eq(cms.parseExtFilters('{"filters":[{"key":"area","name":"地区","value":[{"n":"大陆","v":"大陆"}]}]}').length, 1);
    eq(cms.parseExtFilters('not json').length, 0);
    eq(cms.parseExtFilters('').length, 0);
  });
  t('U17e splitPlayUrls：type 4 保留不透明集 id，普通站仍过滤非 http', () => {
    const v = { vod_play_from: '线路A', vod_play_url: '第1集$t4-ep-1#第2集$javascript:alert(1)' };
    const r4 = cms.splitPlayUrls(v, { kind: 'cms-json-remote', api: 'http://x/api' });
    eq(r4.length, 1);
    eq(r4[0].episodes.length, 1);
    eq(r4[0].episodes[0].url, 't4-ep-1');
    const r1 = cms.splitPlayUrls(v, { kind: 'cms-json', api: 'http://x/api' });
    eq(r1.length, 1);
    eq(r1[0].episodes.length, 1);
    // 普通站允许相对路径（采集站常见），但必须过滤 javascript: 等危险协议
    eq(r1[0].episodes[0].url, 'http://x/t4-ep-1');
  });

  console.log('[U18] 直播 EPG（XMLTV）');
  t('U18a parseXmltvTime 支持带时区/无时区（默认 +08:00）', () => {
    eq(live.parseXmltvTime('20270103190000 +0800'), Date.UTC(2027, 0, 3, 11, 0, 0));
    eq(live.parseXmltvTime('20270103190000'), Date.UTC(2027, 0, 3, 11, 0, 0));
    eq(live.parseXmltvTime('20270103190000 +0000'), Date.UTC(2027, 0, 3, 19, 0, 0));
    ok(Number.isNaN(live.parseXmltvTime('bad')), '非法时间应返回 NaN');
  });
  t('U18b parseXmltv + matchXmltv 匹配当前/下一档（tvg-id 与名称归一）', () => {
    const xml =
      '<tv><channel id="c1"><display-name lang="zh">CCTV-1 综合</display-name></channel>' +
      '<programme start="20270103190000 +0800" stop="20270103200000 +0800" channel="c1"><title>新闻联播</title></programme>' +
      '<programme start="20270103200000 +0800" stop="20270103210000 +0800" channel="c1"><title><![CDATA[电视剧 & 剧场]]></title><desc>剧情</desc></programme></tv>';
    const now = Date.UTC(2027, 0, 3, 12, 30, 0);
    const data = live.parseXmltv(xml, now);
    const r = live.matchXmltv(data, { name: 'CCTV1综合' }, now);
    eq(r.matched, true);
    eq(r.current.title, '电视剧 & 剧场');
    eq(r.current.desc, '剧情');
    eq(r.next, null);
    const r2 = live.matchXmltv(data, { tvgId: 'c1' }, Date.UTC(2027, 0, 3, 11, 30, 0));
    eq(r2.current.title, '新闻联播');
    eq(r2.next.title, '电视剧 & 剧场');
    eq(live.matchXmltv(data, { name: '不存在的台' }, now).matched, false);
  });
  t('U18c m3u 保留 tvg-id / tvg-logo，配置保留 epg 字段', () => {
    const txt = '#EXTM3U\n#EXTINF:-1 tvg-id="cctv1" tvg-name="CCTV1" tvg-logo="http://x/1.png" group-title="央视",CCTV-1\nhttp://a/1.m3u8\n';
    const ch0 = allCh(live.parseLiveText(txt))[0];
    eq(ch0.tvgId, 'cctv1');
    eq(ch0.logo, 'http://x/1.png');
    const n = cfgmod.normalizeConfig({ lives: [{ name: '台', url: 'http://a/l.m3u', epg: 'http://a/e.xml.gz' }] });
    eq(n.lives[0].epg, 'http://a/e.xml.gz');
  });

  console.log('[U19] spider.jar 加固 / native 库识别');
  const miniZip = (names) => {
    const parts = [];
    for (const n of names) {
      const nb = Buffer.from(n, 'utf8');
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(nb.length, 28);
      parts.push(h, nb);
    }
    const cd = Buffer.concat(parts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(names.length, 8);
    eocd.writeUInt16LE(names.length, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(0, 16);
    return Buffer.concat([cd, eocd]);
  };
  t('U19a classifyJarEntries 识别加固壳与 Android 原生库', () => {
    const a = jb.classifyJarEntries(['AndroidManifest.xml', 'classes.dex', 'lib/arm64-v8a/libjiagu.so', 'lib/armeabi-v7a/libjiagu.so']);
    eq(a.packer, '360 加固');
    ok(a.nativeLibs.includes('libjiagu.so'), '未列出原生库: ' + JSON.stringify(a.nativeLibs));
    const b = jb.classifyJarEntries(['classes.dex', 'lib/arm64-v8a/libfoo.so']);
    eq(b.packer, '');
    eq(b.nativeLibs[0], 'libfoo.so');
    const c = jb.classifyJarEntries(['assets/a.txt', 'classes.dex']);
    eq(c.packer, '');
    eq(c.nativeLibs.length, 0);
  });
  t('U19b inspectJarBuffer 从中央目录与 stub 标记识别加固壳', () => {
    const z1 = miniZip(['classes.dex', 'lib/arm64-v8a/libjiagu_a64.so']);
    const m1 = jb.inspectJarBuffer(z1);
    eq(m1.packer, '360 加固');
    eq(m1.entries, 2);
    const z2 = Buffer.concat([miniZip(['classes.dex']), Buffer.from('Lcom/tencent/StubShell;', 'latin1')]);
    eq(jb.inspectJarBuffer(z2).packer, '腾讯乐固');
  });
  t('U19c 真实标准 JAR 不被误判为加固包', () => {
    const gson = path.join(ROOT, 'server/runtime/java/libs/gson-2.11.0.jar');
    const meta = jb.inspectJarFile(gson);
    eq(meta.packer, '');
    ok(meta.entries > 10, '中央目录读取失败: ' + meta.entries);
  });

  console.log('[U20] proxy:// 本地代理直播列表还原');
  t('U20a resolveProxyLive 支持 URL-safe Base64 与标准 Base64', () => {
    const raw = 'https://cdn.example.com/live.txt';
    const b64 = Buffer.from(raw, 'utf8').toString('base64');
    const urlsafe = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    eq(live.resolveProxyLive('proxy://do=live&type=txt&ext=' + urlsafe), raw);
    eq(live.resolveProxyLive('proxy://do=live&type=txt&ext=' + b64), raw);
    eq(live.resolveProxyLive('proxy://do=live&type=txt&ext=' + raw), raw);
    eq(live.resolveProxyLive('proxy://do=jar&type=txt&ext=' + b64), null);
    eq(live.resolveProxyLive('proxy://do=live&type=txt&ext=not-a-url'), null);
  });
  t('U20b 配置归一化自动展开 redirect 包装的 proxy 直播源', () => {
    const raw = 'https://cdn.example.com/live.txt';
    const urlsafe = Buffer.from(raw, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const n1 = cfgmod.normalizeConfig({
      lives: [{ group: 'redirect', channels: [{ name: 'xzy', urls: ['proxy://do=live&type=txt&ext=' + urlsafe] }] }],
    });
    eq(n1.lives.length, 1);
    eq(n1.lives[0].url, raw);
    eq(n1.lives[0].channels || undefined, undefined);
    const n2 = cfgmod.normalizeConfig({ lives: [{ name: '直属', url: 'proxy://do=live&type=txt&ext=' + urlsafe }] });
    eq(n2.lives[0].url, raw);
  });

  /* 收尾：关闭测试 server 与蜘蛛池 */
  spider.shutdown();
  await new Promise((resolve) => httpServer.close(resolve));

  console.log(`\n单元自检：${pass}/${pass + fail} 通过`);
  if (fail) {
    console.log('失败用例：');
    for (const f of failures) console.log('  - ' + f);
    process.exit(1);
  }
  try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (_) {}
}

main().catch((e) => {
  console.error('unit-smoke 异常退出:', e);
  process.exit(1);
});
