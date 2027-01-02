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
