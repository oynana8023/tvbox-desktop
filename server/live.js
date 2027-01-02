'use strict';

const zlib = require('zlib');
const { requestText, request, decodeBody } = require('./http');

/* 直播源解析与短缓存：支持 m3u（#EXTM3U）与常见的 #genre# 文本列表 */

const cache = new Map();
const TTL = 5 * 60 * 1000;
const MAX = 40;

function splitOpts(raw) {
  const s = String(raw || '').trim();
  const i = s.indexOf('|');
  if (i < 0) return { url: s, headers: {} };
  const url = s.slice(0, i).trim();
  const headers = {};
  for (const kv of s.slice(i + 1).split('&')) {
    const j = kv.indexOf('=');
    if (j <= 0) continue;
    try {
      const k = decodeURIComponent(kv.slice(0, j)).trim();
      const v = decodeURIComponent(kv.slice(j + 1)).trim();
      if (k && /^(user-agent|referer|origin|cookie|accept|accept-language)$/i.test(k)) headers[k] = v;
    } catch (_) {}
  }
  return { url, headers };
}

function parseTxt(text) {
  const groups = [];
  const seen = new Set();
  let cur = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/#genre#\s*$/i.test(line)) {
      const name = line.replace(/,?#genre#\s*$/i, '').replace(/,$/, '').trim() || '其他';
      cur = groups.find((g) => g.name === name) || null;
      if (!cur) {
        cur = { name, channels: [] };
        groups.push(cur);
      }
      continue;
    }
    if (line.startsWith('#')) continue;
    const c = line.indexOf(',');
    if (c < 0) continue;
    const name = line.slice(0, c).trim();
    const { url, headers } = splitOpts(line.slice(c + 1));
    if (!name || !/^https?:\/\//i.test(url)) continue;
    const key = name + '|' + url;
    if (seen.has(key)) continue;
    seen.add(key);
    if (!cur) {
      cur = { name: '默认', channels: [] };
      groups.push(cur);
    }
    cur.channels.push({ name, url, headers });
  }
  return groups.filter((g) => g.channels.length);
}

/** EXTINF 行里最后一个「不在引号内」的逗号才是频道名的分隔点（tvg-name 等属性里可能带逗号） */
function lastCommaOutsideQuotes(line) {
  let q = '';
  let idx = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === q) q = '';
    } else if (c === '"' || c === "'") {
      q = c;
    } else if (c === ',') {
      idx = i;
    }
  }
  return idx;
}

function parseM3u(text) {
  const groups = [];
  const map = new Map();
  const seen = new Set();
  let pending = null;
  let pendingHeaders = {};
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^#EXTINF/i.test(line)) {
      const gm = line.match(/group-title=["']([^"']*)["']/i);
      const attr = (name) => {
        const r = new RegExp(name + "=[\"']([^\"']*)[\"']", 'i').exec(line);
        return r ? r[1].trim() : '';
      };
      const comma = lastCommaOutsideQuotes(line);
      let name = (comma >= 0 ? line.slice(comma + 1) : line.replace(/^#EXTINF[^,]*,?/i, '')).trim() || '未命名';
      // 部分源把频道名写成 ,"名字"：去掉包裹引号，否则列表里出现一对杂引号
      if (
        name.length > 1 &&
        ((name.startsWith('"') && name.endsWith('"')) || (name.startsWith("'") && name.endsWith("'")))
      ) {
        name = name.slice(1, -1).trim() || '未命名';
      }
      pending = {
        name,
        group: (gm && gm[1].trim()) || '其他',
        tvgId: attr('tvg-id'),
        tvgName: attr('tvg-name'),
        logo: attr('tvg-logo'),
      };
      continue;
    }
    if (/^#EXTGRP:/i.test(line)) {
      // 部分 m3u 用 #EXTGRP:分组 单独一行声明分组（覆盖或补全 group-title）
      if (pending) pending.group = line.slice(8).trim() || pending.group;
      continue;
    }
    if (/^#EXTVLCOPT:/i.test(line)) {
      // VLC 选项可以出现在 EXTINF 之前或之后：两者都要保留
      const body = line.slice(11);
      const ua = body.match(/http-user-agent=(.*)/i);
      const ref = body.match(/http-referer[r]?=(.*)/i);
      if (ua) pendingHeaders['User-Agent'] = ua[1].trim();
      if (ref) pendingHeaders.Referer = ref[1].trim();
      continue;
    }
    if (line.startsWith('#')) continue;
    if (!pending) continue;
    if (!/^https?:\/\//i.test(line)) {
      pending = null;
      pendingHeaders = {};
      continue;
    }
    const { url, headers } = splitOpts(line);
    const gname = pending.group || '其他';
    const key = pending.name + '|' + url;
    if (!seen.has(key)) {
      seen.add(key);
      let g = map.get(gname);
      if (!g) {
        g = { name: gname, channels: [] };
        map.set(gname, g);
        groups.push(g);
      }
      const ch = { name: pending.name, url, headers: { ...pendingHeaders, ...headers } };
      if (pending.tvgId) ch.tvgId = pending.tvgId;
      if (pending.tvgName) ch.tvgName = pending.tvgName;
      if (pending.logo) ch.logo = pending.logo;
      g.channels.push(ch);
    }
    pending = null;
    pendingHeaders = {};
  }
  return groups.filter((g) => g.channels.length);
}

function parseLiveText(text) {
  const s = String(text || '');
  if (/^\s*#EXTM3U/i.test(s)) return parseM3u(s);
  return parseTxt(s);
}

async function fetchLive(source, opts = {}) {
  const url = String((source && source.url) || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('直播源地址无效');
  const ua = String((source && source.ua) || '');
  const ck = ua ? `${url}|ua=${ua}` : url;
  const hit = cache.get(ck);
  if (!opts.fresh && hit && Date.now() - hit.ts < TTL) return hit.data;
  const headers = {};
  if (ua) headers['User-Agent'] = ua;
  const res = await requestText(url, { headers, timeout: 15000 });
  if (res.status >= 400) throw new Error(`直播源返回 HTTP ${res.status}`);
  const groups = parseLiveText(res.text);
  const total = groups.reduce((n, g) => n + g.channels.length, 0);
  if (!total) throw new Error('直播源里没有解析到频道');
  const data = { groups, total };
  if (cache.size >= MAX) cache.delete(cache.keys().next().value);
  cache.set(ck, { ts: Date.now(), data });
  return data;
}

function clearCaches() {
  cache.clear();
  epgCache.clear();
}

/* ---------------- 直播 EPG（XMLTV / .xml.gz） ---------------- */

const EPG_TTL = 10 * 60 * 1000;
const EPG_MAX = 8;
const epgCache = new Map();

function xmlDecode(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[/g, '')
    .replace(/\]\]>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (m, d) => {
      const n = Number(d);
      return n > 0 && n < 0x10000 ? String.fromCharCode(n) : m;
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      const n = parseInt(h, 16);
      return n > 0 && n < 0x10000 ? String.fromCharCode(n) : m;
    })
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseXmltvAttrs(s) {
  const out = {};
  const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(String(s || '')))) {
    out[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
  }
  return out;
}

/** XMLTV 时间：YYYYMMDDHHMMSS +ZZZZ（无时区按北京时间 +08:00，国内节目单惯例） */
function parseXmltvTime(raw) {
  const m = String(raw || '').trim().match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\s*([+-])(\d{2}):?(\d{2}))?/);
  if (!m) return NaN;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  const off = m[7] ? (m[7] === '-' ? -1 : 1) * (Number(m[8]) * 60 + Number(m[9] || 0)) : 480;
  return utc - off * 60000;
}

function parseXmltv(text, now = Date.now()) {
  const s = String(text || '');
  const namesById = new Map();
  const chanRe = /<channel\b([^>]*)>([\s\S]*?)<\/channel>/gi;
  let m;
  let guard = 0;
  while ((m = chanRe.exec(s)) && guard++ < 5000) {
    const attrs = parseXmltvAttrs(m[1]);
    const id = String(attrs.id || '').trim();
    if (!id) continue;
    const names = [];
    const dnRe = /<display-name\b[^>]*>([\s\S]*?)<\/display-name>/gi;
    let d;
    while ((d = dnRe.exec(m[2])) && names.length < 8) {
      const n = xmlDecode(d[1]);
      if (n) names.push(n);
    }
    if (names.length) namesById.set(id, names);
  }
  const programmes = new Map();
  const progRe = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/gi;
  const winFrom = now - 12 * 3600e3;
  const winTo = now + 48 * 3600e3;
  let count = 0;
  while ((m = progRe.exec(s)) && count < 60000) {
    const attrs = parseXmltvAttrs(m[1]);
    const channel = String(attrs.channel || '').trim();
    const start = parseXmltvTime(attrs.start);
    const stop = parseXmltvTime(attrs.stop);
    if (!channel || !Number.isFinite(start) || !Number.isFinite(stop) || stop <= start) continue;
    if (stop < winFrom || start > winTo) continue;
    const title = xmlDecode((m[2].match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
    if (!title) continue;
    const desc = xmlDecode((m[2].match(/<desc\b[^>]*>([\s\S]*?)<\/desc>/i) || [])[1] || '').slice(0, 300);
    let arr = programmes.get(channel);
    if (!arr) {
      arr = [];
      programmes.set(channel, arr);
    }
    arr.push({ start, stop, title: title.slice(0, 120), desc });
    count++;
  }
  for (const arr of programmes.values()) arr.sort((a, b) => a.start - b.start);
  return { namesById, programmes };
}

function normChannelKey(s) {
  return String(s || '').toUpperCase().replace(/[^0-9A-Z\u4e00-\u9fff]/g, '');
}

function stripQualitySuffix(k) {
  return k.replace(/(?:超高清|高清|超清|蓝光|标清|4K|FHD|UHD|HD|SD|频道)+$/g, '');
}

function packProgramme(p) {
  return p ? { title: p.title, desc: p.desc || '', start: p.start, stop: p.stop } : null;
}

/** 在解析好的 XMLTV 里按 tvg-id / tvg-name / 频道名找当前与下一档节目 */
function matchXmltv(data, query = {}, now = Date.now()) {
  const { namesById, programmes } = data;
  const wantId = String(query.tvgId || '').trim();
  const wants = [query.tvgName, query.name, query.channel].map((x) => normChannelKey(x)).filter(Boolean);
  let hitId = '';
  if (wantId) {
    if (programmes.has(wantId)) hitId = wantId;
    else {
      const idNorm = normChannelKey(wantId);
      for (const id of programmes.keys()) {
        if (normChannelKey(id) === idNorm) { hitId = id; break; }
      }
      if (!hitId) {
        for (const [id, names] of namesById) {
          if (names.some((n) => normChannelKey(n) === idNorm) && programmes.has(id)) { hitId = id; break; }
        }
      }
    }
  }
  if (!hitId) {
    const tryNames = (loose) => {
      for (const [id, names] of namesById) {
        if (!programmes.has(id)) continue;
        for (const n of names) {
          const nk = normChannelKey(n);
          if (!nk) continue;
          for (const w of wants) {
            if (nk === w) return id;
            if (loose && (stripQualitySuffix(nk) === stripQualitySuffix(w) || (w.length >= 4 && (nk.includes(w) || w.includes(nk))))) return id;
          }
        }
      }
      return '';
    };
    hitId = tryNames(false) || tryNames(true);
  }
  if (!hitId) {
    for (const id of programmes.keys()) {
      const nk = normChannelKey(id);
      for (const w of wants) {
        if (!w) continue;
        if (nk === w || stripQualitySuffix(nk) === stripQualitySuffix(w)) { hitId = id; break; }
      }
      if (hitId) break;
    }
  }
  if (!hitId) return { matched: false };
  const progs = programmes.get(hitId) || [];
  let cur = null;
  let next = null;
  for (const p of progs) {
    if (p.start <= now && now < p.stop) cur = p;
    if (p.start > now && (!next || p.start < next.start)) next = p;
  }
  if (!cur && !next) return { matched: false };
  return {
    matched: true,
    channelId: hitId,
    channelName: (namesById.get(hitId) || [])[0] || hitId,
    current: packProgramme(cur),
    next: packProgramme(next),
  };
}

async function loadEpg(url, now = Date.now()) {
  const hit = epgCache.get(url);
  if (hit && Date.now() - hit.ts < EPG_TTL) return hit.data;
  const res = await request(url, { timeout: 15000, headers: { Accept: '*/*' } });
  if (res.status >= 400) throw new Error(`EPG 返回 HTTP ${res.status}`);
  let buf = res.body;
  // .xml.gz 常以 application/gzip 原样下发，没有 Content-Encoding；按魔数解压
  if (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    try { buf = zlib.gunzipSync(buf); } catch (_) {}
  }
  const text = decodeBody(buf, res.headers['content-type']);
  if (!/<programme\b|<channel\b/i.test(text)) throw new Error('EPG 内容不是有效的 XMLTV 节目单');
  const data = parseXmltv(text, now);
  if (!data.programmes.size) throw new Error('EPG 节目单里没有可用的节目数据');
  if (epgCache.size >= EPG_MAX) epgCache.delete(epgCache.keys().next().value);
  epgCache.set(url, { ts: Date.now(), data });
  return data;
}

/** 查询某个频道的当前/下一档节目（epg 可逗号分隔多个 XMLTV 地址） */
async function fetchEpg(epg, query = {}, now = Date.now()) {
  const raw = String(epg || '').trim();
  const urls = raw.split(',').map((s) => s.trim()).filter((u) => /^https?:\/\//i.test(u) && !u.includes('{'));
  if (!urls.length) {
    if (raw.includes('{')) throw new Error('该直播源使用 EPG 接口模板，当前仅支持 XMLTV 节目单地址（.xml / .xml.gz）');
    throw new Error('该直播源没有配置 XMLTV 节目单地址');
  }
  let lastErr = null;
  let loaded = false;
  for (const u of urls) {
    try {
      const data = await loadEpg(u, now);
      loaded = true;
      const r = matchXmltv(data, query, now);
      if (r.matched) return { ...r, at: now };
    } catch (e) {
      lastErr = e;
    }
  }
  if (!loaded && lastErr) throw lastErr;
  return { matched: false, at: now };
}

/** 解析 TVBox 的 proxy://do=live&type=txt&ext=<Base64 或路径> 直播列表地址
 *  桌面端不需要本地 HTTP 代理服务，直接还原 ext 指向的真实列表地址即可。
 *  扩展名/type 只接受 txt（直播列表），避免把任意 proxy:// 值当 URL 使用。 */
function resolveProxyLive(raw, baseUrl = '') {
  const s = String(raw || '').trim();
  const m = s.match(/^proxy:\/\/do=live(?:[?&]|$)(.*)$/i);
  if (!m) return null;
  let q;
  try { q = new URLSearchParams(m[1]); } catch (_) { return null; }
  const type = (q.get('type') || 'txt').toLowerCase();
  if (type !== 'txt' && type !== 'm3u' && type !== 'm3u8') return null;
  let ext = String(q.get('ext') || q.get('url') || '').trim();
  if (!ext) return null;
  // ext 常为 URL-safe Base64（可能无 padding）；解码结果必须是 http(s) 地址才采用
  if (!/^https?:\/\//i.test(ext) && !/^[./\\]/.test(ext) && !/^clan:\/\//i.test(ext) && !/^file:\/\//i.test(ext)) {
    try {
      const b64 = ext.replace(/-/g, '+').replace(/_/g, '/');
      const decoded = Buffer.from(b64, 'base64').toString('utf8').trim();
      if (/^https?:\/\//i.test(decoded)) ext = decoded;
    } catch (_) {}
  }
  if (/^https?:\/\//i.test(ext)) return ext;
  if (baseUrl) {
    try {
      const u = new URL(ext, baseUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.toString();
    } catch (_) {}
  }
  return null;
}

module.exports = {
  fetchLive,
  clearCaches,
  parseLiveText,
  fetchEpg,
  parseXmltv,
  parseXmltvTime,
  matchXmltv,
  resolveProxyLive,
};
