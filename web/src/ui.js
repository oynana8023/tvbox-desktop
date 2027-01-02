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

