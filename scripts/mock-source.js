'use strict';

/**
 * 本地演示源（Mock CMS）
 * 完全虚构的数据，仅用于验证「配置导入 → 分类/搜索/详情 → 测速 → 播放 → 自动换源」整条链路。
 * 不包含任何真实影视内容或真实资源站地址。
 *
 * 覆盖到的边界情况：
 * - 分页（24 部影片，每页 8 条，共 3 页）
 * - 长剧集（12 集）与长片名（18 字）
 * - 无海报影片（vod_pic 为空，验证占位设计）
 * - 隐藏站点（hide:1）、故障站点、慢站点、坏线路、JAR 蜘蛛
 */

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = Number(process.env.MOCK_PORT || 18080);
const BASE = `http://127.0.0.1:${PORT}`;
const HLS_DIR = path.join(__dirname, '..', 'demo', 'hls');

const CATEGORIES = [
  { type_id: '1', type_name: '科幻' },
  { type_id: '2', type_name: '都市' },
  { type_id: '3', type_name: '年代' },
  { type_id: '4', type_name: '悬疑' },
  { type_id: '5', type_name: '动作' },
  { type_id: '6', type_name: '纪录' },
];

// 模拟采集站（苹果 CMS）在分类响应里声明的原生筛选器
const FILTER_DECL = [
  { key: 'class', name: '类型', value: CATEGORIES.map((c) => ({ n: c.type_name, v: c.type_name })) },
  {
    key: 'area',
    name: '地区',
    value: ['中国大陆', '中国香港', '美国', '日本'].map((x) => ({ n: x, v: x })),
  },
  { key: 'year', name: '年份', value: ['2025', '2024', '2023', '2022'].map((y) => ({ n: y, v: y })) },
  {
    key: 'order',
    name: '排序',
    value: [
      { n: '最新', v: 'time' },
      { n: '最热', v: 'hits' },
      { n: '高分', v: 'score' },
    ],
  },
];

const DRAMAS = [
  { id: 1, name: '星港夜航', cat: '1', year: '2025', area: '中国大陆', ep: 12, remarks: '更新至第12集', desc: '一艘失联船队穿过星港，带回了不该存在的航行日志。' },
  { id: 2, name: '晨雾里的信', cat: '2', year: '2024', area: '中国大陆', ep: 8, remarks: '全8集', desc: '邮差每天清晨都会收到一封寄给十年后自己的信。' },
  { id: 3, name: '铁轨尽头', cat: '3', year: '2023', area: '中国大陆', ep: 6, remarks: '全6集', desc: '一条即将拆除的支线铁路，和三代扳道工的记忆。' },
  { id: 4, name: '第七次日落', cat: '4', year: '2025', area: '中国大陆', ep: 10, remarks: '更新至第10集', desc: '每到第七个日落，岛上就会少一个人。 最新地址 www.demo-ad.example 请收藏本站，加QQ群 123456，关注微信公众号获取更多资源。' },
  { id: 5, name: '山与海的距离', cat: '2', year: '2024', area: '中国大陆', ep: 8, remarks: '全8集', desc: '支教老师与海岛少年之间跨越十年的通信。' },
  { id: 6, name: '夜班电台', cat: '2', year: '2025', area: '中国大陆', ep: 8, remarks: '全8集', desc: '深夜电台热线里，藏着整座城市的秘密。' },
  { id: 7, name: '逆风航线', cat: '5', year: '2024', area: '美国', ep: 8, remarks: '全8集', desc: '一次迫降之后，机组必须在风暴里重新起飞。' },
  { id: 8, name: '在世界尽头与你重逢的那个夏天', cat: '2', year: '2025', area: '中国大陆', ep: 24, remarks: '更新至第24集', desc: '毕业十年后，一封没有寄出的明信片把五个人重新叫回海边。' },
  { id: 9, name: '无声证词', cat: '4', year: '2024', area: '中国大陆', ep: 12, remarks: '全12集', desc: '一位听力受损的法医，靠读唇破获了整座城市的连环案。' },
  { id: 10, name: '北纬三十度的雪', cat: '3', year: '2022', area: '中国大陆', ep: 6, remarks: '全6集', desc: '南方小城下了百年不遇的一场雪，也带走了一个人。' },
  { id: 11, name: '第二颗太阳', cat: '1', year: '2024', area: '日本', ep: 8, remarks: '全8集', desc: '近地轨道上多了一颗恒星，地球的夜晚从此消失。' },
  { id: 12, name: '潮汐之下', cat: '1', year: '2025', area: '中国香港', ep: 10, remarks: '更新至第10集', desc: '深海观测站失联七十二小时后，唯一浮上来的是一段潮汐录音。', noPoster: true },
  { id: 13, name: '窄门', cat: '4', year: '2023', area: '中国大陆', ep: 6, remarks: '全6集', desc: '一栋只有一扇窄门的旧公寓，住着七个互不相识的人。' },
  { id: 14, name: '长夜将尽', cat: '5', year: '2024', area: '中国大陆', ep: 8, remarks: '全8集', desc: '卧底警察在最后一次任务里，遇见了失散多年的弟弟。' },
  { id: 15, name: '旧城灯火', cat: '3', year: '2025', area: '中国大陆', ep: 10, remarks: '更新至第10集', desc: '拆迁前的最后一个冬天，照相馆老板决定给每条街拍一张合影。' },
  { id: 16, name: '无线电沉默', cat: '1', year: '2023', area: '日本', ep: 6, remarks: '全6集', desc: '月球背面的中继站收到一段来自四十年前的求救信号。' },
  { id: 17, name: '玻璃温室', cat: '2', year: '2023', area: '中国大陆', ep: 6, remarks: '全6集', desc: '植物园闭馆前的最后一个月，四个临时工各怀心事。' },
  { id: 18, name: '逐浪者', cat: '5', year: '2025', area: '中国大陆', ep: 8, remarks: '更新至第8集', desc: '退役的冲浪运动员回到海岛，接手了一支濒临解散的少年队。' },
  { id: 19, name: '纸上归途', cat: '3', year: '2024', area: '中国大陆', ep: 6, remarks: '全6集', desc: '一封写错地址的家书，在邮路上走了整整二十年。' },
  { id: 20, name: '零点急诊室', cat: '2', year: '2025', area: '中国大陆', ep: 12, remarks: '更新至第12集', desc: '城市入睡之后，急诊室的一天才刚刚开始。' },
  { id: 21, name: '雾中列车', cat: '4', year: '2022', area: '中国香港', ep: 6, remarks: '全6集', desc: '一列没有终点站的绿皮车，每逢大雾就会出现。' },
  { id: 22, name: '最后一班渡轮', cat: '5', year: '2023', area: '中国大陆', ep: 6, remarks: '全6集', desc: '台风登陆前，老船长执意要开完最后一班船。' },
  { id: 23, name: '候鸟计划', cat: '1', year: '2024', area: '美国', ep: 8, remarks: '全8集', desc: '为了寻找新的宜居行星，人类把记忆装进了候鸟的翅膀。' },
  { id: 24, name: '街角照相馆', cat: '2', year: '2024', area: '中国大陆', ep: 6, remarks: '全6集', desc: '老照相馆的底片里，藏着一桩没人报警的失踪案。' },
];

/* ---------------- 海报（印刷风，统一视觉语言） ---------------- */

const PALETTES = [
  { bg: '#DCD0B7', ink: '#1A1713', sub: '#5B5245', accent: '#C23E28' }, // 米纸
  { bg: '#1E1B17', ink: '#E9DFCB', sub: '#A39882', accent: '#D2563A' }, // 墨黑
  { bg: '#B23A25', ink: '#F1E6D2', sub: '#F1E6D2', accent: '#1A1713' }, // 砖红
  { bg: '#C99B4C', ink: '#1A1713', sub: '#4A3A1E', accent: '#7A2A1A' }, // 赭黄
  { bg: '#3D473C', ink: '#E7E0CF', sub: '#B9B5A3', accent: '#D9A24A' }, // 林绿
  { bg: '#2F3A45', ink: '#E8E0D0', sub: '#A9B1B8', accent: '#D2563A' }, // 钢蓝
];

function wrapTitle(name) {
  const max = 7;
  if (name.length <= max) return [name];
  const lines = [];
  let rest = name;
  while (rest.length > max) {
    lines.push(rest.slice(0, max));
    rest = rest.slice(max);
  }
  if (rest) lines.push(rest);
  return lines;
}

function poster(d, siteTag) {
  const pal = PALETTES[(d.id - 1) % PALETTES.length];
  const lines = wrapTitle(d.name);
  const fs = lines.length === 1 ? 46 : lines.length === 2 ? 38 : 27;
  const lh = Math.round(fs * 1.2);
  const no = String(d.id).padStart(2, '0');
  const variant = (d.id - 1) % 3;
  // 标题块起点：三套版式错开，形成「片库」的节奏感
  const titleTop = variant === 0 ? 196 : variant === 1 ? 268 : 150;
  const titleLines = lines
    .map((ln, i) => `<text x="30" y="${titleTop + i * lh}" font-family="'Noto Serif CJK SC','Songti SC',SimSun,serif" font-size="${fs}" font-weight="700" fill="${pal.ink}">${ln}</text>`)
    .join('');
  const numberY = variant === 2 ? 420 : 118;
  const numberX = variant === 2 ? 270 : 270;
  const numberSize = variant === 2 ? 132 : 74;
  const ruleY = titleTop - fs - 14;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450" viewBox="0 0 300 450">
  <rect width="300" height="450" fill="${pal.bg}"/>
  <rect x="0" y="0" width="300" height="6" fill="${pal.accent}"/>
  <text x="${numberX}" y="${numberY}" text-anchor="end" font-family="'Noto Serif CJK SC','Songti SC',Georgia,serif" font-size="${numberSize}" font-weight="700" fill="${pal.accent}" fill-opacity="0.92">${no}</text>
  <rect x="30" y="${ruleY}" width="34" height="3" fill="${pal.accent}"/>
  ${titleLines}
  <text x="30" y="${titleTop + lines.length * lh + 12}" font-family="'Noto Sans Mono CJK SC',Consolas,monospace" font-size="12" letter-spacing="1" fill="${pal.sub}">${d.year} / ${d.area}</text>
  <rect x="30" y="406" width="240" height="1" fill="${pal.sub}" fill-opacity="0.5"/>
  <text x="30" y="428" font-family="'Noto Sans Mono CJK SC',Consolas,monospace" font-size="10" letter-spacing="1.6" fill="${pal.sub}">${siteTag.toUpperCase()}</text>
  <text x="270" y="428" text-anchor="end" font-family="'Noto Sans Mono CJK SC',Consolas,monospace" font-size="10" letter-spacing="1.6" fill="${pal.accent}">第 ${no} 号</text>
</svg>`;
}

/* ---------------- 数据组装 ---------------- */

function listOf(site, opts = {}) {
  let arr = DRAMAS.slice();
  if (opts.class) {
    const hit = CATEGORIES.find((c) => c.type_name === opts.class);
    if (hit) arr = arr.filter((d) => d.cat === hit.type_id);
    else arr = [];
  }
  if (opts.area) arr = arr.filter((d) => d.area === opts.area);
  if (opts.year) arr = arr.filter((d) => d.year === String(opts.year));
  if (opts.order === 'hits') arr.sort((a, b) => ((b.id * 37) % 24) - ((a.id * 37) % 24));
  if (opts.order === 'score') arr.sort((a, b) => ((b.id * 17) % 11) - ((a.id * 17) % 11));
  if (opts.order === 'time') arr.sort((a, b) => String(b.year).localeCompare(String(a.year)) || b.id - a.id);
  return arr.map((d) => ({
    vod_id: site.idBase + d.id,
    vod_name: d.name,
    vod_pic: d.noPoster ? '' : `${BASE}/poster/${d.id}.svg?site=${site.key}`,
    vod_remarks: d.remarks,
    vod_year: d.year,
    vod_area: d.area,
    vod_actor: '演示演员',
    vod_director: '演示导演',
    type_id: d.cat,
    type_name: CATEGORIES.find((c) => c.type_id === d.cat).type_name,
    vod_content: d.desc,
  }));
}

function detailOf(site, vodId) {
  const id = Number(String(vodId).replace(/^\D+/g, ''));
  const d = DRAMAS.find((x) => site.idBase + x.id === id);
  if (!d) return null;
  const eps = [];
  for (let i = 1; i <= d.ep; i++) eps.push(i);

  const epUrl = (n, line) => {
    if (site.badPlay) return `${BASE}/bad/ep${n}.m3u8`;
    // 《第七次日落》第 1 集：地址不是直链，需要走 JSON 解析；解析后是多清晰度主清单（内含广告分片）
    if (d.id === 4 && n === 1) return `${BASE}/play/${site.idBase + 4}/1`;
    if (line === 2) return `${BASE}/hls/ep${((n + 1) % 3) + 1}/index.m3u8`;
    return `${BASE}/hls/ep${((n - 1) % 3) + 1}/index.m3u8`;
  };

  const line1 = eps.map((n) => `第${n}集$${epUrl(n, 1)}`).join('#');
  const line2 = eps.map((n) => `第${n}集$${epUrl(n, 2)}`).join('#');

  return {
    ...listOf(site).find((x) => x.vod_id === site.idBase + d.id),
    vod_play_from: '演示线路一$$$演示线路二',
    vod_play_url: line1 + '$$$' + line2,
  };
}

/* ---------------- 配置（明文 / base64 / 2423 AES） ---------------- */

function buildConfig() {
  const sites = [
    { key: 'mockA', name: '演示站 A · JSON', type: 1, api: `${BASE}/api/a/provide/vod/`, searchable: 1, quickSearch: 1, filterable: 1 },
    { key: 'mockB', name: '演示站 B · 慢速/坏线路', type: 1, api: `${BASE}/api/b/provide/vod/`, searchable: 1, quickSearch: 1, filterable: 1 },
    { key: 'mockC', name: '演示站 C · XML', type: 0, api: `${BASE}/api/c/provide/vod/`, searchable: 1, quickSearch: 1, filterable: 1 },
    { key: 'mockD', name: '演示站 D · 故障站点', type: 1, api: `${BASE}/api/d/provide/vod/`, searchable: 1 },
    { key: 'mockE', name: '演示站 E · JAR 蜘蛛（不支持）', type: 3, api: 'csp_Demo', searchable: 1 },
    { key: 'mockG', name: '演示站 G · XML 备份', type: 0, api: `${BASE}/api/c/provide/vod/`, searchable: 1, quickSearch: 1 },
    { key: 'mockF', name: '演示站 F · 隐藏站点（hide=1）', type: 1, api: `${BASE}/api/a/provide/vod/`, searchable: 1, hide: 1 },
  ];
  return {
    wallpaper: '',
    sites,
    lives: [
      { name: '演示直播 · M3U', type: 0, url: `${BASE}/live.m3u8`, epg: '', ua: '' },
      { name: '演示直播 · TXT（GBK）', type: 0, url: `${BASE}/live.txt`, epg: '', ua: '' },
    ],
    parses: [{ name: '演示 JSON 解析', type: 1, url: `${BASE}/parse?url=` }],
    // 广告域名：命中后在代理层直接 204，并从 m3u8 中整段剔除
    ads: ['ad.mock.local', 'tracker.mock.local'],
    rules: [
      {
        name: '演示 · 去掉夹在 DISCONTINUITY 之间的广告段',
        hosts: ['127.0.0.1', 'localhost'],
        regex: [String.raw`#EXT-X-DISCONTINUITY\r?\n#EXTINF:[^\n]*\nhttp://ad\.mock\.local/[^\n]*\n#EXTINF:[^\n]*\nhttp://ad\.mock\.local/[^\n]*\n#EXT-X-DISCONTINUITY\r?\n`],
      },
    ],
    flags: [],
  };
}

function aesEncrypt(text) {
  const key = Buffer.alloc(16);
  Buffer.from('2423').copy(key);
  const c = crypto.createCipheriv('aes-128-ecb', key, null);
  return Buffer.concat([c.update(Buffer.from(text, 'utf8')), c.final()]).toString('base64');
}

/* ---------------- XML 输出 ---------------- */

function xmlEscape(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function xmlList(site, list, page, pagecount) {
  const items = list
    .map(
      (v) => `<video><last>2026-01-01</last><id>${v.vod_id}</id><tid>${v.type_id || 1}</tid><name><![CDATA[${v.vod_name}]]></name><type>${xmlEscape(v.type_name || '')}</type><pic>${v.vod_pic}</pic><lang>国语</lang><area>${v.vod_area || ''}</area><year>${v.vod_year || ''}</year><state>0</state><note><![CDATA[${v.vod_remarks || ''}]]></note><actor>${v.vod_actor || ''}</actor><director>${v.vod_director || ''}</director></video>`
    )
    .join('');
  const classes = CATEGORIES.map((c) => `<ty id="${c.type_id}">${c.type_name}</ty>`).join('');
  return `<?xml version="1.0" encoding="utf-8"?><rss version="5.1"><list page="${page}" pagecount="${pagecount}" pagesize="8" recordcount="${list.length}"><class>${classes}</class>${items}</list></rss>`;
}

function xmlDetail(site, v) {
  const eps = v.vod_play_url.split('$$$')[0].split('#');
  const dd = `<dd flag="演示线路一"><![CDATA[${eps.join('#')}]]></dd>`;
  return `<?xml version="1.0" encoding="utf-8"?><rss version="5.1"><list page="1" pagecount="1"><video><id>${v.vod_id}</id><name><![CDATA[${v.vod_name}]]></name><pic>${v.vod_pic}</pic><type>${v.type_name}</type><year>${v.vod_year}</year><note><![CDATA[${v.vod_remarks}]]></note><des><![CDATA[${v.vod_content}]]></des><dl>${dd}</dl></video></list></rss>`;
}

/* ---------------- HTTP ---------------- */

const SITES = {
  a: { key: 'mockA', idBase: 1000, badPlay: false, delay: 0, xml: false },
  b: { key: 'mockB', idBase: 2000, badPlay: true, delay: 320, xml: false },
  c: { key: 'mockC', idBase: 3000, badPlay: false, delay: 0, xml: true },
  d: { key: 'mockD', idBase: 4000, badPlay: false, delay: 0, xml: false, fail: true },
};

const PAGE_SIZE = 8;

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url, BASE);
  const p = u.pathname;

  // 配置
  if (p === '/config.json') return send(res, 200, JSON.stringify(buildConfig(), null, 2));
  if (p === '/config-b64.txt')
    return send(res, 200, Buffer.from(JSON.stringify(buildConfig()), 'utf8').toString('base64'), 'text/plain');
  if (p === '/config-enc.txt')
    return send(res, 200, '2423' + aesEncrypt(JSON.stringify(buildConfig())), 'text/plain');

  // 海报
  const pm = p.match(/^\/poster\/(\d+)\.svg$/);
  if (pm) {
    const d = DRAMAS.find((x) => x.id === Number(pm[1]));
    if (!d) return send(res, 404, 'not found', 'text/plain');
    return send(res, 200, poster(d, u.searchParams.get('site') || 'tvbox'), 'image/svg+xml');
  }

  // 直播（M3U 格式：带分组，综合台用多清晰度主清单）
  if (p === '/live.m3u8') {
    return send(
      res,
      200,
      `#EXTM3U\n#EXTINF:-1 group-title="演示频道",星港综合\n${BASE}/hls/master/index.m3u8\n#EXTINF:-1 group-title="演示频道",星港测试\n${BASE}/hls/q480/index.m3u8\n#EXTINF:-1 group-title="备用线路",潮汐音乐\n${BASE}/hls/q240/index.m3u8\n`,
      'application/vnd.apple.mpegurl'
    );
  }
  // 直播（TXT 的 #genre# 格式，文件为 GBK 编码，用来验证字符集回退）
  if (p === '/live.txt') {
    const file = path.join(__dirname, '..', 'demo', 'live-gbk.txt');
    return fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'not found', 'text/plain');
      send(res, 200, buf, 'text/plain');
    });
  }

  // HLS 静态（.m3u8 里的 {{BASE}} 替换成当前监听地址）
  if (p.startsWith('/hls/')) {
    const file = path.join(HLS_DIR, p.replace('/hls/', ''));
    if (!file.startsWith(HLS_DIR)) return send(res, 403, 'forbidden', 'text/plain');
    fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'not found', 'text/plain');
      const ext = path.extname(file);
      const type = ext === '.m3u8' ? 'application/vnd.apple.mpegurl' : 'video/mp2t';
      const out = ext === '.m3u8' ? Buffer.from(buf.toString('utf8').replace(/\{\{BASE\}\}/g, BASE), 'utf8') : buf;
      res.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      res.end(out);
    });
    return;
  }

  // 需要解析的播放地址（不是直链）
  if (p.startsWith('/play/')) return send(res, 200, 'need parse', 'text/plain; charset=utf-8');

  // 演示用 JSON 解析接口：校验并返回直链 + 播放请求头
  if (p === '/parse') {
    const target = u.searchParams.get('url') || '';
    if (!/^https?:\/\//i.test(target)) return send(res, 400, JSON.stringify({ code: 0, msg: 'bad url' }));
    // 模拟解析：/play/ 开头的地址换成真正的多清晰度主清单，其余原样返回
    const finalUrl = target.includes('/play/') ? `${BASE}/hls/master/index.m3u8` : target;
    return send(res, 200, JSON.stringify({ code: 200, url: finalUrl, header: { Referer: BASE + '/', 'User-Agent': 'DemoParse/1.0' } }));
  }

  // 外挂字幕
  if (p === '/subs/ep1.srt') {
    const file = path.join(__dirname, '..', 'demo', 'subs', 'ep1.srt');
    return fs.readFile(file, (err, buf) => {
      if (err) return send(res, 404, 'not found', 'text/plain');
      send(res, 200, buf.toString('utf8'), 'text/plain; charset=utf-8');
    });
  }

  if (p.startsWith('/bad/')) return send(res, 404, 'expired', 'text/plain');

  // 采集接口
  const am = p.match(/^\/api\/([abcd])\/provide\/vod\/?$/);
  if (am) {
    const site = SITES[am[1]];
    if (site.fail) return send(res, 500, JSON.stringify({ code: 0, msg: 'server error' }));
    const ac = u.searchParams.get('ac') || 'list';
    const wd = (u.searchParams.get('wd') || '').trim();
    const t = (u.searchParams.get('t') || '').trim();
    const ids = u.searchParams.get('ids') || '';
    const pg = Math.max(1, Number(u.searchParams.get('pg') || 1) || 1);

    const finish = () => {
      if (ac === 'list' || ac === 'videolist') {
        if (ids) {
          const v = detailOf(site, ids);
          if (!v) return send(res, 404, JSON.stringify({ code: 0, msg: 'not found' }));
          if (site.xml) return send(res, 200, xmlDetail(site, v), 'text/xml; charset=utf-8');
          return send(res, 200, JSON.stringify({ code: 1, msg: '数据列表', page: 1, pagecount: 1, total: 1, list: [v], class: CATEGORIES }));
        }
        const area = (u.searchParams.get('area') || '').trim();
        const year = (u.searchParams.get('year') || '').trim();
        const order = (u.searchParams.get('order') || '').trim();
        const klass = (u.searchParams.get('class') || '').trim();
        // XML 站故意不支持筛选，用来验证客户端的「不支持筛选」判断与降级提示
        let list = site.xml ? listOf(site) : listOf(site, { area, year, order, class: klass });
        if (wd) list = list.filter((v) => v.vod_name.includes(wd) || (v.vod_actor || '').includes(wd));
        if (t) list = list.filter((v) => v.type_id === t);

        const total = list.length;
        const pagecount = Math.max(1, Math.ceil(total / PAGE_SIZE));
        const page = Math.min(pg, pagecount);
        const slice = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

        if (site.xml) return send(res, 200, xmlList(site, slice, page, pagecount), 'text/xml; charset=utf-8');
        return send(
          res,
          200,
          JSON.stringify({
            code: 1,
            msg: '数据列表',
            page,
            pagecount,
            limit: String(PAGE_SIZE),
            total,
            list: slice,
            class: CATEGORIES,
            filters: FILTER_DECL,
          })
        );
      }
      return send(res, 400, JSON.stringify({ code: 0, msg: 'bad request' }));
    };

    if (site.delay) setTimeout(finish, site.delay);
    else finish();
    return;
  }

  if (p === '/') return send(res, 200, 'tvbox demo source', 'text/plain');
  return send(res, 404, 'not found', 'text/plain');
});

if (require.main === module) {
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[mock] demo source ready: ${BASE}/config.json`);
  });
}

module.exports = { server, DRAMAS };
