/* TVBox Desktop 前端逻辑 —— 无框架实现，便于 Electron 直接加载 */
(() => {
  'use strict';

  /* ==========================================================================
     工具
     ========================================================================== */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (n, min, max) => Math.max(min, Math.min(max, Number(n) || 0));
  const pad2 = (n) => String(n).padStart(2, '0');
  // API token：由本地服务注入 index.html；本机服务 /api/* 一律要求携带
  const TOKEN = window.__TVBOX_TOKEN__ || '';
  const proxied = (url, headers) => {
    let s = '/api/proxy?url=' + encodeURIComponent(url) + (TOKEN ? '&token=' + encodeURIComponent(TOKEN) : '');
    if (headers && typeof headers === 'object') {
      const keys = Object.keys(headers);
      if (keys.length) {
        try {
          const json = JSON.stringify(headers);
          // 仅在本机代理上用，走 base64 传给服务端，避免中文/特殊字符破坏 URL
          s += '&h=' + encodeURIComponent(btoa(unescape(encodeURIComponent(json))));
        } catch (_) {}
      }
    }
    return s;
  };
  const el = (html) => {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstElementChild;
  };

  const ICONS = {
    play: '<path d="M8 5.5v13l11-6.5-11-6.5z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M7 5h3.2v14H7zM13.8 5H17v14h-3.2z" fill="currentColor" stroke="none"/>',
    next: '<path d="M5 5.5v13l9-6.5-9-6.5z" fill="currentColor" stroke="none"/><path d="M18 5.5v13" stroke-width="2"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
    copy: '<rect x="9" y="9" width="10" height="10" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
    replay: '<path d="M4 12a8 8 0 1 0 2.3-5.7"/><path d="M4 5v6h6"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 12.5h9l1-12.5"/>',
    home: '<path d="M4 10.5 12 4l8 6.5V20h-5.5v-5.5h-5V20H4z"/>',
    bookmark: '<path d="M6 4h12v16l-6-4.5L6 20z"/>',
    bookmarkFill: '<path d="M6 4h12v16l-6-4.5L6 20z" fill="currentColor"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    pulse: '<path d="M3 12h4l2.5-6 4 12 2.5-6H21"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h11"/>',
    volume: '<path d="M4 9.5h4L12 6v12l-4-3.5H4z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    mute: '<path d="M4 9.5h4L12 6v12l-4-3.5H4z"/><path d="M16.5 9.5l5 5M21.5 9.5l-5 5"/>',
    fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    fsExit: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
    switch: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.6 0l3-3a4 4 0 0 0-5.6-5.6l-1 1"/><path d="M14 10a4 4 0 0 0-5.6 0l-3 3a4 4 0 0 0 5.6 5.6l1-1"/>',
    folder: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
    subtitle: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M6.5 13.2h4M13.5 13.2h4M6.5 16h6.5"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="11" width="6.5" height="5" rx="1" fill="currentColor" stroke="none"/>',
    more: '<circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    eyeOff: '<path d="M4 4l16 16"/><path d="M10.6 6.3A9.7 9.7 0 0 1 12 6c5 0 8.5 4.2 9.5 6-.4.7-1.2 1.9-2.4 3M6.7 7.7C4.9 9 3.6 10.9 2.5 12c1 1.8 4.5 6 9.5 6 1.5 0 2.9-.4 4.1-1"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1"/><rect x="13" y="4" width="7" height="7" rx="1"/><rect x="4" y="13" width="7" height="7" rx="1"/><rect x="13" y="13" width="7" height="7" rx="1"/>',
    tv: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M8 21h8M12 18v3M8 3l4 3 4-3"/>',
    filter: '<path d="M4 7h8M17 7h3M4 17h3M12 17h8"/><circle cx="14.5" cy="7" r="2"/><circle cx="9.5" cy="17" r="2"/>',
    chevron: '<path d="M6 9l6 6 6-6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
    moon: '<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2z"/>',
    image: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="10" r="1.6"/><path d="M4 17.5l5-4.6 3.6 3.2 3-2.4L20 17"/>',
  };
  const icon = (name) =>
    `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  function hashStr(s) {
    let h = 0;
    for (let i = 0; i < String(s).length; i++) h = (h * 31 + String(s).charCodeAt(i)) >>> 0;
    return h;
  }
  const toneFor = (s) => (hashStr(s) % 5) + 1;
  function padNo(id) {
    const d = String(id).replace(/\D/g, '');
    if (d) return pad2(Number(d) % 100 || d.slice(-2));
    return pad2(hashStr(id) % 97);
  }
  function fmtTime(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(sec).padStart(2, '0');
    return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  }
  function relTime(ts) {
    if (!ts) return '';
    const d = Date.now() - ts;
    if (d < 60e3) return '刚刚';
    if (d < 3600e3) return Math.floor(d / 60e3) + ' 分钟前';
    if (d < 86400e3) return Math.floor(d / 3600e3) + ' 小时前';
    if (d < 7 * 86400e3) return Math.floor(d / 86400e3) + ' 天前';
    const dt = new Date(ts);
    return `${dt.getMonth() + 1} 月 ${dt.getDate()} 日`;
  }
  function safeDecode(s) {
    try {
      return decodeURIComponent(s);
    } catch (_) {
      return s;
    }
  }

  /** 净化简介：去掉推广话术、加群信息与裸网址，整句命中就整句删掉 */
  function cleanContent(text) {
    const raw = String(text || '').trim();
    if (!raw) return raw;
    const bad = /(最新地址|永久地址|备用地址|发布页|请收藏|收藏本站|本站地址|网址发布|加QQ群|QQ群|加群|微信群|微信公众号|公众号|关注微信|商务合作|广告合作|免费观看|资源网|博彩|赌博)/i;
    const urlRe = /(https?:\/\/[^\s，。,；;]+|www\.[^\s，。,；;]+|[a-z0-9-]+\.(?:com|net|org|cc|tv|vip|xyz|top|club|me|la|io|app|cn|info|pro)(?:\/[^\s，。,；;]*)?)/gi;
    const parts = raw.replace(/\n+/g, '\n').split(/(?<=[。！？!?])|\n/);
    const kept = [];
    for (const part of parts) {
      const t = part.trim();
      if (!t) continue;
      if (bad.test(t)) continue;
      const cleaned = t.replace(urlRe, '').replace(/\s{2,}/g, ' ').trim();
      if (cleaned.length >= 2) kept.push(cleaned);
    }
    const out = kept.join('').trim();
    return out.length >= 10 ? out : raw;
  }

  /* ==========================================================================
     状态
     ========================================================================== */

  const LIVE_PAGE = 240; // 直播频道列表分批渲染，避免上万条时卡顿

  function newLiveState(seq = 0) {
    return { index: -1, loadedIndex: -1, data: null, loading: false, error: null, group: '', seq, limit: LIVE_PAGE, groupsExpanded: false, epg: {} };
  }

  const S = {
    configs: [],
    version: '',
    current: null,
    settings: {},
    health: {},
    library: { history: [], favorites: [] },
    activeSite: null,
    view: 'home', // home | catalog | live | search | health | history | favorites
    classes: [],
    videos: [],
    category: '',
    filters: {},
    siteFilters: [], // 采集站在分类响应里声明的原生筛选器（key/name/values）
    filterSupported: {},
    catalogLoading: false,
    catalogError: null,
    live: newLiveState(),
    page: 1,
    pagecount: 1,
    loading: false,
    loadingMore: false,
    error: null,
    loadSeq: 0,
    siteFilter: '',
    searchSeq: 0,
    searchSites: [],
    searchGroups: [],
    searchWord: '',
    searchLoading: false,
    searchStarted: 0,
    expanded: new Set(),
    detail: null,
    detailSite: null,
    detailRetryId: null,
    detailSeq: 0,
    detailLoading: false,
    detailError: null,
    detailSourceIndex: 0,
    detailNewestFirst: false,
    player: null,
    healthRunning: false,
  };

  const DEFAULT_PREFS = { volume: 1, muted: false, rate: 1, sidebar: false, quality: 0, ratio: 'contain', subSize: 'md' };
  let prefs = { ...DEFAULT_PREFS };
  let homeDirty = false; // 观看记录 / 收藏变化后，底层首页或详情需要重绘

  function loadPrefs() {
    const p = { ...DEFAULT_PREFS };
    try {
      const raw = JSON.parse(localStorage.getItem('tvbox.player') || '{}');
      Object.assign(p, raw || {});
    } catch (_) {}
    p.volume = clamp(p.volume, 0, 1);
    p.rate = Number(p.rate) || 1;
    p.muted = !!p.muted;
    p.sidebar = p.sidebar === true;
    p.quality = Number(p.quality) || 0;
    p.ratio = ['contain', 'cover', '16:9', '4:3'].includes(p.ratio) ? p.ratio : 'contain';
    p.subSize = ['sm', 'md', 'lg'].includes(p.subSize) ? p.subSize : 'md';
    return p;
  }
  function savePrefs() {
    try {
      localStorage.setItem('tvbox.player', JSON.stringify(prefs));
    } catch (_) {}
  }

  async function api(path, options = {}) {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'X-TVBox-Token': TOKEN } : {}) },
      ...options,
      body: options.body && typeof options.body !== 'string' ? JSON.stringify(options.body) : options.body,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // 界面侧的请求失败也进运行日志（排除日志接口自身，避免递归），方便用户一键复制求助
      if (!path.startsWith('/api/logs')) {
        try {
          fetch('/api/logs', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'X-TVBox-Token': TOKEN } : {}) },
            body: JSON.stringify({ level: 'warn', msg: `界面请求失败 ${options.method || 'GET'} ${path}: ${data.error || res.status}` }),
          }).catch(() => {});
        } catch (_) {}
      }
      throw new Error(data.error || `请求失败 (${res.status})`);
    }
    return data;
  }

  /** 界面侧事件写入运行日志（播放失败、引擎恢复等），服务端落环形缓冲 */
  function reportLog(level, msg) {
    try {
      fetch('/api/logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(TOKEN ? { 'X-TVBox-Token': TOKEN } : {}) },
        body: JSON.stringify({ level, msg }),
      }).catch(() => {});
    } catch (_) {}
  }

  /* ==========================================================================
     Toast
     ========================================================================== */

  function toast(msg, type = '', ms = 2400) {
    const root = $('#toast-root');
    if (!root) return;
    const node = document.createElement('div');
    node.className = `toast ${type}`;
    node.textContent = msg;
    root.appendChild(node);
    setTimeout(() => {
      node.classList.add('out');
      setTimeout(() => node.remove(), 220);
    }, ms);
  }

  /* ==========================================================================
     标签与查询
     ========================================================================== */

  const kindLabel = (kind) =>
    ({
      'cms-json': 'JSON 采集接口',
      'cms-json-remote': '远程 JSON 接口',
      'cms-xml': 'XML 采集接口',
      'spider-js': 'JS 爬虫蜘蛛',
      'spider-py': 'PY 爬虫蜘蛛',
      'spider-jar': 'JAR 爬虫蜘蛛',
      csp: 'CSP 爬虫蜘蛛',
      spider: '爬虫蜘蛛',
    }[kind] || '未知类型');

  const kindLabelShort = (kind) =>
    ({ 'cms-json': 'JSON', 'cms-json-remote': '远程', 'cms-xml': 'XML', 'spider-js': 'JS', 'spider-py': 'PY', 'spider-jar': 'JAR', csp: 'CSP', spider: 'SPIDER' }[kind] || '—');

  const siteByKey = (key) => (S.current?.sites || []).find((s) => s.key === key) || null;
  const siteNameOf = (key) => siteByKey(key)?.name || '';

  function pickDefaultSite() {
    if (!S.current) {
      S.activeSite = null;
      return;
    }
    const sites = S.current.sites || [];
    const first = sites.find((s) => s.supported && !s.hide) || sites.find((s) => s.supported);
    S.activeSite = first ? first.key : null;
  }

  function searchableSites() {
    if (!S.current) return [];
    const sites = (S.current.sites || []).filter((s) => s.supported && s.searchable);
    const visible = sites.filter((s) => !s.hide);
    const list = visible.length ? visible : sites;
    return list.slice().sort((a, b) => {
      const ha = S.health[a.key];
      const hb = S.health[b.key];
      return (hb?.ok ? 1 : 0) - (ha?.ok ? 1 : 0) || (ha?.latency || 9e9) - (hb?.latency || 9e9);
    });
  }

  function bestSiteKey() {
    const sites = (S.current?.sites || []).filter((s) => s.supported);
    const scored = sites
      .map((s) => ({ key: s.key, h: S.health[s.key] }))
      .filter((x) => x.h && x.h.ok)
      .sort((a, b) => a.h.latency - b.h.latency);
    return scored[0]?.key || null;
  }

  async function refreshState() {
    const st = await api('/api/state');
    S.configs = st.configs || [];
    S.version = st.version || '';
    S.current = st.current || null;
    S.settings = st.settings || {};
    S.health = st.health || {};
    const lib = st.library || {};
    S.library = {
      history: Array.isArray(lib.history) ? lib.history : [],
      favorites: Array.isArray(lib.favorites) ? lib.favorites : [],
    };
    if (S.current) {
      const active = siteByKey(S.activeSite);
      if (!active || !active.supported) pickDefaultSite();
    } else {
      S.activeSite = null;
    }
    applyTheme();
  }

  /* ==========================================================================
     外观：夜间「深空」 / 白天「清爽」
     ========================================================================== */

  /** 把主题与自定义背景图落到 <html> 上；标题栏、侧栏、弹窗都靠 CSS 变量一起换 */
  function applyTheme() {
    const root = document.documentElement;
    const theme = S.settings.theme === 'day' ? 'day' : 'night';
    root.dataset.theme = theme;
    try {
      localStorage.setItem('tvbox.theme', theme); // 只用于下次启动铺底，避免闪一下另一种配色
    } catch (_) {}
    // 背景图通过 CSS url() 加载，无法带 X-TVBox-Token 请求头；旧设置缺 token 时在此补齐
    const bg = S.settings.background || '';
    const m = /^\/api\/background\?v=\d+(&token=[a-f0-9]{64})?$/.exec(bg);
    const bgUrl = m ? (m[1] ? bg : (TOKEN ? bg + '&token=' + encodeURIComponent(TOKEN) : bg)) : '';
    root.dataset.wall = bgUrl ? 'on' : 'off';
    if (bgUrl) root.style.setProperty('--wall', `url("${bgUrl}")`);
    else root.style.removeProperty('--wall');
    const btn = $('#btn-theme');
    if (btn) {
      btn.innerHTML = icon(theme === 'day' ? 'moon' : 'sun');
      btn.title = btn.ariaLabel = theme === 'day' ? '切换到夜间模式' : '切换到白天模式';
    }
  }

  /** 切换主题：界面立即切，设置随后保存 */
  async function setTheme(theme) {
    S.settings.theme = theme === 'day' ? 'day' : 'night';
    applyTheme();
    try {
      await api('/api/settings', { method: 'PUT', body: { theme: S.settings.theme } });
    } catch (e) {
      toast('保存失败：' + e.message, 'err');
    }
  }

  /** 用户选的背景图：缩到 2560px 以内并转 JPEG（约 1MB 上下），避免把几 MB 原图存进数据目录 */
  function shrinkImage(file, max = 2560) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.84));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('这个文件不是可用的图片'));
      };
      img.src = url;
    });
  }

  /* ==========================================================================
