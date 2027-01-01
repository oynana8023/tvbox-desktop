'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_DIR = process.env.TVBOX_DATA_DIR || path.join(os.homedir(), '.tvbox-desktop');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const DEFAULT_SETTINGS = {
  closeAction: 'tray', // tray: 关闭时最小化到托盘 / quit: 直接退出 / ask: 每次询问
  autoSwitch: true, // 播放失败自动换源
  autoNext: true, // 播完自动连播下一集
  adblock: true, // 广告域名与播放列表规则过滤
  cleanContent: true, // 净化简介里的推广话术与网址
  incognito: false, // 无痕播放：不写观看历史
  skipIntro: 0, // 默认跳过片头秒数
  skipOutro: 0, // 默认跳过片尾秒数
  healthTimeout: 5000, // 测速超时(ms)
  autoRefreshConfig: true, // 启动时自动拉取配置更新
  hardwareAcceleration: true,
  rememberWindow: true,
  theme: 'night', // night: 放映单深色 / day: 清透浅色
  background: '', // 自定义背景图地址：'' 或 /api/background?v=时间戳
  trayHintShown: false, // 首次最小化到托盘时提示一次
  window: { width: 1320, height: 860, x: null, y: null, maximized: false },
};

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function defaultState() {
  return {
    configs: [],
    currentId: null,
    settings: { ...DEFAULT_SETTINGS },
    health: {},
    history: [],
    favorites: [],
  };
}

function load() {
  ensureDir();
  if (!fs.existsSync(STATE_FILE)) return defaultState();
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch (e) {
    // 状态文件损坏：先备份现场（state.json.corrupt），再从空白状态启动，
    // 避免下一次 saveState 直接覆盖掉用户还能人工抢救的数据
    try {
      fs.copyFileSync(STATE_FILE, STATE_FILE + '.corrupt');
    } catch (_) {}
    return defaultState();
  }
  if (!raw || typeof raw !== 'object') return defaultState();
  return {
    ...defaultState(),
    ...raw,
    settings: { ...DEFAULT_SETTINGS, ...(raw.settings || {}) },
    configs: Array.isArray(raw.configs) ? raw.configs : [],
    health: raw.health || {},
    history: Array.isArray(raw.history) ? raw.history : [],
    favorites: Array.isArray(raw.favorites) ? raw.favorites : [],
  };
}

let cached = null;

function getState() {
  if (!cached) cached = load();
  return cached;
}

function saveState(state) {
  ensureDir();
  cached = state;
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tmp, STATE_FILE);
  return state;
}

function getCurrentConfig() {
  const st = getState();
  return st.configs.find((c) => c.id === st.currentId) || null;
}

function getSite(key) {
  const cfg = getCurrentConfig();
  if (!cfg) return null;
  return cfg.sites.find((s) => s.key === key) || null;
}

/* ---------------- 观看记录 / 收藏 ---------------- */

const str = (v, max = 400) => String(v ?? '').slice(0, max);

function normalizeLibraryItem(raw, kind) {
  const it = raw && typeof raw === 'object' ? raw : {};
  const base = {
    site: str(it.site, 120),
    siteName: str(it.siteName, 120),
    vod_id: str(it.vod_id, 120),
    vod_name: str(it.vod_name, 200),
    vod_pic: str(it.vod_pic, 1200),
    vod_remarks: str(it.vod_remarks, 60),
    vod_year: str(it.vod_year, 12),
    type_name: str(it.type_name, 40),
    updatedAt: Date.now(),
  };
  if (!base.site || !base.vod_id) return null;
  if (kind === 'favorite') return base;
  return {
    ...base,
    sourceIndex: Math.max(0, Number(it.sourceIndex) || 0),
    sourceName: str(it.sourceName, 80),
    epIndex: Math.max(0, Number(it.epIndex) || 0),
    epName: str(it.epName, 80),
    epTotal: Math.max(0, Number(it.epTotal) || 0),
    progress: Math.max(0, Number(it.progress) || 0),
    duration: Math.max(0, Number(it.duration) || 0),
  };
}

/** 观看记录：同一部影片只保留一条，按最近观看排序，最多 200 条 */
function upsertHistory(raw) {
  const st = getState();
  const item = normalizeLibraryItem(raw, 'history');
  if (!item) throw new Error('观看记录缺少 site 或 vod_id');
  const key = `${item.site}:${item.vod_id}`;
  st.history = [item, ...st.history.filter((x) => `${x.site}:${x.vod_id}` !== key)].slice(0, 200);
  saveState(st);
  return item;
}

function removeHistory(site, vodId) {
  const st = getState();
  st.history = st.history.filter((x) => !(x.site === site && x.vod_id === vodId));
  saveState(st);
  return st.history;
}

function clearHistory() {
  const st = getState();
  st.history = [];
  saveState(st);
  return st.history;
}

/** 收藏：同一部影片只保留一条，按收藏时间倒序，最多 300 条 */
function addFavorite(raw) {
  const st = getState();
  const item = normalizeLibraryItem(raw, 'favorite');
  if (!item) throw new Error('收藏项缺少 site 或 vod_id');
  const key = `${item.site}:${item.vod_id}`;
  const exist = st.favorites.find((x) => `${x.site}:${x.vod_id}` === key);
  if (exist) {
    item.addedAt = exist.addedAt || exist.updatedAt || Date.now();
    st.favorites = [item, ...st.favorites.filter((x) => `${x.site}:${x.vod_id}` !== key)];
  } else {
    item.addedAt = Date.now();
    st.favorites = [item, ...st.favorites];
  }
  st.favorites = st.favorites.slice(0, 300);
  saveState(st);
  return item;
}

function removeFavorite(site, vodId) {
  const st = getState();
  st.favorites = st.favorites.filter((x) => !(x.site === site && x.vod_id === vodId));
  saveState(st);
  return st.favorites;
}

module.exports = {
  getState,
  saveState,
  getCurrentConfig,
  getSite,
  upsertHistory,
  removeHistory,
  clearHistory,
  addFavorite,
  removeFavorite,
  DATA_DIR,
};
