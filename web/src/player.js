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

