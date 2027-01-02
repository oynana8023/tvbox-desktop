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
     侧栏
     ========================================================================== */

  function navItems() {
    return [
      { id: 'home', icon: 'compass', label: '发现', count: '' },
      { id: 'catalog', icon: 'grid', label: '分类', count: '' },
      { id: 'live', icon: 'tv', label: '直播', count: '' },
      { id: 'favorites', icon: 'bookmark', label: '收藏', count: (S.library.favorites || []).length },
      { id: 'history', icon: 'clock', label: '观看历史', count: (S.library.history || []).length },
      { id: 'health', icon: 'pulse', label: '信源测速', count: '' },
    ];
  }

  function renderSidebar() {
    const sb = $('#sidebar');
    const cfg = S.current;
    const sites = cfg?.sites || [];
    const supported = sites.filter((s) => s.supported).length;
    // 搜索是顶栏触发的临时视图，不把侧栏的「首页」点亮，避免用户误以为还停留在首页
    const activeNav = S.view === 'search' ? '' : S.view;

    sb.innerHTML = `
      <div class="side-config">
        <div class="eyebrow">当前订阅</div>
        ${cfg
          ? `<div class="cfg-name" title="${esc(cfg.name)}">${esc(cfg.name)}</div>
             <div class="cfg-stats">${sites.length} 信源 · ${supported} 可用 · ${(cfg.lives || []).length} 直播</div>`
          : `<div class="cfg-name">未载入订阅</div><div class="cfg-stats">还没有配置</div>`}
        <div class="cfg-btns">
          <button class="btn btn-sm" id="sb-config">${icon('link')} ${cfg ? '管理订阅' : '导入订阅'}</button>
          ${cfg ? `<button class="btn btn-sm" id="sb-refresh" title="重新拉取远程订阅">${icon('refresh')} 刷新</button>` : ''}
        </div>
      </div>
      ${
        cfg
          ? `<nav class="side-nav" aria-label="主导航">
              ${navItems()
                .map(
                  (n) => `<button class="nav-item ${activeNav === n.id ? 'active' : ''}" data-nav="${n.id}">
                    ${icon(n.icon)}<span>${n.label}</span><span class="nav-count">${n.count || ''}</span>
                  </button>`
                )
                .join('')}
            </nav>
            <div class="side-sites">
              <div class="side-sites-head"><span class="eyebrow">信源</span><span class="eyebrow">${sites.filter((s) => s.supported && !s.hide).length} / ${sites.filter((s) => !s.hide).length}</span></div>
              ${sites.length > 5 ? `<div class="site-filter"><input id="site-filter" type="text" placeholder="筛选信源" spellcheck="false" autocomplete="off" /></div>` : ''}
              <div class="site-list" id="site-list"></div>
            </div>`
          : ''
      }`;

    $('#sb-config').onclick = openConfigModal;
    const rf = $('#sb-refresh');
    if (rf) rf.onclick = refreshCurrentConfig;

    const navEl = $('.side-nav', sb);
    if (navEl) {
      navEl.onclick = (e) => {
        const b = e.target.closest('[data-nav]');
        if (b) onNav(b.dataset.nav);
      };
    }
    const f = $('#site-filter');
    if (f) {
      f.value = S.siteFilter || '';
      f.oninput = () => {
        S.siteFilter = f.value;
        fillSiteList();
      };
    }
    fillSiteList();
  }

  function siteRow(s, hidden) {
    const h = S.health[s.key];
    const dot = !h ? '' : h.ok ? (h.latency > 1500 ? 'slow' : 'ok') : 'bad';
    const sub = kindLabel(s.kind);
    return `<button class="site-item ${S.activeSite === s.key ? 'active' : ''} ${s.supported ? '' : 'unsupported'} ${hidden ? 'is-hidden' : ''}" data-key="${esc(s.key)}" title="${esc(s.name)}">
      <span class="site-dot ${dot}"></span>
      <span class="site-info"><span class="site-name">${esc(s.name)}</span><span class="site-sub">${esc(sub)}</span></span>
      <span class="site-tag">${kindLabelShort(s.kind)}</span>
    </button>`;
  }

  function fillSiteList() {
    const list = $('#site-list');
    if (!list) return;
    const sites = S.current?.sites || [];
    const q = (S.siteFilter || '').trim().toLowerCase();
    const match = (s) =>
      !q || s.name.toLowerCase().includes(q) || s.key.toLowerCase().includes(q) || kindLabel(s.kind).toLowerCase().includes(q) || kindLabelShort(s.kind).toLowerCase().includes(q);
    const visible = sites.filter((s) => !s.hide);
    const hiddenCount = sites.length - visible.length;
    const shown = visible.filter(match);
    const shownHidden = q ? sites.filter((s) => s.hide && match(s)) : [];

    let html = shown.map((s) => siteRow(s, false)).join('') + shownHidden.map((s) => siteRow(s, true)).join('');
    if (!html) html = `<div class="site-empty">没有匹配的信源${q ? `「${esc(q)}」` : ''}</div>`;
    else if (hiddenCount && !q) html += `<div class="site-empty">另有 ${hiddenCount} 个隐藏信源</div>`;
    list.innerHTML = html;

    list.onclick = (e) => {
      const b = e.target.closest('.site-item');
      if (!b) return;
      const site = sites.find((x) => x.key === b.dataset.key);
      if (!site) return;
      if (S.activeSite === site.key && S.view === 'home' && !S.category) return;
      S.siteFilter = '';
      const f = $('#site-filter');
      if (f) f.value = '';
      fillSiteList();
      switchSite(site.key);
    };
  }

  /** 切换信源：分类、筛选条件、已加载分类都从零开始，避免带到下一个站 */
  function switchSite(siteKey) {
    S.activeSite = siteKey;
    S.category = '';
    S.filters = emptyFilters();
    S.siteFilters = [];
    S.classes = [];
    S.page = 1;
    loadHome(siteKey, {});
  }

  function updateNavCounts() {
    const set = (nav, n) => {
      const node = $(`.nav-item[data-nav="${nav}"] .nav-count`);
      if (node) node.textContent = n || '';
    };
    set('history', (S.library.history || []).length);
    set('favorites', (S.library.favorites || []).length);
  }

  function onNav(view) {
    if (!S.current && (view === 'home' || view === 'catalog' || view === 'live')) {
      openConfigModal();
      return;
    }
    closeFilterMenu();
    if (view === 'home') {
      S.view = 'home';
      S.category = '';
      S.filters = emptyFilters();
      S.siteFilters = [];
      S.videos = [];
      S.classes = [];
      renderSidebar();
      if (S.activeSite) loadHome(S.activeSite, {});
      else renderMain();
      return;
    }
    if (view === 'catalog') {
      S.view = 'catalog';
      renderSidebar();
      renderCatalogView();
      return;
    }
    if (view === 'live') {
      S.view = 'live';
      renderSidebar();
      enterLiveView();
      return;
    }
    S.view = view;
    renderSidebar();
    renderMain();
  }

  /* ==========================================================================
     卡片 / 占位
     ========================================================================== */

  function posterFallbackHtml(v) {
    return `<div class="poster-fallback tone-${toneFor((v.vod_name || '') + (v.vod_id || ''))}">
      <span class="pf-idx">NO.${padNo(v.vod_id ?? v.vod_name ?? '')}</span>
      <span class="pf-title">${esc(v.vod_name || '未命名')}</span>
      <span class="pf-meta">${esc([v.vod_year, v.type_name].filter(Boolean).join(' / ') || 'TVBOX')}</span>
    </div>`;
  }

  function videoCard(v, opts = {}) {
    const card = document.createElement('div');
    card.className = 'card';
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.title = v.vod_name || '';
    card.innerHTML = `
      <div class="poster">
        ${posterFallbackHtml(v)}
        ${v.vod_pic ? `<img class="poster-img" loading="lazy" src="${esc(proxied(v.vod_pic))}" alt="" />` : ''}
        ${v.vod_remarks ? `<span class="poster-tag">${esc(v.vod_remarks)}</span>` : ''}
        ${opts.showSite && v.siteName ? `<span class="poster-site">${esc(v.siteName)}</span>` : ''}
        ${opts.favorite ? `<button class="poster-fav" title="取消收藏" aria-label="取消收藏">${icon('bookmarkFill')}</button>` : ''}
      </div>
      <div class="card-body">
        <div class="card-title">${esc(v.vod_name || '未命名')}</div>
        <div class="card-sub">${esc([v.vod_year, v.type_name].filter(Boolean).join(' · ') || '—')}</div>
      </div>`;

    const img = $('.poster-img', card);
    if (img) {
      img.addEventListener('load', () => img.classList.add('loaded'));
      img.addEventListener('error', () => img.remove());
    }
    card.addEventListener('click', (e) => {
      if (e.target.closest('.poster-fav')) return;
      openDetail(v.site, v.vod_id);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (e.target.closest('.poster-fav')) return;
        openDetail(v.site, v.vod_id);
      }
    });
    const fav = $('.poster-fav', card);
    if (fav) {
      fav.addEventListener('click', async (e) => {
        e.stopPropagation();
        await toggleFavorite(v);
      });
    }
    return card;
  }

  function skeletonGrid(n = 10) {
    return `<div class="grid">${Array.from({ length: n })
      .map(() => `<div><div class="sk sk-poster"></div><div class="sk sk-line"></div><div class="sk sk-line short"></div></div>`)
      .join('')}</div>`;
  }

  function emptyInline(title, actionHtml = '') {
    return `<div class="empty-inline">
      <h3>${esc(title)}</h3>
      ${actionHtml ? `<div style="margin-top:16px;display:flex;gap:8px">${actionHtml}</div>` : ''}
    </div>`;
  }

  /* ==========================================================================
     收藏 / 历史
     ========================================================================== */

  const pickVod = (v) => ({
    site: v.site,
    siteName: v.siteName || siteNameOf(v.site),
    vod_id: String(v.vod_id),
    vod_name: v.vod_name || '',
    vod_pic: v.vod_pic || '',
    vod_remarks: v.vod_remarks || '',
    vod_year: v.vod_year || '',
    type_name: v.type_name || '',
  });

  const isFavorite = (site, id) => (S.library.favorites || []).some((x) => x.site === site && x.vod_id === String(id));
  const findHistory = (site, id) => (S.library.history || []).find((x) => x.site === site && x.vod_id === String(id)) || null;

  async function toggleFavorite(v) {
    if (!v || !v.site || !v.vod_id) return;
    const key = `${v.site}:${v.vod_id}`;
    const exists = isFavorite(v.site, v.vod_id);
    try {
      let r;
      if (exists) r = await api(`/api/library/favorites/${encodeURIComponent(key)}`, { method: 'DELETE' });
      else r = await api('/api/library/favorites', { method: 'POST', body: { item: pickVod(v) } });
      S.library.favorites = r.favorites || [];
      updateNavCounts();
      updateDetailFavButton();
      if (S.view === 'favorites') renderMainKeepScroll();
      toast(exists ? '已取消收藏' : '已加入收藏', exists ? '' : 'ok', 1400);
    } catch (e) {
      toast('操作失败：' + e.message, 'err');
    }
  }

  function updateDetailFavButton() {
    const d = S.detail;
    const btn = $('#detail-fav');
    if (!d || !btn) return;
    const fav = isFavorite(d.site || S.detailSite, d.vod_id);
    btn.className = `btn ${fav ? 'is-fav' : ''}`;
    btn.innerHTML = `${icon(fav ? 'bookmarkFill' : 'bookmark')} ${fav ? '已收藏' : '收藏'}`;
  }

  function saveHistoryLocal(item) {
    const key = `${item.site}:${item.vod_id}`;
    const prev = S.library.history || [];
    // 同一部片（同名）只保留最近看的那一条，换站/换源后不留下旧站点的 0% 记录
    const oldSameName = prev.filter(
      (x) => `${x.site}:${x.vod_id}` !== key && x.vod_name && x.vod_name === item.vod_name
    );
    const next = [
      { ...item, updatedAt: Date.now() },
      ...prev.filter(
        (x) => `${x.site}:${x.vod_id}` !== key && !(x.vod_name && x.vod_name === item.vod_name)
      ),
    ].slice(0, 200);
    S.library.history = next;
    homeDirty = true;
    updateNavCounts();
    api('/api/library/history', { method: 'POST', body: { item } })
      .then(() => {
        oldSameName.forEach((o) => dropHistorySilently(o.site, o.vod_id));
      })
      .catch(() => {});
  }

  async function deleteHistory(h) {
    try {
      const key = `${h.site}:${h.vod_id}`;
      const r = await api(`/api/library/history/${encodeURIComponent(key)}`, { method: 'DELETE' });
      S.library.history = r.history || [];
      updateNavCounts();
      renderMainKeepScroll();
      toast('已删除这条记录', '', 1200);
    } catch (e) {
      toast('删除失败：' + e.message, 'err');
    }
  }

  function historyForCurrentConfig() {
    const sites = S.current?.sites || [];
    return (S.library.history || []).filter((h) => sites.some((s) => s.key === h.site && s.supported));
  }

  /* 「继续观看」只收有真实进度的记录；同一部片可能因换源留下多个站的记录，
     这里按片名去重（新的在前），避免首页出现两张一样的卡片。 */
  function continueItems() {
    const sorted = historyForCurrentConfig()
      .slice()
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const seen = new Set();
    const out = [];
    for (const h of sorted) {
      const started = h.progress > 0 || (h.epIndex || 0) > 0;
      if (!started) continue;
      const nameKey = (h.vod_name || '').trim();
      if (!nameKey || seen.has(nameKey)) continue;
      seen.add(nameKey);
      out.push(h);
      if (out.length >= 8) break;
    }
    return out;
  }

  function dropHistorySilently(site, vodId) {
    const key = `${site}:${vodId}`;
    const before = (S.library.history || []).length;
    S.library.history = (S.library.history || []).filter((x) => `${x.site}:${x.vod_id}` !== key);
    if ((S.library.history || []).length !== before) {
      homeDirty = true;
      updateNavCounts();
    }
    api(`/api/library/history/${encodeURIComponent(key)}`, { method: 'DELETE' }).catch(() => {});
  }

  /* ==========================================================================
     主区域
     ========================================================================== */

  function renderMain() {
    if (S.view === 'health') return renderHealth();
    if (S.view === 'search') return renderSearch();
    if (S.view === 'history') return renderHistory();
    if (S.view === 'favorites') return renderFavorites();
    if (S.view === 'catalog') return renderCatalog();
    if (S.view === 'live') return renderLive();
    return renderHome();
  }

  function renderMainKeepScroll() {
    const m = $('#main');
    if (!m) return;
    const top = m.scrollTop;
    renderMain();
    m.scrollTop = top;
  }

  function renderOnboarding() {
    const main = $('#main');
    main.innerHTML = `
      <div class="empty-page">
        <div class="eyebrow">开始使用</div>
        <h1 class="empty-title">把订阅地址<br>交给它。</h1>
        <div class="empty-actions">
          <button class="btn btn-primary" id="ob-import">${icon('plus')} 导入订阅</button>
          <button class="btn" id="ob-demo">载入演示源</button>
        </div>
      </div>`;
    $('#ob-import').onclick = openConfigModal;
    $('#ob-demo').onclick = importDemo;
  }

  function demoConfigBody() {
    return { url: `${location.protocol}//${location.hostname}:18080/config.json`, name: '演示配置' };
  }

  async function importDemo() {
    try {
      toast('正在连接演示源…', '', 1200);
      const r = await api('/api/configs', { method: 'POST', body: demoConfigBody() });
      closeModal();
      await afterConfigChanged();
      toast(`演示源就绪：${r.config.counts.sites} 个信源`, 'ok');
    } catch (e) {
      toast('演示源不可用：请先在项目目录运行 npm run demo', 'err', 4200);
    }
  }

  function continueRailHtml() {
    const items = continueItems();
    if (!items.length) return '';
    return `<section class="rail">
      <div class="rail-head"><span class="eyebrow">继续观看</span><span class="eyebrow">${items.length} 条</span></div>
      <div class="rail-track" id="rail-track"></div>
    </section>`;
  }

  function continueCard(h) {
    const pct = h.duration > 0 ? Math.min(100, Math.round((h.progress / h.duration) * 100)) : 0;
    const node = el(`<div class="cw" role="button" tabindex="0" title="${esc(h.vod_name)}">
      <div class="cw-thumb">
        <div class="cw-fallback">${esc(h.vod_name)}</div>
        ${h.vod_pic ? `<img src="${esc(proxied(h.vod_pic))}" alt="" class="img-fallback" />` : ''}
        <span class="cw-ep">${esc(h.epName || '第' + ((h.epIndex || 0) + 1) + '集')} · ${pct}%</span>
        <span class="cw-play">${icon('play')}</span>
        <span class="cw-bar"><i style="width:${pct}%"></i></span>
        <button class="cw-remove" title="移除这条记录" aria-label="移除这条记录">${icon('close')}</button>
      </div>
      <div class="cw-title">${esc(h.vod_name)}</div>
      <div class="cw-sub">${esc(h.siteName || '')} · ${esc(relTime(h.updatedAt))}</div>
    </div>`);
    const go = () => resumeFromHistory(h);
    node.addEventListener('click', (e) => {
      if (e.target.closest('.cw-remove')) {
        e.stopPropagation();
        deleteHistory(h);
        return;
      }
      go();
    });
    node.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        go();
      }
    });
    return node;
  }

  function renderContinueRail() {
    const track = $('#rail-track');
    if (!track) return;
    continueItems().forEach((h) => track.appendChild(continueCard(h)));
  }

  /* ==========================================================================
     筛选（发现页）
     ========================================================================== */

  const FILTER_DEFS = [
    { key: 'area', label: '地区', empty: '全部', options: ['大陆', '香港', '台湾', '美国', '韩国', '日本', '英国', '法国', '德国', '泰国', '印度'] },
    {
      key: 'year',
      label: '年份',
      empty: '全部',
      options: (() => {
        const y = new Date().getFullYear();
        return Array.from({ length: 10 }, (_, i) => String(y - i));
      })(),
    },
    { key: 'order', label: '排序', empty: '默认', options: [{ value: 'hits', label: '最热' }, { value: 'score', label: '高分' }] },
  ];

  function emptyFilters() {
    return {};
  }
  /** 站点在分类响应里声明的原生筛选器（如 class / genre / area…），决定筛选条用哪一套 */
  function activeFilterDefs() {
    const native = Array.isArray(S.siteFilters) ? S.siteFilters : [];
    if (native.length) {
      const defs = native.map((f) => ({
        key: f.key,
        label: f.name || f.key,
        empty: '全部',
        options: (f.values || []).map((o) => ({ value: o.v, label: o.n || o.v })),
      }));
      if (!defs.some((d) => d.key === 'order')) {
        defs.push({
          key: 'order',
          label: '排序',
          empty: '默认',
          options: [
            { value: 'time', label: '最新' },
            { value: 'hits', label: '最热' },
            { value: 'score', label: '高分' },
          ],
        });
      }
      return defs;
    }
    return FILTER_DEFS;
  }
  /** 只取当前有效筛选器上的值，开关筛选条/换分类后残留的旧键不会影响请求与文案 */
  function effectiveFilters() {
    const defs = activeFilterDefs();
    const f = S.filters || {};
    const out = {};
    for (const d of defs) if (f[d.key]) out[d.key] = f[d.key];
    return out;
  }
  function hasActiveFilters() {
    return Object.keys(effectiveFilters()).length > 0;
  }
  function filterSummary() {
    const f = effectiveFilters();
    const out = [];
    for (const def of activeFilterDefs()) {
      if (f[def.key]) out.push(filterValueLabel(def));
    }
    return out.join(' · ');
  }
  function filterValueLabel(def) {
    const v = (S.filters || {})[def.key] || '';
    if (!v) return def.empty;
    const hit = (def.options || []).find((o) => (typeof o === 'string' ? o === v : o.value === v));
    return hit ? (typeof hit === 'string' ? hit : hit.label) : v;
  }
  function siteFilterBlocked(siteKey) {
    return S.filterSupported[siteKey] === false;
  }

  function filterBarHtml(site) {
    if (!site || !String(site.kind || '').startsWith('cms')) return '';
    // type 4（SiteApi）的筛选器按分类声明：没拿到声明前不显示通用的地区/年份条，避免发无效筛选
    if (site.kind === 'cms-json-remote' && !(S.siteFilters || []).length) return '';
    if (siteFilterBlocked(site.key)) {
      return `<div class="filter-note">${icon('filter')} 这个信源不支持按条件筛选，已显示全部内容。</div>`;
    }
    const defs = activeFilterDefs();
    const chips = defs.map((def) => {
      const on = !!(S.filters || {})[def.key];
      return `<button class="fchip ${on ? 'on' : ''}" data-f="${esc(def.key)}" aria-haspopup="listbox" aria-expanded="false"><span>${esc(def.label)}</span><b>${esc(filterValueLabel(def))}</b>${icon('chevron')}</button>`;
    }).join('');
    return `<div class="filter-bar" id="filter-bar" role="group" aria-label="条件筛选">
      <span class="filter-label">${icon('filter')} 筛选</span>
      ${chips}
      ${hasActiveFilters() ? `<button class="filter-clear" id="filter-clear">清除条件</button>` : ''}
    </div>`;
  }

  function closeFilterMenu() {
    const m = $('#fmenu');
    if (m) m.remove();
    $$('.fchip[aria-expanded="true"]').forEach((b) => b.setAttribute('aria-expanded', 'false'));
  }

  function openFilterMenu(anchor, field) {
    const def = activeFilterDefs().find((d) => d.key === field);
    if (!def) return;
    const wasOpen = anchor.getAttribute('aria-expanded') === 'true';
    closeFilterMenu();
    if (wasOpen) return;
    const cur = (S.filters || {})[field] || '';
    const opts = [{ value: '', label: def.empty }].concat(
      def.options.map((o) => (typeof o === 'string' ? { value: o, label: o } : o))
    );
    const menu = document.createElement('div');
    menu.className = 'fmenu';
    menu.id = 'fmenu';
    menu.setAttribute('role', 'listbox');
    menu.innerHTML =
      `<div class="fmenu-title">${esc(def.label)}</div>` +
      opts
        .map(
          (o) =>
            `<button class="fmenu-item ${o.value === cur ? 'active' : ''}" data-v="${esc(o.value)}" role="option">${esc(o.label)}${o.value === cur ? icon('check') : ''}</button>`
        )
        .join('');
    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    const w = Math.max(160, Math.min(280, Math.max(r.width + 40, 170)));
    menu.style.minWidth = w + 'px';
    menu.style.left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left)) + 'px';
    menu.style.top = Math.max(12, Math.min(window.innerHeight - menu.offsetHeight - 12, r.bottom + 6)) + 'px';
    anchor.setAttribute('aria-expanded', 'true');
    menu.onclick = (e) => {
      const b = e.target.closest('.fmenu-item');
      if (!b) return;
      e.stopPropagation();
      const v = b.dataset.v || '';
      closeFilterMenu();
      applyFilter(field, v);
    };
  }

  function applyFilter(field, value) {
    if (!S.activeSite) return;
    const next = { ...(S.filters || {}) };
    if (value) next[field] = value;
    else delete next[field];
    S.filters = next;
    S.page = 1;
    loadHome(S.activeSite, { t: S.category, pg: 1 });
  }

  function clearFilters() {
    if (!S.activeSite) return;
    S.filters = emptyFilters();
    S.page = 1;
    loadHome(S.activeSite, { t: S.category, pg: 1 });
  }

  function renderHome() {
    const main = $('#main');
    if (!S.current) return renderOnboarding();
    const cfg = S.current;
    const sites = cfg.sites || [];
    const site = siteByKey(S.activeSite);

    if (!site) {
      main.innerHTML = `
        <div class="empty-page">
          <div class="eyebrow">没有可用信源</div>
          <h1 class="empty-title">这份订阅里没有<br>可以直接播放的信源。</h1>
          <div class="empty-actions" style="margin-top:22px">
            <button class="btn btn-primary" id="no-site-cfg">${icon('link')} 管理订阅</button>
          </div>
        </div>`;
      $('#no-site-cfg').onclick = openConfigModal;
      return;
    }

    const siteIdx = sites.indexOf(site);
    const fsum = filterSummary();

    if (S.loading) {
      main.innerHTML = `
        <div class="view-head"><div>
          <div class="eyebrow">发现 · 信源 ${pad2(siteIdx + 1)} / ${pad2(sites.length)} · ${kindLabel(site.kind)}</div>
          <h1 class="view-title">发现</h1>
          <div class="view-sub">${esc(site.name)} · 正在读取首页…</div>
        </div></div>
        ${skeletonGrid(10)}`;
      return;
    }

    if (S.error) {
      // 区分应用侧蜘蛛引擎异常与源站不可用，避免把引擎重启误报成「信源失效」
      const engineErr = /蜘蛛引擎|蜘蛛工作进程|响应超时/.test(String(S.error));
      main.innerHTML = `
        <div class="empty-page">
          <div class="eyebrow">${engineErr ? '引擎恢复中' : '读取失败'}</div>
          <h1 class="empty-title">${engineErr ? '蜘蛛引擎<br>正在恢复。' : '这个信源<br>暂时没有响应。'}</h1>
          <p class="error-detail">${esc(S.error)}${engineErr ? ' · 可点「重试」，或用「测速找可用信源」切换可用站点' : ''}</p>
          <div class="empty-actions" style="margin-top:22px">
            <button class="btn btn-primary" id="err-retry">${icon('refresh')} 重试</button>
            <button class="btn" id="err-health">${icon('pulse')} 测速找可用信源</button>
          </div>
        </div>`;
      $('#err-retry').onclick = () => loadHome(site.key, { t: S.category });
      $('#err-health').onclick = async () => {
        S.view = 'health';
        renderSidebar();
        renderMain();
        await runHealth();
        const best = bestSiteKey();
        if (best) {
          S.view = 'home';
          renderSidebar();
          switchSite(best);
        }
      };
      return;
    }

    main.innerHTML = `
      <div class="view-head">
        <div>
          <div class="eyebrow">发现 · 信源 ${pad2(siteIdx + 1)} / ${pad2(sites.length)} · ${kindLabel(site.kind)}</div>
          <h1 class="view-title">发现</h1>
          <div class="view-sub">${esc(site.name)} · ${S.videos.length} 部影片 · 第 ${S.page} / ${S.pagecount} 页${S.category ? ' · 已选分类' : ''}${fsum ? ' · ' + esc(fsum) : ''}</div>
        </div>
        <div class="view-actions">
          <button class="btn btn-sm" id="btn-reload">${icon('refresh')} 刷新</button>
        </div>
      </div>
      ${!S.category && !hasActiveFilters() ? continueRailHtml() : ''}
      <div class="tabs-row">
        <div class="tabs" id="tabs" role="tablist">
          <button class="tab ${!S.category ? 'active' : ''}" data-t="">全部</button>
          ${S.classes
            .map((c) => `<button class="tab ${S.category === String(c.type_id) ? 'active' : ''}" data-t="${esc(c.type_id)}">${esc(c.type_name)}</button>`)
            .join('')}
        </div>
        <button class="link-btn" id="to-catalog" title="按分组查看全部 ${S.classes.length} 个分类">全部分类 →</button>
      </div>
      ${filterBarHtml(site)}
      <div class="grid" id="grid"></div>
      ${S.page < S.pagecount ? `<div class="load-more"><button class="btn btn-sm" id="btn-more" ${S.loadingMore ? 'disabled' : ''}>${S.loadingMore ? '正在加载…' : `加载更多 · 第 ${S.page + 1} / ${S.pagecount} 页`}</button></div>` : ''}`;

    const grid = $('#grid');
    if (!S.videos.length) {
      grid.innerHTML = hasActiveFilters()
        ? emptyInline('没有符合条件的影片', '<button class="btn btn-sm" id="empty-clear">清除条件</button>')
        : emptyInline('这个分类下暂时没有内容');
      const ec = $('#empty-clear');
      if (ec) ec.onclick = clearFilters;
    } else {
      S.videos.forEach((v) => grid.appendChild(videoCard(v, { showSite: false })));
    }
    if (!S.category && !hasActiveFilters()) renderContinueRail();

    const tabs = $('#tabs');
    tabs.onclick = (e) => {
      const b = e.target.closest('.tab');
      if (!b) return;
      const t = b.dataset.t || '';
      if (t === S.category) return;
      S.category = t;
      S.page = 1;
      S.filters = emptyFilters();
      S.siteFilters = [];
      loadHome(site.key, { t, pg: 1 });
    };
    $('#to-catalog').onclick = () => onNav('catalog');
    $('#btn-reload').onclick = () => loadHome(site.key, { t: S.category, pg: 1 });
    const more = $('#btn-more');
    if (more) more.onclick = () => loadHome(site.key, { t: S.category, pg: S.page + 1, append: true });
    const fb = $('#filter-bar');
    if (fb) {
      fb.onclick = (e) => {
        const chip = e.target.closest('.fchip');
        if (chip) {
          e.stopPropagation();
          openFilterMenu(chip, chip.dataset.f);
          return;
        }
        if (e.target.closest('#filter-clear')) clearFilters();
      };
    }
  }

  async function loadHome(siteKey, opts = {}) {
    if (!siteKey) return;
    const t = opts.t || '';
    const pg = opts.pg || 1;
    const append = !!opts.append;
    const seq = ++S.loadSeq;
    const prevView = S.view;
    closeFilterMenu();
    S.view = 'home';
    S.activeSite = siteKey;
    S.category = t;
    S.page = pg;
    if (!append) {
      S.loading = true;
      S.error = null;
      S.videos = [];
      S.loadingMore = false;
    } else {
      S.loadingMore = true;
    }
    if (prevView !== 'home') renderSidebar();
    else fillSiteList();
    renderMain();
    if (!append) {
      const m = $('#main');
      if (m) m.scrollTop = 0;
    }

    const filters = effectiveFilters();
    const fq = new URLSearchParams();
    if (t) fq.set('t', t);
    fq.set('pg', String(pg));
    for (const k of Object.keys(filters)) fq.set(k, filters[k]);
    const useCategory = !!(t || pg > 1 || hasActiveFilters());

    try {
      const data = useCategory
        ? await api(`/api/site/${encodeURIComponent(siteKey)}/category?${fq.toString()}`)
        : await api(`/api/site/${encodeURIComponent(siteKey)}/home`);
      if (seq !== S.loadSeq) return; // 期间切换了信源、分类或筛选条件
      S.loading = false;
      S.loadingMore = false;
      S.error = null;
      if (data.filter && data.filter.queried) {
        if (data.filter.supported === false) {
          S.filterSupported[siteKey] = false;
          S.filters = emptyFilters();
          toast('这个信源不支持按条件筛选，已显示全部内容', '', 2600);
        } else if (data.filter.supported === true) {
          S.filterSupported[siteKey] = true;
        }
      }
      // 采集站会在响应里声明自己支持的筛选器（class / genre / area…），筛选项随分类切换
      const curSite = siteByKey(siteKey);
      if (curSite && String(curSite.kind || '').startsWith('cms')) {
        S.siteFilters = Array.isArray(data.filters) ? data.filters : [];
      }
      if (!useCategory) S.classes = Array.isArray(data.classes) ? data.classes : [];
      else if (Array.isArray(data.classes) && data.classes.length) S.classes = data.classes;
      S.pagecount = Math.max(1, Number(data.pagecount) || 1);
      if (Number.isFinite(Number(data.page)) && Number(data.page) > 0) S.page = Number(data.page);
      const list = (data.videos || []).map((v) => ({ ...v, site: v.site || siteKey }));
      S.videos = append ? S.videos.concat(list) : list;
      renderMain();
      if (!append && !t && !hasActiveFilters()) quietHealthCheck(siteKey);
    } catch (e) {
      if (seq !== S.loadSeq) return;
      S.loading = false;
      S.loadingMore = false;
      if (append) {
        toast('加载更多失败：' + e.message, 'err');
        renderMain();
      } else {
        S.error = e.message || '请求失败';
        S.videos = [];
        renderMain();
      }
    }
  }

  function quietHealthCheck(siteKey) {
    const h = S.health[siteKey];
    if (h && (h.ok || Date.now() - (h.checkedAt || 0) < 5 * 60e3)) return;
    api('/api/health', { method: 'POST', body: { keys: [siteKey] } })
      .then((r) => {
        S.health = r.health || S.health;
        fillSiteList();
      })
      .catch(() => {});
  }

  /* ==========================================================================
     分类总览
     ========================================================================== */

  const CATALOG_SECTIONS = ['电影', '剧集', '综艺', '动漫', '纪录', '短剧', '类型'];

  function catalogSectionOf(name) {
    const n = String(name || '');
    if (/纪录|記錄|纪实/.test(n)) return '纪录';
    if (/短剧/.test(n)) return '短剧';
    if (/动漫|动画/.test(n)) return '动漫';
    if (/综艺/.test(n)) return '综艺';
    if (/剧/.test(n)) return '剧集';
    if (/电影|片/.test(n)) return '电影';
    return '类型';
  }

  function renderCatalogView() {
    const site = siteByKey(S.activeSite);
    if (site && !(S.classes || []).length) {
      ensureCatalog();
      return;
    }
    renderMain();
  }

  async function ensureCatalog(force = false) {
    const site = siteByKey(S.activeSite);
    if (!site) return renderMain();
    if (S.classes.length && !force) return;
    S.catalogLoading = true;
    S.catalogError = null;
    if (S.view === 'catalog') renderMain();
    try {
      const data = await api(`/api/site/${encodeURIComponent(site.key)}/home`);
      if (Array.isArray(data.classes) && data.classes.length) S.classes = data.classes;
      S.catalogLoading = false;
    } catch (e) {
      S.catalogLoading = false;
      S.catalogError = e.message || '请求失败';
    }
    if (S.view === 'catalog') renderMain();
  }

  function renderCatalog() {
    const main = $('#main');
    if (!S.current) return renderOnboarding();
    const sites = S.current.sites || [];
    const site = siteByKey(S.activeSite);

    if (!site) {
      main.innerHTML = `
        <div class="empty-page">
          <div class="eyebrow">分类</div>
          <h1 class="empty-title">还没有可浏览的信源。</h1>

          <div class="empty-actions" style="margin-top:22px"><button class="btn btn-primary" id="cat-cfg">${icon('link')} 管理订阅</button></div>
        </div>`;
      $('#cat-cfg').onclick = openConfigModal;
      return;
    }
    const siteIdx = sites.indexOf(site);

    if (S.catalogLoading || S.catalogError) {
      if (S.catalogError) {
        main.innerHTML = `
          <div class="empty-page">
            <div class="eyebrow">读取失败</div>
            <h1 class="empty-title">分类没取到。</h1>
            <p class="error-detail">${esc(S.catalogError)}</p>
            <div class="empty-actions" style="margin-top:22px">
              <button class="btn btn-primary" id="cat-retry">${icon('refresh')} 重试</button>
              <button class="btn" id="cat-home">${icon('back')} 去发现页</button>
            </div>
          </div>`;
        $('#cat-retry').onclick = () => ensureCatalog(true);
        $('#cat-home').onclick = () => onNav('home');
        return;
      }
      main.innerHTML = `
        <div class="view-head"><div>
          <div class="eyebrow">分类 · 信源 ${pad2(siteIdx + 1)} / ${pad2(sites.length)} · ${kindLabel(site.kind)}</div>
          <h1 class="view-title">分类</h1>
          <div class="view-sub">${esc(site.name)} · 正在读取分类…</div>
        </div></div>
        ${skeletonGrid(6)}`;
      return;
    }

    const classes = (S.classes || []).filter((c) => c.type_id || c.type_name);
    if (!classes.length) {
      main.innerHTML = `
        <div class="empty-page">
          <div class="eyebrow">分类</div>
          <h1 class="empty-title">这个信源<br>没有给出分类。</h1>

          <div class="empty-actions" style="margin-top:22px"><button class="btn btn-primary" id="cat-home2">${icon('compass')} 去发现页</button></div>
        </div>`;
      $('#cat-home2').onclick = () => onNav('home');
      return;
    }

    const groups = new Map();
    classes.forEach((c) => {
      const sec = catalogSectionOf(c.type_name);
      if (!groups.has(sec)) groups.set(sec, []);
      groups.get(sec).push(c);
    });
    const ordered = CATALOG_SECTIONS.filter((sec) => groups.has(sec));

    main.innerHTML = `
      <div class="view-head">
        <div>
          <div class="eyebrow">分类 · 信源 ${pad2(siteIdx + 1)} / ${pad2(sites.length)} · ${kindLabel(site.kind)}</div>
          <h1 class="view-title">分类</h1>
          <div class="view-sub">${esc(site.name)} · 共 ${classes.length} 个分类 · 选一个进入片单</div>
        </div>
        <div class="view-actions">
          <button class="btn btn-sm" id="cat-home-top">${icon('compass')} 去发现</button>
        </div>
      </div>
      <div class="cat-groups" id="cat-groups">
        ${ordered
          .map((sec) => {
            const list = groups.get(sec);
            return `<section class="cat-group">
              <div class="cat-group-head"><h2>${esc(sec)}</h2><span class="eyebrow">${pad2(list.length)} 个分类</span></div>
              <div class="cat-grid">
                ${list
                  .map(
                    (c, i) =>
                      `<button class="cat-tile" data-t="${esc(c.type_id)}" title="进入「${esc(c.type_name)}」">
                        <span class="cat-idx">${pad2(i + 1)}</span>
                        <span class="cat-name">${esc(c.type_name)}</span>
                        <span class="cat-arrow" aria-hidden="true">→</span>
                      </button>`
                  )
                  .join('')}
              </div>
            </section>`;
          })
          .join('')}
      </div>`;

    $('#cat-groups').onclick = (e) => {
      const tile = e.target.closest('.cat-tile');
      if (!tile) return;
      S.filters = emptyFilters();
      S.siteFilters = [];
      loadHome(site.key, { t: tile.dataset.t, pg: 1 });
    };
    $('#cat-home-top').onclick = () => onNav('home');
  }

  /* ==========================================================================
     直播
     ========================================================================== */

  function liveSources() {
    const lives = (S.current && S.current.lives) || [];
    return lives.map((l, i) => ({ ...l, index: i })).filter((l) => l && l.url);
  }

  function enterLiveView() {
    const list = liveSources();
    if (!list.length) return renderMain();
    if (S.live.index < 0 || !list.some((l) => l.index === S.live.index)) S.live.index = list[0].index;
    if (S.live.loadedIndex !== S.live.index || !S.live.data) loadLive(S.live.index);
    else renderMain();
  }

  async function loadLive(index, opts = {}) {
    const seq = ++S.live.seq;
    S.live.index = index;
    S.live.loading = true;
    S.live.error = null;
    S.live.data = null;
    S.live.group = '';
    S.live.limit = LIVE_PAGE;
    S.live.groupsExpanded = false;
    if (S.view === 'live') renderMain();
    try {
      const data = await api(`/api/live/${index}${opts.fresh ? '?refresh=1' : ''}`);
      if (seq !== S.live.seq) return;
      S.live.loading = false;
      S.live.error = null;
      S.live.data = data;
      S.live.loadedIndex = index;
      if (S.view === 'live') renderMain();
    } catch (e) {
      if (seq !== S.live.seq) return;
      S.live.loading = false;
      S.live.error = e.message || '直播源加载失败';
      if (S.view === 'live') renderMain();
    }
  }

  function fmtClock(ts) {
    const d = new Date(Number(ts));
    if (!Number.isFinite(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** 若直播源配置了 EPG（XMLTV），点选频道时顺带取该频道的当前节目（失败静默，不打扰播放） */
  function maybeLoadEpg(source, ch) {
    const data = S.live.data;
    if (!data || !data.epg || S.live.loadedIndex !== source.index) return;
    if (!S.live.epg) S.live.epg = {};
    const key = `${source.index}|${ch.name}`;
    const hit = S.live.epg[key];
    if (hit && (hit.pending || Date.now() - hit.ts < 5 * 60e3)) return;
    S.live.epg[key] = { text: hit ? hit.text : '', ts: hit ? hit.ts : 0, pending: true };
    const qs = new URLSearchParams({ name: ch.name });
    if (ch.tvgId) qs.set('tvg', ch.tvgId);
    api(`/api/live/${source.index}/epg?${qs.toString()}`)
      .then((r) => {
        let text = '';
        if (r && r.matched && r.current) {
          const cur = r.current;
          const range = cur.start && cur.stop ? ` ${fmtClock(cur.start)}–${fmtClock(cur.stop)}` : '';
          text = `${cur.title}${range}`;
        }
        S.live.epg[key] = { text, ts: Date.now() };
        const card = $$('.ch-card').find((x) => x.dataset.name === ch.name);
        const slot = card && card.querySelector('.ch-epg');
        if (slot) slot.textContent = text ? `正在播：${text}` : '';
      })
      .catch(() => {
        S.live.epg[key] = { text: '', ts: Date.now() };
      });
  }

  function playLiveChannel(source, ch, groupName) {
    maybeLoadEpg(source, ch);
    const detail = {
      site: 'live',
      siteName: '直播',
      vod_id: `live-${source.index}-${ch.name}`,
      vod_name: ch.name,
      vod_pic: '',
      vod_year: '',
      type_name: groupName || '直播',
      vod_content: '',
      sources: [{ name: source.name || '直播', episodes: [{ name: ch.name, url: ch.url }] }],
    };
    playEpisode('live', detail, 0, 0, {
      live: true,
      headers: { ...(source.ua ? { 'User-Agent': source.ua } : {}), ...(ch.headers || {}) },
    });
  }

  function renderLive() {
    const main = $('#main');
    if (!S.current) return renderOnboarding();
    const list = liveSources();

    if (!list.length) {
      main.innerHTML = `
        <div class="empty-page">
          <div class="eyebrow">直播</div>
          <h1 class="empty-title">这个订阅里<br>没有直播源。</h1>
          <div class="empty-actions" style="margin-top:22px">
            <button class="btn btn-primary" id="live-home">${icon('compass')} 去发现页</button>
            <button class="btn" id="live-cfg">${icon('link')} 管理订阅</button>
          </div>
        </div>`;
      $('#live-home').onclick = () => onNav('home');
      $('#live-cfg').onclick = openConfigModal;
      return;
    }

    const cur = S.live;
    const activeSrc = list.find((l) => l.index === cur.index) || list[0];
    const data = cur.data && cur.loadedIndex === activeSrc.index ? cur.data : null;
    const groups = (data && data.groups) || [];
    const curGroup = cur.group && groups.some((g) => g.name === cur.group) ? cur.group : '';
    const chans = curGroup
      ? ((groups.find((g) => g.name === curGroup) || {}).channels || []).map((c) => ({ ...c, group: curGroup }))
      : groups.flatMap((g) => g.channels.map((c) => ({ ...c, group: g.name })));
    const showLimit = Math.max(LIVE_PAGE, cur.limit || LIVE_PAGE);
    const shown = chans.slice(0, showLimit);
    const rest = chans.length - shown.length;
    const CHIP_FOLD = 14;
    let visGroups = groups;
    if (!cur.groupsExpanded && groups.length > CHIP_FOLD) {
      visGroups = groups.slice(0, CHIP_FOLD);
      if (curGroup && !visGroups.some((g) => g.name === curGroup)) {
        const cg = groups.find((g) => g.name === curGroup);
        if (cg) visGroups = visGroups.concat([cg]);
      }
    }

    main.innerHTML = `
      <div class="view-head">
        <div>
          <div class="eyebrow">直播 · ${list.length} 个直播源 · 数据来自订阅的 lives</div>
          <h1 class="view-title">直播</h1>
          <div class="view-sub">${esc(activeSrc.name)}${data ? ` · ${data.total} 个频道 · ${groups.length} 个分组` : cur.loading ? ' · 正在读取频道…' : ''}</div>
        </div>
        <div class="view-actions">
          <button class="btn btn-sm" id="live-refresh" ${cur.loading ? 'disabled' : ''}>${icon('refresh')} 刷新频道</button>
        </div>
      </div>
      <div class="live-layout">
        <aside class="live-sources" aria-label="直播源">
          <div class="eyebrow live-src-head">直播源</div>
          ${list
            .map(
              (l) => `<button class="live-src ${l.index === activeSrc.index ? 'active' : ''}" data-i="${l.index}" title="${esc(l.name)}">
                <span class="ls-name">${esc(l.name)}</span>
                <span class="ls-sub">${l.index === activeSrc.index && data ? `${data.total} 个频道` : '点击加载'}</span>
              </button>`
            )
            .join('')}
        </aside>
        <section class="live-main" id="live-main">
          ${
            cur.loading
              ? `<div class="live-state"><span class="mini-spin"></span> 正在读取直播源…</div>`
              : cur.error
              ? `<div class="empty-inline"><h3>这个直播源没有加载出来</h3><p>${esc(cur.error)}</p><div class="empty-actions" style="margin-top:14px"><button class="btn btn-sm btn-primary" id="live-retry">${icon('refresh')} 重试</button></div></div>`
              : data
              ? `<div class="live-groups" id="live-groups">
                   <button class="gchip ${!curGroup ? 'active' : ''}" data-g="">全部 <i>${data.total}</i></button>
                   ${visGroups.map((g) => `<button class="gchip ${curGroup === g.name ? 'active' : ''}" data-g="${esc(g.name)}">${esc(g.name)} <i>${g.channels.length}</i></button>`).join('')}
                   ${
                     groups.length > CHIP_FOLD
                       ? `<button class="gchip gchip-toggle" type="button" id="live-groups-toggle">${
                           cur.groupsExpanded ? '收起分组 ↑' : `展开其余 ${groups.length - visGroups.length} 个分组 ↓`
                         }</button>`
                       : ''
                   }
                 </div>
                 <div class="live-grid" id="live-grid">
                   ${shown
                     .map((c, i) => {
                       const e = S.live.epg && S.live.epg[`${activeSrc.index}|${c.name}`];
                       const epgLine = e && e.text ? `正在播：${e.text}` : '';
                       return `<button class="ch-card" data-i="${i}" data-name="${esc(c.name)}" title="播放「${esc(c.name)}」">
                         <span class="ch-play">${icon('play')}</span>
                         <span class="ch-name">${esc(c.name)}</span>
                         <span class="ch-sub">${esc(c.group || '直播')}</span>
                         <span class="ch-epg">${esc(epgLine)}</span>
                       </button>`;
                     })
                     .join('')}
                 </div>
                 ${
                   rest > 0
                     ? `<div class="load-more live-more"><button class="btn btn-sm" id="live-more">${icon('chevron')} 再显示 ${Math.min(LIVE_PAGE, rest)} 个 · 已显示 ${shown.length} / ${chans.length}</button></div>`
                     : ''
                 }`
              : ''
          }
        </section>
      </div>`;

    $$('.live-src', main).forEach((b) => {
      b.onclick = () => {
        const i = Number(b.dataset.i);
        if (i === activeSrc.index && data) return;
        loadLive(i);
      };
    });
    const rf = $('#live-refresh');
    if (rf) rf.onclick = () => loadLive(activeSrc.index, { fresh: true });
    const retry = $('#live-retry');
    if (retry) retry.onclick = () => loadLive(activeSrc.index, { fresh: true });
    const gbox = $('#live-groups');
    if (gbox) {
      gbox.onclick = (e) => {
        if (e.target.closest('#live-groups-toggle')) {
          S.live.groupsExpanded = !S.live.groupsExpanded;
          renderLive();
          return;
        }
        const b = e.target.closest('.gchip');
        if (!b) return;
        S.live.group = b.dataset.g || '';
        S.live.limit = LIVE_PAGE;
        renderLive();
      };
    }
    const lm = $('#live-more');
    if (lm) {
      lm.onclick = () => {
        const keep = main.scrollTop;
        S.live.limit = showLimit + LIVE_PAGE;
        renderLive();
        main.scrollTop = keep;
      };
    }
    const grid = $('#live-grid');
    if (grid) {
      grid.onclick = (e) => {
        const b = e.target.closest('.ch-card');
        if (!b) return;
        const c = chans[Number(b.dataset.i)];
        if (c) playLiveChannel(activeSrc, c, c.group);
      };
    }
  }

  /* ==========================================================================
     搜索
     ========================================================================== */

  function getSearchHistory() {
    try {
      const a = JSON.parse(localStorage.getItem('tvbox.searches') || '[]');
      return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && x) : [];
    } catch (_) {
      return [];
    }
  }
  function setSearchHistory(arr) {
    try {
      localStorage.setItem('tvbox.searches', JSON.stringify(arr.slice(0, 10)));
    } catch (_) {}
  }
  function pushSearchHistory(wd) {
    setSearchHistory([wd, ...getSearchHistory().filter((x) => x !== wd)]);
  }

  function showSearchHistory() {
    const panel = $('#search-history');
    const input = $('#search-input');
    if (!panel) return;
    const q = (input.value || '').trim().toLowerCase();
    const all = getSearchHistory();
    const hist = q ? all.filter((x) => x.toLowerCase().includes(q)) : all;
    // 没输入时，顺便把当前信源刚读到的片名当作「试试搜这些」
    const seen = new Set(all.map((x) => x.toLowerCase()));
    const sugg = q || S.view !== 'home' ? [] : (S.videos || [])
      .map((v) => v.vod_name)
      .filter((n) => n && !seen.has(n.toLowerCase()))
      .filter((n, i, arr) => arr.indexOf(n) === i)
      .slice(0, 5);
    if (!hist.length && !sugg.length) {
      panel.hidden = true;
      return;
    }
    panel.innerHTML =
      (hist.length
        ? `<div class="sh-head"><span>最近搜索</span><button class="sh-clear" id="sh-clear" type="button">清空</button></div>` +
          hist.map((w) => `<button class="sh-item" type="button" data-q="${esc(w)}">${icon('clock')}<span>${esc(w)}</span></button>`).join('')
        : '') +
      (sugg.length
        ? `<div class="sh-head"><span>当前信源 · 试试搜这些</span><span></span></div>` +
          sugg.map((w) => `<button class="sh-item" type="button" data-q="${esc(w)}">${icon('search')}<span>${esc(w)}</span></button>`).join('')
        : '');
    panel.hidden = false;
  }
  function hideSearchHistory() {
    const panel = $('#search-history');
    if (panel) panel.hidden = true;
  }

  /** 有上限的并发执行：避免几十个信源同时搜索把蜘蛛 worker 池打满引发级联超时 */
  async function mapLimit(items, limit, fn) {
    const out = new Array(items.length);
    let cursor = 0;
    const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
      while (cursor < items.length) {
        const i = cursor++;
        out[i] = await fn(items[i], i);
      }
    });
    await Promise.all(workers);
    return out;
  }

  async function doSearch(word) {
    const wd = String(word || '').trim();
    if (!wd) return;
    if (!S.current) {
      toast('先导入订阅，才能跨站搜索', '', 2000);
      openConfigModal();
      return;
    }
    const input = $('#search-input');
    if (input) {
      input.value = wd;
      input.blur();
    }
    hideSearchHistory();
    pushSearchHistory(wd);

    const seq = ++S.searchSeq;
    S.view = 'search';
    S.searchWord = wd;
    S.searchLoading = true;
    S.searchGroups = [];
    S.searchStarted = Date.now();
    S.expanded = new Set();
    S.searchSites = searchableSites();
    renderSidebar();
    renderMain();
    const m = $('#main');
    if (m) m.scrollTop = 0;

    const sites = S.searchSites;
    if (!sites.length) {
      S.searchLoading = false;
      renderMain();
      return;
    }
    // 并发限流：同时最多 6 个信源在查，其余排队；每组结果按原索引回填展示
    await mapLimit(sites, 6, async (site, idx) => {
      const group = await searchOnSite(site, wd);
      if (seq !== S.searchSeq) return;
      S.searchGroups[idx] = group;
      const done = S.searchGroups.filter(Boolean).length;
      S.searchLoading = done < sites.length;
      if (S.view === 'search') renderMainKeepScroll();
    });
  }

  /** 单个信源的搜索请求：失败收敛成 {error}，调用方按分组展示 */
  async function searchOnSite(site, wd) {
    try {
      const r = await api(`/api/site/${encodeURIComponent(site.key)}/search?wd=${encodeURIComponent(wd)}`);
      return { site, videos: r.videos || [], error: null };
    } catch (e) {
      return { site, videos: [], error: e.message || '请求失败' };
    }
  }

  async function retrySearchSite(site, idx) {
    const seq = S.searchSeq;
    S.searchGroups[idx] = { site, videos: [], error: null, pending: true };
    renderMainKeepScroll();
    const group = await searchOnSite(site, S.searchWord);
    if (seq !== S.searchSeq || S.view !== 'search') return;
    S.searchGroups[idx] = group;
    renderMainKeepScroll();
  }

  function renderSearch() {
    const main = $('#main');
    const sites = S.searchSites || [];
    const groups = (S.searchGroups || []).filter(Boolean);
    const done = groups.length;
    const failed = groups.filter((g) => g.error);
    const total = groups.reduce((n, g) => n + (g.videos ? g.videos.length : 0), 0);
    const okSites = groups.filter((g) => g.videos && g.videos.length).length;
    const elapsed = Math.max(0.1, (Date.now() - S.searchStarted) / 1000).toFixed(1);

    const sub = S.searchLoading
      ? `<span class="live">正在查询 ${done} / ${sites.length} 个信源…</span> 已返回 ${total} 条`
      : `${total} 条结果 · ${okSites} 个信源有结果${failed.length ? ` · ${failed.length} 个失败` : ''} · 用时 ${elapsed}s`;

    main.innerHTML = `
      <div class="view-head">
        <div>
          <div class="eyebrow">跨站搜索</div>
          <h1 class="view-title">搜索「${esc(S.searchWord)}」</h1>
          <div class="search-summary">${sub}</div>
        </div>
        <div class="view-actions">
          <button class="btn btn-sm" id="search-back">${icon('back')} 返回</button>
        </div>
      </div>
      <div id="search-body"></div>`;

    const body = $('#search-body');
    if (!done && S.searchLoading) {
      body.innerHTML = skeletonGrid(8);
    } else {
      if (!total && !S.searchLoading) {
        body.innerHTML += emptyInline(
          '没有找到相关影片',
          `<button class="btn btn-sm" id="search-retry">${icon('refresh')} 重新搜索</button>`
        );
        const r = $('#search-retry');
        if (r) r.onclick = () => doSearch(S.searchWord);
      }
      sites.forEach((site, idx) => {
        const g = S.searchGroups[idx];
        if (!g || !g.videos || !g.videos.length) return;
        const list = g.videos;
        const expanded = S.expanded.has(site.key);
        const shown = expanded ? list : list.slice(0, 8);
        const sec = document.createElement('section');
        sec.className = 'group';
        sec.innerHTML = `
          <div class="group-head">
            <span class="group-name">${esc(site.name)}</span>
            <span class="group-rule"></span>
            <span class="group-count">${list.length} 条结果</span>
          </div>
          <div class="grid"></div>
          ${list.length > 8 && !expanded ? `<div class="group-more"><button class="link-btn" data-more="${esc(site.key)}">展开其余 ${list.length - 8} 条</button></div>` : ''}`;
        const grid = $('.grid', sec);
        shown.forEach((v) => grid.appendChild(videoCard(v, { showSite: false })));
        const moreBtn = $('[data-more]', sec);
        if (moreBtn) {
          moreBtn.onclick = () => {
            S.expanded.add(site.key);
            renderMainKeepScroll();
          };
        }
        body.appendChild(sec);
      });

      if (failed.length) {
        const block = document.createElement('div');
        block.className = 'search-failed';
        block.innerHTML =
          `<div class="eyebrow" style="margin-bottom:6px">查询失败的信源</div>` +
          failed
            .map((g) => {
              const idx = sites.indexOf(g.site);
              return `<div class="failed-item"><span class="pill bad"></span><span class="fname">${esc(g.site.name)}</span><span class="ferr" title="${esc(g.error)}">${esc(g.error)}</span><button class="link-btn" data-retry="${idx}">重试</button></div>`;
            })
            .join('');
        block.addEventListener('click', (e) => {
          const b = e.target.closest('[data-retry]');
          if (!b) return;
          const idx = Number(b.dataset.retry);
          retrySearchSite(sites[idx], idx);
        });
        body.appendChild(block);
      }
    }

    $('#search-back').onclick = () => {
      S.view = 'home';
      renderSidebar();
      if (S.activeSite) loadHome(S.activeSite, { t: S.category });
      else renderMain();
    };
  }

  /* ==========================================================================
     测速
     ========================================================================== */

  async function runHealth() {
    if (S.healthRunning) return;
    if (!S.current) {
      toast('先导入订阅，再测速', '', 1800);
      return;
    }
    S.healthRunning = true;
    if (S.view === 'health') renderMain();
    try {
      const r = await api('/api/health', { method: 'POST', body: {} });
      S.health = r.health || {};
      fillSiteList();
      const ok = Object.values(S.health).filter((x) => x.ok).length;
      const all = Object.keys(S.health).length;
      toast(`测速完成：${ok} / ${all} 个信源可用`, ok ? 'ok' : 'err', 2800);
    } catch (e) {
      toast('测速失败：' + e.message, 'err');
    } finally {
      S.healthRunning = false;
      if (S.view === 'health') renderMain();
    }
  }

  function renderHealth() {
    const main = $('#main');
    if (!S.current) {
      main.innerHTML = `<div class="empty-page">
        <div class="eyebrow">线路体检</div>
        <h1 class="empty-title">还没有可以测速的订阅。</h1>
        <div class="empty-actions" style="margin-top:22px"><button class="btn btn-primary" id="health-import">${icon('plus')} 导入订阅</button></div>
      </div>`;
      $('#health-import').onclick = openConfigModal;
      return;
    }
    const sites = (S.current.sites || []).filter((s) => s.supported);
    const best = bestSiteKey();
    const times = Object.values(S.health)
      .map((h) => h.checkedAt)
      .filter(Boolean);
    const last = times.length ? relTime(Math.max(...times)) : '尚未测速';

    const rows = sites
      .map((s) => {
        const h = S.health[s.key];
        let status = '<span class="pill unknown">未测</span>';
        let lat = '—';
        let bar = '';
        let err = '';
        if (h) {
          if (h.ok) {
            const slow = h.latency > 1500;
            status = `<span class="pill ${slow ? 'slow' : 'ok'}">${slow ? '偏慢' : '可用'}</span>`;
            lat = `${h.latency} ms`;
            const w = Math.max(4, Math.min(100, Math.round((1 - Math.min(h.latency, 4000) / 4000) * 100)));
            bar = `<div class="h-bar"><i class="${slow ? 'slow' : ''}" style="width:${w}%"></i></div>`;
          } else {
            status = '<span class="pill bad">失败</span>';
            err = h.error || '';
          }
        }
        const dot = !h ? '' : h.ok ? (h.latency > 1500 ? 'slow' : 'ok') : 'bad';
        return `<div class="h-row${s.hide ? ' is-hidden' : ''}">
          <div class="h-name"><span class="site-dot ${dot}"></span><span>${esc(s.name)}</span>${s.key === best ? '<span class="h-best">最快</span>' : ''}</div>
          <div class="h-kind">${kindLabelShort(s.kind)}</div>
          <div>${status}</div>
          <div class="h-lat">${lat}</div>
          <div>${bar}</div>
          <div class="h-err" title="${esc(err)}">${esc(err)}</div>
          <div class="h-action">${s.key === S.activeSite ? '<span class="ci-current-tag">当前</span>' : `<button class="btn btn-sm btn-ghost" data-use="${esc(s.key)}">使用</button>`}</div>
        </div>`;
      })
      .join('');

    main.innerHTML = `
      <div class="view-head">
        <div>
          <div class="eyebrow">线路体检</div>
          <h1 class="view-title">信源测速</h1>
          <div class="view-sub">上次测速：${esc(last)} · 结果用于搜索排序与自动换源</div>
        </div>
        <div class="view-actions">
          <button class="btn btn-primary btn-sm" id="health-run" ${S.healthRunning ? 'disabled' : ''}>${icon('pulse')} ${S.healthRunning ? '测速中…' : '开始测速'}</button>
        </div>
      </div>
      ${
        sites.length
          ? `<div class="health" id="health-table">
              <div class="h-row h-head"><span>信源</span><span>类型</span><span>状态</span><span>延迟</span><span>响应</span><span>备注</span><span></span></div>
              ${rows}
            </div>`
          : emptyInline('没有可测速的信源')
      }
`;

    $('#health-run').onclick = async () => {
      await runHealth();
    };
    const table = $('#health-table');
    if (table) {
      table.onclick = (e) => {
        const b = e.target.closest('[data-use]');
        if (!b) return;
        S.view = 'home';
        renderSidebar();
        switchSite(b.dataset.use);
      };
    }
  }

  /* ==========================================================================
     历史 / 收藏 视图
     ========================================================================== */

  function renderHistory() {
    const main = $('#main');
    const items = S.library.history || [];
    main.innerHTML = `
      <div class="view-head">
        <div>
          <div class="eyebrow">本机记录</div>
          <h1 class="view-title">观看历史</h1>
          <div class="view-sub">${items.length} 条记录 · 只保存在这台电脑上</div>
        </div>
        ${items.length ? `<div class="view-actions"><button class="btn btn-sm btn-ghost" id="hist-clear">${icon('trash')} 清空历史</button></div>` : ''}
      </div>
      ${items.length ? `<div class="hist-list" id="hist-list"></div>` : emptyInline('还没有观看记录', `<button class="btn btn-sm" id="hist-home">去首页</button>`)}`;

    if (items.length) {
      const list = $('#hist-list');
      items.forEach((h) => list.appendChild(historyRow(h)));
    }
    const homeBtn = $('#hist-home');
    if (homeBtn) homeBtn.onclick = () => onNav('home');
    const clear = $('#hist-clear');
    if (clear) {
      clear.onclick = async () => {
        const ok = await confirmDialog({
          eyebrow: '清空记录',
          title: '清空全部观看历史？',
          text: '所有影片的观看进度都会被删除，且无法恢复。收藏不受影响。',
          okText: '清空',
          danger: true,
        });
        if (!ok) return;
        try {
          const r = await api('/api/library/history', { method: 'DELETE' });
          S.library.history = r.history || [];
          updateNavCounts();
          renderMain();
          toast('已清空观看历史');
        } catch (e) {
          toast('清空失败：' + e.message, 'err');
        }
      };
    }
  }

  function historyRow(h) {
    const pct = h.duration > 0 ? Math.min(100, Math.round((h.progress / h.duration) * 100)) : 0;
    const node = el(`<div class="hitem" role="button" tabindex="0">
      <div class="hitem-thumb">
        <div class="mini-fb">${esc((h.vod_name || '影').slice(0, 1))}</div>
        ${h.vod_pic ? `<img src="${esc(proxied(h.vod_pic))}" alt="" class="img-fallback" />` : ''}
      </div>
      <div class="hitem-info">
        <div class="hitem-title">${esc(h.vod_name)}</div>
        <div class="hitem-sub">${esc(h.epName || '第' + ((h.epIndex || 0) + 1) + '集')} · 已看 <b>${pct}%</b> · ${esc(h.siteName || '')} · ${esc(relTime(h.updatedAt))}</div>
      </div>
      <div class="hitem-progress"><i style="width:${pct}%"></i></div>
      <div class="hitem-actions">
        <button class="btn btn-sm" data-act="resume">继续播放</button>
        <button class="icon-x" data-act="del" title="删除这条记录" aria-label="删除这条记录">${icon('close')}</button>
      </div>
    </div>`);
    node.addEventListener('click', (e) => {
      if (e.target.closest('[data-act="del"]')) {
        e.stopPropagation();
        deleteHistory(h);
        return;
      }
      resumeFromHistory(h);
    });
    node.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target === node) {
        e.preventDefault();
        resumeFromHistory(h);
      }
    });
    return node;
  }

  function renderFavorites() {
    const main = $('#main');
    const items = S.library.favorites || [];
    main.innerHTML = `
      <div class="view-head">
        <div>
          <div class="eyebrow">片单</div>
          <h1 class="view-title">我的收藏</h1>
          <div class="view-sub">${items.length} 部影片 · 详情页点「收藏」即可加入</div>
        </div>
      </div>
      ${items.length ? `<div class="grid" id="fav-grid"></div>` : emptyInline('收藏夹还是空的', `<button class="btn btn-sm" id="fav-home">去首页</button>`)}`;
    if (items.length) {
      const grid = $('#fav-grid');
      items.forEach((v) => grid.appendChild(videoCard({ ...v, siteName: v.siteName || siteNameOf(v.site) }, { showSite: true, favorite: true })));
    }
    const homeBtn = $('#fav-home');
    if (homeBtn) homeBtn.onclick = () => onNav('home');
  }

  /* ==========================================================================
     详情
     ========================================================================== */

  function detailRoot() {
    let root = $('#detail-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'detail-root';
      root.className = 'detail';
      $('#app').appendChild(root);
    }
    return root;
  }

  async function openDetail(siteKey, id) {
    if (!siteKey || !id) return;
    S.detailSite = siteKey;
    S.detailRetryId = id;
    S.detail = null;
    S.detailLoading = true;
    S.detailError = null;
    S.detailSourceIndex = 0;
    S.detailNewestFirst = false;
    const seq = ++S.detailSeq;
    const root = detailRoot();
    renderDetail();
    root.scrollTop = 0;
    try {
      const d = await api(`/api/site/${encodeURIComponent(siteKey)}/detail?id=${encodeURIComponent(id)}`);
      if (seq !== S.detailSeq) return;
      S.detail = d;
      S.detailLoading = false;
      const h = findHistory(d.site || siteKey, d.vod_id);
      if (h) S.detailSourceIndex = clamp(h.sourceIndex, 0, Math.max(0, (d.sources || []).length - 1));
      renderDetail();
    } catch (e) {
      if (seq !== S.detailSeq) return;
      S.detailLoading = false;
      S.detailError = e.message || '读取失败';
      renderDetail();
    }
  }

  function rerenderDetailKeepScroll() {
    const root = $('#detail-root');
    if (!root) return;
    const top = root.scrollTop;
    renderDetail();
    root.scrollTop = top;
  }

  function closeDetail() {
    S.detailSeq++;
    const root = $('#detail-root');
    if (root) root.remove();
    S.detail = null;
    S.detailLoading = false;
    S.detailError = null;
    if (homeDirty && S.view === 'home') {
      homeDirty = false;
      renderMainKeepScroll();
    }
  }

  function renderDetail() {
    const root = detailRoot();

    if (S.detailLoading) {
      root.innerHTML = `<div class="detail-inner detail-skeleton">
        <div class="detail-hero">
          <div class="sk sk-poster"></div>
          <div>
            <div class="sk sk-line" style="width:32%;height:12px;margin-top:4px"></div>
            <div class="sk sk-line" style="width:60%;height:30px;margin-top:16px"></div>
            <div class="sk sk-line" style="width:42%;height:11px"></div>
            <div class="sk sk-line" style="width:86%;margin-top:22px"></div>
            <div class="sk sk-line" style="width:68%"></div>
            <div class="sk sk-line" style="width:210px;height:34px;margin-top:24px"></div>
          </div>
        </div>
      </div>`;
      return;
    }

    if (S.detailError) {
      root.innerHTML = `<div class="detail-inner"><div class="empty-page" style="padding-top:26px">
        <div class="eyebrow">详情读取失败</div>
        <h1 class="empty-title" style="font-size:28px">没能打开这部影片。</h1>
        <p class="error-detail">${esc(S.detailError)}</p>
        <div class="empty-actions" style="margin-top:22px">
          <button class="btn btn-primary" id="detail-retry">${icon('refresh')} 重试</button>
          <button class="btn" id="detail-err-back">${icon('back')} 返回</button>
        </div>
      </div></div>`;
      $('#detail-retry').onclick = () => openDetail(S.detailSite, S.detailRetryId);
      $('#detail-err-back').onclick = closeDetail;
      return;
    }

    const d = S.detail;
    if (!d) return;
    const siteKey = d.site || S.detailSite;
    const sources = d.sources || [];
    const si = clamp(S.detailSourceIndex, 0, Math.max(0, sources.length - 1));
    const src = sources[si] || null;
    const eps = src?.episodes || [];
    const h = findHistory(siteKey, d.vod_id);
    const fav = isFavorite(siteKey, d.vod_id);
    const hasHistory = !!h;
    const hasProgress = !!(h && h.progress >= 2);

    const primary = eps.length
      ? hasHistory
        ? `<button class="btn btn-primary" id="detail-play">${icon('play')} 继续播放 · ${esc(h.epName || '第' + ((h.epIndex || 0) + 1) + '集')}</button>`
        : `<button class="btn btn-primary" id="detail-play">${icon('play')} 播放第 1 集</button>`
      : '';

    const descText = S.settings.cleanContent !== false ? cleanContent(d.vod_content) : d.vod_content;
    const meta = [d.vod_year, d.vod_area, d.type_name]
      .filter(Boolean)
      .map((x) => `<span>${esc(x)}</span>`)
      .join('');

    root.innerHTML = `<div class="detail-inner">
      <div class="detail-hero">
        <div class="detail-poster">
          ${posterFallbackHtml(d)}
          ${d.vod_pic ? `<img src="${esc(proxied(d.vod_pic))}" alt="" class="img-fallback" />` : ''}
        </div>
        <div class="detail-info">
          <button class="btn btn-ghost btn-sm detail-back" id="detail-back">${icon('back')} 返回</button>
          <h1 class="detail-title">${esc(d.vod_name)}</h1>
          <div class="detail-meta">
            ${meta}
            ${d.vod_remarks ? `<span class="rm">${esc(d.vod_remarks)}</span>` : ''}
            <span class="src">${esc(d.siteName || siteNameOf(siteKey))}</span>
          </div>
          <p class="detail-desc">${esc(descText || '这个信源没有提供简介。')}</p>
          <div class="detail-actions">
            ${primary}
            ${hasProgress ? `<button class="btn" id="detail-restart">${icon('replay')} 从头播放</button>` : ''}
            <button class="btn ${fav ? 'is-fav' : ''}" id="detail-fav">${icon(fav ? 'bookmarkFill' : 'bookmark')} ${fav ? '已收藏' : '收藏'}</button>
            <button class="btn btn-ghost" id="detail-research">${icon('search')} 换源搜索</button>
          </div>
          ${
            hasHistory
              ? `<div class="detail-last">上次看到 <b>${esc(h.epName || '第' + ((h.epIndex || 0) + 1) + '集')}</b>${hasProgress ? ` · ${fmtTime(h.progress)}${h.duration ? ' / ' + fmtTime(h.duration) : ''}` : ''} · ${esc(relTime(h.updatedAt))}</div>`
              : ''
          }
        </div>
      </div>
      <div class="detail-body">
        ${
          sources.length
            ? `<div class="detail-sec-head">
                <span class="eyebrow">播放线路 · ${sources.length} 条 · 当前线路 ${eps.length} 集</span>
                ${eps.length > 12 ? `<div class="ep-tools"><button class="link-btn" id="ep-order">${S.detailNewestFirst ? '改回正序' : '倒序排列'}</button></div>` : ''}
              </div>
              <div class="tabs" id="detail-tabs" role="tablist">
                ${sources
                  .map(
                    (s, i) => `<button class="tab ${i === si ? 'active' : ''}" data-si="${i}" title="${esc(s.name)}"><span class="tab-no">线路 ${pad2(i + 1)}</span>${esc(s.name)}<span class="tab-n">${((s && s.episodes) || []).length} 集</span></button>`
                  )
                  .join('')}
              </div>
              <div class="ep-grid" id="ep-grid"></div>`
            : `<div class="empty-inline"><h3>没有可用的播放线路</h3></div>`
        }
      </div>
    </div>`;

    if (eps.length) {
      const grid = $('#ep-grid');
      const order = eps.map((_, i) => i);
      if (S.detailNewestFirst) order.reverse();
      order.forEach((i) => {
        const ep = eps[i];
        const isResume = h && h.epName === ep.name;
        const b = document.createElement('button');
        b.className = 'ep' + (isResume ? ' resume' : '');
        b.textContent = ep.name;
        b.title = isResume ? `${ep.name} · 上次看到这里` : ep.name;
        b.onclick = () => playEpisode(siteKey, d, si, i);
        grid.appendChild(b);
      });
    }

    $('#detail-back').onclick = closeDetail;
    if ($('#detail-play')) {
      $('#detail-play').onclick = () => {
        if (hasHistory && h) playFromHistory(h, d);
        else playEpisode(siteKey, d, si, 0, { startAt: 0 });
      };
    }
    if ($('#detail-restart')) $('#detail-restart').onclick = () => playEpisode(siteKey, d, si, 0, { startAt: 0 });
    $('#detail-fav').onclick = () => toggleFavorite(pickVod({ ...d, site: siteKey }));
    $('#detail-research').onclick = () => {
      const name = d.vod_name;
      closeDetail();
      doSearch(name);
    };

    const tabs = $('#detail-tabs');
    if (tabs) {
      tabs.onclick = (e) => {
        const b = e.target.closest('.tab');
        if (!b) return;
        const i = Number(b.dataset.si);
        if (i === S.detailSourceIndex) return;
        S.detailSourceIndex = i;
        rerenderDetailKeepScroll();
      };
    }
    const orderBtn = $('#ep-order');
    if (orderBtn) {
      orderBtn.onclick = () => {
        S.detailNewestFirst = !S.detailNewestFirst;
        rerenderDetailKeepScroll();
      };
    }
  }

  function playFromHistory(h, d) {
    if (!d || !d.sources || !d.sources.length) return;
    let si = clamp(h.sourceIndex, 0, d.sources.length - 1);
    if (h.sourceName) {
      const idx = d.sources.findIndex((s) => s.name === h.sourceName);
      if (idx >= 0) si = idx;
    }
    const eps = (d.sources[si] && d.sources[si].episodes) || [];
    if (!eps.length) return;
    let ei = eps.findIndex((e) => e.name === h.epName);
    if (ei < 0) ei = clamp(h.epIndex, 0, Math.max(0, eps.length - 1));
    const siteKey = d.site || S.detailSite;
    S.detail = d;
    S.detailSite = siteKey;
    playEpisode(siteKey, d, si, ei, { startAt: h.progress || 0 });
  }

  async function resumeFromHistory(h) {
    if (!h) return;
    const site = siteByKey(h.site);
    if (!site || !site.supported) {
      toast('这条记录对应的信源已不在当前订阅里', 'err', 2800);
      return;
    }
    try {
      const d = await api(`/api/site/${encodeURIComponent(h.site)}/detail?id=${encodeURIComponent(h.vod_id)}`);
      if (!d.sources || !d.sources.length) {
        toast('这个信源没有返回可播放的线路，可以到详情页换源搜索', 'err', 3200);
        S.detailSite = h.site;
        S.detail = d;
        S.detailLoading = false;
        S.detailError = null;
        renderDetail();
        return;
      }
      const wasProgress = h.progress > 1;
      playFromHistory(h, d);
      if (wasProgress) toast(`从 ${fmtTime(h.progress)} 继续播放`, 'ok', 1600);
    } catch (e) {
      toast('打开失败：' + e.message, 'err', 2800);
    }
  }

  /* ==========================================================================
     播放器
     ========================================================================== */

  let hlsInstance = null;
  let mpegtsInstance = null;
  let playTimer = null;
  let idleTimer = null;
  let nextTimeout = null;
  let nextInterval = null;
  let lastHistSave = 0;
  const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
  const RATIOS = [
    { id: 'contain', label: '适应窗口' },
    { id: 'cover', label: '填满窗口' },
    { id: '16:9', label: '16:9 拉伸' },
    { id: '4:3', label: '4:3 拉伸' },
  ];

  function newPlayerState() {
    return {
      site: '',
      siteName: '',
      detail: null,
      sourceIndex: 0,
      epIndex: 0,
      tried: new Set(),
      switching: false,
      failOpen: false,
      sidebarOpen: prefs.sidebar === true,
      failed: false,
      videoReady: false,
      startAt: 0,
      seekApplied: true,
      playSeq: 0,
      levels: [],
      manualLevel: -1,
      levelHeight: 0,
      ratio: prefs.ratio || 'contain',
      sub: null,
      subOffset: 0,
      subSize: prefs.subSize || 'md',
      subActive: false,
      introSkipped: false,
      outroSkipped: false,
      headers: {},
      live: false,
      playUrl: '',
      currentMediaUrl: '',
      adCheckAt: 0,
      adToastShown: false,
      prefetched: false,
    };
  }

  function destroyHls() {
    if (hlsInstance) {
      try {
        hlsInstance.destroy();
      } catch (_) {}
      hlsInstance = null;
    }
    if (mpegtsInstance) {
      try {
        mpegtsInstance.pause();
        mpegtsInstance.unload();
        mpegtsInstance.destroy();
      } catch (_) {}
      mpegtsInstance = null;
    }
  }

  function hideNextCard() {
    clearTimeout(nextTimeout);
    clearInterval(nextInterval);
    nextTimeout = null;
    nextInterval = null;
    const c = $('#next-card');
    if (c) {
      c.classList.remove('show');
      c.innerHTML = '';
    }
  }

  function isDirectMedia(url) {
    const s = String(url || '');
    if (/\.(m3u8|mp4|flv|mkv|ts|webm|mov|mp3|m4a|aac)(\?|#|$)/i.test(s)) return true;
    const dec = safeDecode(s);
    if (dec !== s && /\.(m3u8|mp4|flv|mkv|ts|webm|mov|mp3|m4a|aac)(\?|#|$)/i.test(dec)) return true;
    return false;
  }

  async function playEpisode(siteKey, detail, sourceIndex, epIndex, opts = {}) {
    const src = detail.sources && detail.sources[sourceIndex];
    const ep = src && src.episodes && src.episodes[epIndex];
    if (!ep) return;

    const prev = S.player;
    if (prev && prev.detail) saveCurrentProgress(); // 先保存上一条的进度

    // 只有同一站点、同一部片（vod_id 相同，缺 id 时退回同名）才复用上一份播放状态，
    // 否则不同站的同名片会错误继承进度/字幕/片头片尾跳过设置
    const sameShow =
      prev &&
      prev.detail &&
      prev.site === siteKey &&
      (prev.detail.vod_id != null || detail.vod_id != null
        ? String(prev.detail.vod_id) === String(detail.vod_id)
        : prev.detail.vod_name === detail.vod_name);
    const p = sameShow ? prev : newPlayerState();

    p.site = siteKey;
    p.siteName = detail.siteName || siteNameOf(siteKey);
    p.detail = detail;
    p.live = !!opts.live;
    p.sourceIndex = sourceIndex;
    p.epIndex = epIndex;
    p.tried.add(siteKey);
    S.player = p;
    lastHistSave = 0;

    renderPlayer();
    saveCurrentProgress();
    const siteMeta = siteByKey(siteKey);
    const isSpider = siteMeta && (siteMeta.kind === 'csp' || String(siteMeta.kind || '').startsWith('spider'));
    let playUrl = ep.url;
    let epHeaders = ep.headers && typeof ep.headers === 'object' ? ep.headers : {};
    let resolved = null;
    // 蜘蛛站详情只解析首集，其余选集在这里按需解析，避免详情打开时串行打几十次网络请求
    if (isSpider && !ep.resolved && !isDirectMedia(playUrl)) {
      setStatus('正在解析选集…', true);
      setLoading(true);
      try {
        const r = await api(`/api/site/${encodeURIComponent(siteKey)}/play`, {
          method: 'POST',
          body: { flag: src.name || '', id: ep.url },
        });
        if (S.player !== p) return;
        ep.url = r.url;
        ep.headers = r.headers || {};
        ep.resolved = true;
        playUrl = r.url;
        epHeaders = ep.headers;
        resolved = { url: r.url, headers: epHeaders, parser: r.parser || '', format: r.format || '' };
      } catch (e) {
        if (S.player !== p) return;
        failCurrent(p, e.message || '解析选集失败');
        return;
      }
    }
    startPlayback(p, playUrl, opts.startAt || 0, {
      ...opts,
      resolved,
      headers: { ...epHeaders, ...(opts.headers || {}) },
    });
    if (idleTimer) clearTimeout(idleTimer);
  }

  /**
   * 播放前处理：先判断是不是直链；不是直链就交给服务端的 JSON 解析器解析，
   * 再把解析得到的地址与请求头交给播放器。用 playSeq 防止连续切集时旧的异步结果覆盖新的。
   */
  async function startPlayback(p, url, startAt, opts = {}) {
    const seq = ++p.playSeq;
    p.introSkipped = false;
    p.outroSkipped = false;
    p.adToastShown = false;
    p.adCheckAt = Date.now();
    p.failed = false;

    const site = siteByKey(p.site);
    const siteHeaders = (site && site.header) || {};
    let resolved = opts.resolved || null;

    if (!resolved && !opts.live && !isDirectMedia(url)) {
      setStatus('正在解析播放地址…', true);
      setLoading(true);
      try {
        const r = await api('/api/resolve', {
          method: 'POST',
          body: { siteKey: p.site, url, flag: (p.detail.sources[p.sourceIndex] || {}).name || '' },
        });
        if (S.player !== p || seq !== p.playSeq) return;
        resolved = { url: r.url, headers: r.headers || {}, parser: r.parser || '', format: r.format || '' };
      } catch (e) {
        if (S.player !== p || seq !== p.playSeq) return;
        failCurrent(p, e.message || '解析播放地址失败');
        return;
      }
    }
    if (S.player !== p || seq !== p.playSeq) return;

    const headers = { ...siteHeaders, ...((resolved && resolved.headers) || {}), ...(opts.headers || {}) };
    p.headers = headers;
    p.playUrl = url;
    loadVideo(resolved ? resolved.url : url, startAt, { headers, format: (resolved && resolved.format) || '' });
  }

  function failCurrent(p, reason) {
    if (!p || S.player !== p || p.failed) return;
    p.failed = true;
    clearTimeout(playTimer);
    destroyHls();
    setLoading(false);
    if (p.live) {
      showFailCard(reason || '直播源不可用');
    } else if (S.settings.autoSwitch && !p.switching) {
      setStatus(`线路失效：${reason}，正在其他信源中查找…`, true);
      tryAutoSwitch(reason);
    } else if (!p.switching) {
      showFailCard(reason);
    }
  }

  /* ---------------- 播放器菜单 / 弹层 ---------------- */

  function closePlayerMenu() {
    const m = $('#pmenu');
    if (m) m.remove();
  }
  function closePlayerDialog() {
    const d = $('#pdialog');
    if (d) d.remove();
  }
  function closePlayerPopups() {
    closePlayerMenu();
    closePlayerDialog();
  }

  function openPlayerMenu(anchor, items, title) {
    closePlayerMenu();
    const player = $('#player-el');
    if (!player) return;
    const menu = document.createElement('div');
    menu.className = 'pmenu';
    menu.id = 'pmenu';
    menu.innerHTML =
      (title ? `<div class="pmenu-title">${esc(title)}</div>` : '') +
      items
        .map(
          (it, i) =>
            `<button class="pmenu-item ${it.active ? 'active' : ''}" data-i="${i}" ${it.disabled ? 'disabled' : ''}><span>${esc(it.label)}</span>${it.active ? icon('check') : ''}</button>`
        )
        .join('');
    ($('#player-root') || document.body).appendChild(menu);
    const r = anchor.getBoundingClientRect();
    const mw = 220;
    menu.style.left = Math.max(12, Math.min(window.innerWidth - mw - 12, r.left)) + 'px';
    menu.style.bottom = Math.max(12, window.innerHeight - r.top + 10) + 'px';
    $$('.pmenu-item', menu).forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const it = items[Number(b.dataset.i)];
        closePlayerMenu();
        if (it && it.onClick) it.onClick();
      };
    });
  }

  function openPlayerDialog(html, onMount) {
    closePlayerDialog();
    closePlayerMenu();
    const wrap = document.createElement('div');
    wrap.className = 'pdialog-backdrop';
    wrap.id = 'pdialog';
    wrap.innerHTML = `<div class="pdialog" role="dialog">${html}</div>`;
    ($('#player-root') || document.body).appendChild(wrap);
    wrap.addEventListener('pointerdown', (e) => {
      if (e.target === wrap) closePlayerDialog();
    });
    if (onMount) onMount(wrap);
    wake();
  }

  /* ---------------- 清晰度 / 倍速 ---------------- */

  function levelLabel(l) {
    if (!l) return '';
    if (l.height) return `${l.height}P`;
    if (l.name) return l.name;
    return l.bitrate ? `${Math.round(l.bitrate / 1000)}k` : '原画';
  }

  function updateQualityUI() {
    const p = S.player;
    const btn = $('#p-quality');
    if (!p || !btn) return;
    if (!p.levels || p.levels.length < 2) {
      btn.style.display = 'none';
      return;
    }
    btn.style.display = '';
    if (p.manualLevel >= 0 && p.levels[p.manualLevel]) {
      btn.textContent = levelLabel(p.levels[p.manualLevel]);
      btn.classList.add('on');
    } else {
      const cur = p.levels.find((l) => l.height === p.levelHeight);
      btn.textContent = cur ? `自动·${levelLabel(cur)}` : '自动';
      btn.classList.remove('on');
    }
  }

  function setupLevels(hls) {
    const p = S.player;
    if (!p) return;
    p.levels = (hls.levels || []).map((l, i) => ({
      index: i,
      height: Number(l.height) || 0,
      bitrate: Number(l.bitrate) || 0,
      name: l.name || '',
    }));
    const pref = Number(prefs.quality) || 0;
    if (p.levels.length && pref > 0) {
      let pick = -1;
      let best = -1;
      p.levels.forEach((l, i) => {
        if (l.height && l.height <= pref && l.height > best) {
          best = l.height;
          pick = i;
        }
      });
      if (pick < 0) pick = 0;
      p.manualLevel = pick;
      try {
        hls.startLevel = pick;
        hls.currentLevel = pick;
      } catch (_) {}
    } else {
      p.manualLevel = -1;
      try {
        hls.currentLevel = -1;
      } catch (_) {}
    }
    updateQualityUI();
  }

  function setManualLevel(idx) {
    const hls = hlsInstance;
    const p = S.player;
    if (!hls || !p) return;
    if (idx < 0) {
      try {
        hls.currentLevel = -1;
      } catch (_) {}
      p.manualLevel = -1;
      prefs.quality = 0;
      toast('清晰度：自动', '', 1400);
    } else {
      try {
        hls.currentLevel = idx;
      } catch (_) {}
      p.manualLevel = idx;
      prefs.quality = (p.levels[idx] && p.levels[idx].height) || 0;
      toast(`清晰度：${levelLabel(p.levels[idx])}`, '', 1400);
    }
    savePrefs();
    updateQualityUI();
    wake();
  }

  function openQualityMenu(anchor) {
    const p = S.player;
    if (!p) return;
    if (!p.levels || !p.levels.length) {
      toast('这条线路只有一档清晰度', '', 1500);
      return;
    }
    const items = [{ label: '自动（按网速切换）', active: p.manualLevel < 0, onClick: () => setManualLevel(-1) }];
    p.levels
      .slice()
      .sort((a, b) => (b.height || 0) - (a.height || 0) || b.bitrate - a.bitrate)
      .forEach((l) => {
        items.push({
          label: `${levelLabel(l)}  ·  ${Math.round(l.bitrate / 1000)} kbps`,
          active: p.manualLevel === l.index,
          onClick: () => setManualLevel(l.index),
        });
      });
    openPlayerMenu(anchor, items, '清晰度');
  }

  function setRate(r) {
    const v = $('#video');
    if (!v) return;
    const rate = RATES.includes(Number(r)) ? Number(r) : 1;
    v.playbackRate = rate;
    prefs.rate = rate;
    savePrefs();
    updateRateUI();
    wake();
  }

  function openRateMenu(anchor) {
    const v = $('#video');
    const cur = v ? Number(v.playbackRate) || 1 : 1;
    const items = RATES.slice()
      .sort((a, b) => b - a)
      .map((r) => ({ label: `${r}×`, active: Math.abs(cur - r) < 0.01, onClick: () => setRate(r) }));
    openPlayerMenu(anchor, items, '倍速');
  }

  function changeRate(delta) {
    const v = $('#video');
    if (!v) return;
    const cur = Number(v.playbackRate) || 1;
    const idx = RATES.indexOf(cur);
    const next = idx >= 0 ? RATES[clamp(idx + delta, 0, RATES.length - 1)] : 1;
    setRate(next);
    toast(`倍速 ${next}×`, '', 1200);
  }

  /* ---------------- 画面比例 / 画中画 ---------------- */

  function ratioLabel(id) {
    return (RATIOS.find((r) => r.id === id) || RATIOS[0]).label;
  }

  function applyRatio(ratio) {
    const p = S.player;
    if (!p) return;
    const valid = RATIOS.some((r) => r.id === ratio) ? ratio : 'contain';
    p.ratio = valid;
    prefs.ratio = valid;
    savePrefs();
    const stage = $('.player-stage');
    if (stage) {
      RATIOS.forEach((r) => stage.classList.remove('ratio-' + r.id.replace(':', '-')));
      stage.classList.add('ratio-' + valid.replace(':', '-'));
    }
    wake();
  }

  function cycleRatio() {
    const p = S.player;
    if (!p) return;
    const idx = Math.max(0, RATIOS.findIndex((r) => r.id === p.ratio));
    const next = RATIOS[(idx + 1) % RATIOS.length];
    applyRatio(next.id);
    toast(`画面比例：${next.label}`, '', 1400);
  }

  async function togglePip() {
    const v = $('#video');
    if (!v) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (v.requestPictureInPicture) {
        await v.requestPictureInPicture();
      } else {
        toast('当前环境不支持画中画', '', 1600);
      }
    } catch (e) {
      toast('画中画打开失败：' + (e.message || '未知原因'), 'err', 2000);
    }
    wake();
  }

  function updatePipUI() {
    const btn = $('#p-pip');
    if (btn) btn.classList.toggle('on', !!document.pictureInPictureElement);
  }

  /* ---------------- 字幕 ---------------- */

  function parseSrtToVtt(text) {
    let s = String(text || '')
      .replace(/^\uFEFF/, '')
      .replace(/\r/g, '');
    // 时间码统一成 HH:MM:SS.mmm（同时支持 HH:MM:SS,mmm 与 MM:SS,mmm）
    s = s.replace(/(\d{1,2}):(\d{2})(?::(\d{2}))?[,.](\d{3})/g, (m, a, b, c, ms) => {
      const h = c ? a : '0';
      const m2 = c ? b : a;
      const sec = c ? c : b;
      return `${String(h).padStart(2, '0')}:${String(m2).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${ms}`;
    });
    if (/^WEBVTT/.test(s.trim())) return s.trim();
    s = s.replace(/^\s*\d+\s*$/gm, ''); // 去掉 SRT 的序号行
    s = s.replace(/\n{3,}/g, '\n\n');
    return 'WEBVTT\n\n' + s.trim() + '\n';
  }

  function parseVttCues(vtt) {
    const blocks = String(vtt || '')
      .replace(/\r/g, '')
      .split(/\n{2,}/);
    const cues = [];
    for (const b of blocks) {
      const lines = b.split('\n').filter((l) => l.trim() !== '');
      if (!lines.length) continue;
      let idx = 0;
      if (!lines[0].includes('-->')) idx = 1;
      const tl = lines[idx];
      if (!tl || !tl.includes('-->')) continue;
      // 同时支持带小时（HH:MM:SS.mmm）与不带小时（MM:SS.mmm）两种时间码
      const m = tl.match(
        /(?:(\d{2,}):)?(\d{1,2}):(\d{2})\.(\d{1,3})\s*-->\s*(?:(\d{2,}):)?(\d{1,2}):(\d{2})\.(\d{1,3})/
      );
      if (!m) continue;
      const toSec = (h, mi, s, ms) =>
        (h ? Number(h) * 3600 : 0) + Number(mi) * 60 + Number(s) + Number(ms.padEnd(3, '0')) / 1000;
      const st = toSec(m[1], m[2], m[3], m[4]);
      const en = toSec(m[5], m[6], m[7], m[8]);
      const text = lines.slice(idx + 1).join('\n').trim();
      if (text) cues.push({ start: st, end: en, text });
    }
    return cues;
  }

  /** 用 TextTrack + VTTCue 直接渲染：延迟调整只改时间，不依赖浏览器异步加载 <track> */
  function applySubtitle() {
    const p = S.player;
    const v = $('#video');
    if (!p || !v) return;
    if (p.subTrack) {
      try {
        p.subTrack.mode = 'disabled';
      } catch (_) {}
      p.subTrack = null;
    }
    const player = $('#player-el');
    if (player) {
      ['sub-sm', 'sub-md', 'sub-lg'].forEach((c) => player.classList.remove(c));
      player.classList.add('sub-' + (p.subSize || 'md'));
    }
    if (!p.sub || !p.sub.cues || !p.sub.cues.length) {
      p.subActive = false;
      updateSubUI();
      return;
    }
    try {
      const track = v.addTextTrack('subtitles', p.sub.name || '外挂字幕', 'zh');
      track.mode = 'showing';
      const off = Number(p.subOffset) || 0;
      for (const c of p.sub.cues) {
        const st = Math.max(0, c.start + off);
        const en = Math.max(st + 0.2, c.end + off);
        const cue = new window.VTTCue(st, en, c.text);
        track.addCue(cue);
      }
      p.subTrack = track;
      p.subActive = true;
    } catch (_) {
      p.subActive = false;
    }
    updateSubUI();
  }

  /** 字幕解码：先按 UTF-8 解，出现替换符（U+FFFD）说明是 GBK/GB18030 等本地编码时回退重解 */
  function decodeSubtitleText(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const text = new TextDecoder('utf-8').decode(bytes);
    if (!text.includes('\uFFFD')) return text;
    try {
      const gbk = new TextDecoder('gbk').decode(bytes);
      if (!gbk.includes('\uFFFD')) return gbk;
    } catch (_) {}
    return text;
  }

  function loadSubtitleText(text, name, url) {
    const p = S.player;
    if (!p) return;
    const cues = parseVttCues(parseSrtToVtt(text));
    if (!cues.length) {
      toast('没有识别到字幕时间轴，请确认是 SRT / VTT 文件', 'err', 2400);
      return;
    }
    p.sub = { name: name || '外挂字幕', cues, url: url || '' };
    p.subOffset = 0;
    applySubtitle();
    toast(`已加载字幕：${p.sub.name}（${cues.length} 条）`, 'ok', 1800);
  }

  function updateSubUI() {
    const p = S.player;
    const btn = $('#p-sub');
    if (btn) btn.classList.toggle('on', !!(p && p.subActive));
  }

  function openSubDialog() {
    const p = S.player;
    if (!p) return;
    const sizes = [
      { id: 'sm', label: '小' },
      { id: 'md', label: '中' },
      { id: 'lg', label: '大' },
    ];
    openPlayerDialog(
      `<div class="pd-head"><div><div class="eyebrow">字幕</div><h3>外挂字幕</h3></div><button class="icon-x" id="pd-close" aria-label="关闭">${icon('close')}</button></div>
      <div class="pd-row"><label class="btn btn-sm" for="sub-file">${icon('folder')} 选择本地文件<input type="file" id="sub-file" accept=".srt,.vtt,.txt" hidden /></label></div>
      <div class="pd-row"><input class="input" id="sub-url" placeholder="字幕地址（.srt / .vtt）" spellcheck="false" value="${esc(p.sub?.url || '')}" /><button class="btn btn-sm btn-primary" id="sub-fetch">加载</button></div>
      <div class="pd-row"><span class="pd-label">延迟</span><div class="seg" id="sub-offset"><button data-d="-0.5">− 0.5 秒</button><span class="pd-val" id="sub-offset-val">${(p.subOffset || 0).toFixed(1)} 秒</span><button data-d="0.5">+ 0.5 秒</button></div></div>
      <div class="pd-row"><span class="pd-label">字号</span><div class="seg" id="sub-size">${sizes.map((s) => `<button data-s="${s.id}" class="${(p.subSize || 'md') === s.id ? 'active' : ''}">${s.label}</button>`).join('')}</div></div>
      <div class="pd-row pd-foot"><button class="btn btn-sm btn-ghost" id="sub-off">关闭字幕</button><span class="pd-status" id="sub-status">${p.sub ? '当前：' + esc(p.sub.name) : '未加载字幕'}</span></div>`,
      (wrap) => {
        $('#pd-close', wrap).onclick = closePlayerDialog;
        $('#sub-file', wrap).onchange = (e) => {
          const f = e.target.files && e.target.files[0];
          if (!f) return;
          // 读原始字节再解码，UTF-8 失败时自动回退 GBK（很多老字幕是 GBK 编码）
          const reader = new FileReader();
          reader.onload = () => {
            loadSubtitleText(decodeSubtitleText(reader.result || new Uint8Array(0)), f.name);
            const st = $('#sub-status');
            if (st) st.textContent = '当前：' + f.name;
          };
          reader.onerror = () => toast('字幕文件读取失败', 'err', 1800);
          reader.readAsArrayBuffer(f);
        };
        $('#sub-fetch', wrap).onclick = async () => {
          const url = $('#sub-url', wrap).value.trim();
          if (!/^https?:\/\//i.test(url)) {
            toast('请输入以 http 开头的字幕地址', 'err', 1800);
            return;
          }
          const st = $('#sub-status');
          if (st) st.textContent = '正在加载…';
          try {
            const res = await fetch(proxied(url));
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const text = decodeSubtitleText(await res.arrayBuffer());
            if (!text.trim()) throw new Error('字幕内容为空');
            const fname = url.split('/').pop().split('?')[0] || '网络字幕';
            loadSubtitleText(text, fname, url);
            if (st) st.textContent = '当前：' + fname;
          } catch (e) {
            if (st) st.textContent = '加载失败：' + e.message;
            toast('字幕加载失败：' + e.message, 'err', 2200);
          }
        };
        $$('#sub-offset button', wrap).forEach((b) => {
          b.onclick = () => {
            const cp = S.player;
            if (!cp) return;
            cp.subOffset = Math.round(((cp.subOffset || 0) + Number(b.dataset.d)) * 10) / 10;
            const v = $('#sub-offset-val', wrap);
            if (v) v.textContent = cp.subOffset.toFixed(1) + ' 秒';
            if (cp.sub) applySubtitle();
            wake();
          };
        });
        $$('#sub-size button', wrap).forEach((b) => {
          b.onclick = () => {
            const cp = S.player;
            if (!cp) return;
            cp.subSize = b.dataset.s;
            prefs.subSize = cp.subSize;
            savePrefs();
            $$('#sub-size button', wrap).forEach((x) => x.classList.toggle('active', x === b));
            applySubtitle();
          };
        });
        $('#sub-off', wrap).onclick = () => {
          const cp = S.player;
          if (!cp) return;
          cp.sub = null;
          cp.subOffset = 0;
          applySubtitle();
          const st = $('#sub-status');
          if (st) st.textContent = '已关闭字幕';
          toast('已关闭字幕', '', 1400);
        };
      }
    );
  }

  /* ---------------- 片头片尾 ---------------- */

  function skipKey(p) {
    return `${p.site}:${p.detail?.vod_id || ''}`;
  }
  function readSkipMap() {
    try {
      return JSON.parse(localStorage.getItem('tvbox.skip') || '{}') || {};
    } catch (_) {
      return {};
    }
  }
  function skipFor(p) {
    const o = readSkipMap()[skipKey(p)] || {};
    const gi = Number(S.settings.skipIntro) || 0;
    const go = Number(S.settings.skipOutro) || 0;
    return {
      intro: o.intro != null ? Number(o.intro) || 0 : gi,
      outro: o.outro != null ? Number(o.outro) || 0 : go,
    };
  }
  function saveSkipFor(p, intro, outro) {
    const map = readSkipMap();
    if (intro > 0 || outro > 0) map[skipKey(p)] = { intro, outro };
    else delete map[skipKey(p)];
    try {
      localStorage.setItem('tvbox.skip', JSON.stringify(map));
    } catch (_) {}
  }

  function openSkipDialog() {
    const p = S.player;
    if (!p) return;
    const cur = skipFor(p);
    openPlayerDialog(
      `<div class="pd-head"><div><div class="eyebrow">片头片尾</div><h3>${esc(p.detail.vod_name)}</h3></div><button class="icon-x" id="pd-close" aria-label="关闭">${icon('close')}</button></div>
      <div class="pd-row"><span class="pd-label">片头（秒）</span><div class="pd-num"><input class="input" id="skip-intro" type="number" min="0" max="600" step="1" value="${cur.intro}" /></div></div>
      <div class="pd-row"><span class="pd-label">片尾（秒）</span><div class="pd-num"><input class="input" id="skip-outro" type="number" min="0" max="600" step="1" value="${cur.outro}" /></div></div>
      <div class="pd-row pd-foot"><button class="btn btn-sm btn-primary" id="skip-save">保存</button><button class="btn btn-sm btn-ghost" id="skip-clear">恢复默认</button></div>`,
      (wrap) => {
        $('#pd-close', wrap).onclick = closePlayerDialog;
        $('#skip-save', wrap).onclick = () => {
          const intro = clamp(Number($('#skip-intro', wrap).value) || 0, 0, 600);
          const outro = clamp(Number($('#skip-outro', wrap).value) || 0, 0, 600);
          saveSkipFor(p, intro, outro);
          closePlayerDialog();
          toast(intro || outro ? `已保存：片头 ${intro} 秒 / 片尾 ${outro} 秒` : '已恢复默认（不跳过）', 'ok', 2000);
        };
        $('#skip-clear', wrap).onclick = () => {
          saveSkipFor(p, 0, 0);
          $('#skip-intro', wrap).value = '0';
          $('#skip-outro', wrap).value = '0';
          toast('已清除本片设置，跟随全局默认', '', 1800);
        };
      }
    );
  }

  function checkSkip(v) {
    const p = S.player;
    if (!p || p.live || p.failOpen || !p.videoReady) return;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (!dur) return;
    const { intro, outro } = skipFor(p);
    if (intro > 0 && !p.introSkipped && v.currentTime > 0.15 && v.currentTime < intro - 0.4) {
      p.introSkipped = true;
      if (intro < dur - 1) {
        try {
          v.currentTime = intro;
        } catch (_) {}
        toast(`已跳过片头 ${Math.round(intro)} 秒`, '', 1500);
      }
    }
    if (outro > 0 && !p.outroSkipped && dur > outro + 2 && v.currentTime >= dur - outro) {
      p.outroSkipped = true;
      const src = p.detail.sources[p.sourceIndex];
      if (p.epIndex + 1 < src.episodes.length) {
        toast('已跳过片尾，播放下一集', '', 1500);
        nextEpisode();
      } else {
        try {
          v.currentTime = Math.max(0, dur - 0.08);
        } catch (_) {}
      }
    }
  }

  /* ---------------- 更多 / 复制 / 重载 ---------------- */

  function copyText(text) {
    const s = String(text || '');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(s).then(
        () => toast('已复制播放直链', 'ok', 1600),
        () => fallbackCopy(s)
      );
    } else {
      fallbackCopy(s);
    }
  }
  function fallbackCopy(s) {
    try {
      const ta = document.createElement('textarea');
      ta.value = s;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      toast(ok ? '已复制播放直链' : '复制失败，请手动选择', ok ? 'ok' : 'err', 1800);
    } catch (_) {
      toast('复制失败', 'err', 1600);
    }
  }

  function reloadCurrent() {
    const p = S.player;
    if (!p) return;
    const src = p.detail.sources[p.sourceIndex];
    const ep = src && src.episodes[p.epIndex];
    if (!ep) return;
    const v = $('#video');
    const at = v && Number.isFinite(v.currentTime) ? v.currentTime : 0;
    closePlayerPopups();
    loadVideo(p.currentMediaUrl || ep.url, at, { headers: p.headers });
  }

  function openMoreMenu(anchor) {
    const p = S.player;
    if (!p) return;
    const items = [
      { label: `画面比例 · ${ratioLabel(p.ratio)}`, onClick: cycleRatio },
      { label: `片头片尾 · 片头 ${skipFor(p).intro}s / 片尾 ${skipFor(p).outro}s`, onClick: openSkipDialog },
      { label: '复制播放直链', onClick: () => copyText(p.currentMediaUrl || p.playUrl) },
      { label: '重新加载当前集', onClick: reloadCurrent },
    ];
    const hls = hlsInstance;
    const tracks = (hls && hls.audioTracks) || [];
    if (tracks.length > 1) {
      items.push({ label: '音轨', disabled: true });
      tracks.forEach((t, i) => {
        items.push({
          label: `  ${i + 1}. ${t.name || t.lang || '音轨 ' + (i + 1)}`,
          active: hls.audioTrack === i,
          onClick: () => {
            try {
              hls.audioTrack = i;
              toast(`已切换音轨：${t.name || t.lang || '音轨 ' + (i + 1)}`, '', 1600);
            } catch (_) {}
          },
        });
      });
    }
    openPlayerMenu(anchor, items, '更多');
  }

  /* ---------------- 播放器渲染 ---------------- */

  function renderPlayer() {
    const p = S.player;
    if (!p) return;
    const d = p.detail;
    const src = d.sources[p.sourceIndex];
    const eps = d.sources[p.sourceIndex].episodes;
    const ep = eps[p.epIndex] || {};
    const root = $('#player-root');
    document.body.classList.add('player-open');
    hideNextCard();
    closePlayerPopups();

    root.innerHTML = `
      <div class="player ${p.live ? 'live ' : ''}${p.subSize ? 'sub-' + p.subSize : 'sub-md'}" id="player-el">
        <div class="player-stage ratio-${(p.ratio || 'contain').replace(':', '-')}"><video id="video" playsinline></video></div>
        <div class="player-loading" id="player-loading"><div class="spinner"></div></div>
        <button class="player-center-play" id="p-center-play" title="播放 (空格)" aria-label="播放">${icon('play')}</button>
        <div class="player-status" id="player-status"><span class="mini-spin"></span><span id="player-status-text"></span></div>
        <div class="player-fail" id="player-fail" hidden></div>

        <div class="player-top" id="player-top">
          <button class="player-back" id="p-close" title="返回 (Esc)" aria-label="返回">${icon('back')}</button>
          <div class="player-heading">
            <div class="player-title">${esc(d.vod_name)}</div>
            <div class="player-sub" id="player-sub">${
              p.live
                ? `直播 · ${esc(src ? src.name : '')}`
                : `${esc(p.siteName || '')} · ${esc(src ? src.name : '')} · ${esc(ep.name || '')}`
            }</div>
          </div>
          <div class="player-top-right">
            ${
              p.live
                ? `<span class="pchip on" title="正在播放直播频道">${icon('tv')} 直播</span>`
                : `${S.settings.incognito ? `<span class="pchip on" title="无痕播放中：不写入观看历史">${icon('eyeOff')} 无痕</span>` : ''}
            <button class="pchip ${S.settings.autoSwitch ? 'on' : ''}" id="p-autoswitch" title="播放失败时自动切换其他信源">${icon('switch')} 自动换源 ${S.settings.autoSwitch ? '开' : '关'}</button>
            <button class="pchip" id="p-side-top" title="收起 / 展开片单">${icon('list')} 片单</button>`
            }
          </div>
        </div>

        <aside class="player-side ${p.sidebarOpen ? '' : 'hidden'}" id="player-side">
          <div class="ps-head">
            <span class="eyebrow">片单</span>
            <button class="ps-close" id="ps-close" title="收起片单" aria-label="收起片单">${icon('close')}</button>
          </div>
          <div class="ps-body">
            <div class="ps-label">线路 · ${d.sources.length} 条</div>
            <div class="ps-lines" id="ps-lines"></div>
            <div class="ps-label">选集 · 共 ${eps.length} 集</div>
            <div class="ps-eps" id="ps-eps"></div>
          </div>
        </aside>

        <div class="next-card" id="next-card"></div>

        <div class="player-controls" id="player-controls">
          <div class="pg" id="pg" role="slider" aria-label="播放进度">
            <div class="pg-track">
              <div class="pg-buf" id="pg-buf"></div>
              <div class="pg-fill" id="pg-fill"></div>
              <div class="pg-knob" id="pg-knob"></div>
            </div>
            <div class="pg-tip" id="pg-tip">00:00</div>
          </div>
          <div class="pc-row">
            <button class="pc-btn play" id="p-play" title="播放 / 暂停 (空格)">${icon('play')}</button>
            <button class="pc-btn" id="p-next" title="下一集 (N)">${icon('next')}</button>
            <div class="pc-time"><b id="p-cur">00:00</b> / <span id="p-dur">00:00</span></div>
            <div class="pc-spacer"></div>
            <button class="pc-btn pc-rate pc-quality" id="p-quality" style="display:none" title="清晰度 (C)">自动</button>
            <button class="pc-btn pc-rate" id="p-rate" title="倍速 ([ / ])">1.0×</button>
            <button class="pc-btn" id="p-sub" title="字幕 (S)">${icon('subtitle')}</button>
            <button class="pc-btn" id="p-pip" title="画中画 (P)">${icon('pip')}</button>
            <button class="pc-btn" id="p-more" title="更多">${icon('more')}</button>
            <div class="pc-vol">
              <button class="pc-btn" id="p-mute" title="静音 (M)">${icon('volume')}</button>
              <input type="range" id="p-vol" min="0" max="1" step="0.02" aria-label="音量" />
            </div>
            <button class="pc-btn ${p.sidebarOpen ? 'on' : ''}" id="p-side" title="片单">${icon('list')}</button>
            <button class="pc-btn" id="p-fs" title="全屏 (F)">${icon('fullscreen')}</button>
          </div>
        </div>
      </div>`;

    // 线路列表
    const linesBox = $('#ps-lines');
    d.sources.forEach((s, i) => {
      const b = document.createElement('button');
      b.className = 'ps-line' + (i === p.sourceIndex ? ' active' : '');
      b.innerHTML = `<span class="pl-name">${esc(s.name)}</span><span class="ps-meta">${s.episodes.length} 集</span>`;
      b.onclick = () => {
        if (i === p.sourceIndex) return;
        const keepEp = Math.min(p.epIndex, Math.max(0, s.episodes.length - 1));
        playEpisode(p.site, p.detail, i, keepEp);
      };
      linesBox.appendChild(b);
    });
    // 选集
    const epBox = $('#ps-eps');
    eps.forEach((e, i) => {
      const b = document.createElement('button');
      b.className = 'ps-ep' + (i === p.epIndex ? ' active' : '');
      b.textContent = e.name;
      b.title = e.name;
      b.onclick = () => {
        if (i === p.epIndex && p.videoReady) return;
        playEpisode(p.site, p.detail, p.sourceIndex, i);
      };
      epBox.appendChild(b);
    });
    const activeEp = $('.ps-ep.active', epBox);
    if (activeEp) activeEp.scrollIntoView({ block: 'nearest' });

    const video = $('#video');
    video.volume = clamp(prefs.volume, 0, 1);
    video.muted = !!prefs.muted;
    video.playbackRate = RATES.includes(Number(prefs.rate)) ? Number(prefs.rate) : 1;

    /* --- 视频事件 --- */
    video.addEventListener('timeupdate', onTimeUpdate);
    video.addEventListener('durationchange', updateTimeUI);
    video.addEventListener('progress', updateBuffered);
    video.addEventListener('play', onPlayState);
    video.addEventListener('pause', onPlayState);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', () => {
      if (S.player && !S.player.failed && S.player.videoReady === false) setLoading(true);
    });
    video.addEventListener('ended', onEnded);
    video.addEventListener('error', () => {
      // 播放失败进运行日志：含 MEDIA_ERR 代码与当前地址形态，便于归因（源侧流失效 vs 内核不支持）
      const code = video.error ? video.error.code : 0;
      const detail = video.error && video.error.message ? video.error.message : '未知';
      const srcKind = (video.currentSrc || video.src || '').startsWith('blob:') ? 'MSE' : '直链';
      try { reportLog('error', `播放失败 MEDIA_ERR(${code}) ${detail}，源类型: ${srcKind}`); } catch (_) {}
    });
    video.addEventListener('click', () => {
      if (S.player && !S.player.failOpen) togglePlay();
    });
    video.addEventListener('dblclick', toggleFullscreen);
    video.addEventListener('enterpictureinpicture', updatePipUI);
    video.addEventListener('leavepictureinpicture', updatePipUI);

    /* --- 顶栏与控制条 --- */
    $('#p-close').onclick = closePlayer;
    const autoBtn = $('#p-autoswitch');
    if (autoBtn) {
      autoBtn.onclick = async () => {
        S.settings.autoSwitch = !S.settings.autoSwitch;
        const chip = $('#p-autoswitch');
        if (chip) {
          chip.classList.toggle('on', !!S.settings.autoSwitch);
          chip.innerHTML = `${icon('switch')} 自动换源 ${S.settings.autoSwitch ? '开' : '关'}`;
        }
        try {
          await api('/api/settings', { method: 'PUT', body: { autoSwitch: S.settings.autoSwitch } });
        } catch (_) {}
        toast(S.settings.autoSwitch ? '已开启自动换源' : '已关闭自动换源', '', 1500);
      };
    }
    const toggleSide = () => {
      p.sidebarOpen = !p.sidebarOpen;
      prefs.sidebar = p.sidebarOpen;
      savePrefs();
      const side = $('#player-side');
      if (side) side.classList.toggle('hidden', !p.sidebarOpen);
      const btn = $('#p-side');
      if (btn) btn.classList.toggle('on', p.sidebarOpen);
    };
    const sideTop = $('#p-side-top');
    if (sideTop) sideTop.onclick = toggleSide;
    const psClose = $('#ps-close');
    if (psClose) psClose.onclick = toggleSide;
    $('#p-side').onclick = toggleSide;

    $('#p-play').onclick = togglePlay;
    const centerPlay = $('#p-center-play');
    if (centerPlay) centerPlay.onclick = togglePlay;
    const volBox = $('.pc-vol');
    if (volBox) volBox.addEventListener('wheel', (e) => {
      e.preventDefault();
      changeVolume(e.deltaY < 0 ? 0.05 : -0.05);
    }, { passive: false });
    $('#p-next').onclick = nextEpisode;
    $('#p-rate').onclick = (e) => openRateMenu(e.currentTarget);
    $('#p-quality').onclick = (e) => openQualityMenu(e.currentTarget);
    $('#p-sub').onclick = openSubDialog;
    $('#p-pip').onclick = togglePip;
    $('#p-more').onclick = (e) => openMoreMenu(e.currentTarget);
    $('#p-mute').onclick = toggleMute;
    $('#p-fs').onclick = toggleFullscreen;
    $('#p-vol').addEventListener('input', (e) => {
      prefs.volume = clamp(Number(e.target.value), 0, 1);
      prefs.muted = prefs.volume === 0;
      applyVolume();
      savePrefs();
    });

    wireProgress();
    updateVolumeUI();
    updateRateUI();
    updateTimeUI();
    updatePlayState();
    updateQualityUI();
    updateSubUI();
    updatePipUI();
    if (!document.pictureInPictureEnabled) {
      const pb = $('#p-pip');
      if (pb) pb.style.display = 'none';
    }

    const playerEl = $('#player-el');
    playerEl.addEventListener('mousemove', wake);
    playerEl.addEventListener('pointerdown', wake);
    $('#player-controls').addEventListener('pointerdown', wake);
    $('#player-side').addEventListener('pointerdown', wake);
    $('#player-root').addEventListener('pointerdown', (e) => {
      if (!e.target.closest('#pmenu') && !e.target.closest('#pdialog')) closePlayerPopups();
    });
    wake();
  }

  function wake() {
    const elx = $('#player-el');
    if (!elx) return;
    elx.classList.remove('idle');
    clearTimeout(idleTimer);
    if (S.player && S.player.failOpen) return;
    idleTimer = setTimeout(() => {
      const v = $('#video');
      const c = $('#next-card');
      const menuOpen = !!$('#pmenu') || !!$('#pdialog');
      if (S.player && v && !v.paused && !S.player.failOpen && !menuOpen && !(c && c.classList.contains('show'))) {
        elx.classList.add('idle');
      }
    }, 2800);
  }

  function onPlaying() {
    const p = S.player;
    if (!p) return;
    p.videoReady = true;
    clearTimeout(playTimer);
    setLoading(false);
    setStatus('');
    updatePlayState();
    updateTimeUI();
    pollAdblockToast(p, 0);
  }

  function onPlayState() {
    updatePlayState();
    const elx = $('#player-el');
    const v = $('#video');
    if (!elx || !v) return;
    if (v.paused) {
      elx.classList.remove('idle');
      clearTimeout(idleTimer);
    } else {
      wake();
    }
  }

  function updatePlayState() {
    const v = $('#video');
    const btn = $('#p-play');
    if (!v || !btn) return;
    btn.innerHTML = icon(v.paused ? 'play' : 'pause');
    const elx = $('#player-el');
    if (elx) elx.classList.toggle('paused', !!v.paused);
  }

  function setLoading(on) {
    const ld = $('#player-loading');
    if (ld) ld.style.display = on ? 'grid' : 'none';
  }

  function setStatus(text, spinning = true) {
    const box = $('#player-status');
    if (!box) return;
    if (!text) {
      box.classList.remove('show');
      return;
    }
    const t = $('#player-status-text');
    if (t) t.textContent = text;
    const sp = $('.mini-spin', box);
    if (sp) sp.style.display = spinning ? '' : 'none';
    box.classList.add('show');
  }

  function updateTimeUI() {
    const v = $('#video');
    if (!v) return;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    const cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;
    const curEl = $('#p-cur');
    const durEl = $('#p-dur');
    const liveNow = !!(S.player && S.player.live);
    if (curEl) curEl.textContent = liveNow ? '直播中' : fmtTime(cur);
    if (durEl) durEl.textContent = liveNow ? 'LIVE' : dur ? fmtTime(dur) : '00:00';
    const pg = $('#pg');
    if (pg && !pg.classList.contains('dragging')) {
      const pct = dur ? Math.min(100, (cur / dur) * 100) : 0;
      const f = $('#pg-fill');
      const k = $('#pg-knob');
      if (f) f.style.width = pct + '%';
      if (k) k.style.left = pct + '%';
    }
    updateBuffered();
  }

  function updateBuffered() {
    const v = $('#video');
    const buf = $('#pg-buf');
    if (!v || !buf) return;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (!dur || !v.buffered || !v.buffered.length) {
      buf.style.width = '0%';
      return;
    }
    try {
      buf.style.width = Math.min(100, (v.buffered.end(v.buffered.length - 1) / dur) * 100) + '%';
    } catch (_) {}
  }

  function onTimeUpdate() {
    updateTimeUI();
    if (!S.player) return;
    const v = $('#video');
    if (v) {
      checkSkip(v);
      maybePrefetchNext(S.player, v);
    }
    const now = Date.now();
    if (now - lastHistSave > 5000) {
      lastHistSave = now;
      saveCurrentProgress();
    }
  }

  /** 正片过半后预取下一集：解析下一集地址、拉清单与第一块分片前 64KB，提前建立连接 */
  function maybePrefetchNext(p, v) {
    if (!p || p.live || p.prefetched || p.failed) return;
    const dur = Number.isFinite(v.duration) ? v.duration : 0;
    if (dur < 45 || v.currentTime < dur * 0.55) return;
    const src = p.detail.sources[p.sourceIndex];
    const next = src && src.episodes && src.episodes[p.epIndex + 1];
    if (!next) return;
    p.prefetched = true;
    (async () => {
      try {
        let mediaUrl = next.url;
        const site = siteByKey(p.site);
        let headers = (site && site.header) || {};
        if (!isDirectMedia(mediaUrl)) {
          const r = await api('/api/resolve', {
            method: 'POST',
            body: { siteKey: p.site, url: mediaUrl, flag: src.name || '' },
          });
          mediaUrl = r.url;
          headers = { ...headers, ...(r.headers || {}) };
        }
        const res = await fetch(proxied(mediaUrl, headers), { cache: 'no-store' });
        if (!res.ok) return;
        const text = await res.text();
        if (!text.startsWith('#EXTM3U')) return;
        const seg = text
          .split('\n')
          .map((l) => l.trim())
          .find((l) => l && !l.startsWith('#'));
        if (seg && seg.startsWith('/api/proxy')) {
          await fetch(seg, { headers: { Range: 'bytes=0-65535' } }).catch(() => {});
        }
      } catch (_) {}
    })();
  }

  function wireProgress() {
    const bar = $('#pg');
    const video = $('#video');
    if (!bar || !video) return;
    const fill = $('#pg-fill');
    const knob = $('#pg-knob');
    const tip = $('#pg-tip');
    const dur = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0);
    const ratio = (e) => {
      const r = bar.getBoundingClientRect();
      return clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
    };
    const paint = (rt) => {
      const pct = rt * 100;
      if (fill) fill.style.width = pct + '%';
      if (knob) knob.style.left = pct + '%';
    };
    const moveTip = (e) => {
      if (!tip || !dur()) return;
      const rt = ratio(e);
      tip.style.left = rt * 100 + '%';
      tip.textContent = fmtTime(rt * dur());
    };
    bar.addEventListener('pointermove', (e) => {
      moveTip(e);
      if (bar.classList.contains('dragging')) paint(ratio(e));
    });
    bar.addEventListener('pointerdown', (e) => {
      if (!dur()) return;
      bar.classList.add('dragging');
      try {
        bar.setPointerCapture(e.pointerId);
      } catch (_) {}
      moveTip(e);
      paint(ratio(e));
      wake();
    });
    bar.addEventListener('pointerup', (e) => {
      if (!bar.classList.contains('dragging')) return;
      bar.classList.remove('dragging');
      const rt = ratio(e);
      try {
        video.currentTime = rt * dur();
      } catch (_) {}
      paint(rt);
      updateTimeUI();
    });
    bar.addEventListener('pointercancel', () => bar.classList.remove('dragging'));
  }

  function saveCurrentProgress() {
    const p = S.player;
    if (!p || !p.detail) return;
    if (p.live) return; // 直播不写入观看历史与续播进度
    if (S.settings.incognito) return; // 无痕播放：不写观看历史
    const v = $('#video');
    if (!v) return;
    const src = p.detail.sources[p.sourceIndex];
    const ep = src && src.episodes && src.episodes[p.epIndex];
    if (!ep) return;
    let cur = Number.isFinite(v.currentTime) ? v.currentTime : 0;
    const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
    if (!p.videoReady && !p.seekApplied && p.startAt > 0.5 && cur < 0.5) cur = p.startAt;
    const item = {
      site: p.site,
      siteName: p.siteName || p.detail.siteName || '',
      vod_id: String(p.detail.vod_id),
      vod_name: p.detail.vod_name || '',
      vod_pic: p.detail.vod_pic || '',
      vod_remarks: p.detail.vod_remarks || '',
      vod_year: p.detail.vod_year || '',
      type_name: p.detail.type_name || '',
      sourceIndex: p.sourceIndex,
      sourceName: src.name || '',
      epIndex: p.epIndex,
      epName: ep.name || '',
      epTotal: src.episodes.length,
      progress: cur,
      duration: dur,
    };
    saveHistoryLocal(item);
  }

  function pollAdblockToast(p, delay) {
    if (!p || p.adToastShown) return;
    const since = p.adCheckAt || Date.now();
    setTimeout(() => {
      if (S.player !== p || p.adToastShown) return;
      api('/api/adblock/stats?since=' + since)
        .then((st) => {
          if (S.player !== p || p.adToastShown) return;
          const recent = st.recent || [];
          const filtered = recent.filter((r) => r.kind === 'filter').reduce((a, r) => a + (r.n || 0), 0);
          const blocked = recent.filter((r) => r.kind === 'block').reduce((a, r) => a + (r.n || 0), 0);
          if (filtered + blocked > 0) {
            p.adToastShown = true;
            const parts = [];
            if (filtered) parts.push(`过滤 ${filtered} 个广告片段`);
            if (blocked) parts.push(`拦截 ${blocked} 次广告请求`);
            toast(`已${parts.join('，')}`, 'ok', 2800);
          }
        })
        .catch(() => {});
    }, delay || 100);
  }

  let loadMetaHandler = null;

  function loadVideo(url, startAt = 0, opts = {}) {
    const p = S.player;
    if (!p) return;
    const video = $('#video');
    if (!video) return;
    destroyHls();
    clearTimeout(playTimer);
    closePlayerMenu();
    // 清理上一次 loadVideo 留下的 loadedmetadata 监听（上次尚未触发时会被残留）
    if (loadMetaHandler) {
      video.removeEventListener('loadedmetadata', loadMetaHandler);
      loadMetaHandler = null;
    }

    p.failed = false;
    p.failOpen = false;
    p.videoReady = false;
    p.startAt = startAt;
    p.seekApplied = !(startAt > 0.5);
    p.levels = [];
    p.manualLevel = -1;
    p.levelHeight = 0;
    p.prefetched = false;
    p.hlsRecovered = false;
    p.headers = opts.headers || p.headers || {};
    p.currentMediaUrl = url;

    const failEl = $('#player-fail');
    if (failEl) {
      failEl.hidden = true;
      failEl.innerHTML = '';
    }
    setLoading(true);
    setStatus('');

    const target = proxied(url, p.headers);
    // 服务端探测/解析给出的 format（'hls'|'flv'|'mp4'|'ts'|''）优先于后缀猜测：
    // 无扩展名直链（如 /play?id=xxx）靠后缀会误判，导致 hls.js / mpegts 不接管
    const fmt = String(opts.format || '');
    const looksPlainFile = fmt === 'mp4' || /\.(mp4|webm|mov)(\?|#|$)/i.test(url);
    const isFlv = fmt === 'flv' || (!fmt && (/\.flv(\?|#|$)/i.test(url) || /\.flv(\?|#|$)/i.test(safeDecode(url))));
    const isM3u8 = fmt === 'hls'
      || (p.live
        ? !fmt && !looksPlainFile && !isFlv
        : !fmt && (/\.m3u8(\?|$)/i.test(url) || /\.m3u8(\?|$)/i.test(safeDecode(url))));
    const fail = (reason) => failCurrent(p, reason);

    if (isFlv) {
      if (window.mpegts && mpegts.isSupported()) {
        const flv = mpegts.createPlayer(
          { type: 'flv', url: target, isLive: !!p.live },
          { enableWorker: true, lazyLoad: false, liveBufferLatencyChasing: true }
        );
        mpegtsInstance = flv;
        flv.on(mpegts.Events.ERROR, () => {
          if (S.player === p && !p.failed) fail('FLV 线路播放失败');
        });
        flv.attachMediaElement(video);
        flv.load();
        flv.play().catch(() => updatePlayState());
      } else {
        fail('当前环境不支持 FLV 播放');
      }
    } else if (isM3u8 && window.Hls && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
        maxBufferLength: 30,
        maxMaxBufferLength: 120,
        backBufferLength: 30,
        startFragPrefetch: true,
        capLevelToPlayerSize: false,
        abrEwmaDefaultEstimate: 900000,
        manifestLoadingTimeOut: 8000,
        manifestLoadingMaxRetry: 1,
        levelLoadingMaxRetry: 1,
        fragLoadingMaxRetry: 2,
      });
      hlsInstance = hls;
      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        if (S.player !== p || p.failed) return;
        setupLevels(hls);
        pollAdblockToast(p, 900);
        const v0 = $('#video');
        if (v0 && p.sub) applySubtitle();
        video.play().catch(() => updatePlayState());
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_e, data) => {
        if (S.player !== p) return;
        const lv = p.levels[data.level];
        if (lv) {
          p.levelHeight = lv.height || 0;
          updateQualityUI();
        }
      });
      hls.on(Hls.Events.ERROR, (_e, data) => {
        if (!data.fatal) return;
        const reasons = {
          manifestLoadError: '线路清单加载失败',
          manifestLoadTimeOut: '线路清单超时',
          manifestParsingError: '线路清单解析失败',
          levelLoadError: '清晰度加载失败',
          levelLoadTimeOut: '清晰度加载超时',
          fragLoadError: '分片加载失败',
          fragLoadTimeOut: '分片加载超时',
          networkError: '网络错误',
          mediaError: '媒体格式错误',
          keyLoadError: '解密失败',
        };
        if (data.details === 'mediaError' && !p.hlsRecovered) {
          p.hlsRecovered = true;
          try {
            hls.recoverMediaError();
            return;
          } catch (_) {}
        }
        fail(reasons[data.details] || reasons[data.type] || '线路错误');
      });
      hls.loadSource(target);
      hls.attachMedia(video);
    } else {
      video.src = target;
      if (p.sub) setTimeout(() => applySubtitle(), 0);
      video.play().catch(() => updatePlayState());
    }

    loadMetaHandler = function once() {
      video.removeEventListener('loadedmetadata', once);
      loadMetaHandler = null;
      if (S.player !== p) return;
      if (!p.seekApplied && startAt > 0.5) {
        try {
          video.currentTime = Math.min(startAt, Math.max(0, (video.duration || startAt) - 0.2));
        } catch (_) {}
        p.seekApplied = true;
      }
      setLoading(false);
      video.play().catch(() => updatePlayState());
    };
    video.addEventListener('loadedmetadata', loadMetaHandler);

    playTimer = setTimeout(() => {
      if (S.player !== p || p.failed) return;
      if (video.readyState < 2) fail('加载超时');
    }, 9000);
  }

  async function tryAutoSwitch(reason) {
    const p = S.player;
    if (!p || p.switching) return;
    if (p.live) {
      showFailCard(reason || '直播源不可用');
      return;
    }
    p.switching = true;
    const name = p.detail.vod_name;
    const curSrc = p.detail.sources[p.sourceIndex];
    const curEpName = curSrc?.episodes?.[p.epIndex]?.name || '';
    const v = $('#video');
    const resumeAt = v && Number.isFinite(v.currentTime) ? v.currentTime : 0;
    const sites = searchableSites();

    for (const site of sites) {
      if (p.tried.has(site.key)) continue;
      p.tried.add(site.key);
      if (S.player !== p) return;
      setStatus(`正在 ${site.name} 查找「${name}」…`, true);
      let found;
      try {
        found = await api(`/api/site/${encodeURIComponent(site.key)}/search?wd=${encodeURIComponent(name)}`);
      } catch (_) {
        continue;
      }
      if (S.player !== p) return;
      const list = found.videos || [];
      const hit = list.find((x) => x.vod_name === name) || list[0];
      if (!hit) continue;
      let detail;
      try {
        detail = await api(`/api/site/${encodeURIComponent(site.key)}/detail?id=${encodeURIComponent(hit.vod_id)}`);
      } catch (_) {
        continue;
      }
      if (S.player !== p) return;
      if (!detail.sources || !detail.sources.length) continue;

      // 优先匹配同名集（第 3 集换源后仍是第 3 集），匹配不到再退回集序号
      let si = 0;
      let ei = 0;
      let matched = false;
      if (curEpName) {
        outer: for (let i = 0; i < detail.sources.length; i++) {
          const k = detail.sources[i].episodes.findIndex((e) => e.name === curEpName);
          if (k >= 0) {
            si = i;
            ei = k;
            matched = true;
            break outer;
          }
        }
      }
      if (!matched) ei = Math.min(p.epIndex, Math.max(0, detail.sources[si].episodes.length - 1));

      p.switching = false;
      S.player = p;
      const oldSite = p.site;
      const oldId = p.detail.vod_id;
      playEpisode(site.key, detail, si, ei, { startAt: resumeAt });
      // 换源成功后，清掉原站那条「0 秒 / 每秒进度」的记录，避免历史和继续观看出现同一部片的重复条目
      if (site.key !== oldSite) dropHistorySilently(oldSite, oldId);
      toast(`已自动换源：${site.name} · ${detail.sources[si].name}`, 'ok', 2200);
      return;
    }

    if (S.player !== p) return;
    p.switching = false;
    showFailCard(`没有找到可用的备选信源（${reason || '线路不可用'}）`);
  }

  function showFailCard(reason) {
    const p = S.player;
    if (!p) return;
    p.failOpen = true;
    clearTimeout(idleTimer);
    const elx = $('#player-el');
    if (elx) elx.classList.remove('idle');
    setStatus('');
    const box = $('#player-fail');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = p.live
      ? `<div class="fail-card">
          <div class="eyebrow">直播中断</div>
          <div class="fail-title">这个频道暂时连不上</div>
          <div class="fail-text">${esc(reason || '直播源不可用')}。可以重试本频道，或者返回直播列表换一个频道。</div>
          <div class="fail-actions">
            <button class="btn btn-primary btn-sm" id="fail-retry">${icon('replay')} 重试</button>
            <button class="btn btn-sm" id="fail-close">返回直播列表</button>
          </div>
        </div>`
      : `<div class="fail-card">
      <div class="eyebrow">播放失败</div>
      <div class="fail-title">这条线路放不出来</div>
      <div class="fail-text">${esc(reason || '未知原因')}。${
        S.settings.autoSwitch ? '已经自动找过其他信源，仍然没有可用的线路。可以重试，或者到搜索里换一个信源。' : '自动换源目前是关闭的，可以打开后再试，或者手动换源查找。'
      }</div>
      <div class="fail-actions">
        <button class="btn btn-primary btn-sm" id="fail-retry">${icon('replay')} 重试</button>
        <button class="btn btn-sm" id="fail-switch">${icon('switch')} 换源查找</button>
        <button class="btn btn-sm" id="fail-close">关闭</button>
      </div>
    </div>`;
    $('#fail-retry').onclick = () => {
      const src = p.detail.sources[p.sourceIndex];
      const ep = src.episodes[p.epIndex];
      p.failOpen = false;
      p.failed = false;
      p.switching = false;
      p.videoReady = false;
      clearTimeout(playTimer);
      const failEl = $('#player-fail');
      if (failEl) {
        failEl.hidden = true;
        failEl.innerHTML = '';
      }
      // 走完整起播流程：需要解析的非直链地址会重新解析，而不是把原始地址直接塞给 <video>
      startPlayback(p, p.playUrl || ep.url, 0, p.live ? { live: true, headers: p.headers } : {});
    };
    const swBtn = $('#fail-switch');
    if (swBtn) {
      swBtn.onclick = async () => {
        p.failOpen = false;
        p.failed = false;
        p.switching = false;
        p.tried = new Set([p.site]);
        const box2 = $('#player-fail');
        if (box2) {
          box2.hidden = true;
          box2.innerHTML = '';
        }
        await tryAutoSwitch(reason);
      };
    }
    $('#fail-close').onclick = closePlayer;
  }

  function onEnded() {
    const p = S.player;
    if (!p) return;
    clearTimeout(playTimer);
    if (p.live) {
      showFailCard('直播流已结束');
      return;
    }
    saveCurrentProgress();
    const src = p.detail.sources[p.sourceIndex];
    const card = $('#next-card');
    if (!card) return;
    const nextIdx = p.epIndex + 1;

    if (nextIdx < src.episodes.length) {
      const nextEp = src.episodes[nextIdx];
      const autoNext = S.settings.autoNext !== false;
      let left = 6;
      card.innerHTML = `<div class="eyebrow">下一集</div>
        <div class="next-title">${esc(nextEp.name)}</div>
        <div class="next-count" id="next-count">${autoNext ? `${left} 秒后自动播放` : '自动连播已关闭，点击播放'}</div>
        <div class="next-actions">
          <button class="btn btn-primary btn-sm" id="next-go">立即播放</button>
          <button class="btn btn-sm" id="next-cancel">取消</button>
        </div>`;
      card.classList.add('show');
      const go = () => {
        hideNextCard();
        const cur = S.player;
        if (!cur) return;
        playEpisode(cur.site, cur.detail, cur.sourceIndex, nextIdx);
      };
      $('#next-go').onclick = go;
      $('#next-cancel').onclick = () => hideNextCard();
      if (autoNext) {
        clearInterval(nextInterval);
        clearTimeout(nextTimeout);
        nextInterval = setInterval(() => {
          left -= 1;
          const c = $('#next-count');
          if (c) c.textContent = `${Math.max(0, left)} 秒后自动播放`;
        }, 1000);
        nextTimeout = setTimeout(go, left * 1000);
      }
    } else {
      card.innerHTML = `<div class="eyebrow">播放结束</div>
        <div class="next-title">已经是最后一集</div>
        <div class="next-count">${esc(p.detail.vod_name)} · ${esc(src.name)}</div>
        <div class="next-actions">
          <button class="btn btn-primary btn-sm" id="end-replay">重播本集</button>
          <button class="btn btn-sm" id="end-detail">返回详情</button>
        </div>`;
      card.classList.add('show');
      $('#end-replay').onclick = () => {
        hideNextCard();
        const cur = S.player;
        if (cur) playEpisode(cur.site, cur.detail, cur.sourceIndex, cur.epIndex, { startAt: 0 });
      };
      $('#end-detail').onclick = () => {
        const cur = S.player;
        if (!cur) return;
        const site = cur.site;
        const id = cur.detail.vod_id;
        hideNextCard();
        closePlayer();
        openDetail(site, id);
      };
    }
    const elx = $('#player-el');
    if (elx) elx.classList.remove('idle');
  }

  function closePlayer() {
    if (S.player) saveCurrentProgress();
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    closePlayerPopups();
    destroyHls();
    clearTimeout(playTimer);
    clearTimeout(idleTimer);
    hideNextCard();
    const v = $('#video');
    if (v) {
      v.pause();
      v.removeAttribute('src');
      try {
        v.load();
      } catch (_) {}
    }
    const root = $('#player-root');
    if (root) root.innerHTML = '';
    S.player = null;
    document.body.classList.remove('player-open');

    // 关掉播放器后，底下如果是详情页就刷新续播信息；如果是首页就刷新「继续观看」
    if ($('#detail-root') && S.detail && !S.detailLoading) {
      rerenderDetailKeepScroll();
    } else if (homeDirty && (S.view === 'home' || S.view === 'history')) {
      homeDirty = false;
      renderMainKeepScroll();
    }
  }

  /* --- 播放控制 --- */

  function togglePlay() {
    const v = $('#video');
    if (!v || !S.player || S.player.failOpen) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }

  function seekBy(delta) {
    const v = $('#video');
    if (!v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    v.currentTime = clamp(v.currentTime + delta, 0, Math.max(0, v.duration - 0.1));
    wake();
  }

  function applyVolume() {
    const v = $('#video');
    if (!v) return;
    v.volume = clamp(prefs.volume, 0, 1);
    v.muted = !!prefs.muted;
    updateVolumeUI();
  }

  function updateVolumeUI() {
    const btn = $('#p-mute');
    const rng = $('#p-vol');
    if (rng) rng.value = String(prefs.muted ? 0 : clamp(prefs.volume, 0, 1));
    if (btn) btn.innerHTML = icon(prefs.muted || !(prefs.volume > 0) ? 'mute' : 'volume');
  }

  function changeVolume(delta) {
    prefs.volume = clamp((prefs.volume ?? 1) + delta, 0, 1);
    if (prefs.volume > 0) prefs.muted = false;
    applyVolume();
    savePrefs();
    wake();
  }

  function toggleMute() {
    prefs.muted = !prefs.muted;
    applyVolume();
    savePrefs();
    wake();
  }

  function updateRateUI() {
    const v = $('#video');
    const btn = $('#p-rate');
    if (btn && v) {
      const r = Number(v.playbackRate) || 1;
      btn.textContent = (Number.isInteger(r) ? r.toFixed(1) : String(r)) + '×';
    }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      return;
    }
    const root = $('#player-root');
    if (root && root.requestFullscreen) {
      root.requestFullscreen().catch(() => toast('当前环境无法全屏', '', 1500));
    }
  }

  document.addEventListener('fullscreenchange', () => {
    const btn = $('#p-fs');
    if (btn) btn.innerHTML = icon(document.fullscreenElement ? 'fsExit' : 'fullscreen');
    wake();
  });

  function nextEpisode() {
    const p = S.player;
    if (!p) return;
    if (p.live) {
      toast('直播没有下一集', '', 1400);
      return;
    }
    const src = p.detail.sources[p.sourceIndex];
    const next = p.epIndex + 1;
    if (next < src.episodes.length) {
      hideNextCard();
      playEpisode(p.site, p.detail, p.sourceIndex, next);
    } else {
      toast('已经是最后一集', '', 1400);
    }
  }

  /* ==========================================================================
     配置管理
     ========================================================================== */

  async function afterConfigChanged() {
    await refreshState();
    S.activeSite = null;
    S.classes = [];
    S.videos = [];
    S.category = '';
    S.filters = emptyFilters();
    S.siteFilters = [];
    S.filterSupported = {};
    S.catalogLoading = false;
    S.catalogError = null;
    S.live = newLiveState(S.live.seq + 1);
    S.page = 1;
    S.pagecount = 1;
    S.siteFilter = '';
    S.error = null;
    S.loading = false;
    S.view = 'home';
    pickDefaultSite();
    renderSidebar();
    if (S.activeSite) loadHome(S.activeSite, {});
    else renderMain();
  }

  function openConfigModal() {
    const modalRoot = $('#modal-root');
    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="cfg-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-label="订阅配置">
          <div class="modal-head">
            <div><div class="eyebrow">订阅</div><h2>管理订阅配置</h2></div>
            <button class="icon-x" id="cfg-close" title="关闭 (Esc)" aria-label="关闭">${icon('close')}</button>
          </div>
          <div class="modal-body">
            <div class="field">
              <label for="cfg-url">订阅地址</label>
              <input class="input" id="cfg-url" placeholder="https://example.com/tvbox.json" spellcheck="false" autocomplete="off" />
            </div>
            <div class="field">
              <label for="cfg-text">或粘贴配置文本</label>
              <textarea class="input" id="cfg-text" placeholder='{ "sites": [ ... ] }' spellcheck="false"></textarea>
            </div>
            <div class="row-actions">
              <button class="btn btn-primary" id="cfg-submit">${icon('plus')} 导入并启用</button>
              <button class="btn btn-sm" id="cfg-paste">粘贴剪贴板</button>
              <button class="btn btn-sm btn-ghost" id="cfg-demo">载入演示源</button>
              <span class="form-status" id="cfg-status"></span>
            </div>
            <div class="cfg-section-head"><span class="eyebrow">已保存的订阅</span><span class="eyebrow" id="cfg-count"></span></div>
            <div id="cfg-list"></div>
          </div>
        </div>
      </div>`;

    $('#cfg-close').onclick = closeModal;
    $('#cfg-backdrop').onclick = (e) => {
      if (e.target.id === 'cfg-backdrop') closeModal();
    };

    let busy = false;

    $('#cfg-paste').onclick = async () => {
      try {
        const text = await navigator.clipboard.readText();
        if (!text) {
          toast('剪贴板里没有文本', '', 1500);
          return;
        }
        const t = text.trim();
        if (/^https?:\/\//i.test(t)) $('#cfg-url').value = t;
        else $('#cfg-text').value = t;
        toast('已粘贴剪贴板内容', '', 1200);
      } catch (_) {
        toast('无法读取剪贴板，请直接按 Ctrl+V 粘贴到输入框', '', 2600);
      }
    };

    $('#cfg-demo').onclick = importDemo;

    const submit = async () => {
      if (busy) return;
      const url = $('#cfg-url').value.trim();
      const text = $('#cfg-text').value.trim();
      const status = $('#cfg-status');
      const fail = (msg, focus) => {
        status.textContent = msg;
        status.classList.add('err');
        if (focus) focus.focus();
      };
      if (!url && !text) return fail('请填写订阅地址，或粘贴配置文本', $('#cfg-url'));
      if (url && !/^https?:\/\//i.test(url)) return fail('订阅地址需要以 http:// 或 https:// 开头', $('#cfg-url'));
      if (text && !/^\s*[{[]/.test(text) && !/^[A-Za-z0-9+/=\s]{40,}$/.test(text) && !/^2423/.test(text.trim())) {
        return fail('粘贴的内容看起来不像配置文本（应以 { 或 [ 开头）', $('#cfg-text'));
      }
      busy = true;
      status.classList.remove('err');
      status.textContent = '正在拉取并解析…';
      const btn = $('#cfg-submit');
      btn.disabled = true;
      try {
        const r = await api('/api/configs', { method: 'POST', body: url ? { url } : { text } });
        busy = false;
        closeModal();
        await afterConfigChanged();
        const net = r.config.network || {};
        const netText = [net.ads ? `广告域名 ${net.ads}` : '', net.rules ? `过滤规则 ${net.rules}` : '', net.parses ? `解析器 ${net.parses}` : ''].filter(Boolean).join(' · ');
        toast(`已导入「${r.config.name}」：${r.config.counts.sites} 个信源（${r.config.counts.supported} 个可用，含蜘蛛运行时）${netText ? ' · ' + netText : ''}`, 'ok', 3600);
        if (r.config.depot) toast(`多仓配置：已载入「${r.config.depot.name}」（共 ${r.config.depot.total} 个配置）`, '', 3600);
      } catch (e) {
        busy = false;
        btn.disabled = false;
        status.textContent = '导入失败：' + e.message;
        status.classList.add('err');
      }
    };
    $('#cfg-submit').onclick = submit;
    $('#cfg-url').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) submit();
    });

    const renderList = () => {
      const list = $('#cfg-list');
      const countEl = $('#cfg-count');
      if (countEl) countEl.textContent = S.configs.length ? `${S.configs.length} 份` : '';
      if (!S.configs.length) {
        list.innerHTML = `<div class="cfg-empty">还没有保存的订阅。填入地址并导入后，会出现在这里，可以随时切换、刷新或删除。</div>`;
        return;
      }
      list.innerHTML = S.configs
        .map((c) => {
          const cur = S.current && S.current.id === c.id;
          const sub = c.url ? c.url.replace(/^https?:\/\//i, '').slice(0, 46) : '本地粘贴的配置文本';
          const net = c.network || {};
          const netExtra = [net.ads ? `广告域名 ${net.ads}` : '', net.rules ? `规则 ${net.rules}` : '', c.depot ? `多仓 ${c.depot.total} 选 1` : ''].filter(Boolean).join(' · ');
          return `<div class="cfg-item ${cur ? 'current' : ''}" data-id="${esc(c.id)}">
            <div class="ci-main">
              <div class="ci-name">${esc(c.name)}</div>
              <div class="ci-sub">${c.counts?.sites ?? 0} 信源 · ${c.counts?.supported ?? 0} 直连 · ${c.counts?.spider ?? 0} 蜘蛛${netExtra ? ' · ' + esc(netExtra) : ''}${c.updatedAt ? ' · ' + esc(relTime(c.updatedAt)) + '更新' : ''}<br>${esc(sub)}</div>
            </div>
            <div class="ci-actions">
              ${cur ? '<span class="ci-current-tag">使用中</span>' : '<button class="btn btn-sm" data-act="use">使用</button>'}
              ${c.url ? `<button class="icon-x" data-act="refresh" title="重新拉取">${icon('refresh')}</button>` : ''}
              <button class="icon-x" data-act="delete" title="删除">${icon('trash')}</button>
            </div>
          </div>`;
        })
        .join('');

      list.onclick = async (e) => {
        const btn = e.target.closest('[data-act]');
        const item = e.target.closest('.cfg-item');
        if (!btn || !item) return;
        const id = item.dataset.id;
        const act = btn.dataset.act;
        try {
          if (act === 'use') {
            await api('/api/configs/current', { method: 'POST', body: { id } });
            closeModal();
            await afterConfigChanged();
            toast('已切换订阅', 'ok');
          } else if (act === 'refresh') {
            btn.disabled = true;
            const r = await api('/api/configs/refresh', { method: 'POST', body: { id } });
            await refreshState();
            renderList();
            renderSidebar();
            toast(`已刷新：${r.config.counts.sites} 个信源`, 'ok');
          } else if (act === 'delete') {
            const c = S.configs.find((x) => x.id === id);
            const ok = await confirmDialog({
              eyebrow: '删除订阅',
              title: `删除「${c?.name || '这份订阅'}」？`,
              text: '会从本机移除这份订阅及其信源列表；已保存的观看记录和收藏不会被删除。',
              okText: '删除',
              danger: true,
            });
            if (!ok) return;
            const deletingCurrent = S.current && S.current.id === id;
            await api(`/api/configs/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (deletingCurrent) {
              // 当前订阅被删掉后，旧信源、筛选和视图都不能再用，整体回到默认状态
              closeModal();
              await afterConfigChanged();
            } else {
              await refreshState();
              renderList();
              renderSidebar();
              if (S.view === 'home' && S.activeSite) loadHome(S.activeSite, { t: S.category });
              else renderMain();
            }
            toast('已删除订阅');
          }
        } catch (err) {
          toast(err.message, 'err');
        }
      };
    };

    renderList();
    setTimeout(() => {
      const u = $('#cfg-url');
      if (u) u.focus();
    }, 30);
  }

  function closeModal() {
    const root = $('#modal-root');
    if (root) root.innerHTML = '';
  }

  function focusModal() {
    const dlg = $('#modal-root [role="dialog"]');
    if (!dlg) return;
    const first = $$('button:not([disabled]), input:not([disabled]), textarea:not([disabled])', dlg)
      .find((n) => n.offsetParent !== null);
    if (first) first.focus();
  }

  async function refreshCurrentConfig() {
    if (!S.current) return;
    if (!S.current.url) {
      toast('当前订阅是粘贴的文本，没有远程地址可以刷新', '', 2400);
      return;
    }
    try {
      const r = await api('/api/configs/refresh', { method: 'POST', body: { id: S.current.id } });
      await refreshState();
      renderSidebar();
      toast(`订阅已更新：${r.config.counts.sites} 个信源`, 'ok');
      if (S.view === 'home') {
        if (S.activeSite) loadHome(S.activeSite, { t: S.category });
        else renderMain();
      } else if (S.view === 'catalog') {
        S.catalogLoading = false;
        S.catalogError = null;
        ensureCatalog(true);
      } else if (S.view === 'live') {
        S.live.data = null;
        S.live.loadedIndex = -1;
        enterLiveView();
      } else {
        renderMain();
      }
    } catch (e) {
      toast('刷新失败：' + e.message, 'err');
    }
  }

  /* ==========================================================================
     确认框
     ========================================================================== */

  let activeConfirm = null;

  function confirmDialog({ eyebrow = '请确认', title, text, okText = '确定', cancelText = '取消', danger = false }) {
    return new Promise((resolve) => {
      const layer = el(`<div class="confirm-layer">
        <div class="confirm-box" role="alertdialog" aria-modal="true">
          <div class="eyebrow">${esc(eyebrow)}</div>
          <h3>${esc(title)}</h3>
          <p>${esc(text)}</p>
          <div class="confirm-actions">
            <button class="btn btn-sm" data-act="cancel">${esc(cancelText)}</button>
            <button class="btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}" data-act="ok">${esc(okText)}</button>
          </div>
        </div>
      </div>`);
      const done = (val) => {
        document.removeEventListener('keydown', onKey, true);
        layer.remove();
        activeConfirm = null;
        resolve(val);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          e.preventDefault();
          done(false);
        } else if (e.key === 'Enter') {
          e.stopPropagation();
          e.preventDefault();
          done(true);
        }
      };
      layer.addEventListener('click', (e) => {
        if (e.target === layer) return done(false);
        const b = e.target.closest('[data-act]');
        if (b) done(b.dataset.act === 'ok');
      });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(layer);
      activeConfirm = { close: () => done(false) };
      const okBtn = $('[data-act="ok"]', layer);
      if (okBtn) okBtn.focus();
    });
  }

  /* ==========================================================================
     设置抽屉
     ========================================================================== */

  function openSettings() {
    const st = S.settings;
    const isDesktop = !!window.desktop;
    const curQ = Number(prefs.quality) || 0;
    const theme = S.settings.theme === 'day' ? 'day' : 'night';
    const hasBg = !!S.settings.background;
    const modalRoot = $('#modal-root');
    modalRoot.innerHTML = `
      <div class="drawer-backdrop" id="set-backdrop"></div>
      <aside class="drawer" role="dialog" aria-modal="true" aria-label="设置">
        <div class="drawer-head">
          <div><div class="eyebrow">偏好</div><h2>设置</h2></div>
          <button class="icon-x" id="set-close" title="关闭 (Esc)" aria-label="关闭">${icon('close')}</button>
        </div>
        <div class="drawer-body">
          <div class="set-group">
            <h3>外观与窗口</h3>
            <div class="set-row stack">
              <div class="set-label">界面主题</div>
              <div class="seg" id="seg-theme">
                <button data-v="night" class="${theme === 'night' ? 'active' : ''}">夜间 · 深空</button>
                <button data-v="day" class="${theme === 'day' ? 'active' : ''}">白天 · 清爽</button>
              </div>
            </div>
            <div class="set-row stack">
              <div class="set-label">背景图</div>
              <div class="set-ctrl" style="gap:8px">
                <input type="file" id="set-bg-file" accept="image/*" hidden />
                <button class="btn btn-sm" id="set-bg-pick">${icon('image')} 选择图片</button>
                <button class="btn btn-sm" id="set-bg-clear" ${hasBg ? '' : 'disabled'}>清除背景</button>
              </div>
            </div>
            <div class="set-row stack">
              <div class="set-label">点击关闭按钮时</div>
              <div class="seg" id="seg-close">
                <button data-v="tray" class="${st.closeAction === 'tray' ? 'active' : ''}">最小化到托盘</button>
                <button data-v="quit" class="${st.closeAction === 'quit' ? 'active' : ''}">彻底退出</button>
                <button data-v="ask" class="${st.closeAction === 'ask' ? 'active' : ''}">每次询问</button>
              </div>
            </div>
            <div class="set-row">
              <div class="set-label">记住窗口位置与大小</div>
              <button class="switch ${st.rememberWindow !== false ? 'on' : ''}" data-k="rememberWindow" aria-label="记住窗口位置"></button>
            </div>
          </div>

          <div class="set-group">
            <h3>播放与净化</h3>
            <div class="set-row">
              <div class="set-label">播放失败时自动换源</div>
              <button class="switch ${st.autoSwitch ? 'on' : ''}" data-k="autoSwitch" aria-label="自动换源"></button>
            </div>
            <div class="set-row">
              <div class="set-label">自动连播下一集</div>
              <button class="switch ${st.autoNext !== false ? 'on' : ''}" data-k="autoNext" aria-label="自动连播"></button>
            </div>
            <div class="set-row">
              <div class="set-label">无痕播放</div>
              <button class="switch ${st.incognito ? 'on' : ''}" data-k="incognito" aria-label="无痕播放"></button>
            </div>
            <div class="set-row">
              <div class="set-label">广告拦截</div>
              <button class="switch ${st.adblock !== false ? 'on' : ''}" data-k="adblock" aria-label="广告拦截"></button>
            </div>
            <div class="set-row">
              <div class="set-label">净化简介</div>
              <button class="switch ${st.cleanContent !== false ? 'on' : ''}" data-k="cleanContent" aria-label="净化简介"></button>
            </div>
            <div class="set-row stack">
              <div class="set-label">默认清晰度</div>
              <div class="seg" id="seg-quality">
                <button data-q="0" class="${curQ === 0 ? 'active' : ''}">自动</button>
                <button data-q="1080" class="${curQ === 1080 ? 'active' : ''}">1080P</button>
                <button data-q="720" class="${curQ === 720 ? 'active' : ''}">720P</button>
                <button data-q="480" class="${curQ === 480 ? 'active' : ''}">480P</button>
              </div>
            </div>
            <div class="set-row">
              <div class="set-label">跳过片头 / 片尾（秒）</div>
              <div class="set-ctrl">
                <input class="input set-num" id="set-skip-intro" type="number" min="0" max="600" step="1" value="${Number(st.skipIntro) || 0}" aria-label="跳过片头秒数" />
                <span class="set-sep">/</span>
                <input class="input set-num" id="set-skip-outro" type="number" min="0" max="600" step="1" value="${Number(st.skipOutro) || 0}" aria-label="跳过片尾秒数" />
              </div>
            </div>
          </div>

          <div class="set-group">
            <h3>订阅与测速</h3>
            <div class="set-row">
              <div class="set-label">启动时自动更新订阅</div>
              <button class="switch ${st.autoRefreshConfig ? 'on' : ''}" data-k="autoRefreshConfig" aria-label="自动更新订阅"></button>
            </div>
            <div class="set-row">
              <div class="set-label">测速超时（毫秒）</div>
              <div class="set-ctrl">
                <input class="input set-num" id="set-timeout" type="number" min="1000" max="20000" step="500" value="${st.healthTimeout || 5000}" aria-label="测速超时毫秒" />
              </div>
            </div>
            <div class="set-row">
              <div class="set-label">数据目录</div>
              <div class="set-ctrl">${isDesktop ? `<button class="btn btn-sm" id="set-open-dir">${icon('folder')} 打开目录</button>` : `<span class="set-path">~/.tvbox-desktop</span>`}</div>
            </div>
          </div>

          <div class="set-group">
            <h3>播放器快捷键</h3>
            <div class="kbd-list">
              <kbd>空格</kbd><span>播放 / 暂停</span>
              <kbd>← / →</kbd><span>后退 / 前进 10 秒</span>
              <kbd>↑ / ↓</kbd><span>音量 + / − 5%</span>
              <kbd>M</kbd><span>静音</span>
              <kbd>N</kbd><span>下一集</span>
              <kbd>F</kbd><span>全屏切换</span>
              <kbd>C</kbd><span>清晰度菜单</span>
              <kbd>[ / ]</kbd><span>减速 / 加速</span>
              <kbd>S</kbd><span>外挂字幕</span>
              <kbd>P</kbd><span>画中画</span>
              <kbd>Esc</kbd><span>返回 / 关闭弹层</span>
            </div>
          </div>

          <div class="set-group">
            <h3>运行日志</h3>
            <div class="set-about">记录导入、切换、蜘蛛错误、崩溃恢复与播放失败等关键事件（保留最近 600 条）。播放不了时点「复制日志」发给维护者，能大幅加快定位。</div>
            <div class="set-ctrl" style="gap:8px;flex-wrap:wrap">
              <button class="btn btn-sm" id="log-copy">${icon('copy')} 复制日志</button>
              <button class="btn btn-sm" id="log-refresh">${icon('refresh')} 刷新</button>
              <button class="btn btn-sm" id="log-clear">清除日志</button>
            </div>
            <div class="set-path" id="log-count"></div>
            <pre class="log-preview" id="log-preview" style="display:none"></pre>
          </div>

          <div class="set-group">
            <h3>关于</h3>
            <div class="set-about"><b>TVBox Desktop ${esc(S.version || '')}</b><br>不内置任何影视内容，导入的订阅源由使用者自行判断。</div>
          </div>
        </div>
      </aside>`;

    const close = closeModal;
    $('#set-close').onclick = close;
    $('#set-backdrop').onclick = close;

    /* ---- 运行日志：复制 / 刷新 / 清除 ---- */
    const fmtLog = (e) => `[${new Date(e.ts).toLocaleString('sv', { hour12: false })}] [${e.level}] [${e.tag}] ${e.msg}`;
    const loadLogs = async () => {
      try {
        const r = await api('/api/logs');
        $('#log-count').textContent = `当前 ${r.total} 条（缓冲上限 600，累计丢弃 ${r.dropped} 条）`;
        const pre = $('#log-preview');
        const lines = (r.entries || []).slice(-80).map(fmtLog).join('\n');
        pre.textContent = lines || '（暂无日志）';
        pre.style.display = lines ? 'block' : 'none';
        return r.entries || [];
      } catch (e) {
        $('#log-count').textContent = '日志读取失败：' + e.message;
        return [];
      }
    };
    $('#log-refresh').onclick = () => loadLogs();
    $('#log-copy').onclick = async () => {
      const btn = $('#log-copy');
      try {
        const r = await api('/api/logs');
        const text = `TVBox Desktop ${S.version || ''} 运行日志（${r.total} 条，导出时间 ${new Date().toLocaleString()}）\n` + (r.entries || []).map(fmtLog).join('\n');
        let ok = false;
        try { await navigator.clipboard.writeText(text); ok = true; } catch (_) {}
        if (!ok) {
          const ta = document.createElement('textarea');
          ta.value = text;
          ta.style.cssText = 'position:fixed;opacity:0';
          document.body.appendChild(ta);
          ta.select();
          ok = document.execCommand('copy');
          ta.remove();
        }
        btn.innerHTML = ok ? '已复制 ✓' : '复制失败，请用刷新查看';
        toast(ok ? `已复制 ${r.total} 条日志` : '复制失败', ok ? 'ok' : 'err');
      } catch (e) {
        toast('日志复制失败：' + e.message, 'err');
      }
      setTimeout(() => { btn.innerHTML = `${icon('copy')} 复制日志`; }, 2500);
    };
    $('#log-clear').onclick = async () => {
      try {
        await api('/api/logs', { method: 'DELETE' });
        toast('日志已清除');
        loadLogs();
      } catch (e) {
        toast('清除失败：' + e.message, 'err');
      }
    };
    loadLogs();

    const save = async (patch) => {
      try {
        const r = await api('/api/settings', { method: 'PUT', body: patch });
        S.settings = r.settings || S.settings;
        if (patch.autoSwitch !== undefined) {
          const chip = $('#p-autoswitch');
          if (chip) {
            chip.classList.toggle('on', !!S.settings.autoSwitch);
            chip.innerHTML = `${icon('switch')} 自动换源 ${S.settings.autoSwitch ? '开' : '关'}`;
          }
        }
      } catch (e) {
        toast('保存失败：' + e.message, 'err');
      }
    };

    $('#seg-theme').onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b || b.classList.contains('active')) return;
      $$('#seg-theme button').forEach((x) => x.classList.toggle('active', x === b));
      await setTheme(b.dataset.v);
    };

    const bgFile = $('#set-bg-file');
    $('#set-bg-pick').onclick = () => bgFile.click();
    bgFile.onchange = async () => {
      const f = bgFile.files && bgFile.files[0];
      bgFile.value = '';
      if (!f) return;
      try {
        const data = await shrinkImage(f);
        const r = await api('/api/background', { method: 'POST', body: { data } });
        await save({ background: r.url });
        applyTheme();
        $('#set-bg-clear').disabled = false;
        toast('背景图已更新');
      } catch (err) {
        toast(err.message || '背景图保存失败', 'err');
      }
    };
    $('#set-bg-clear').onclick = async () => {
      try {
        await api('/api/background', { method: 'DELETE' });
        await save({ background: '' });
        applyTheme();
        $('#set-bg-clear').disabled = true;
        toast('已清除背景图');
      } catch (err) {
        toast('清除失败：' + err.message, 'err');
      }
    };

    $('#seg-close').onclick = async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      $$('#seg-close button').forEach((x) => x.classList.toggle('active', x === b));
      await save({ closeAction: b.dataset.v });
    };

    $$('.switch', modalRoot).forEach((sw) => {
      sw.onclick = async () => {
        const on = !sw.classList.contains('on');
        sw.classList.toggle('on', on);
        await save({ [sw.dataset.k]: on });
      };
    });

    $('#set-timeout').onchange = async (e) => {
      const v = Math.max(1000, Math.min(20000, Number(e.target.value) || 5000));
      e.target.value = v;
      await save({ healthTimeout: v });
    };

    const segQ = $('#seg-quality');
    if (segQ) {
      segQ.onclick = (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        $$('button', segQ).forEach((x) => x.classList.toggle('active', x === b));
        prefs.quality = Number(b.dataset.q) || 0;
        savePrefs();
      };
    }
    const skipIn = $('#set-skip-intro');
    const skipOut = $('#set-skip-outro');
    if (skipIn) {
      skipIn.onchange = async (e) => {
        const v = clamp(Number(e.target.value) || 0, 0, 600);
        e.target.value = v;
        await save({ skipIntro: v });
      };
    }
    if (skipOut) {
      skipOut.onchange = async (e) => {
        const v = clamp(Number(e.target.value) || 0, 0, 600);
        e.target.value = v;
        await save({ skipOutro: v });
      };
    }

    const openDir = $('#set-open-dir');
    if (openDir) {
      openDir.onclick = async () => {
        try {
          window.desktop.openDataDir();
        } catch (_) {}
      };
    }
    focusModal();
  }

  /* ==========================================================================
     窗口 / 搜索框 / 键盘
     ========================================================================== */

  function initWindowControls() {
    if (!window.desktop) {
      const wc = $('#win-controls');
      if (wc) wc.style.display = 'none';
      return;
    }
    $('#win-min').onclick = () => window.desktop.minimize();
    $('#win-max').onclick = () => window.desktop.toggleMaximize();
    $('#win-close').onclick = () => window.desktop.close();
    window.desktop.onMaximizeChange?.((isMax) => {
      document.body.classList.toggle('is-maximized', isMax);
      const b = $('#win-max');
      if (b) b.title = isMax ? '还原' : '最大化';
    });
  }

  function initSearchBox() {
    const input = $('#search-input');
    const wrap = $('#search-wrap');
    const panel = $('#search-history');
    if (!input || !wrap || !panel) return;

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        if (e.isComposing || e.keyCode === 229) return; // 输入法选词的回车不触发搜索
        e.preventDefault();
        doSearch(input.value);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hideSearchHistory();
        input.blur();
      }
    });
    input.addEventListener('focus', () => {
      if (!input.value.trim()) showSearchHistory();
    });
    input.addEventListener('input', () => {
      if (!input.value.trim()) showSearchHistory();
      else {
        hideSearchHistory();
      }
    });
    document.addEventListener('mousedown', (e) => {
      if (!wrap.contains(e.target)) hideSearchHistory();
    });
    panel.addEventListener('mousedown', (e) => e.preventDefault());
    panel.addEventListener('click', (e) => {
      const clr = e.target.closest('#sh-clear');
      if (clr) {
        setSearchHistory([]);
        hideSearchHistory();
        return;
      }
      const it = e.target.closest('.sh-item');
      if (it) {
        input.value = it.dataset.q || '';
        doSearch(it.dataset.q || '');
      }
    });
  }

  function closeTopLayer() {
    if (activeConfirm) {
      activeConfirm.close();
      return true;
    }
    if ($('#fmenu')) {
      closeFilterMenu();
      return true;
    }
    const panel = $('#search-history');
    if (panel && !panel.hidden) {
      hideSearchHistory();
      return true;
    }
    if ($('#modal-root').childElementCount) {
      closeModal();
      return true;
    }
    if ($('#detail-root')) {
      closeDetail();
      return true;
    }
    return false;
  }

  function bindGlobalKeys() {
    document.addEventListener('keydown', (e) => {
      const target = e.target;
      const tag = (target?.tagName || '').toLowerCase();
      const inField = tag === 'input' || tag === 'textarea' || target?.isContentEditable;
      const mod = e.ctrlKey || e.metaKey;

      if (mod && !e.altKey && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'f')) {
        if (inField) return;
        e.preventDefault();
        const input = $('#search-input');
        input.focus();
        input.select();
        return;
      }

      if (S.player) {
        if (inField) return;
        switch (e.key) {
          case ' ':
            e.preventDefault();
            togglePlay();
            break;
          case 'c':
          case 'C': {
            e.preventDefault();
            const qb = $('#p-quality');
            if (qb && qb.style.display !== 'none') qb.click();
            else toast('这条线路只有一档清晰度', '', 1400);
            break;
          }
          case 's':
          case 'S':
            e.preventDefault();
            openSubDialog();
            break;
          case 'p':
          case 'P':
            e.preventDefault();
            togglePip();
            break;
          case '[':
            changeRate(-1);
            break;
          case ']':
            changeRate(1);
            break;
          case 'ArrowLeft':
            e.preventDefault();
            seekBy(-10);
            break;
          case 'ArrowRight':
            e.preventDefault();
            seekBy(10);
            break;
          case 'ArrowUp':
            e.preventDefault();
            changeVolume(0.05);
            break;
          case 'ArrowDown':
            e.preventDefault();
            changeVolume(-0.05);
            break;
          case 'm':
          case 'M':
            toggleMute();
            break;
          case 'f':
          case 'F':
            toggleFullscreen();
            break;
          case 'n':
          case 'N':
            nextEpisode();
            break;
          case 'Escape':
            if ($('#pdialog')) {
              e.preventDefault();
              closePlayerDialog();
              break;
            }
            if ($('#pmenu')) {
              e.preventDefault();
              closePlayerMenu();
              break;
            }
            if (document.fullscreenElement) break; // 先让浏览器退出全屏
            e.preventDefault();
            closePlayer();
            break;
        }
        return;
      }

      if (e.key === 'Tab' && !S.player) {
        const dlg = $('#modal-root [role="dialog"]');
        if (dlg) {
          const nodes = $$(
            'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex="0"]',
            dlg
          ).filter((n) => n.offsetParent !== null);
          const idx = nodes.indexOf(document.activeElement);
          if (e.shiftKey && idx <= 0) {
            e.preventDefault();
            nodes[nodes.length - 1].focus();
          } else if (!e.shiftKey && idx === nodes.length - 1) {
            e.preventDefault();
            nodes[0].focus();
          }
        }
      }

      if (e.key === 'Escape' && !mod) {
        if (target && target.id === 'search-input') return;
        if (inField) {
          target.blur();
          return;
        }
        closeTopLayer();
      }
    });
  }

  /* ==========================================================================
     启动
     ========================================================================== */

  async function init() {
    prefs = loadPrefs();
    // 界面全局兜底：任何未捕获异常进运行日志，供用户一键复制求助
    window.addEventListener('error', (e) => {
      if (e && e.message) reportLog('error', `界面异常: ${e.message} @${(e.filename || '').split('/').pop()}:${e.lineno || ''}`);
    });
    window.addEventListener('unhandledrejection', (e) => {
      reportLog('error', '界面 Promise 拒绝: ' + String((e && e.reason && (e.reason.message || e.reason)) || '' ).slice(0, 300));
    });
    // 先用上次的主题铺底，避免启动瞬间闪一下另一种配色；refreshState 后以保存的设置为准
    try {
      S.settings.theme = localStorage.getItem('tvbox.theme') || 'night';
    } catch (_) {}
    applyTheme();
    initWindowControls();
    initSearchBox();
    bindGlobalKeys();
    $('#btn-theme').onclick = () => setTheme(S.settings.theme === 'day' ? 'night' : 'day');
    $('#btn-settings').onclick = openSettings;

    await refreshState();
    renderSidebar();

    const q = new URLSearchParams(location.search);

    // 启动时静默更新远程订阅
    if (S.settings.autoRefreshConfig && S.current && S.current.url && q.get('demo') !== '1') {
      api('/api/configs/refresh', { method: 'POST', body: { id: S.current.id } })
        .then(() => refreshState())
        .then(() => {
          renderSidebar();
          if (S.view === 'home' && S.activeSite) loadHome(S.activeSite, {});
        })
        .catch(() => {});
    }

    // 演示模式：自动导入本地演示源
    if (q.get('demo') === '1' && !S.configs.length) {
      try {
        await api('/api/configs', { method: 'POST', body: demoConfigBody() });
        await refreshState();
        pickDefaultSite();
        renderSidebar();
      } catch (e) {
        toast('演示源导入失败：' + e.message, 'err', 3600);
      }
    }

    const view = q.get('view');
    if (view === 'search') {
      doSearch(q.get('wd') || '');
    } else if (view === 'detail') {
      if (S.activeSite) loadHome(S.activeSite, {});
      setTimeout(() => openDetail(q.get('site'), q.get('id')), 320);
    } else if (view === 'health') {
      S.view = 'health';
      renderSidebar();
      renderMain();
      if (q.get('run') === '1') runHealth();
    } else if (view === 'settings') {
      if (S.activeSite) loadHome(S.activeSite, {});
      setTimeout(openSettings, 180);
    } else if (view === 'config') {
      if (S.activeSite) loadHome(S.activeSite, {});
      setTimeout(openConfigModal, 180);
    } else if (view === 'history') {
      S.view = 'history';
      renderSidebar();
      renderMain();
    } else if (view === 'favorites') {
      S.view = 'favorites';
      renderSidebar();
      renderMain();
    } else if (view === 'catalog') {
      if (S.activeSite) loadHome(S.activeSite, {}).then(() => {
        if (S.view === 'home') {
          S.view = 'catalog';
          renderSidebar();
          renderCatalogView();
        }
      });
    } else if (view === 'live') {
      if (S.activeSite) loadHome(S.activeSite, {}).then(() => {
        if (S.view === 'home') {
          S.view = 'live';
          renderSidebar();
          enterLiveView();
        }
      });
    } else if (S.activeSite) {
      loadHome(S.activeSite, {});
    } else {
      renderMain();
    }

    window.desktop?.onHidden?.(() => {
      const v = $('#video');
      if (v && !v.paused) v.pause();
    });

    document.addEventListener('error', (e) => {
      const t = e.target;
      if (t && t.tagName === 'IMG' && t.classList.contains('img-fallback')) t.remove();
    }, true);

    document.addEventListener('click', () => {
      const elx = $('#player-el');
      if (elx) wake();
    });
    // 点空白处或滚动主区时收起筛选菜单
    document.addEventListener(
      'pointerdown',
      (e) => {
        const m = $('#fmenu');
        if (m && !e.target.closest('#fmenu') && !e.target.closest('.fchip')) closeFilterMenu();
      },
      true
    );
    const mainEl = $('#main');
    if (mainEl) mainEl.addEventListener('scroll', closeFilterMenu, { passive: true });
  }

  init().catch((e) => {
    console.error(e);
    toast('初始化失败：' + e.message, 'err', 4000);
  });
})();
