'use strict';

const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { URL, fileURLToPath } = require('url');

const store = require('./store');
const cfgmod = require('./config');
const cms = require('./cms');
const spider = require('./spider');
const logger = require('./logger');
const live = require('./live');
const { requestText, DEFAULT_UA, setNetContext, headersFor, lookupFor, unwrapProxyUrl } = require('./http');

const APP_VERSION = require('../package.json').version;
const WEB_DIR = path.join(__dirname, '..', 'web');
const BG_FILE = path.join(store.DATA_DIR, 'background.jpg');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function sendJson(res, code, data) {
  const body = JSON.stringify(data);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 8 * 1024 * 1024) {
        reject(new Error('请求体过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch (_) {
        reject(new Error('请求体不是合法 JSON'));
      }
    });
    req.on('error', reject);
  });
}

/* ---------------- 静态文件 ---------------- */

const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "media-src 'self' blob:; connect-src 'self'; worker-src 'self' blob:; font-src 'self' data:; " +
  "object-src 'none'; base-uri 'self'; frame-ancestors 'none'";

function serveStatic(req, res, u) {
  let rel;
  try {
    rel = decodeURIComponent(u.pathname);
  } catch (_) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad Request');
  }
  if (rel.includes('\0')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad Request');
  }
  if (rel === '/') rel = '/index.html';
  // API token 注入：CSP 禁止内联脚本，改走同源外链 /token.js（动态生成）
  if (rel === '/token.js') {
    // 任意网页都能用 <script src="http://127.0.0.1:端口/token.js"> 加载并读取 window.__TVBOX_TOKEN__，
    // 必须确认请求来自同源页面（浏览器会带 Sec-Fetch-Site；curl 等无头客户端放行供调试/测试）
    const site = String(req.headers['sec-fetch-site'] || '');
    if (site && site !== 'same-origin' && site !== 'none') {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Forbidden');
    }
    res.writeHead(200, {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': CSP,
    });
    return res.end(`window.__TVBOX_TOKEN__=${JSON.stringify(ensureApiToken())};`);
  }
  const file = path.resolve(WEB_DIR, '.' + rel);
  if (file !== WEB_DIR && !file.startsWith(WEB_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }
  fs.readFile(file, (err, buf) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    let body = buf;
    // index.html 注入 token 外链（CSP 禁内联，动态脚本由上方 /token.js 提供）
    if (path.basename(file) === 'index.html') {
      body = Buffer.from(buf.toString('utf8').replace('<script src="/app.js">', '<script src="/token.js"></script>\n<script src="/app.js">'));
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': CSP,
    });
    res.end(body);
  });
}

/* ---------------- 代理（视频流 / 图片） ---------------- */

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailers',
  'transfer-encoding',
  'upgrade',
  'host',
]);

/* ---------------- 广告过滤 ---------------- */

const adStats = { blocked: 0, filtered: 0, recent: [] };
const ALLOWED_HDR = new Set(['user-agent', 'referer', 'origin', 'cookie', 'accept', 'accept-language']);

function recordAd(kind, n, url) {
  if (kind === 'block') adStats.blocked += 1;
  else adStats.filtered += n || 0;
  adStats.recent.push({ ts: Date.now(), kind, n: n || (kind === 'block' ? 1 : 0), url: String(url || '').slice(0, 600) });
  if (adStats.recent.length > 40) adStats.recent.shift();
}

function adblockOn() {
  return store.getState().settings.adblock !== false;
}

/** 把配置里的 ads / parseAds 统一成 {host, path}；支持域名、IP、完整 URL */
function adEntries() {
  const cfg = store.getCurrentConfig();
  const list = Array.isArray(cfg?.ads) ? cfg.ads : [];
  const out = [];
  for (const raw of list) {
    const s = String(raw || '').trim();
    if (!s) continue;
    let host;
    let path = '';
    try {
      const hasScheme = /^https?:\/\//i.test(s);
      if (hasScheme || /^[\w.-]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(s)) {
        const u = new URL(hasScheme ? s : 'http://' + s);
        host = u.hostname.toLowerCase();
        path = u.pathname && u.pathname !== '/' ? (u.pathname + u.search).toLowerCase() : '';
      } else {
        host = s.toLowerCase();
      }
    } catch (_) {
      host = s.toLowerCase();
    }
    if (host) out.push({ host, path });
  }
  return out;
}

function hostIsAd(hostname, fullUrlLower, entries) {
  const h = String(hostname || '').toLowerCase();
  for (const e of entries) {
    if (/^\d+\.\d+\.\d+\.\d+$/.test(e.host)) {
      if (h === e.host) return true;
      continue;
    }
    if (h === e.host || h.endsWith('.' + e.host)) {
      if (!e.path || fullUrlLower.includes(e.path)) return true;
    }
  }
  return false;
}

const SETTING_SWITCHES = ['autoSwitch', 'autoNext', 'adblock', 'cleanContent', 'incognito', 'autoRefreshConfig', 'hardwareAcceleration', 'rememberWindow'];
const CLOSE_ACTIONS = new Set(['tray', 'quit', 'ask']);

/** 代理入口拦截：命中 ads 列表的请求直接返回 204，不去访问目标站 */
function isAdUrl(target) {
  if (!adblockOn()) return false;
  let u;
  try {
    u = new URL(target);
  } catch (_) {
    return false;
  }
  return hostIsAd(u.hostname, target.toLowerCase(), adEntries());
}

/**
 * m3u8 净化：
 * 1) 按订阅的 rules（hosts + regex）删除广告块——与 TVBox 的处理方式一致；
 * 2) 按 ads 域名整段删除广告分片（连同它的 EXTINF/标签），避免留下无 URI 的 #EXTINF。
 */
function filterPlaylist(text, targetUrl) {
  if (!adblockOn()) return { text, removed: 0 };
  const cfg = store.getCurrentConfig();
  const rules = Array.isArray(cfg?.rules) ? cfg.rules : [];
  let host = '';
  try {
    host = new URL(targetUrl).hostname.toLowerCase();
  } catch (_) {}
  const urlLower = String(targetUrl || '').toLowerCase();
  let out = String(text || '');
  let removed = 0;

  for (const rule of rules) {
    const hit = (rule.hosts || []).some((h) => h && (host.includes(h) || urlLower.includes(h)));
    if (!hit) continue;
    for (const pat of rule.regex || []) {
      if (!pat || pat.length > 800) continue;
      try {
        const before = out;
        const next = out.replace(new RegExp(pat, 'g'), '');
        if (next === before) continue;
        // 防止错误规则把整个清单删空
        if (!/#EXTINF/.test(next) || next.length < before.length * 0.05) continue;
        out = next;
        removed += 1;
      } catch (_) {
        /* 非法正则跳过 */
      }
    }
  }

  // 主清单（多清晰度）不按分片处理
  if (!/#EXT-X-STREAM-INF/i.test(out)) {
    const entries = adEntries();
    if (entries.length) {
      const lines = out.split(/\r?\n/);
      const kept = [];
      let buf = [];
      let segKept = 0;
      let segRemoved = 0;
      for (const line of lines) {
        const t = line.trim();
        if (!t) continue;
        if (t.startsWith('#')) {
          buf.push(line);
          continue;
        }
        let absLower = t.toLowerCase();
        try {
          absLower = new URL(t, targetUrl).toString().toLowerCase();
        } catch (_) {}
        let ad = false;
        try {
          ad = hostIsAd(new URL(absLower).hostname, absLower, entries);
        } catch (_) {}
        if (ad) {
          segRemoved++;
          buf = [];
          continue;
        }
        kept.push(...buf, line);
        buf = [];
        segKept++;
      }
      if (segRemoved > 0 && segKept > 0) {
        kept.push(...buf);
        // 全部都是广告分片时上面的 segKept 为 0，不会进来；这里再兜底一次
        if (kept.some((l) => l.trim() && !l.trim().startsWith('#'))) {
          out = kept.join('\n') + '\n';
          if (!/^#EXTM3U/.test(out)) out = '#EXTM3U\n' + out;
          if (!/#EXT-X-ENDLIST/.test(out) && /#EXT-X-ENDLIST/.test(text)) {
            out = out.replace(/\s*$/, '\n#EXT-X-ENDLIST\n');
          }
          removed += segRemoved;
        }
      }
    }
  }

  return { text: out, removed };
}

function decodeHdrToken(tok) {
  if (!tok) return {};
  try {
    const obj = JSON.parse(Buffer.from(String(tok), 'base64').toString('utf8'));
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (!ALLOWED_HDR.has(k.toLowerCase())) continue;
      out[k] = String(v).replace(/[\r\n]+/g, ' ').slice(0, 2048);
    }
    return out;
  } catch (_) {
    return {};
  }
}

function mergeHeaderSources(...sources) {
  const map = new Map();
  for (const src of sources) {
    for (const [k, v] of Object.entries(src || {})) {
      if (v == null) continue;
      map.set(k.toLowerCase(), [k, String(v)]);
    }
  }
  return Object.fromEntries(map.values());
}

/** 把 m3u8 里的相对地址改写成「经本地代理的绝对地址」，保证分片也能跨域加载 */
function rewritePlaylist(text, baseUrl, hdrParam = '') {
  let base;
  try {
    base = new URL(baseUrl);
  } catch (_) {
    return text;
  }
  const viaProxy = (abs) =>
    '/api/proxy?url=' + encodeURIComponent(abs) + (hdrParam ? '&h=' + encodeURIComponent(hdrParam) : '') + '&token=' + ensureApiToken();
  return text
    .split(/\r?\n/)
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      if (t.startsWith('#')) {
        return line.replace(/URI="([^"]+)"/gi, (m, uri) => {
          try {
            return `URI="${viaProxy(new URL(uri, base).toString())}"`;
          } catch (_) {
            return m;
          }
        });
      }
      try {
        return viaProxy(new URL(t, base).toString());
      } catch (_) {
        return line;
      }
    })
    .join('\n');
}

function proxyStream(req, res, targetUrl, hdrParam) {
  let u;
  try {
    u = new URL(targetUrl);
  } catch (_) {
    res.writeHead(400);
    return res.end('bad url');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    res.writeHead(400);
    return res.end('unsupported protocol');
  }

  // 广告域名：直接返回 204，不让请求落到广告服务器
  if (isAdUrl(targetUrl)) {
    recordAd('block', 1, targetUrl);
    res.writeHead(204, { 'x-tvbox-adblock': '1', 'cache-control': 'no-store' });
    return res.end();
  }

  const custom = mergeHeaderSources(headersFor(targetUrl), decodeHdrToken(hdrParam));
  const hasReferer = Object.keys(custom).some((k) => k.toLowerCase() === 'referer');
  const headers = {
    'User-Agent': DEFAULT_UA,
    Accept: '*/*',
    ...custom,
  };
  if (!hasReferer) headers.Referer = u.origin + '/';
  if (req.headers.range) headers.Range = req.headers.range;
  if (req.headers['if-none-match']) headers['If-None-Match'] = req.headers['if-none-match'];

  // 封面图片走独立短超时：图片 CDN 慢/被墙时不应拖住页面 20 秒
  const isImage = /\.(jpe?g|png|gif|webp|bmp)(\?|$)/i.test(u.pathname) || /image\//i.test(req.headers.accept || '');
  const lib = u.protocol === 'https:' ? https : http;
  const options = {
    method: req.method === 'HEAD' ? 'HEAD' : 'GET',
    headers,
    timeout: isImage ? 5000 : 20000,
    rejectUnauthorized: false,
  };
  const lookup = lookupFor(u.hostname);
  if (lookup) options.lookup = lookup;
  const preq = lib.request(u, options, (pres) => {
      // 上游响应流中途断开（源站断连 / 分片服务器重置）：必须自己收尾，否则响应悬空甚至未捕获异常
      pres.on('error', (e) => {
        // 懒加载封面被浏览器取消属正常现象，不刷警告污染日志
        if (!(isImage && /aborted|ECONNRESET/i.test(e.message))) {
          logger.warn('代理', `上游响应中断 ${e.message}: ${targetUrl.slice(0, 120)}`);
        }
        try {
          if (!res.headersSent) {
            res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
            res.end('proxy error');
          } else if (!res.writableEnded) {
            res.end();
          }
        } catch (_) {}
      });
      const ct = String(pres.headers['content-type'] || '').toLowerCase();
      const isPlaylist = pres.statusCode === 200 && (/mpegurl/.test(ct) || /\.m3u8$/i.test(u.pathname));

      if (isPlaylist) {
        const chunks = [];
        pres.on('data', (c) => chunks.push(c));
        pres.on('end', () => {
          if (res.headersSent || res.writableEnded) return;
          const raw = Buffer.concat(chunks).toString('utf8');
          const { text: cleaned, removed } = filterPlaylist(raw, u.toString());
          if (removed) recordAd('filter', removed, u.toString());
          const out = rewritePlaylist(cleaned, u.toString(), hdrParam);
          const buf = Buffer.from(out, 'utf8');
          res.writeHead(200, {
            'content-type': 'application/vnd.apple.mpegurl; charset=utf-8',
            'content-length': String(buf.length),
            'cache-control': 'no-store',
            'x-tvbox-ads': String(removed || 0),
          });
          res.end(buf);
        });
        return;
      }

      const outHeaders = {};
      for (const [k, v] of Object.entries(pres.headers)) {
        if (HOP_BY_HOP.has(k.toLowerCase())) continue;
        outHeaders[k] = v;
      }
      // 代理结果只给本机同源页面使用，不再下发通配 CORS 头
      res.writeHead(pres.statusCode || 200, outHeaders);
      if (req.method === 'HEAD') return res.end();
      pres.pipe(res);
    }
  );
  preq.on('timeout', () => preq.destroy(new Error('timeout')));
  preq.on('error', (e) => {
    logger.warn('代理', `上游请求失败 ${e.message}: ${targetUrl.slice(0, 120)}`);
    if (!res.headersSent) {
      res.writeHead(502);
      res.end('proxy error: ' + e.message);
    } else if (!res.writableEnded) {
      res.end();
    }
  });
  // 客户端提前断开（切集 / 拖进度 / 关页面）时同步取消上游请求，避免继续白拉分片
  res.on('close', () => { if (!res.writableEnded) preq.destroy(); });
  req.on('close', () => { if (!res.writableEnded) preq.destroy(); });
  preq.end();
}

/* ---------------- 测速 ---------------- */

function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = new Array(Math.min(limit, items.length)).fill(0).map(async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  return Promise.all(workers).then(() => results);
}

async function runHealth(keys) {
  const state = store.getState();
  const cfg = store.getCurrentConfig();
  if (!cfg) throw new Error('当前没有配置');
  const want = Array.isArray(keys) ? keys : null;
  const targets = cfg.sites.filter((s) => s.supported && (!want || want.includes(s.key)));
  const timeout = state.settings.healthTimeout || 5000;
  state.health = state.health || {};

  await mapLimit(targets, 6, async (site) => {
    const t0 = Date.now();
    let ok = false;
    let error = '';
    try {
      const text = await requestText(
        cms.buildUrl(site, { ac: 'videolist', pg: 1 }),
        { timeout }
      );
      if (text.status >= 400) throw new Error('HTTP ' + text.status);
      const doc = text.text.trim().startsWith('<') ? 'xml' : 'json';
      if (doc === 'json') JSON.parse(text.text.replace(/^\uFEFF/, ''));
      ok = true;
    } catch (e) {
      error = e.message || '失败';
    }
    state.health[site.key] = {
      ok,
      latency: Date.now() - t0,
      checkedAt: Date.now(),
      error,
    };
  });

  store.saveState(state);
  const okCount = targets.filter((s) => state.health[s.key] && state.health[s.key].ok).length;
  logger.info('测速', `测速完成：${okCount}/${targets.length} 个信源可用${targets.length ? '（' + targets.slice(0, 5).map((s) => s.name).join('、') + (targets.length > 5 ? ' 等' : '') + '）' : ''}`);
  return { health: state.health, checked: targets.length };
}

/* ---------------- 播放地址解析 ---------------- */

function looksLikeDirectMedia(url) {
  const s = String(url || '');
  if (/\.(m3u8|mp4|flv|mkv|ts|webm|mov|mp3|m4a|aac)(\?|#|$)/i.test(s)) return true;
  try {
    const d = decodeURIComponent(s);
    if (d !== s && /\.(m3u8|mp4|flv|mkv|ts|webm|mov|mp3|m4a|aac)(\?|#|$)/i.test(d)) return true;
  } catch (_) {}
  return /\/m3u8\//i.test(s);
}

/** 从直链后缀推断格式，交给前端决定用 hls.js / mpegts / 原生 video */
function mediaFormatFromUrl(url) {
  const s = String(url || '');
  const d = (() => {
    try { return decodeURIComponent(s); } catch (_) { return s; }
  })();
  const has = (re) => re.test(s) || re.test(d);
  if (has(/\.m3u8(\?|#|$)/i) || /\/m3u8\//i.test(s)) return 'hls';
  if (has(/\.flv(\?|#|$)/i)) return 'flv';
  return '';
}

/** 从解析接口的响应里提取播放地址与请求头：兼容 JSON / JSONP / 纯文本 URL */
function extractParseResult(text) {
  const raw = String(text || '').replace(/^\uFEFF/, '').trim();
  const plain = raw.match(/^https?:\/\/[^\s<>"']+/i);
  if (plain && !raw.startsWith('{') && !raw.startsWith('[')) {
    return { url: plain[0], headers: {} };
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (_) {
    const jsonp = raw.match(/^[^(]*\(\s*([\s\S]*?)\s*\)\s*;?\s*$/);
    if (jsonp) {
      try {
        data = JSON.parse(jsonp[1]);
      } catch (__) {
        throw new Error('解析接口返回的不是 JSON');
      }
    } else {
      throw new Error('解析接口返回的不是 JSON');
    }
  }
  const candidates = [data, data?.data, data?.result, data?.data?.[0], data?.list?.[0]];
  let playUrl = '';
  let rawHdr = {};
  for (const c of candidates) {
    if (!c || typeof c !== 'object') continue;
    const u = c.url || c.playurl || c.playUrl || c.video_url || c.m3u8 || (typeof c.data === 'string' ? c.data : '');
    if (typeof u === 'string' && /^https?:\/\//i.test(u)) {
      playUrl = u;
      rawHdr = c.header || c.headers || {};
      break;
    }
  }
  if (!playUrl) {
    throw new Error(data?.msg || data?.message || '解析接口没有返回播放地址');
  }
  const headers = {};
  if (rawHdr && typeof rawHdr === 'object') {
    for (const [k, v] of Object.entries(rawHdr)) {
      if (ALLOWED_HDR.has(k.toLowerCase()) && v != null) headers[k] = String(v).slice(0, 2048);
    }
  }
  return { url: playUrl, headers };
}

/** 调用 type 1 的 JSON 解析接口：endpoint + url，返回 {url, headers} */
async function parseJsonApi(endpoint, target, timeout = 9000) {
  const tries = [endpoint + encodeURIComponent(target), endpoint + target];
  let lastErr = null;
  for (const u of tries) {
    try {
      const res = await requestText(u, { timeout, headers: { Accept: 'application/json, text/plain, */*' } });
      if (res.status >= 400) throw new Error('解析接口返回 HTTP ' + res.status);
      return extractParseResult(res.text);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('解析失败');
}

/** 轻量探测：无扩展名的真实直链（m3u8 / flv / mp4 / ts）先读首包判断类型，避免误判为必须解析。
 *  返回 'hls' | 'flv' | 'mp4' | 'ts' | null，调用方据此把线索带给播放器（无后缀 HLS 流必须交给 hls.js）。 */
function probeDirectMedia(target, timeout = 4000) {
  return new Promise((resolve) => {
    let u;
    try {
      u = new URL(target);
    } catch (_) {
      return resolve(null);
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return resolve(null);
    const lib = u.protocol === 'https:' ? https : http;
    const options = {
      method: 'GET',
      headers: { 'User-Agent': DEFAULT_UA, Range: 'bytes=0-2047', ...headersFor(target) },
      timeout,
      rejectUnauthorized: false,
    };
    const lookup = lookupFor(u.hostname);
    if (lookup) options.lookup = lookup;
    let finished = false;
    const done = (v) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { preq.destroy(); } catch (_) {}
      resolve(v || null);
    };
    const classify = (head, ct, status) => {
      if (status >= 400) return null;
      const text = head.toString('utf8', 0, Math.min(256, head.length));
      if (/mpegurl/.test(ct) || /^#EXTM3U/i.test(text)) return 'hls';
      if (/flv/.test(ct) || head.slice(0, 3).toString('ascii') === 'FLV') return 'flv';
      if (/video\/|\/mp4|octet-stream/.test(ct) && head.slice(4, 8).toString('ascii') === 'ftyp') return 'mp4';
      if (/mpeg2-ts|video\/mp2t/.test(ct) || (head[0] === 0x47 && head.length >= 189 && head[188] === 0x47)) return 'ts';
      return null;
    };
    const preq = lib.request(u, options, (pres) => {
      const ct = String(pres.headers['content-type'] || '').toLowerCase();
      const chunks = [];
      let size = 0;
      pres.on('data', (c) => {
        chunks.push(c);
        size += c.length;
        if (size >= 2048 || pres.statusCode >= 400) {
          done(classify(Buffer.concat(chunks), ct, pres.statusCode));
        }
      });
      pres.on('end', () => {
        const head = Buffer.concat(chunks);
        const fmt = classify(head, ct, pres.statusCode);
        if (fmt === 'hls' || fmt === 'flv') return done(fmt);
        const text = head.toString('utf8', 0, Math.min(256, head.length));
        if (pres.statusCode < 400 && (/mpegurl|video\/|octet-stream|flv/.test(ct) || /^#EXTM3U/i.test(text) || head.slice(0, 3).toString('ascii') === 'FLV')) {
          return done(fmt || 'mp4');
        }
        done(null);
      });
      pres.on('error', () => done(null));
      pres.on('aborted', () => done(null));
    });
    const timer = setTimeout(() => done(null), timeout + 500);
    preq.on('timeout', () => done(null));
    preq.on('error', () => done(null));
    preq.end();
  });
}

/**
 * 把 CMS 返回的播放地址解析成可直接代理播放的地址。
 * 支持：直链、站点 playUrl（json: 前缀 / parse:解析器名）、订阅的 type 1 JSON 解析器。
 * 不实现 WebView 解析（type 0）——那类地址主要用于绕开正版平台的付费限制。
 */
const resolveCache = new Map();
const RESOLVE_TTL = 60 * 1000;
const RESOLVE_MAX = 120;
function resolveCacheSet(key, data) {
  if (resolveCache.size >= RESOLVE_MAX) resolveCache.delete(resolveCache.keys().next().value);
  resolveCache.set(key, { ts: Date.now(), data });
}

async function resolvePlay(siteKey, rawUrl, flag) {
  const site = siteKey ? store.getSite(siteKey) : null;
  const url = String(rawUrl || '').trim();
  const isRemote = !!(site && site.kind === 'cms-json-remote');
  if (!url) throw new Error('播放地址无效');
  if (!isRemote && !/^https?:\/\//i.test(url)) throw new Error('播放地址无效');
  const cfg = store.getCurrentConfig();

  // type 4（SiteApi）：先调站点 play 接口（GET api?play=<id>&flag=<线路>），
  // 返回真实播放地址与请求头；集地址可能是不透明 id，无法直接用 URL 判断
  if (isRemote) {
    const rk0 = `t4|${siteKey}|${flag || ''}|${url}`;
    const hit0 = resolveCache.get(rk0);
    if (hit0 && Date.now() - hit0.ts < RESOLVE_TTL) return hit0.data;
    const r = await cms.playContent(site, flag, url);
    let fmt = mediaFormatFromUrl(r.url);
    if (!fmt && (r.parse === 0 || !/\.(php|html?|jsp|aspx?)(\?|$)/i.test(r.url))) {
      fmt = await probeDirectMedia(r.url, 1500);
      if (fmt) {
        const out0 = { url: r.url, headers: r.headers || {}, parser: '站点直连', format: fmt };
        resolveCacheSet(rk0, out0);
        return out0;
      }
    }
    if (r.parse === 0 || fmt) {
      const out0 = { url: r.url, headers: r.headers || {}, parser: '站点直连', format: fmt || 'hls' };
      resolveCacheSet(rk0, out0);
      return out0;
    }
    // parse=1：交给订阅里的 JSON 解析器再解析一次
    const t4List = (cfg?.parses || []).filter((p) => p.type === 1 && /^https?:\/\//i.test(p.url));
    let t4Err = null;
    for (const p of t4List.slice(0, 4)) {
      try {
        const rr = await parseJsonApi(p.url, r.url);
        const out1 = { ...rr, headers: r.headers || {}, parser: p.name || '解析', format: mediaFormatFromUrl(rr.url) };
        resolveCacheSet(rk0, out1);
        return out1;
      } catch (e) {
        t4Err = e;
      }
    }
    throw new Error(t4Err ? `解析失败：${t4Err.message}` : '该线路需要网页解析，但订阅里没有可用的 JSON 解析器');
  }

  if (looksLikeDirectMedia(url)) return { url, headers: {}, parser: '', format: mediaFormatFromUrl(url) };
  const rk = `${siteKey || ''}|${flag || ''}|${String(site?.playUrl || '')}|${url}`;
  const hit = resolveCache.get(rk);
  if (hit && Date.now() - hit.ts < RESOLVE_TTL) return hit.data;
  let lastErr = null;
  const runParse = async (p) => {
    try {
      const r = await parseJsonApi(p.url, url);
      const out = { ...r, parser: p.name || '解析', format: mediaFormatFromUrl(r.url) };
      resolveCacheSet(rk, out);
      return out;
    } catch (e) {
      throw new Error(`${p.name || '解析'}：${e.message}`);
    }
  };

  const playUrl = String(site?.playUrl || '').trim();
  if (playUrl) {
    if (/^json:/i.test(playUrl)) return runParse({ name: '站点解析', url: playUrl.replace(/^json:/i, '') });
    const m = playUrl.match(/^parse:(.+)$/i);
    if (m) {
      const names = m[1].split(/[,，+]/).map((x) => x.trim()).filter(Boolean);
      for (const name of names) {
        const p = (cfg?.parses || []).find((x) => x.name === name && x.type === 1);
        if (p) {
          try {
            return await runParse(p);
          } catch (e) {
            lastErr = e;
          }
        }
      }
      if (lastErr) throw lastErr;
      throw new Error(`站点指定的解析器「${m[1]}」不可用`);
    }
    throw new Error('这个站点需要网页解析（WebView），桌面端暂不支持');
  }

  // 无扩展名直链（常见于 m3u8 / flv 分发）先快速探测首包，避免白试多个解析接口
  const maybeDirect = !/\.(php|json|html|htm|asp|aspx|jsp)(\?|$)/i.test(url) && !/[?&](url|u|v|id)=/i.test(url);
  if (maybeDirect) {
    const fmt = await probeDirectMedia(url, 1500);
    if (fmt) {
      const out = { url, headers: {}, parser: '', format: fmt };
      resolveCacheSet(rk, out);
      return out;
    }
  }

  const list = (cfg?.parses || []).filter((p) => p.type === 1 && /^https?:\/\//i.test(p.url));
  const f = String(flag || '').toLowerCase();
  const scored = list
    .map((p, i) => {
      const extFlag = Array.isArray(p.ext?.flag) ? p.ext.flag.map((x) => String(x).toLowerCase()) : [];
      const hit = f && extFlag.some((x) => x && (f.includes(x) || x.includes(f)));
      return { p, score: (hit ? 1000 : 0) - i };
    })
    .sort((a, b) => b.score - a.score);

  for (const { p } of scored.slice(0, 4)) {
    try {
      return await runParse(p);
    } catch (e) {
      lastErr = e;
    }
  }
  // 解析接口都不可用时，再按首包探测一次是否是「无扩展名直链」
  const fmt = await probeDirectMedia(url);
  if (fmt) return { url, headers: {}, parser: '', format: fmt };
  throw new Error(lastErr ? `解析失败：${lastErr.message}` : '该地址不是直链，且订阅里没有可用的 JSON 解析器');
}

/* ---------------- 配置管理 ---------------- */

function applyNetContext() {
  const cfg = store.getCurrentConfig();
  setNetContext(cfg ? { headers: cfg.headers, hosts: cfg.hosts } : {});
  cms.clearCaches();
  live.clearCaches();
  resolveCache.clear();
  spider.clearInstances();
}

/** 订阅地址 `地址;pk;密钥` → 真实地址 + 外部密钥（AES-128-ECB） */
function splitConfigUrlAndKey(url) {
  const s = String(url || '').trim();
  const m = s.match(/;pk;([^;]+)\s*$/i);
  if (!m) return { url: s, key: '' };
  return { url: s.slice(0, m.index).trim(), key: m[1].trim() };
}

/**
 * 把本地订阅地址解析成文件系统路径（桌面端能力）：
 *   - `file:///…/a.json`
 *   - `clan://localhost/tv/a.json`（相对路径按用户主目录找，与 TVBox 桌面引擎一致）
 *   - 直接填本机路径 `C:\tv\a.json` / `/home/me/a.json`（相对路径按用户主目录找）
 * 不是本地地址或文件不存在时返回空串，由调用方继续走远程拉取。
 */
function resolveLocalConfigFile(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  let p = s;
  const clan = p.match(/^clan:\/\/localhost\/(.*)$/i);
  if (clan) {
    p = '/' + clan[1];
    // clan://localhost/tv/a.json → 主目录下；clan://localhost/C:/tv/a.json → 绝对路径
    if (!/^\/[A-Za-z]:[\\/]/.test(p) && !p.startsWith('/')) p = path.join(os.homedir(), p.slice(1));
    else if (/^\/[A-Za-z]:[\\/]/.test(p)) p = p.slice(1);
  } else if (/^clan:\/\//i.test(p)) {
    return '';
  } else if (/^file:\/\//i.test(p)) {
    try { p = fileURLToPath(p); } catch (_) { return ''; }
  } else {
    const isAbs = /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('/') || p.startsWith('\\\\');
    if (!isAbs) {
      // 相对路径按用户主目录找；但形如 example.com/a.json 的远程地址不能误当本地路径
      if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(p) && !p.includes('\\')) return '';
      p = path.join(os.homedir(), p);
    }
  }
  try {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  } catch (_) {}
  return '';
}

/** 拉取一个配置地址并归一化；支持外部密钥与嵌套多仓 */
async function fetchNormalizedConfig(entryUrl, entryName, depth) {
  const parts = splitConfigUrlAndKey(entryUrl);
  if (!/^https?:\/\//i.test(parts.url)) {
    throw new Error('不支持的配置地址：' + parts.url.slice(0, 60));
  }
  const r = await requestText(parts.url, { timeout: 15000 });
  if (r.status >= 400) throw new Error('HTTP ' + r.status);
  const j = cfgmod.parseConfigText(r.body || r.text, { key: parts.key });
  return cfgmod.normalizeConfig(j, { name: entryName, url: parts.url });
}

/** 多仓递归展开：子仓本身是多仓时继续下沉，最多 3 层（与 TVBox 行为一致） */
async function resolveDepot(ordered, total, depth) {
  let lastErr = null;
  for (const entry of ordered.slice(0, 12)) {
    if (!entry || !entry.url) continue;
    try {
      const n = await fetchNormalizedConfig(entry.url, entry.name, depth || 0);
      if (n.kind === 'depot') {
        if ((depth || 0) < 3) {
          const sub = await resolveDepot(n.depots || [], (n.depots || []).length, (depth || 0) + 1);
          if (sub) {
            return {
              normalized: sub.normalized,
              depot: { name: `${entry.name || '子仓'} / ${sub.depot.name}`, total, nested: true },
            };
          }
        }
        continue;
      }
      if (!n.sites.length) continue;
      return {
        normalized: n,
        depot: { name: entry.name || '多仓', total, nested: (depth || 0) > 0 },
      };
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error('多仓里的配置都没有拉取成功' + (lastErr ? '：' + lastErr.message : ''));
}

async function loadConfig(payload) {
  const state = store.getState();
  const { url, text, name } = payload || {};

  let raw;
  let finalUrl = '';
  let urlKey = '';
  let parts = null;
  if (url) {
    finalUrl = String(url).trim();
    const localFile = resolveLocalConfigFile(finalUrl);
    if (localFile) {
      // 本地订阅文件（file:// / clan://localhost / 本机路径）：不走网络，直接读盘
      parts = { url: finalUrl, key: '' };
      try { raw = fs.readFileSync(localFile); } catch (e) { throw new Error('读取本地订阅文件失败：' + e.message); }
    } else {
      parts = splitConfigUrlAndKey(finalUrl);
      urlKey = parts.key;
      let res = null;
      let firstErr = null;
      try {
        res = await requestText(parts.url, { timeout: 15000 });
        if (res.status >= 400) firstErr = new Error(`拉取配置失败：HTTP ${res.status}`);
      } catch (e) {
        firstErr = e;
      }
      if ((!res || res.status >= 400) && unwrapProxyUrl(parts.url)) {
        // 加速代理不可用时回退到被包裹的原始地址，直连再试一次
        try {
          const r2 = await requestText(unwrapProxyUrl(parts.url), { timeout: 15000 });
          if (r2.status < 400) {
            res = r2;
            firstErr = null;
            logger.info('配置', `加速代理不可用，已回退直连：${parts.url.slice(0, 80)}`);
          }
        } catch (_) {}
      }
      if (!res || res.status >= 400) throw firstErr || new Error('拉取配置失败');
      raw = res.body || res.text; // 传原始 Buffer：图片伪装格式需要按二进制解码
    }
  } else if (text) {
    raw = String(text);
  } else {
    throw new Error('缺少配置地址或配置内容');
  }

  // HTML 网页（域名停放 / 反爬跳转页）不是订阅配置，给出可理解归因
  const headText = (Buffer.isBuffer(raw) ? raw.subarray(0, 4096).toString('utf8') : String(raw || '').slice(0, 4096)).trim();
  if (/^<!doctype\s+html|^<html[\s>]/i.test(headText) && !finalUrl.toLowerCase().endsWith('.json')) {
    throw new Error('该地址返回的是网页而非订阅配置（可能已失效或需要浏览器跳转）');
  }

  // 远程 m3u / m3u8 / txt 直播列表：保留订阅地址作为一条直播源，
  // 由直播页 fetchLive 解析分组频道（支持刷新与分组折叠），不展开成几百条单频道源
  let normalized;
  if (finalUrl && cfgmod.isLiveListText(raw)) {
    if (!/^https?:\/\//i.test(parts.url)) {
      // 本地 m3u/txt 直播文件：读盘后直接解析为内联频道（Native 格式）
      normalized = cfgmod.normalizeConfig(
        cfgmod.parseConfigText(raw, { key: urlKey, name: name || '直播订阅' }),
        { name: name || '直播订阅', url: '' }
      );
    } else {
      normalized = cfgmod.normalizeConfig({
        name: name || '直播订阅',
        sites: [],
        lives: [{ name: name || '直播订阅', url: parts.url }],
      }, { name: name || '直播订阅', url: finalUrl });
    }
  } else {
    const json = cfgmod.parseConfigText(raw, { key: urlKey, name: name || '配置' });
    normalized = cfgmod.normalizeConfig(json, { name: name || '配置', url: finalUrl });
  }

  // 多仓（depot）：顶层只有 urls/storeHouse，按顺序尝试拉取，第一个能用的作为当前配置
  let depot = null;
  if (normalized.kind === 'depot') {
    const entries = normalized.depots || [];
    if (!entries.length) throw new Error('多仓配置里没有可用的配置地址');
    const want = Number(payload && payload.depotIndex);
    const ordered =
      Number.isFinite(want) && entries[want]
        ? [entries[want], ...entries.filter((_, i) => i !== want)]
        : entries;
    const picked = await resolveDepot(ordered, entries.length, 0);
    depot = picked.depot;
    normalized = picked.normalized;
  }

  // 同名同地址去重
  const existIdx = state.configs.findIndex(
    (c) => (finalUrl && c.url === finalUrl) || (!finalUrl && c.name === normalized.name)
  );
  const id = existIdx >= 0 ? state.configs[existIdx].id : 'cfg_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const record = {
    id,
    name: name || normalized.name || depot?.name || '未命名配置',
    url: finalUrl,
    addedAt: existIdx >= 0 ? state.configs[existIdx].addedAt : Date.now(),
    updatedAt: Date.now(),
    sites: normalized.sites || [],
    lives: normalized.lives || [],
    parses: normalized.parses || [],
    ads: normalized.ads || [],
    rules: normalized.rules || [],
    headers: normalized.headers || [],
    hosts: normalized.hosts || {},
    spider: normalized.spider || '',
    configUrl: normalized.configUrl || finalUrl || '',
    network: normalized.network || { ads: 0, rules: 0, headers: 0, hosts: 0, parses: 0 },
    depot: depot || null,
    counts: normalized.counts,
  };
  if (existIdx >= 0) state.configs[existIdx] = record;
  else state.configs.push(record);

  state.currentId = id;
  store.saveState(state);
  applyNetContext();
  return record;
}

/* ---------------- 路由 ---------------- */

/** 从 /api/library/xxx/<encoded site:vodId> 里取出 site 与 vodId */
function splitLibraryKey(rawPath, prefix) {
  let raw = rawPath.slice(prefix.length);
  try { raw = decodeURIComponent(raw); } catch (_) {}
  const [site, ...rest] = raw.split(':');
  return { site, vodId: rest.join(':') };
}

async function handleApi(req, res, u) {
  const { pathname } = u;
  const method = req.method.toUpperCase();
  const q = u.searchParams;

  /* --- 状态 --- */
  if (pathname === '/api/state' && method === 'GET') {
    const st = store.getState();
    const cfg = store.getCurrentConfig();
    // 背景图文件被手动删掉时，不把一个打不开的地址返回给界面
    if (st.settings.background && !fs.existsSync(BG_FILE)) st.settings = { ...st.settings, background: '' };
    return sendJson(res, 200, {
      version: APP_VERSION,
      configs: st.configs.map((c) => ({
        id: c.id,
        name: c.name,
        url: c.url,
        addedAt: c.addedAt,
        updatedAt: c.updatedAt,
        counts: c.counts,
        network: c.network || null,
        depot: c.depot ? { name: c.depot.name, total: c.depot.total } : null,
      })),
      current: cfg || null,
      settings: st.settings,
      health: st.health || {},
      library: { history: st.history || [], favorites: st.favorites || [] },
    });
  }

  /* --- 配置 --- */
  if (pathname === '/api/configs' && method === 'POST') {
    const body = await readBody(req);
    try {
      const rec = await loadConfig(body);
      logger.info('配置', `导入成功「${rec.name}」: ${rec.sites ? rec.sites.length : '?'} 站点 / ${rec.lives ? rec.lives.length : 0} 直播`);
      return sendJson(res, 200, { ok: true, config: rec });
    } catch (e) {
      logger.error('配置', `导入失败「${body.name || ''}」: ${e.message}`);
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  if (pathname === '/api/configs/current' && method === 'POST') {
    const body = await readBody(req);
    const st = store.getState();
    if (!st.configs.find((c) => c.id === body.id)) return sendJson(res, 404, { error: '配置不存在' });
    st.currentId = body.id;
    store.saveState(st);
    applyNetContext();
    logger.info('配置', `切换当前订阅 → ${st.configs.find((c) => c.id === body.id)?.name || body.id}`);
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/configs/refresh' && method === 'POST') {
    const body = await readBody(req);
    const st = store.getState();
    const cfg = st.configs.find((c) => c.id === body.id);
    if (!cfg) return sendJson(res, 404, { error: '配置不存在' });
    if (!cfg.url) return sendJson(res, 400, { error: '该配置没有远程地址，无法刷新' });
    try {
      const rec = await loadConfig({ url: cfg.url, name: cfg.name });
      logger.info('配置', `刷新成功「${cfg.name}」`);
      return sendJson(res, 200, { ok: true, config: rec });
    } catch (e) {
      logger.error('配置', `刷新失败「${cfg.name}」: ${e.message}`);
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  if (pathname.startsWith('/api/configs/') && method === 'DELETE') {
    const id = pathname.split('/').pop();
    const st = store.getState();
    const idx = st.configs.findIndex((c) => c.id === id);
    if (idx < 0) return sendJson(res, 404, { error: '配置不存在' });
    const removedName = st.configs[idx].name || id;
    st.configs.splice(idx, 1);
    if (st.currentId === id) st.currentId = st.configs[0] ? st.configs[0].id : null;
    store.saveState(st);
    applyNetContext();
    logger.info('配置', `已删除订阅「${removedName}」`);
    return sendJson(res, 200, { ok: true });
  }

  /* --- 设置 --- */
  if (pathname === '/api/settings' && method === 'PUT') {
    const body = await readBody(req);
    const st = store.getState();
    const cur = st.settings || {};
    const next = { ...cur };
    const clampInt = (v, lo, hi, d) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d;
    };
    // 只接受已知设置项，按各自的类型收敛；未知键不落盘
    for (const k of SETTING_SWITCHES) if (body[k] !== undefined) next[k] = !!body[k];
    if (body.closeAction !== undefined && CLOSE_ACTIONS.has(body.closeAction)) next.closeAction = body.closeAction;
    if (body.skipIntro !== undefined) next.skipIntro = clampInt(body.skipIntro, 0, 600, Number(cur.skipIntro) || 0);
    if (body.skipOutro !== undefined) next.skipOutro = clampInt(body.skipOutro, 0, 600, Number(cur.skipOutro) || 0);
    if (body.healthTimeout !== undefined) next.healthTimeout = clampInt(body.healthTimeout, 1000, 20000, Number(cur.healthTimeout) || 5000);
    // 外观两项只收合法值，避免把任意 URL（javascript: 等）写进 CSS 变量
    if (body.theme !== undefined) next.theme = body.theme === 'day' ? 'day' : 'night';
    if (body.background !== undefined) {
      // 兼容旧设置（无 token）与 v0.11.1 起带 token 的 URL；只收 64 位 hex，避免把任意字符串写进 CSS
      next.background = /^\/api\/background\?v=\d+(&token=[a-f0-9]{64})?$/.test(body.background) ? body.background : '';
    }
    if (body.window && typeof body.window === 'object') {
      const w = { ...(cur.window || {}) };
      if (body.window.width !== undefined) w.width = clampInt(body.window.width, 640, 10000, 1320);
      if (body.window.height !== undefined) w.height = clampInt(body.window.height, 480, 10000, 860);
      if (body.window.x !== undefined) w.x = body.window.x === null ? null : clampInt(body.window.x, -10000, 10000, null);
      if (body.window.y !== undefined) w.y = body.window.y === null ? null : clampInt(body.window.y, -10000, 10000, null);
      if (body.window.maximized !== undefined) w.maximized = !!body.window.maximized;
      next.window = w;
    }
    // 审计日志：记录实际变更了哪些设置项（便于用户回看 / 反馈问题时定位）
    const changed = [];
    for (const k of new Set([...Object.keys(cur), ...Object.keys(next)])) {
      if (JSON.stringify(cur[k]) !== JSON.stringify(next[k])) {
        const val = k === 'window' ? '(窗口参数)' : JSON.stringify(next[k]);
        changed.push(`${k}=${String(val).slice(0, 48)}`);
      }
    }
    st.settings = next;
    store.saveState(st);
    if (changed.length) logger.info('设置', '更新设置: ' + changed.slice(0, 8).join(', '));
    return sendJson(res, 200, { ok: true, settings: st.settings });
  }

  /* --- 自定义背景图 --- */
  if (pathname === '/api/background' && method === 'POST') {
    const body = await readBody(req);
    const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data || ''));
    if (!m) return sendJson(res, 400, { error: '背景图需为 JPEG（客户端会自动压缩转换）' });
    const buf = Buffer.from(m[1], 'base64');
    if (!buf.length || buf.length > 4 * 1024 * 1024) return sendJson(res, 400, { error: '背景图过大（压缩后需小于 4MB）' });
    fs.writeFileSync(BG_FILE, buf);
    logger.info('设置', `更新自定义背景图（${Math.round(buf.length / 1024)} KB）`);
    // CSS background-image 无法携带自定义请求头，URL 内必须带 token，否则会被 /api/* 鉴权拦成 401
    return sendJson(res, 200, { ok: true, url: `/api/background?v=${Date.now()}&token=${ensureApiToken()}` });
  }
  if (pathname === '/api/background' && method === 'GET') {
    return fs.readFile(BG_FILE, (err, buf) => {
      if (err) return sendJson(res, 404, { error: '没有自定义背景图' });
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' });
      res.end(buf);
    });
  }
  if (pathname === '/api/background' && method === 'DELETE') {
    fs.rmSync(BG_FILE, { force: true });
    logger.info('设置', '清除自定义背景图');
    return sendJson(res, 200, { ok: true });
  }

  /* --- 观看记录 / 收藏 --- */
  if (pathname === '/api/library' && method === 'GET') {
    const st = store.getState();
    return sendJson(res, 200, { history: st.history || [], favorites: st.favorites || [] });
  }

  if (pathname === '/api/library/history' && method === 'POST') {
    const body = await readBody(req);
    try {
      const item = store.upsertHistory(body.item);
      return sendJson(res, 200, { ok: true, item, history: store.getState().history });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  if (pathname === '/api/library/history' && method === 'DELETE') {
    const r = { ok: true, history: store.clearHistory() };
    logger.info('片库', '清空观看历史');
    return sendJson(res, 200, r);
  }

  if (pathname.startsWith('/api/library/history/') && method === 'DELETE') {
    const { site, vodId } = splitLibraryKey(pathname, '/api/library/history/');
    const removed = store.removeHistory(site, vodId);
    logger.info('片库', `删除观看记录 [${site}] ${vodId}`.slice(0, 120) + (removed ? '' : '（记录不存在）'));
    return sendJson(res, 200, { ok: true, history: removed });
  }

  if (pathname === '/api/library/favorites' && method === 'POST') {
    const body = await readBody(req);
    try {
      const item = store.addFavorite(body.item);
      logger.info('片库', `收藏「${item.vod_name || item.vod_id}」`);
      return sendJson(res, 200, { ok: true, item, favorites: store.getState().favorites });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  if (pathname.startsWith('/api/library/favorites/') && method === 'DELETE') {
    const { site, vodId } = splitLibraryKey(pathname, '/api/library/favorites/');
    const favorites = store.removeFavorite(site, vodId);
    logger.info('片库', `取消收藏 [${site}] ${vodId}`.slice(0, 120));
    return sendJson(res, 200, { ok: true, favorites });
  }

  /* --- 测速 --- */
  if (pathname === '/api/health' && method === 'POST') {
    const body = await readBody(req);
    try {
      const r = await runHealth(body.keys);
      return sendJson(res, 200, { ok: true, ...r });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message });
    }
  }

  /* --- 运行时状态 --- */
  if (pathname === '/api/runtime/status' && method === 'GET') {
    return sendJson(res, 200, { ok: true, ...(await spider.runtimeStatusAsync()) });
  }

  /* --- 运行日志（设置页可复制/清除，便于用户把问题现场发给维护者） --- */
  if (pathname === '/api/logs' && method === 'GET') {
    const after = Number(q.get('after') || 0);
    const data = after > 0 ? logger.after(after) : logger.snapshot();
    return sendJson(res, 200, { ok: true, ...logger.count(), entries: data });
  }
  if (pathname === '/api/logs' && method === 'DELETE') {
    logger.clear();
    logger.info('日志', '用户清除了运行日志');
    return sendJson(res, 200, { ok: true });
  }
  if (pathname === '/api/logs' && method === 'POST') {
    const body = await readBody(req);
    const level = body.level === 'error' ? 'error' : body.level === 'warn' ? 'warn' : 'info';
    logger[level]('界面', String(body.msg || '').slice(0, 600));
    return sendJson(res, 200, { ok: true });
  }

  /* --- 站点接口（CMS 直连 / JS 蜘蛛 / JAR·CSP / PY 蜘蛛统一分流） --- */
  const siteMatch = pathname.match(/^\/api\/site\/([^/]+)\/(home|category|search|detail)$/);
  if (siteMatch && method === 'GET') {
    const key = decodeURIComponent(siteMatch[1]);
    const action = siteMatch[2];
    const site = store.getSite(key);
    if (!site) return sendJson(res, 404, { error: '站点不存在' });
    const cfg = store.getCurrentConfig();
    const eff = { ...site, configUrl: site.configUrl || cfg?.configUrl || cfg?.url || '' };
    const isSpider = site.kind === 'csp' || String(site.kind || '').startsWith('spider');
    try {
      if (action === 'home') return sendJson(res, 200, isSpider ? await spider.fetchHome(eff, cfg) : await cms.fetchHome(eff));
      if (action === 'category') {
        // 透传采集站声明的全部合法筛选字段（area/year/order/lang 以及站内 class/genre 等），
        // cms.cleanFilters 会剔除非白名单键与协议保留字（ac / wd / t / ids…）
        const rawFilters = {};
        for (const [k, v] of q.entries()) {
          if (k === 't' || k === 'pg') continue;
          rawFilters[k] = v;
        }
        const filters = cms.cleanFilters(rawFilters);
        return sendJson(res, 200, isSpider
          ? await spider.fetchCategory(eff, q.get('t') || '', Number(q.get('pg') || 1), filters, cfg)
          : await cms.fetchCategory(eff, q.get('t') || '', Number(q.get('pg') || 1), filters));
      }
      if (action === 'search') return sendJson(res, 200, isSpider ? await spider.search(eff, q.get('wd') || '', cfg) : await cms.search(eff, q.get('wd') || ''));
      if (action === 'detail') {
        const id = String(q.get('id') || '').trim();
        if (!id) return sendJson(res, 400, { error: '缺少影片 id' });
        return sendJson(res, 200, isSpider ? await spider.detail(eff, id, cfg) : await cms.detail(eff, id));
      }
    } catch (e) {
      logger.error('站点', `${action} 失败 [${site.name || key}] (${site.kind}): ${e.message}`);
      return sendJson(res, 502, { error: e.message || '站点请求失败' });
    }
  }

  /* --- 单集实时解析（详情页秒开，点击选集时按需解析） --- */
  const playMatch = pathname.match(/^\/api\/site\/([^/]+)\/play$/);
  if (playMatch && (method === 'POST' || (method === 'GET' && (q.get('id') || q.get('url'))))) {
    const key = decodeURIComponent(playMatch[1]);
    const site = store.getSite(key);
    if (!site) return sendJson(res, 404, { error: '站点不存在' });
    const body = method === 'POST' ? await readBody(req) : {};
    const flag = String(body.flag || q.get('flag') || '');
    const id = String(body.id || body.url || q.get('id') || q.get('url') || '').trim();
    const allowOpaque = site.kind === 'cms-json-remote';
    const idOk = /^https?:\/\//i.test(id) || (allowOpaque && /^[\w.:~=?&%+\-/@]{1,512}$/.test(id));
    if (!id || !idOk) return sendJson(res, 400, { error: '缺少合法的选集地址' });
    const cfg = store.getCurrentConfig();
    const eff = { ...site, configUrl: site.configUrl || cfg?.configUrl || cfg?.url || '' };
    const isSpider = site.kind === 'csp' || String(site.kind || '').startsWith('spider');
    try {
      const r = isSpider
        ? await spider.resolvePlayEpisode(eff, flag, id, cfg)
        : await resolvePlay(site.key, id, flag);
      return sendJson(res, 200, { ok: true, ...r });
    } catch (e) {
      logger.error('播放', `选集解析失败 [${site.name || key}]: ${e.message}`);
      return sendJson(res, 502, { error: e.message || '选集解析失败' });
    }
  }

  /* --- 直播 EPG（XMLTV）：/api/live/:idx/epg?channel=频道名&tvg=tvg-id --- */
  const epgMatch = pathname.match(/^\/api\/live\/(\d+)\/epg$/);
  if (epgMatch && method === 'GET') {
    const cfg = store.getCurrentConfig();
    const item = (cfg && cfg.lives ? cfg.lives[Number(epgMatch[1])] : null) || null;
    if (!item) return sendJson(res, 404, { ok: false, error: '直播源不存在' });
    if (!item.epg) return sendJson(res, 404, { ok: false, error: '该直播源没有配置 EPG 节目单' });
    try {
      const r = await live.fetchEpg(item.epg, {
        tvgId: q.get('tvg') || '',
        tvgName: q.get('tvgName') || q.get('name') || '',
        name: q.get('name') || q.get('channel') || '',
      });
      return sendJson(res, 200, { ok: true, ...r });
    } catch (e) {
      return sendJson(res, 502, { ok: false, error: e.message || 'EPG 加载失败' });
    }
  }

  /* --- 直播 --- */
  const liveMatch = pathname.match(/^\/api\/live\/(\d+)$/);
  if (liveMatch && method === 'GET') {
    const cfg = store.getCurrentConfig();
    const idx = Number(liveMatch[1]);
    const item = (cfg && cfg.lives ? cfg.lives[idx] : null) || null;
    if (!item) return sendJson(res, 404, { ok: false, error: '直播源不存在' });
    const epgField = item.epg ? { epg: item.epg } : {};
    // Native 老格式：频道列表内联在配置里（channels），不需要网络请求
    if (Array.isArray(item.channels) && item.channels.length) {
      const channels = item.channels.map((c) => ({
        name: c.name,
        url: c.url,
        urls: c.urls || [c.url],
        ...(c.tvgId ? { tvgId: c.tvgId } : {}),
        ...(c.tvgName ? { tvgName: c.tvgName } : {}),
        ...(c.logo ? { logo: c.logo } : {}),
      }));
      return sendJson(res, 200, {
        ok: true,
        name: item.name || '直播',
        ...epgField,
        groups: [{ name: item.name || '直播', channels }],
        total: channels.length,
      });
    }
    let target = String(item.url || '').trim();
    if (/^proxy:\/\//i.test(target)) {
      const resolved = live.resolveProxyLive(target, cfg.url || '');
      if (!resolved) {
        return sendJson(res, 400, {
          ok: false,
          error: '无法解析这个 proxy:// 直播代理地址（仅支持 do=live&type=txt&ext= 指向的直播列表）',
        });
      }
      target = resolved;
    }
    if (target && !/^https?:\/\//i.test(target) && cfg.url) {
      try {
        target = new URL(target, cfg.url).toString();
      } catch (_) {}
    }
    if (!target) return sendJson(res, 400, { ok: false, error: '这个直播源没有填写地址' });
    try {
      const data = await live.fetchLive(
        { url: target, ua: item.ua || '' },
        { fresh: q.get('refresh') === '1' }
      );
      return sendJson(res, 200, { ok: true, name: item.name || '直播', ...epgField, ...data });
    } catch (e) {
      logger.error('直播', `加载失败「${item.name || ''}」: ${e.message}`);
      return sendJson(res, 502, { ok: false, error: e.message || '直播源加载失败' });
    }
  }

  /* --- 播放地址解析 --- */
  if (pathname === '/api/resolve' && method === 'POST') {
    const body = await readBody(req);
    try {
      const r = await resolvePlay(body.siteKey, body.url, body.flag);
      return sendJson(res, 200, { ok: true, ...r });
    } catch (e) {
      return sendJson(res, 400, { ok: false, error: e.message || '解析失败' });
    }
  }

  /* --- 广告过滤统计 --- */
  if (pathname === '/api/adblock/stats' && method === 'GET') {
    const cfg = store.getCurrentConfig();
    const since = Number(q.get('since') || 0);
    const recent = adStats.recent.filter((r) => r.ts >= since);
    return sendJson(res, 200, {
      enabled: adblockOn(),
      ads: cfg?.network?.ads || 0,
      rules: cfg?.network?.rules || 0,
      blocked: adStats.blocked,
      filtered: adStats.filtered,
      recent,
    });
  }

  /* --- 代理 --- */
  if (pathname === '/api/proxy' && method === 'GET') {
    const target = q.get('url');
    if (!target) return sendJson(res, 400, { error: '缺少 url' });
    return proxyStream(req, res, target, q.get('h') || '');
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

/* ---------------- 启动 ---------------- */

/** 恒定时间比较：先各自做 SHA-256 再 timingSafeEqual，长度不同也会完整走完比较 */
function tokenEquals(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

/** API token：启动时生成/读取（数据目录 api-token，0600）。
 *  本机任意进程都可能访问 127.0.0.1 端口，/api/* 一律要求 token，
 *  页面通过 HTML 注入获得 token；测试脚本从同一文件读取。 */
let API_TOKEN = '';
function ensureApiToken() {
  if (API_TOKEN) return API_TOKEN;
  const file = path.join(store.DATA_DIR, 'api-token');
  try {
    const existing = fs.readFileSync(file, 'utf8').trim();
    if (existing) return (API_TOKEN = existing);
  } catch (_) {}
  API_TOKEN = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(store.DATA_DIR, { recursive: true });
    fs.writeFileSync(file, API_TOKEN + '\n', { mode: 0o600 });
  } catch (e) {
    console.error('[tvbox] token 写入失败（不影响鉴权，仅无法持久化）:', e.message);
  }
  return API_TOKEN;
}

/** 校验 Host / Origin，仅放行本机页面（含直接 curl 调试） */
function isLocalRequest(req) {
  const host = String(req.headers.host || '');
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host)) return false;
  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host.toLowerCase() !== host.toLowerCase()) return false;
    } catch (_) {
      return false;
    }
  }
  return true;
}

function startServer(port = 17890, host = '127.0.0.1') {
  applyNetContext();
  ensureApiToken();
  return new Promise((resolve, reject) => {
    let started = false;
    const server = http.createServer((req, res) => {
      // 只接受本机同源访问：防止任意网页借本地端口读取接口或代理任意地址
      if (!isLocalRequest(req)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('forbidden');
      }
      let u;
      try {
        u = new URL(req.url, 'http://127.0.0.1');
      } catch (_) {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('bad request');
      }
      if (u.pathname.startsWith('/api/')) {
        // token 鉴权：header 优先（页面/脚本），query 兜底（video/img 等 src 无法带 header）
        const token = req.headers['x-tvbox-token'] || u.searchParams.get('token') || '';
        if (!token || !tokenEquals(token, ensureApiToken())) {
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          return res.end(JSON.stringify({ error: '需要有效的 API token（X-TVBox-Token 头或 ?token= 参数）' }));
        }
        handleApi(req, res, u).catch((e) => {
          // 请求体非法属于客户端错误（400），其余异常按服务错误（500）
          const bad = e && /请求体/.test(String(e.message || ''));
          if (!res.headersSent) sendJson(res, bad ? 400 : 500, { error: e.message || '服务异常' });
          else res.end();
        });
      } else {
        serveStatic(req, res, u);
      }
    });
    server.on('error', (e) => {
      if (!started) {
        reject(e);
        return;
      }
      console.error('[tvbox] http server error:', e && e.message);
      logger.error('服务', 'HTTP 服务错误: ' + String((e && e.message) || e).slice(0, 300));
    });
    server.listen(port, host, () => {
      started = true;
      const actual = server.address().port;
      resolve({ port: actual, server });
    });
  });
}

/** 仅测试可用的内部函数导出（不改变服务行为） */
const _internals = {
  hostIsAd,
  adEntries,
  filterPlaylist,
  rewritePlaylist,
  extractParseResult,
  decodeHdrToken,
  splitConfigUrlAndKey,
  buildUrl: cms.buildUrl,
};

module.exports = { startServer, runHealth, _internals };

/* 进程级兜底：记录未捕获异常/拒绝，保持服务存活（宁可局部功能降级，不让全部源一起失效） */
process.on('uncaughtException', (err) => {
  console.error('[tvbox] uncaughtException:', err && (err.stack || err.message || err));
  logger.error('服务', '未捕获异常（已保活）: ' + String(err && (err.stack || err.message || err)).slice(0, 600));
});
process.on('unhandledRejection', (reason) => {
  console.error('[tvbox] unhandledRejection:', reason && (reason.stack || reason.message || reason));
  logger.error('服务', '未处理的 Promise 拒绝（已保活）: ' + String(reason && (reason.stack || reason.message || reason)).slice(0, 600));
});

if (require.main === module) {
  const port = Number(process.env.TVBOX_PORT || 17890);
  startServer(port).then(({ port: p }) => {
    console.log(`[tvbox] server ready: http://127.0.0.1:${p}`);
    logger.info('服务', `服务已启动，监听 127.0.0.1:${p}（版本 ${require('../package.json').version}）`);
  });
}
