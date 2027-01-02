'use strict';

const { requestText } = require('./http');

/* ---------------- 网址拼接 ---------------- */

function buildUrl(site, query) {
  const api = String(site.api || '').trim();
  if (!api) throw new Error('站点未配置 api');
  let u;
  try {
    u = new URL(api);
  } catch (_) {
    throw new Error('站点 api 地址无效: ' + api);
  }
  // 兼容部分站点把参数写在路径里的写法（api.php/provide/vod/?ac=list）
  for (const [k, v] of Object.entries(query || {})) {
    if (v === undefined || v === null || v === '') continue;
    u.searchParams.set(k, String(v));
  }
  return u.toString();
}

function siteTimeout(site, fallback) {
  if (site && site.timeout) return Math.max(1000, site.timeout * 1000);
  return fallback;
}

function requestHeaders(site) {
  const headers = {};
  if (site && site.header && typeof site.header === 'object') {
    for (const [k, v] of Object.entries(site.header)) {
      if (v != null) headers[k] = String(v);
    }
  }
  if (site && site.ua) headers['User-Agent'] = site.ua;
  if (site && site.referer) headers.Referer = site.referer;
  else if (!Object.keys(headers).some((k) => k.toLowerCase() === 'referer')) {
    try {
      headers.Referer = new URL(site.api).origin + '/';
    } catch (_) {}
  }
  return headers;
}

/* 站点 ext 为网址时先取回内容（TVBox 的 getFixUrl 行为）；按网址缓存 10 分钟 */
const extCache = new Map();
const EXT_TTL = 10 * 60 * 1000;

async function resolveExt(site, timeout = 10000) {
  const raw = String((site && site.ext) || '').trim();
  if (!/^https?:\/\//i.test(raw)) return raw;
  const hit = extCache.get(raw);
  if (hit && Date.now() - hit.ts < EXT_TTL) return hit.text;
  const res = await requestText(raw, { timeout: siteTimeout(site, timeout) });
  if (res.status >= 400) throw new Error(`站点扩展配置拉取失败：HTTP ${res.status}`);
  const text = String(res.text || '').trim();
  if (!text) return raw;
  if (extCache.size >= 40) extCache.delete(extCache.keys().next().value);
  extCache.set(raw, { ts: Date.now(), text });
  return text;
}

/** 筛选条件编码：type 4 的 ext 参数（标准 Base64 / URL-safe Base64 两种写法） */
function encodeExtFilters(filters, variant = 'std') {
  const json = JSON.stringify(filters && typeof filters === 'object' ? filters : {});
  let b64 = Buffer.from(json, 'utf8').toString('base64');
  if (variant === 'urlsafe') b64 = b64.replace(/\+/g, '-').replace(/\//g, '_');
  return b64;
}

/** 部分配置把筛选器声明写在 ext（或其指向的网址内容）里：数组或 {filters:[...]} */
function parseExtFilters(extText, typeId = '') {
  const s = String(extText || '').trim();
  if (!s || !/^[{[]/.test(s)) return [];
  let j;
  try { j = JSON.parse(s); } catch (_) { return []; }
  if (Array.isArray(j)) return normalizeFilters(j, typeId);
  if (j && typeof j === 'object') {
    if (Array.isArray(j.filters)) return normalizeFilters(j.filters, typeId);
    if (Array.isArray(j.filter)) return normalizeFilters(j.filter, typeId);
  }
  return [];
}

async function extFiltersFor(site, typeId = '') {
  const raw = String((site && site.ext) || '').trim();
  if (!raw) return [];
  let text = raw;
  if (/^https?:\/\//i.test(raw)) {
    try { text = await resolveExt(site); } catch (_) { return []; }
  }
  return parseExtFilters(text, typeId);
}

async function requestApi(site, query, timeout = 12000) {
  const isRemote = site.kind === 'cms-json-remote';
  const params = { ...(query || {}) };
  const rawExt = String(site.ext || '').trim();
  if (isRemote) {
    // type 4（FongMi SiteApi）：每次请求都带 extend = 站点扩展（网址先取回内容）
    const extText = await resolveExt(site, timeout);
    if (extText) params.extend = extText;
  } else if (/^https?:\/\//i.test(rawExt)) {
    // type 0/1 的 ext 是网址时同样先取回内容再附带（getFixUrl）
    const extText = await resolveExt(site, timeout);
    if (extText) params.extend = extText;
  }
  const optBase = { headers: requestHeaders(site), timeout: siteTimeout(site, timeout) };
  // 扩展配置过长时改用表单 POST（SiteApi：extend.length > 1000 走 POST）
  if (isRemote && String(params.extend || '').length > 1000) {
    const body = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v === undefined || v === null || v === '') continue;
      body.set(k, String(v));
    }
    const form = body.toString();
    const api = String(site.api || '').trim();
    let apiUrl;
    try { apiUrl = new URL(api).toString(); } catch (_) { throw new Error('站点 api 地址无效: ' + api); }
    const res = await requestText(apiUrl, {
      ...optBase,
      method: 'POST',
      headers: {
        ...optBase.headers,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'Content-Length': Buffer.byteLength(form),
      },
      body: form,
    });
    if (res.status >= 400) throw new Error(`站点返回 HTTP ${res.status}`);
    return res.text;
  }
  const res = await requestText(buildUrl(site, params), optBase);
  if (res.status >= 400) throw new Error(`站点返回 HTTP ${res.status}`);
  return res.text;
}

/* ---------------- 数据归一化 ---------------- */

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (m, d) => {
      const n = Number(d);
      return n > 0 && n < 0x10000 ? String.fromCharCode(n) : m;
    })
    .replace(/&#x([0-9a-f]+);/gi, (m, h) => {
      const n = parseInt(h, 16);
      return n > 0 && n < 0x10000 ? String.fromCharCode(n) : m;
    });
}

function cleanText(s) {
  return decodeEntities(String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function absUrl(site, raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (s.startsWith('//')) s = 'https:' + s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return s;
  try {
    const base = new URL(site.api);
    return new URL(s, s.startsWith('/') ? base.origin : base).toString();
  } catch (_) {
    return s;
  }
}

function normalizeVod(v, site) {
  const id = v.vod_id ?? v.id ?? '';
  return {
    site: site.key,
    siteName: site.name,
    vod_id: String(id),
    vod_name: cleanText(v.vod_name ?? v.name ?? ''),
    vod_pic: absUrl(site, v.vod_pic ?? v.pic ?? ''),
    vod_remarks: cleanText(v.vod_remarks ?? v.note ?? ''),
    vod_year: String(v.vod_year ?? v.year ?? ''),
    vod_area: String(v.vod_area ?? v.area ?? ''),
    vod_actor: cleanText(v.vod_actor ?? v.actor ?? ''),
    vod_director: cleanText(v.vod_director ?? v.director ?? ''),
    vod_content: cleanText(v.vod_content ?? v.des ?? ''),
    type_name: String(v.type_name ?? v.type ?? ''),
  };
}

function normalizePlayUrl(site, raw, allowOpaque = false) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  // type 4（SiteApi）的剧集可能是「不透明 id」（原样回传给站点 play 接口），只保留安全字符
  if (allowOpaque && !s.startsWith('//')) {
    const opaque = /^(?:play|vod|episode|ep|id):/i.test(s) || !/^[a-z][a-z0-9+.-]*:/i.test(s);
    if (opaque && /^[\w.:~=?&%+\-/@]{1,512}$/.test(s)) return s;
  }
  // 其余情况只接受可解析为 http(s) 的地址，过滤 javascript: 等异常值
  const u = absUrl(site, raw);
  return /^https?:\/\//i.test(u) ? u : '';
}

function splitPlayUrls(v, site) {
  const allowOpaque = !!(site && site.kind === 'cms-json-remote');
  const froms = String(v.vod_play_from ?? v.play_from ?? '').split('$$$');
  const urls = String(v.vod_play_url ?? v.play_url ?? v.playUrl ?? '').split('$$$');
  const sources = [];
  urls.forEach((block, i) => {
    if (!block) return;
    const episodes = block
      .split('#')
      .filter(Boolean)
      .map((seg, idx) => {
        const pos = seg.indexOf('$');
        if (pos === -1) {
          return { name: `第${idx + 1}集`, url: normalizePlayUrl(site, seg, allowOpaque) };
        }
        const name = cleanText(seg.slice(0, pos)) || `第${idx + 1}集`;
        const url = normalizePlayUrl(site, seg.slice(pos + 1), allowOpaque);
        return { name, url };
      })
      .filter((e) => e.url);
    if (episodes.length) {
      sources.push({
        name: String(froms[i] || `线路${i + 1}`).replace(/[#\s]+/g, ' ').trim() || `线路${i + 1}`,
        episodes,
      });
    }
  });
  return sources;
}

/* ---------------- XML（type 0） ---------------- */

function cdata(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[/g, '')
    .replace(/\]\]>/g, '')
    .trim();
}

function parseXmlDocument(text) {
  const classes = [];
  const classBlock = text.match(/<class>([\s\S]*?)<\/class>/);
  if (classBlock) {
    const re = /<ty\b[^>]*\bid=["']([^"']+)["'][^>]*>([\s\S]*?)<\/ty>/g;
    let m;
    while ((m = re.exec(classBlock[1]))) {
      classes.push({ type_id: m[1], type_name: cdata(m[2]) });
    }
  }

  const videos = [];
  const videoRe = /<video>([\s\S]*?)<\/video>/g;
  let vm;
  while ((vm = videoRe.exec(text))) {
    const block = vm[1];
    const pick = (tag) => {
      const mm = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
      return mm ? cdata(mm[1]) : '';
    };
    const id = pick('id');
    const name = pick('name');
    if (!id && !name) continue;
    videos.push({
      vod_id: id,
      vod_name: name,
      vod_pic: pick('pic'),
      vod_remarks: pick('note'),
      vod_year: pick('year'),
      vod_area: pick('area'),
      vod_actor: pick('actor'),
      vod_director: pick('director'),
      vod_content: pick('des'),
      type_name: pick('type'),
      vod_play_from: '',
      vod_play_url: '',
    });
  }

  const pageInfo = {
    page: Number((text.match(/<list\b[^>]*\bpage=["'](\d+)["']/) || [])[1] || 1),
    pagecount: Number((text.match(/<list\b[^>]*\bpagecount=["'](\d+)["']/) || [])[1] || 1),
  };

  return { classes, filters: [], videos, ...pageInfo };
}

/* ---------------- JSON（type 1 / 4） ---------------- */

function parseJsonPayload(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '').trim();
  // 采集站常用 18~19 位雪花 ID，JSON.parse 会按 IEEE754 丢精度
  // （644325035619647976 → 644325035619648000），导致详情 ids= 查不到影片。
  // 解析前先把长整数字段加引号，完整保留原始数字字符串。
  const safe = clean.replace(/("(?:vod_id|id)"\s*:\s*)(\d{16,})(?=\s*[,}])/g, '$1"$2"');
  let data;
  try {
    data = JSON.parse(safe);
  } catch (e) {
    // 部分采集站用纯文本直接说明限制（如「暂不支持搜索」），不要误报为 JSON 损坏
    if (clean && clean.length <= 120 && !/[<{[]/.test(clean) && !/\n/.test(clean)) {
      throw new Error('站点提示：' + clean);
    }
    throw new Error('站点返回的不是合法 JSON');
  }
  if (Array.isArray(data)) data = { list: data };
  // 部分采集站多包一层 {"code":1,"data":{...}}，极少数多包两层
  let payload = data;
  for (let i = 0; i < 2 && payload && typeof payload === 'object' && payload.data && typeof payload.data === 'object'; i++) {
    payload = payload.data;
  }
  return { data, payload };
}

function parseJsonDocument(text, typeId = '') {
  const { data, payload } = parseJsonPayload(text);
  // {"code":1,"data":[...]} 这种把 list 直接放在 data 里的写法
  const rawClasses = payload.class || data.class || [];
  const classes = (Array.isArray(rawClasses) ? rawClasses : []).map((c) => ({
    type_id: String(c?.type_id ?? c?.id ?? ''),
    type_name: String(c?.type_name ?? c?.name ?? ''),
  }));
  const rawFilters = payload.filters ?? data.filters ?? [];
  const list = Array.isArray(payload)
    ? payload
    : payload.list || data.list || payload.videos || data.videos || [];
  const videos = Array.isArray(list) ? list : list && typeof list === 'object' ? [list] : [];
  return {
    classes,
    filters: normalizeFilters(rawFilters, typeId),
    videos,
    page: Number(payload.page || data.page || 1),
    pagecount: Number(payload.pagecount || data.pagecount || 1),
  };
}

/** 采集站声明的筛选器（苹果 CMS：{key,name,value:[{n,v}]}）→ 归一为有限长度的安全结构
 *  type 4 / 蜘蛛结果里的 filters 是按分类 id 分组的地图：{ "1": [...] , "2": [...] }，按当前分类取对应声明 */
function normalizeFilters(raw, typeId = '') {
  let list = raw;
  if (!Array.isArray(raw)) {
    list = [];
    if (raw && typeof raw === 'object') {
      const id = String(typeId == null ? '' : typeId);
      if (id && Array.isArray(raw[id])) list = raw[id];
      else {
        const arrays = Object.keys(raw).filter((k) => Array.isArray(raw[k]));
        list = arrays.length === 1 ? raw[arrays[0]] : [];
      }
    }
  }
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const f of list.slice(0, 16)) {
    if (!f || typeof f !== 'object') continue;
    const key = String(f.key ?? '').trim();
    if (!key || key.length > 24 || !FILTER_KEY_RE.test(key) || RESERVED_QUERY.has(key.toLowerCase()) || seen.has(key)) continue;
    const arr = Array.isArray(f.value) ? f.value : Array.isArray(f.values) ? f.values : [];
    const values = [];
    for (const it of arr.slice(0, 80)) {
      const v = String((it && typeof it === 'object' ? (it.v ?? it.value ?? '') : it ?? '')).trim().slice(0, 40);
      const n = String((it && typeof it === 'object' ? (it.n ?? it.name ?? v) : it ?? '')).trim().slice(0, 40);
      if (!v || !n) continue;
      if (values.some((x) => x.v === v)) continue;
      values.push({ n, v });
    }
    if (!values.length) continue;
    seen.add(key);
    out.push({ key, name: String(f.name ?? key).trim().slice(0, 24) || key, values });
  }
  return out;
}

/* ---------------- 对外接口 ---------------- */

function isXml(text) {
  return /^\s*<\?xml|^\s*<rss/i.test(text);
}

function parseDocument(site, text, typeId = '') {
  if (site.kind === 'cms-xml' || isXml(text)) return parseXmlDocument(text);
  return parseJsonDocument(text, typeId);
}

/* 分类列表单独缓存：CMS 的 ac=videolist 通常不返回 class，需要 ac=list */
const classCache = new Map();
const CLASS_TTL = 10 * 60 * 1000;

/* 分类结果短缓存：来回切标签 / 试筛选条件时不必每次重新打源站 */
const resultCache = new Map();
const RESULT_TTL = 45 * 1000;
const RESULT_MAX = 160;

/* 允许透传给采集接口的筛选字段（防止外部参数覆盖 ac / wd 等关键参数）
 * 除了常见的 area / year / order / lang，采集站还会在分类响应里声明各自的筛选器键（如 class / genre），
 * 这里按白名单正则放行「安全键名 + 长度受限的值」，所有协议保留字一律拒绝覆盖。 */
const FILTER_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,23}$/;
const RESERVED_QUERY = new Set(['ac', 'at', 'wd', 'ids', 't', 'pg', 'page', 'limit', 'token', 'refresh', 'from', 'out']);
const FILTER_MAX = 8;
const FILTER_VALUE_MAX = 40;

/** 去掉控制字符（\t \n 等也视为非法输入），避免把控制符拼进下游请求参数 */
function stripControl(s) {
  let out = '';
  for (const ch of String(s || '')) {
    const code = ch.codePointAt(0);
    if (code < 0x20 || code === 0x7f) continue;
    out += ch;
  }
  return out;
}

function cleanFilters(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  let n = 0;
  for (const k of Object.keys(input)) {
    if (n >= FILTER_MAX) break;
    if (!FILTER_KEY_RE.test(k) || RESERVED_QUERY.has(k.toLowerCase())) continue;
    const v = input[k];
    if (v === undefined || v === null || typeof v === 'object') continue;
    const s = stripControl(v).trim();
    if (!s || s.length > FILTER_VALUE_MAX) continue;
    out[k] = s;
    n++;
  }
  return out;
}

function filterKey(filters) {
  return Object.keys(filters || {})
    .filter((k) => filters[k])
    .sort()
    .map((k) => `${k}=${filters[k]}`)
    .join('&');
}

function resultCacheGet(key) {
  const hit = resultCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > RESULT_TTL) {
    resultCache.delete(key);
    return null;
  }
  return hit.data;
}

function resultCacheSet(key, data) {
  if (resultCache.size >= RESULT_MAX) {
    const first = resultCache.keys().next().value;
    resultCache.delete(first);
  }
  resultCache.set(key, { ts: Date.now(), data });
}

/** 比较筛选前后的结果是否一样：一样说明这个源忽略了筛选参数 */
function resultSignature(data) {
  const ids = (data.videos || [])
    .slice(0, 8)
    .map((v) => v.vod_id)
    .join(',');
  return `${data.page}|${data.pagecount}|${(data.videos || []).length}|${ids}`;
}

async function getClasses(site, timeout) {
  const ck = `${site.key}|${site.api}`;
  const hit = classCache.get(ck);
  if (hit && Date.now() - hit.ts < CLASS_TTL) return hit.classes;
  try {
    const text = await requestApi(site, { ac: 'list', pg: 1 }, timeout);
    const doc = parseDocument(site, text);
    const classes = doc.classes
      .map((c) => ({ type_id: String(c.type_id ?? ''), type_name: cleanText(c.type_name ?? '') }))
      .filter((c) => c.type_id || c.type_name);
    classCache.set(ck, { ts: Date.now(), classes });
    return classes;
  } catch (_) {
    return [];
  }
}

/** 站点首页/分类：返回分类与第一页数据；videolist 已带分类时不再多打一次 ac=list */
async function fetchHome(site) {
  const isRemote = site.kind === 'cms-json-remote';
  const ck = `home|${site.key}|${site.api}|${site.kind || ''}`;
  const cached = resultCacheGet(ck);
  if (cached) return cached;
  const timeout = siteTimeout(site, 12000);
  // type 4（SiteApi）首页固定请求 filter=true；type 0/1 走 ac=videolist
  const text = await requestApi(site, isRemote ? { filter: 'true' } : { ac: 'videolist', pg: 1 }, timeout);
  const doc = parseDocument(site, text);
  const classes = doc.classes.length ? doc.classes : await getClasses(site, timeout);
  let videos = doc.videos.map((v) => normalizeVod(v, site));
  let filters = doc.filters || [];
  if (!filters.length) filters = await extFiltersFor(site);
  // type 4 的首页响应常常只声明分类与筛选器、不带片单：取第一个分类补一页，避免首页空白
  if (!videos.length && isRemote && classes.length) {
    try {
      const first = await fetchCategory(site, classes[0].type_id, 1, {});
      videos = first.videos || [];
    } catch (_) {}
  }
  const out = { classes, filters, videos, page: doc.page, pagecount: doc.pagecount };
  resultCacheSet(ck, out);
  return out;
}

function normalizeCategory(site, text, typeId = '') {
  const doc = parseDocument(site, text, typeId);
  return {
    classes: doc.classes,
    filters: doc.filters || [],
    videos: doc.videos.map((v) => normalizeVod(v, site)),
    page: doc.page,
    pagecount: doc.pagecount,
  };
}

/** 按站点类型构造分类请求：type 4 用 Base64(JSON) 的 ext 参数；type 1 额外附 f=JSON */
async function requestCategoryText(site, t, page, filters) {
  if (site.kind === 'cms-json-remote') {
    const q = { ac: 'detail', t, pg: page, ext: encodeExtFilters(filters, 'std') };
    try {
      return await requestApi(site, q);
    } catch (e) {
      // 少数 type 4 服务端按 URL-safe Base64 解码筛选值：失败后换一种编码重试一次
      if (!Object.keys(filters || {}).length) throw e;
      return requestApi(site, { ...q, ext: encodeExtFilters(filters, 'urlsafe') });
    }
  }
  const q = { ac: 'videolist', t, pg: page, ...filters };
  // FongMi 对 type 1 会把当前筛选 JSON 放进 f 参数；同时保留扁平键，兼容只认键名的采集站
  if (site.kind === 'cms-json' && Object.keys(filters || {}).length) q.f = JSON.stringify(filters);
  return requestApi(site, q);
}

async function categoryData(site, t, text) {
  const data = normalizeCategory(site, text, t);
  if (!data.filters.length) {
    const ef = await extFiltersFor(site, t);
    if (ef.length) data.filters = ef;
  }
  return data;
}

/**
 * 站点分类。部分采集接口（多为苹果 CMS）支持按 area / year / order / lang 过滤，
 * 但各家实现不一：不支持时会原样返回全部结果。这里把「筛选后」与「不筛选」
 * 各取一次做比较，明确告诉前端这个源到底支不支持，避免用户点了筛选却毫无变化。
 */
async function fetchCategory(site, t, pg = 1, rawFilters = {}) {
  const page = Math.max(1, Math.min(9999, Math.floor(Number(pg)) || 1));
  const filters = cleanFilters(rawFilters);
  const fk = filterKey(filters);
  const baseKey = `${site.key}|${site.api}|${site.kind || ''}|${t}|${page}|`;
  const ck = `${baseKey}${fk}`;
  const cached = resultCacheGet(ck);
  if (cached) return cached;

  if (!fk) {
    const data = await categoryData(site, t, await requestCategoryText(site, t, page, {}));
    resultCacheSet(ck, data);
    return data;
  }

  // 只有排序变化时不做能力判断（排序是否生效不能靠「结果集合是否一样」来判断）
  const structural = Object.keys(filters).some((k) => k !== 'order');
  if (!structural) {
    const data = await categoryData(site, t, await requestCategoryText(site, t, page, filters));
    data.filter = { queried: true, supported: null };
    resultCacheSet(ck, data);
    return data;
  }

  const baseCached = resultCacheGet(baseKey);
  const basePromise = baseCached
    ? Promise.resolve(baseCached)
    : requestCategoryText(site, t, page, {}).then((txt) => categoryData(site, t, txt));
  const [fr, br] = await Promise.allSettled([
    requestCategoryText(site, t, page, filters).then((txt) => categoryData(site, t, txt)),
    basePromise,
  ]);

  if (fr.status !== 'fulfilled') {
    if (br.status === 'fulfilled') {
      const base = br.value;
      const data = { ...base, filter: { queried: true, supported: false } };
      resultCacheSet(ck, data);
      return data;
    }
    throw fr.reason || br.reason;
  }

  const data = fr.value;
  const base = br.status === 'fulfilled' ? br.value : null;
  if (base && !baseCached) resultCacheSet(baseKey, base);
  const supported = base ? resultSignature(base) !== resultSignature(data) : null;
  data.filter = { queried: true, supported };
  resultCacheSet(ck, data);
  return data;
}

/* 搜索能力探测缓存：部分采集站禁用搜索（返回「暂不支持搜索」）或忽略 wd 固定返回默认列表。
 * 识别后静默返回空结果，避免每次搜索刷屏报错或给用户错误结果。 */
const searchSupport = new Map(); // api -> { supported: boolean, lastWd: string, lastIds: string }
const SEARCH_SUPPORT_TTL = 10 * 60 * 1000;

function markSearchUnsupported(site) {
  if (!site || !site.api) return;
  searchSupport.set(site.api, { supported: false, ts: Date.now() });
}

async function search(site, wd) {
  const api = site && site.api;
  const cached = api && searchSupport.get(api);
  if (cached && cached.supported === false && Date.now() - (cached.ts || 0) < SEARCH_SUPPORT_TTL) {
    return { videos: [] };
  }
  let text;
  try {
    const query = site.kind === 'cms-json-remote' ? { wd, quick: 'false' } : { ac: 'videolist', wd, pg: 1 };
    text = await requestApi(site, query);
  } catch (e) {
    if (/HTTP 403/.test(e.message)) throw new Error('站点返回 HTTP 403（源站风控，禁止访问）');
    throw e;
  }
  let doc;
  try {
    doc = parseDocument(site, text);
  } catch (e) {
    if (/不支持搜索/.test(e.message)) {
      markSearchUnsupported(site);
      throw new Error('该站不支持搜索（源站限制）');
    }
    throw e;
  }
  const videos = doc.videos.map((v) => normalizeVod(v, site));
  const ids = videos.map((v) => String(v.vod_id)).join(',');
  if (cached && cached.lastWd && cached.lastWd !== wd && cached.lastIds && ids && ids === cached.lastIds) {
    // 不同关键词返回完全相同的列表 → 该站忽略 wd，搜索结果不可信
    markSearchUnsupported(site);
    return { videos: [] };
  }
  if (api && videos.length) {
    searchSupport.set(api, { supported: true, lastWd: wd, lastIds: ids, ts: Date.now() });
  }
  return { videos };
}

async function detail(site, id) {
  const query = site.kind === 'cms-json-remote' ? { ac: 'detail', ids: id } : { ac: 'videolist', ids: id };
  const text = await requestApi(site, query);
  const doc = parseDocument(site, text);
  const raw = doc.videos && doc.videos[0];
  if (!raw) throw new Error('站点未返回详情');
  const v = normalizeVod(raw, site);
  let sources = splitPlayUrls(raw, site);

  // XML 站点的播放地址在 <dl><dd flag="..."></dd></dl> 里，parseXmlDocument 未取，这里兜底
  if (!sources.length) {
    const ddBlocks = Array.from(text.matchAll(/<dd\b[^>]*flag=["']([^"']*)["'][^>]*>([\s\S]*?)<\/dd>/g));
    if (ddBlocks.length) {
      const froms = ddBlocks.map((m) => m[1]);
      const urls = ddBlocks.map((m) => decodeEntities(cdata(m[2]).replace(/<[^>]+>/g, '')));
      const fake = { vod_play_from: froms.join('$$$'), vod_play_url: urls.join('$$$') };
      sources = splitPlayUrls(fake, site);
    }
  }

  return { ...v, sources };
}

/**
 * type 4（SiteApi）播放接口：GET api?play=<集地址/不透明 id>&flag=<线路>&extend=<扩展>
 * 返回 JSON：{ parse: 0|1, url, header, flag }
 */
async function playContent(site, flag, id) {
  const text = await requestApi(site, { play: id, flag: flag || '' });
  const { payload } = parseJsonPayload(text);
  const obj = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
  const rawUrl = String(obj.url || obj.playUrl || obj.play_url || '').trim();
  if (!rawUrl) throw new Error('站点播放接口未返回播放地址');
  const url = absUrl(site, rawUrl);
  if (!/^https?:\/\//i.test(url)) throw new Error('站点播放接口返回的地址无效');
  const headers = {};
  const rawHdr = obj.header || obj.headers;
  if (rawHdr && typeof rawHdr === 'object') {
    for (const [k, v] of Object.entries(rawHdr)) {
      const name = String(k).replace(/[^\w-]/g, '');
      const val = String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, 2048);
      if (name && val) headers[name] = val;
    }
  }
  if (/^https?:\/\//i.test(String(obj.referer || ''))) headers.Referer = String(obj.referer);
  const parse = obj.parse === undefined || obj.parse === null || obj.parse === '' ? null : Number(obj.parse);
  return { url, headers, parse: Number.isFinite(parse) ? parse : null, flag: String(obj.flag || flag || '') };
}

function clearCaches() {
  classCache.clear();
  resultCache.clear();
  searchSupport.clear();
  extCache.clear();
}

module.exports = {
  fetchHome,
  fetchCategory,
  search,
  detail,
  playContent,
  buildUrl,
  clearCaches,
  cleanFilters,
  normalizeFilters,
  normalizeVod,
  splitPlayUrls,
  cleanText,
  parseDocument,
  encodeExtFilters,
  parseExtFilters,
};
