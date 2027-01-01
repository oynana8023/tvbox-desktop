'use strict';

/**
 * TVBox / CatVod 爬虫蜘蛛（type 3）运行时调度层
 * 统一承载：
 *  - drpy2 / drpy.min.js / 自定义 JS 规则（内置 Node vm 沙箱，零外部依赖）
 *  - csp_* / spider.jar（Java 桥接 + 自动 dex2jar 转换 + Android 兼容 stub）
 *  - .py 蜘蛛（Python 桥接）
 * 输出与 server/cms.js 完全一致的数据结构，供 /api/site/* 直接使用。
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { requestText } = require('../http');
const { normalizeVod, splitPlayUrls, cleanText } = require('../cms');
const { createHostEnv, hostStats } = require('./host');
const javaBridge = require('./java-bridge');

const ENGINE_DIR = __dirname.replace(/app\.asar([/\\])/, 'app.asar.unpacked$1');
const INSTANCE_LIMIT = 60;
const instances = new Map();
const ruleCache = new Map();
const resultCache = new Map();
const RULE_TTL = 5 * 60 * 1000;
const RESULT_TTL = { home: 60000, category: 30000, search: 30000, detail: 60000, play: 60000 };
const RESULT_MAX = 200;

let enginePromise = null;

function cacheGet(key) {
  const hit = resultCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > hit.ttl) {
    resultCache.delete(key);
    return null;
  }
  return hit.data;
}

function cacheSet(key, data, ttl) {
  if (resultCache.size >= RESULT_MAX) resultCache.delete(resultCache.keys().next().value);
  resultCache.set(key, { ts: Date.now(), data, ttl });
}

function clearCaches() {
  resultCache.clear();
  ruleCache.clear();
  const { clearCache } = require('./host');
  clearCache();
}

/** 加载 drpy2 引擎代码一次：core-lite ESM 导入 + 恢复原生 WebAssembly + 生成 IIFE 模板 */
async function getEngine() {
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    const nativeWasm = globalThis.WebAssembly;
    const nativeTE = globalThis.TextEncoder;
    const nativeTD = globalThis.TextDecoder;
    try {
      const core = await import(path.join(ENGINE_DIR, 'drpy-core-lite.min.mjs'));
      globalThis.WebAssembly = nativeWasm;
      globalThis.TextEncoder = nativeTE;
      globalThis.TextDecoder = nativeTD;

      let code = fs.readFileSync(path.join(ENGINE_DIR, 'drpy2.mjs'), 'utf8');
      code = code.replace(/^import\{[^}]+\}from"\.\/drpy-core-lite\.min\.mjs";/,
        'const {cheerio,CryptoJS,模板,gbkTool,JSEncrypt,NODERSA,pako,jinja} = globalThis.__DRPY_CORE__;');
      code = code.replace(/export default\{runMain:/, 'globalThis.__DRPY__ = {runMain:');
      return { core, code };
    } catch (e) {
      // 一次加载失败不能把 enginePromise 永久钉死在 rejected 上，下次调用重试
      enginePromise = null;
      throw e;
    }
  })();
  return enginePromise;
}

function resolveRef(base, ref) {
  const r = String(ref || '').trim();
  if (!r) return '';
  if (/^https?:\/\//i.test(r) || fs.existsSync(r)) return r;
  const b = String(base || '').trim();
  if (/^https?:\/\//i.test(b)) {
    try { return new URL(r, b).href; } catch (_) {}
  } else if (b && fs.existsSync(b)) {
    const p = path.resolve(path.dirname(b), r.replace(/^\.\//, ''));
    if (fs.existsSync(p)) return p;
  }
  return r;
}

async function loadText(ref) {
  if (!ref) return '';
  if (/^https?:\/\//i.test(ref)) {
    const hit = ruleCache.get(ref);
    if (hit && Date.now() - hit.ts < RULE_TTL) return hit.text;
    const r = await requestText(ref, { timeout: 15000 });
    if (r.status >= 400 || !r.text) throw new Error(`拉取蜘蛛规则失败 (HTTP ${r.status})`);
    if (ruleCache.size >= 60) ruleCache.delete(ruleCache.keys().next().value);
    ruleCache.set(ref, { ts: Date.now(), text: r.text });
    return r.text;
  }
  if (fs.existsSync(ref)) return fs.readFileSync(ref, 'utf8');
  throw new Error('蜘蛛规则不存在: ' + ref);
}

function isEngineScript(api) {
  return /(?:drpy2?|alist|lf_|js0|js1|鸭子|drpy3)(?:\.min)?\.js(?:\?|$)/i.test(api) || /^\.\/lib\/.+\.js$/i.test(api);
}

function isInlineRule(text) {
  const s = String(text || '').trim();
  if (!s || /^https?:\/\//i.test(s) || /^file:\/\//i.test(s)) return false;
  return s.startsWith('{') || /^(var|let|const)\s+rule\s*=/i.test(s) || /^rules?\s*=/i.test(s);
}

/** 构造 CSP 站点的 init 扩展参数；Bili 系需要 {"json": "<配置URL>", "cookie": "..."} */
function normalizeCspExt(ext, configUrl) {
  const raw = String(ext || '').trim();
  if (!raw) return '';
  if (raw.startsWith('{')) return raw;
  const abs = resolveRef(configUrl, raw);
  if (/\.json(?:\?|$)/i.test(abs)) return JSON.stringify({ json: abs, cookie: '' });
  return abs;
}

function pickJar(site, cfg) {
  const own = String(site.jar || '').trim();
  if (own) return resolveRef(site.configUrl || cfg?.configUrl || '', own);
  // 顶层 spider 字段即 spider.jar；不少订阅将其伪装为 .txt 以绕过 CDN，按魔数识别
  const top = String(cfg?.spider || '').trim();
  if (top && (/^https?:\/\//i.test(top) || /\.jar|\.txt|\.dex/i.test(top))) {
    return resolveRef(cfg?.configUrl || site.configUrl || '', top);
  }
  return '';
}

/** 获取或创建站点蜘蛛执行实例 */
async function getInstance(site, cfg) {
  const api = String(site.api || '').trim();
  const base = site.configUrl || cfg?.configUrl || '';
  const cacheKey = `${site.key}|${api}|${site.ext || ''}|${site.jar || ''}|${cfg?.spider || ''}|${base}`;
  const hit = instances.get(cacheKey);
  if (hit) {
    hit.ts = Date.now();
    return hit;
  }
  let inst;

  if (/^csp_/i.test(api)) {
    const jarUrl = pickJar(site, cfg);
    if (!jarUrl) throw new Error('该 CSP 站点没有配置 spider.jar');
    inst = {
      type: 'jar',
      api,
      ext: normalizeCspExt(site.ext, base),
      jarUrl,
      siteKey: site.key,
    };
    // 先验证 jar 与 Java 可用性，尽早给出清晰错误
    await javaBridge.ensureJar(jarUrl);
  } else if (/\.py(?:\?|$)/i.test(api)) {
    inst = { type: 'py', api: resolveRef(base, api), ext: String(site.ext || ''), siteKey: site.key };
  } else if (/\.jar(?:\?|;|$)/i.test(api)) {
    inst = { type: 'jar', api: String(site.ext || ''), ext: String(site.ext || ''), jarUrl: resolveRef(base, api), siteKey: site.key };
    await javaBridge.ensureJar(inst.jarUrl);
  } else {
    // JS 规则：api 指向引擎脚本（drpy2.min.js 等）时，规则取 ext；否则 api 本身就是规则
    let ruleRef = '';
    if (isEngineScript(api)) {
      ruleRef = String(site.ext || '').trim();
      if (!ruleRef && site.jar) {
        inst = { type: 'jar', api: '', ext: '', jarUrl: resolveRef(base, site.jar), siteKey: site.key };
        await javaBridge.ensureJar(inst.jarUrl);
      } else if (!ruleRef) {
        throw new Error('该 JS 蜘蛛站点未提供规则文件（ext）');
      }
    } else {
      ruleRef = api;
    }
    // 内联源码
    if (isInlineRule(ruleRef)) {
      inst = { type: 'drpy', source: ruleRef };
    } else {
      const abs = resolveRef(base, ruleRef);
      const src = await loadText(abs);
      inst = { type: 'drpy', source: src };
    }
    if (inst.type === 'drpy') {
      const engine = await getEngine();
      const sandbox = vm.createContext({
        ...createHostEnv({ key: site.key, store: sharedStore, proxyBase: '' }),
        __DRPY_CORE__: engine.core,
      });
      vm.runInContext(engine.code, sandbox, { filename: 'drpy2.js' });
      const drpy = sandbox.__DRPY__;
      drpy.init(inst.source);
      inst.drpy = drpy;
      inst.sandbox = sandbox;
    }
  }

  instances.set(cacheKey, inst);
  if (instances.size > INSTANCE_LIMIT) {
    const oldest = instances.keys().next().value;
    instances.delete(oldest);
  }
  return inst;
}

const sharedStore = new Map();

function clearInstances() {
  instances.clear();
  clearCaches();
}

/* ---------------- 归一化输出 ---------------- */

function asJson(str, fallback = {}) {
  if (str == null) return fallback;
  if (typeof str === 'object') return str;
  try { return JSON.parse(String(str)); } catch (_) { return fallback; }
}

function normVodList(list, site) {
  return (Array.isArray(list) ? list : [])
    .filter((v) => v && typeof v === 'object')
    .map((v) => normalizeVod(v, site));
}

function normClasses(arr) {
  return (Array.isArray(arr) ? arr : [])
    .filter((c) => c && typeof c === 'object')
    .map((c) => ({ type_id: String(c.type_id ?? c.type ?? ''), type_name: cleanText(c.type_name ?? c.name ?? '') }))
    .filter((c) => c.type_id || c.type_name);
}

function normFilters(raw) {
  if (!raw || typeof raw !== 'object') return {};
  if (Array.isArray(raw)) return { '': raw };
  return raw;
}

function normResult(data, site) {
  const o = asJson(data);
  const box = o && typeof o === 'object' && o.data && typeof o.data === 'object' ? o.data : o;
  const classes = normClasses(box.class || box.classes || o.class || o.classes);
  const filters = normFilters(box.filters || box.filter || o.filters || o.filter);
  const videos = normVodList(box.list || box.videos || o.list || o.videos, site);
  const page = Number(box.page || o.page) || 1;
  const pagecount = Number(box.pagecount || o.pagecount || box.total_page || o.total_page) || 1;
  return { classes, filters, videos, page, pagecount };
}

function normDetail(data, site) {
  const o = asJson(data);
  const box = o && typeof o === 'object' && o.data && typeof o.data === 'object' ? o.data : o;
  const list = Array.isArray(box.list) ? box.list : Array.isArray(o.list) ? o.list : box.vod ? [box.vod] : o.vod ? [o.vod] : [];
  const raw = list.find((x) => x && typeof x === 'object') || (box && typeof box === 'object' ? box : {});
  const v = normalizeVod(raw, site);
  let sources = splitPlayUrls(raw, site);
  if (!sources.length && (raw.vod_play_url || box.vod_play_url)) {
    sources = splitPlayUrls({
      vod_play_from: raw.vod_play_from || box.vod_play_from || '默认',
      vod_play_url: raw.vod_play_url || box.vod_play_url,
    }, site);
  }
  return { ...v, sources, _raw: raw };
}

/** 统一调用蜘蛛 play / playerContent，兼容 drpy2 / JAR / PY 的返回字段 */
async function callSpiderPlay(inst, flag, id) {
  let r;
  if (inst.type === 'drpy') r = asJson(inst.drpy.play(String(flag || ''), String(id || ''), []));
  else if (inst.type === 'jar') r = await javaBridge.callJar(inst.jarUrl, inst.api, inst.ext, inst.siteKey, 'play', [String(flag || ''), String(id || '')]);
  else r = await javaBridge.callPython(inst.api, inst.ext, inst.siteKey, 'play', [String(flag || ''), String(id || '')]);
  if (!r || typeof r !== 'object') return null;
  const url = String(r.url || r.playUrl || r.play_url || '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  // parse===0 表示无需二次解析；其余情况若已是直链也直接播放，避免外部解析接口失效拖垮源
  const headers = {};
  const rawHdr = r.headers || r.header;
  if (rawHdr && typeof rawHdr === 'object') {
    for (const [k, v] of Object.entries(rawHdr)) {
      if (v == null) continue;
      // 头名与头值都要清洗：换行会变成头注入 / 让 Node http 直接拒绝整个请求
      const name = String(k).replace(/[^\w-]/g, '');
      const val = String(v).replace(/[\r\n]+/g, ' ').trim().slice(0, 2048);
      if (name && val) headers[name] = val;
    }
  }
  if (/^https?:\/\//i.test(String(r.referer || ''))) headers.Referer = r.referer;
  return { url, headers };
}

/** 详情页只解析每条线路首集，其余在点击时经 /api/site/:key/play 按需解析，保证详情秒开 */
async function resolveEpisodes(site, inst, detail) {
  const sources = detail.sources || [];
  let budget = 2;
  for (const src of sources) {
    for (const ep of src.episodes) {
      if (budget-- <= 0) break;
      try {
        const r = await callSpiderPlay(inst, src.name, ep.url);
        if (r) {
          ep.url = r.url;
          if (Object.keys(r.headers).length) ep.headers = r.headers;
        }
      } catch (_) {}
      break; // 每条线路只解析第一集
    }
    if (budget <= 0) break;
  }
  delete detail._raw;
  return detail;
}

/** 单集实时解析：供 /api/site/:key/play 使用 */
async function resolvePlayEpisode(site, flag, id, cfg) {
  const key = `play|${site.key}|${flag || ''}|${id || ''}|${cfg?.spider || ''}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const inst = await getInstance(site, cfg);
  const r = await callSpiderPlay(inst, flag, id);
  if (!r) throw new Error('蜘蛛站点未返回可播放地址');
  const out = { url: r.url, headers: r.headers, parser: inst.type };
  cacheSet(key, out, RESULT_TTL.play);
  return out;
}

async function fillHomeVideos(inst, site, h) {
  let videos = h.videos;
  if (videos.length) return videos;
  if (inst.type === 'drpy') {
    try { videos = normResult(inst.drpy.homeVod(''), site).videos; } catch (_) {}
  }
  if (!videos.length && h.classes.length) {
    // 首页只给分类时，按前 3 个分类补片单；单个分类失败不影响后续尝试
    for (const cls of h.classes.slice(0, 3)) {
      const tid = cls.type_id;
      if (!tid) continue;
      try {
        if (inst.type === 'drpy') videos = normResult(inst.drpy.category(tid, 1, false, {}), site).videos;
        else if (inst.type === 'jar') videos = normResult(await javaBridge.callJar(inst.jarUrl, inst.api, inst.ext, inst.siteKey, 'category', [tid, '1', 'false', '']), site).videos;
        else videos = normResult(await javaBridge.callPython(inst.api, inst.ext, inst.siteKey, 'category', [tid, '1']), site).videos;
        if (videos.length) break;
      } catch (_) {}
    }
  }
  return videos;
}

/* ---------------- 对外接口（与 cms.js 一致） ---------------- */

async function fetchHome(site, cfg) {
  const key = `home|${site.key}|${site.api}|${cfg?.spider || ''}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const inst = await getInstance(site, cfg);
  let h;
  if (inst.type === 'drpy') h = normResult(inst.drpy.home(''), site);
  else if (inst.type === 'jar') h = normResult(await javaBridge.callJar(inst.jarUrl, inst.api, inst.ext, inst.siteKey, 'home'), site);
  else h = normResult(await javaBridge.callPython(inst.api, inst.ext, inst.siteKey, 'home'), site);
  const videos = await fillHomeVideos(inst, site, h);
  const out = { classes: h.classes, filters: h.filters, videos, page: h.page, pagecount: h.pagecount };
  cacheSet(key, out, RESULT_TTL.home);
  return out;
}

async function fetchCategory(site, t, pg = 1, rawFilters = {}, cfg) {
  const f = rawFilters && typeof rawFilters === 'object' ? rawFilters : {};
  const extend = {};
  for (const [k, v] of Object.entries(f)) if (v !== '' && v != null) extend[k] = String(v);
  const qs = new URLSearchParams(extend).toString();
  const key = `category|${site.key}|${site.api}|${t}|${pg}|${qs}|${cfg?.spider || ''}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const inst = await getInstance(site, cfg);
  const hasFilter = Object.keys(extend).length > 0;
  let r;
  if (inst.type === 'drpy') {
    r = inst.drpy.category(String(t || ''), Number(pg) || 1, hasFilter, extend);
  } else if (inst.type === 'jar') {
    r = await javaBridge.callJar(inst.jarUrl, inst.api, inst.ext, inst.siteKey, 'category', [String(t || ''), String(pg || 1), String(hasFilter), qs]);
  } else {
    r = await javaBridge.callPython(inst.api, inst.ext, inst.siteKey, 'category', [String(t || ''), String(pg || 1)]);
  }
  const data = normResult(r, site);
  if (!data.classes.length) {
    try {
      if (inst.type === 'drpy') data.classes = normResult(inst.drpy.home(''), site).classes;
      else if (inst.type === 'jar') data.classes = normResult(await javaBridge.callJar(inst.jarUrl, inst.api, inst.ext, inst.siteKey, 'home'), site).classes;
      else data.classes = normResult(await javaBridge.callPython(inst.api, inst.ext, inst.siteKey, 'home'), site).classes;
    } catch (_) {}
  }
  cacheSet(key, data, RESULT_TTL.category);
  return data;
}

async function search(site, wd, cfg) {
  const key = `search|${site.key}|${site.api}|${wd || ''}|${cfg?.spider || ''}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const inst = await getInstance(site, cfg);
  let r;
  if (inst.type === 'drpy') r = inst.drpy.search(String(wd || ''), false, 1);
  else if (inst.type === 'jar') r = await javaBridge.callJar(inst.jarUrl, inst.api, inst.ext, inst.siteKey, 'search', [String(wd || ''), '1']);
  else r = await javaBridge.callPython(inst.api, inst.ext, inst.siteKey, 'search', [String(wd || ''), '1']);
  const out = { videos: normResult(r, site).videos };
  cacheSet(key, out, RESULT_TTL.search);
  return out;
}

async function detail(site, id, cfg) {
  const key = `detail|${site.key}|${site.api}|${id || ''}|${cfg?.spider || ''}`;
  const hit = cacheGet(key);
  if (hit) return hit;
  const inst = await getInstance(site, cfg);
  let r;
  if (inst.type === 'drpy') r = inst.drpy.detail(String(id || ''));
  else if (inst.type === 'jar') r = await javaBridge.callJar(inst.jarUrl, inst.api, inst.ext, inst.siteKey, 'detail', [String(id || '')]);
  else r = await javaBridge.callPython(inst.api, inst.ext, inst.siteKey, 'detail', [String(id || '')]);
  const d = normDetail(r, site);
  await resolveEpisodes(site, inst, d);
  cacheSet(key, d, RESULT_TTL.detail);
  return d;
}

function runtimeStatus() {
  return { ...javaBridge.runtimeStatus(), host: hostStats() };
}

module.exports = {
  fetchHome,
  fetchCategory,
  search,
  detail,
  resolvePlayEpisode,
  getInstance,
  resolveRef,
  clearInstances,
  clearCaches,
  runtimeStatus,
  findJava: javaBridge.findJava,
};
