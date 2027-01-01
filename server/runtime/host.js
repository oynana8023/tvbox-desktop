'use strict';

/**
 * drpy2 宿主能力注入层
 * 按 drpy2.js 移植对接指南提供 7 个必须全局：req / pdfh / pdfa / pd / joinUrl / local / batchFetch + console
 * 以及可选 getProxy / key / _debug。
 *
 * v0.9 加固：
 *  - req 使用 curl 同步返回 {content, headers}，并加响应短缓存，
 *    避免规则内部对同一 URL 重复请求（宿主本身运行在独立蜘蛛工作进程中，不阻塞主服务）。
 *  - pdfh / pdfa / pd 兼容属性回退、相对 URL 补全与 jsoup 常用伪类。
 */

const { execFileSync } = require('child_process');
const cheerio = require('cheerio');
const nodeConsole = console;

const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';

const stats = { curl: 0, cache: 0, fail: 0, msTotal: 0 };

/* ---------------- 响应短缓存 ---------------- */

const RESP_CACHE = new Map();
const CACHE_TTL = 20000;
const CACHE_MAX = 240;

function cacheGet(key) {
  const hit = RESP_CACHE.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL) {
    RESP_CACHE.delete(key);
    return null;
  }
  return hit.data;
}

function cacheSet(key, data) {
  if (RESP_CACHE.size >= CACHE_MAX) RESP_CACHE.delete(RESP_CACHE.keys().next().value);
  RESP_CACHE.set(key, { ts: Date.now(), data });
}

function clearCache() {
  RESP_CACHE.clear();
}

function hostStats() {
  const total = stats.curl + stats.cache;
  return {
    requests: total,
    cache: stats.cache,
    curl: stats.curl,
    fail: stats.fail,
    avgMs: total ? Math.round(stats.msTotal / total) : 0,
  };
}

/* ---------------- 编码与响应头 ---------------- */

function decodeText(buf, charset) {
  const cs = String(charset || 'utf-8').trim().toLowerCase();
  try {
    return new TextDecoder(cs === 'gb2312' ? 'gbk' : cs).decode(buf);
  } catch (_) {
    return new TextDecoder('utf-8').decode(buf);
  }
}

function parseHeaders(raw) {
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim();
    if (!k) continue;
    const lk = k.toLowerCase();
    if (lk === 'set-cookie') {
      if (out['set-cookie'] === undefined) out['set-cookie'] = v;
      else if (Array.isArray(out['set-cookie'])) out['set-cookie'].push(v);
      else out['set-cookie'] = [out['set-cookie'], v];
    } else {
      out[k] = v;
    }
  }
  return out;
}

function headerHas(headers, name) {
  return Object.keys(headers || {}).some((k) => k.toLowerCase() === name);
}

/**
 * 解析 `curl -i` 的输出：重定向（-L）会依次输出多段 `HTTP/x.x ...\r\n...\r\n\r\n` 响应头，
 * 之后才是最终响应体。**绝不能**按「最后一个 \r\n\r\n」切分——响应体（HTML 等）里常含空行，
 * 那样会把正文截断、把正文片段误当头部。这里按「行首 HTTP/ 状态行 + 首个 \r\n\r\n」逐块消费。
 */
function splitCurlResponses(buf) {
  let pos = 0;
  let headers = {};
  const len = buf.length;
  while (pos < len) {
    const at = buf.toString('latin1', pos, Math.min(pos + 5, len));
    if (at !== 'HTTP/') break;
    const sep = buf.indexOf('\r\n\r\n', pos, 'latin1');
    if (sep < 0) break;
    const headText = buf.toString('utf-8', pos, sep);
    const statusLine = headText.split(/\r?\n/)[0] || '';
    const code = Number((statusLine.match(/^HTTP\/[\d.]+\s+(\d{3})/) || [])[1] || 0);
    if (!code) break;
    headers = parseHeaders(headText);
    pos = sep + 4;
    // 1xx 中间响应与 -L 重定向（3xx）的多段响应头：下一段仍以 HTTP/ 开头则继续读
    if (code >= 100 && code < 400 && buf.toString('latin1', pos, Math.min(pos + 5, len)) === 'HTTP/') continue;
    break;
  }
  return { headers, bodyBuf: buf.subarray(pos) };
}

/** curl 回退：保留完整的 -i 头解析与编码支持 */
function curlRequest(target, opt, method, timeout, headers, body) {
  const args = ['-sS', '-i', '--compressed', '--connect-timeout', '3', '--max-time', String(Math.max(1, Math.ceil(timeout / 1000))), '-X', method];
  if (opt.redirect === 0) args.push('--no-location');
  else args.push('-L');
  for (const [k, v] of Object.entries(headers)) {
    if (v == null) continue;
    args.push('-H', `${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`);
  }
  if (body != null) args.push('--data-raw', body);
  // `--` 终止选项解析：避免规则里出现以 "-" 开头的地址被 curl 当成命令行参数
  args.push('--', target);
  const out = execFileSync('curl', args, {
    encoding: 'buffer',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: timeout + 3000,
  });
  return splitCurlResponses(out);
}

/** 同步 HTTP 请求（drpy2 的 req 契约要求同步返回 {content, headers}） */
function syncRequest(url, obj = {}) {
  const t0 = Date.now();
  try {
    const opt = obj && typeof obj === 'object' ? obj : {};
    const method = String(opt.method || 'GET').toUpperCase();
    const timeout = Math.min(Math.max(Number(opt.timeout) || 6000, 1000), 25000);
    const headers = opt.headers && typeof opt.headers === 'object' ? { ...opt.headers } : {};
    let charset = String(opt.encoding || 'utf-8');
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === 'content-type' && /charset=([\w-]+)/i.test(String(v))) {
        charset = String(v).match(/charset=([\w-]+)/i)[1];
      }
    }
    let target = String(url || '');
    const data = opt.data && typeof opt.data === 'object' ? opt.data : null;
    if (!/^https?:\/\//i.test(target)) {
      return { content: '', headers: { error: '只支持 http/https 地址' } };
    }
    if (method === 'GET' && data) {
      try {
        const u = new URL(target);
        for (const [k, v] of Object.entries(data)) if (v != null) u.searchParams.set(k, String(v));
        target = u.toString();
      } catch (_) {}
    }
    let body = null;
    if (method !== 'GET') {
      const ctEntry = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type');
      const ct = ctEntry ? String(ctEntry[1]) : '';
      if (opt.body != null) {
        body = String(opt.body);
      } else if (data) {
        body = /json/i.test(ct) ? JSON.stringify(data) : new URLSearchParams(data).toString();
        if (!ctEntry) headers['Content-Type'] = 'application/x-www-form-urlencoded';
      }
    }
    if (!headerHas(headers, 'user-agent')) headers['User-Agent'] = MOBILE_UA;

    const asBase64 = opt.buffer === 2;
    const canCache = method === 'GET' && body == null && opt.cache !== false;
    const sortedHeaders = Object.keys(headers).sort().map((k) => [k, headers[k]]);
    const ck = canCache ? JSON.stringify([target, sortedHeaders, charset, asBase64]) : '';
    if (ck) {
      const hit = cacheGet(ck);
      if (hit) {
        stats.cache++;
        stats.msTotal += Date.now() - t0;
        return hit;
      }
    }

    stats.curl++;
    const r = curlRequest(target, opt, method, timeout, headers, body);
    const content = asBase64 ? r.bodyBuf.toString('base64') : decodeText(r.bodyBuf, charset);
    const resHeaders = r.headers;
    const out = { content, headers: resHeaders };
    if (ck && !headerHas(resHeaders, 'set-cookie')) cacheSet(ck, out);
    stats.msTotal += Date.now() - t0;
    return out;
  } catch (e) {
    stats.fail++;
    stats.msTotal += Date.now() - t0;
    return { content: '', headers: { error: e.message || String(e) } };
  }
}

function joinUrl(fromPath, nowPath) {
  const ref = String(nowPath || '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//')) return ref;
  const base = String(fromPath || '');
  try {
    if (base) return new URL(ref, base).href;
  } catch (_) {}
  return ref;
}

/* ---------------- jsoup 风格选择器（pdfh / pdfa / pd） ---------------- */

function splitSelector(parse) {
  return String(parse || '').split('&&').map((s) => s.trim()).filter(Boolean);
}

function applySelector($, root, selector) {
  if (root === null) return $(selector);
  return root.find(selector);
}

function pickValue($, el, getter, baseUrl) {
  const g = String(getter || 'Text').trim();
  let val;
  if (g === 'Text' || g === 'text' || g === 'text()') val = $(el).text();
  else if (g === 'Html' || g === 'html' || g === 'html()') val = $(el).html() || '';
  else if (g === 'OuterHtml' || g === 'outerHtml') val = $.html(el) || '';
  else {
    const attrs = g.split('||').map((x) => x.trim());
    val = '';
    for (const attr of attrs) {
      const v = $(el).attr(attr);
      if (v !== undefined && v !== '') { val = v; break; }
    }
  }
  val = String(val == null ? '' : val).trim();
  if (baseUrl && /(?:^|\|\|)(?:href|src|url|poster|data-src|data-url|action|content|style)$/i.test(g) && val) {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(val) && !val.startsWith('//') && !val.startsWith('javascript:')) {
      val = joinUrl(baseUrl, val);
    }
  }
  return val;
}

function htmlParse(html, parse, baseUrl, mode) {
  const parts = splitSelector(parse);
  if (!parts.length) return mode === 'array' ? [] : '';
  const getter = parts[parts.length - 1];
  const selectors = parts.slice(0, -1);
  let $;
  try { $ = cheerio.load(String(html || '')); } catch (_) { return mode === 'array' ? [] : ''; }
  let root = null;
  for (let i = 0; i < selectors.length; i++) {
    const seg = selectors[i];
    if (root === null && /^(body|html|\*)$/i.test(seg)) continue;
    let next = applySelector($, root, seg);
    if (!next || !next.length) return mode === 'array' ? [] : '';
    root = next;
  }
  const nodes = root === null ? $('*').toArray() : root.toArray();
  if (mode === 'array') return nodes.map((el) => $.html(el) || '');
  if (!nodes.length) return '';
  return pickValue($, nodes[0], getter, baseUrl);
}

function pdfh(html, parse) {
  return htmlParse(html, parse, '', 'first');
}
function pdfa(html, parse) {
  return htmlParse(html, parse, '', 'array');
}
function pd(html, parse, baseUrl) {
  return htmlParse(html, parse, baseUrl || '', 'first');
}

/* ---------------- 宿主环境工厂 ---------------- */

function createHostEnv(opts = {}) {
  const store = opts.store || new Map();
  const proxyBase = opts.proxyBase || '';
  const key = opts.key || '';
  const verbose = !!opts.verbose;
  const log = (...args) => {
    if (verbose) nodeConsole.log('[drpy2]', ...args);
  };
  const consoleObj = { log, info: log, warn: log, error: log, debug: log };
  const local = {
    get(k, field, def) {
      const bucket = store.get(String(k));
      const v = bucket ? bucket.get(String(field)) : undefined;
      return v === undefined ? def : v;
    },
    set(k, field, value) {
      const kk = String(k);
      if (!store.has(kk)) store.set(kk, new Map());
      store.get(kk).set(String(field), String(value));
      return value;
    },
    delete(k, field) {
      const bucket = store.get(String(k));
      if (bucket) bucket.delete(String(field));
    },
  };
  const batchFetch = (items) => {
    const arr = Array.isArray(items) ? items : [];
    return arr.map((it) => {
      if (!it || !it.url) return '';
      return syncRequest(it.url, it.options || {}).content;
    });
  };
  const getProxy = () => proxyBase || 'http://127.0.0.1:9978/proxy?do=js';
  return { req: syncRequest, pdfh, pdfa, pd, joinUrl, local, batchFetch, console: consoleObj, getProxy, key, _debug: verbose };
}

module.exports = { createHostEnv, syncRequest, splitCurlResponses, joinUrl, pdfh, pdfa, pd, clearCache, hostStats };
