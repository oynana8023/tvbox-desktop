'use strict';

const { requestText } = require('./http');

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
      const comma = lastCommaOutsideQuotes(line);
      let name = (comma >= 0 ? line.slice(comma + 1) : line.replace(/^#EXTINF[^,]*,?/i, '')).trim() || '未命名';
      // 部分源把频道名写成 ,"名字"：去掉包裹引号，否则列表里出现一对杂引号
      if (
        name.length > 1 &&
        ((name.startsWith('"') && name.endsWith('"')) || (name.startsWith("'") && name.endsWith("'")))
      ) {
        name = name.slice(1, -1).trim() || '未命名';
      }
      pending = { name, group: (gm && gm[1].trim()) || '其他' };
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
      g.channels.push({ name: pending.name, url, headers: { ...pendingHeaders, ...headers } });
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
}

module.exports = { fetchLive, clearCaches, parseLiveText, splitOpts };
