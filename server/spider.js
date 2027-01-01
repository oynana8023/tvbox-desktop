'use strict';

/**
 * type 3 蜘蛛运行时调度层（进程池）
 *
 * v0.9 架构升级：所有 JS / JAR / PY 蜘蛛在独立工作进程中执行，
 * 主服务进程完全异步，不再被 drpy2 的同步 req 或 spawnSync 卡住；
 * 池内 3 个工作进程按负载分发，支持多站点并行加载与自动重启。
 */

const { fork } = require('child_process');
const path = require('path');
const javaBridge = require('./runtime/java-bridge');
const logger = require('./logger');

const WORKER_PATH = path.join(__dirname, 'runtime', 'spider-worker.js')
  .replace(/app\.asar([/\\])/, 'app.asar.unpacked$1');
const POOL_SIZE = 3;
const CALL_TIMEOUT = 45000;

let pool = null;
/** 最近 10 次 worker 退出/回收记录，供 /api/runtime/status 诊断 */
const restartLog = [];

function launchWorker() {
  const opts = {
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    // Electron 主进程带有 --no-sandbox 等 Chromium 参数，Node 模式子进程不接受，必须清空
    execArgv: [],
    windowsHide: true,
  };
  if (process.versions.electron) opts.execPath = process.execPath;
  const child = fork(WORKER_PATH, [], opts);
  const entry = { child, busy: 0, pending: new Map(), ready: false, dead: false };
  if (child.stderr) {
    child.stderr.on('data', (d) => process.stderr.write('[spider-worker] ' + d));
  }
  child.on('message', (msg) => {
    if (msg && msg.ready) { entry.ready = true; return; }
    if (msg && msg.workerLog) {
      const l = msg.workerLog;
      logger[l.level === 'warn' ? 'warn' : l.level === 'error' ? 'error' : 'info']('蜘蛛/' + l.tag, l.msg);
      return;
    }
    if (!msg || !msg.rpcId) return;
    const p = entry.pending.get(msg.rpcId);
    if (!p) return;
    entry.pending.delete(msg.rpcId);
    // 只有占过 busy 名额的调用（普通 RPC）才回退计数；clear/status 这类广播不占名额
    if (p.charged) entry.busy = Math.max(0, entry.busy - 1);
    clearTimeout(p.timer);
    if (msg.ok) p.resolve(msg.data);
    else p.reject(new Error(msg.error || '蜘蛛执行失败'));
  });
  const handleDead = (code, signal) => {
    if (entry.dead) return;
    entry.dead = true;
    // 记录退出码/信号与最近操作，便于区分「超时主动回收」与「real crash / OOM」
    const byTimeout = !!entry.killedByTimeout;
    const info = {
      pid: child.pid, code: code ?? null, signal: signal || null,
      killedByTimeout: byTimeout, pending: entry.pending.size,
      lastOp: entry.lastOp || null, at: Date.now(),
    };
    restartLog.push(info);
    if (restartLog.length > 10) restartLog.shift();
    console.error('[spider] worker exited:', info);
    logger.error('蜘蛛引擎', byTimeout
      ? `工作进程 pid=${info.pid} 超时 ${Math.round(CALL_TIMEOUT / 1000)}s 被主动回收（lastOp: ${info.lastOp ? info.lastOp.op + ' ' + info.lastOp.site : '未知'}）`
      : `工作进程 pid=${info.pid} 异常退出 code=${info.code} signal=${info.signal}（lastOp: ${info.lastOp ? info.lastOp.op + ' ' + info.lastOp.site : '未知'}，在途 ${info.pending} 个请求）`);
    // 不要把应用侧工作进程的内部状态直接抛给终端用户，否则会被误判为「信源失效」
    const reason = byTimeout
      ? '蜘蛛引擎已自动重启（当前站点响应超时，请重试或换源）'
      : `蜘蛛引擎异常退出${code !== null && code !== undefined ? '（退出码 ' + code + '）' : signal ? '（' + signal + '）' : ''}，请重试`;
    for (const p of entry.pending.values()) {
      clearTimeout(p.timer);
      p.reject(new Error(reason));
    }
    entry.pending.clear();
    if (pool) {
      const idx = pool.indexOf(entry);
      if (idx >= 0 && pool.length <= POOL_SIZE) {
        setTimeout(() => {
          if (pool && idx < pool.length && pool[idx] === entry) pool[idx] = launchWorker();
        }, 1000);
      }
    }
  };
  child.on('exit', handleDead);
  child.on('error', handleDead);
  return entry;
}

function getPool() {
  if (!pool) pool = Array.from({ length: POOL_SIZE }, () => launchWorker());
  return pool;
}

function call(op, payload = {}, timeout = CALL_TIMEOUT) {
  if (!pool) getPool();
  const alive = pool.filter((e) => !e.dead && e.child.connected);
  let entry = alive.length ? alive.sort((a, b) => a.busy - b.busy)[0] : null;
  if (!entry) {
    // 池里没有可用 worker：替换槽位前先回收旧进程，避免把仍存活的旧 worker 变成孤儿进程
    const old = pool[0];
    if (old && !old.dead) {
      try { old.child.kill('SIGKILL'); } catch (_) {}
    }
    entry = pool[0] = launchWorker();
  }
  const rpcId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      entry.pending.delete(rpcId);
      entry.busy = Math.max(0, entry.busy - 1);
      // 超时通常意味着该 worker 内的蜘蛛同步卡死：终止进程并让 handleDead 重建，
      // 否则 busy 归零后调度器还会继续往卡死进程派活，造成后续请求级联超时
      entry.killedByTimeout = true;
      try { entry.child.kill('SIGKILL'); } catch (_) {}
      logger.warn('蜘蛛引擎', `请求超时被回收: ${op} [${(payload.site && (payload.site.name || payload.site.key)) || ''}] 已等待 ${Math.round(timeout / 1000)} 秒`);
      reject(new Error('站点响应超时（' + Math.round(timeout / 1000) + ' 秒），可能源站不可用或蜘蛛首次加载较慢'));
    }, timeout);
    entry.pending.set(rpcId, { resolve, reject, timer, charged: true });
    entry.busy++;
    entry.lastOp = { op, site: payload.site && (payload.site.name || payload.site.key) || '', at: Date.now() };
    const fail = (e) => {
      if (!entry.pending.has(rpcId)) return;
      entry.pending.delete(rpcId);
      entry.busy = Math.max(0, entry.busy - 1);
      clearTimeout(timer);
      reject(e);
    };
    try {
      entry.child.send({ ...payload, rpcId, op }, (err) => { if (err) fail(err); });
    } catch (e) {
      fail(e);
    }
  });
}

function fetchHome(site, cfg) {
  return call('home', { site, cfg });
}
function fetchCategory(site, t, pg = 1, filters = {}, cfg) {
  return call('category', { site, t, pg, filters, cfg });
}
function search(site, wd, cfg) {
  return call('search', { site, wd, cfg });
}
function detail(site, id, cfg) {
  return call('detail', { site, id, cfg });
}
function resolvePlayEpisode(site, flag, epId, cfg) {
  return call('play', { site, flag, epId, cfg });
}
function broadcastClear() {
  if (!pool) return Promise.resolve();
  const alive = pool.filter((e) => !e.dead && e.child.connected);
  if (!alive.length) return Promise.resolve();
  return Promise.all(alive.map((entry) => new Promise((resolve) => {
    const rpcId = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const done = () => {
      clearTimeout(timer);
      entry.pending.delete(rpcId);
      resolve();
    };
    const timer = setTimeout(done, 8000);
    // charged:false：清理请求不占 busy 名额，响应回来时也不能把 busy 减掉
    entry.pending.set(rpcId, { resolve: done, reject: done, timer, charged: false });
    try { entry.child.send({ rpcId, op: 'clear' }, (err) => { if (err) done(); }); } catch (_) { done(); }
  })));
}
function clearInstances() {
  return broadcastClear();
}
function clearCaches() {
  return broadcastClear();
}
/** 主进程侧状态：不在这里同步 exec java/python 探测（会卡住正在服务的请求），
 *  语言运行时与宿主统计由 worker 内的 core.runtimeStatus() 回报。 */
function runtimeStatus() {
  // 首次查询时确保池已启动，否则刚启动即查状态会得到 workers:0（时序错位）
  if (!pool) getPool();
  return {
    js: true,
    workers: pool.filter((e) => !e.dead && e.child.connected).length,
    poolSize: POOL_SIZE,
    restarts: restartLog.slice(-5),
  };
}
async function runtimeStatusAsync() {
  const base = runtimeStatus();
  try {
    const detail = await call('status', {}, 8000);
    // call 会创建/重建池，合并前以最新状态覆盖 workers/restarts，避免陈旧快照
    const latest = runtimeStatus();
    return { ...base, ...latest, ...(detail || {}) };
  } catch (_) {
    return base;
  }
}

/** 退出前回收所有工作进程，避免应用退出后残留 node 子进程 */
function shutdown() {
  if (!pool) return;
  for (const e of pool) {
    if (!e) continue;
    e.dead = true;
    // 主动结算在途请求，避免 shutdown 后仍有 Promise 挂到 45s 超时
    for (const p of e.pending.values()) {
      clearTimeout(p.timer);
      try { p.reject(new Error('蜘蛛引擎已关闭')); } catch (_) {}
    }
    e.pending.clear();
    try { e.child.kill('SIGKILL'); } catch (_) {}
  }
  pool = null;
}

module.exports = {
  fetchHome,
  fetchCategory,
  search,
  detail,
  resolvePlayEpisode,
  clearInstances,
  clearCaches,
  runtimeStatus,
  runtimeStatusAsync,
  findJava: javaBridge.findJava,
  shutdown,
  call,
};
