'use strict';

/**
 * 蜘蛛执行工作进程
 * 把 drpy2 / JAR / PY 蜘蛛的同步阻塞调用隔离在本进程内，
 * 使主服务进程能持续响应界面、代理播放与其他站点请求。
 */

// 启动依赖加载必须放在 uncaughtException 处理器之后：
// 打包场景（asar）下若模块链断裂（如 npm 依赖未解包），纯 Node 模式的 worker
// 只有在这里才能把真实的 MODULE_NOT_FOUND 原因回传主进程日志，而不是只留「退出码 1」
function report(level, tag, msg) {
  try { if (process.send) process.send({ workerLog: { level, tag, msg } }); } catch (_) {}
}

// 兜底：RPC 分发之外的游离异常（第三方蜘蛛脚本、socket 残留错误等）
// 不再直接退出进程（退出码 1 会让用户看到「蜘蛛引擎异常退出」），改为记录并保活，
// 在途请求会由 45 秒调用超时统一回收
process.on('uncaughtException', (e) => {
  report('error', 'worker-crash', '未捕获异常（已保活）: ' + ((e && (e.stack || e.message)) || String(e)));
});
process.on('unhandledRejection', (e) => {
  report('error', 'worker-crash', '未处理的 Promise 拒绝（已保活）: ' + ((e && (e.reason && (e.reason.stack || e.reason.message)) || e && e.message) || String(e)));
});

let core = null;
try {
  core = require('./spider-core');
} catch (e) {
  report('error', 'worker-crash', '蜘蛛核心模块加载失败: ' + ((e && (e.stack || e.message)) || String(e)));
  process.exit(1);
}

process.on('message', async (msg) => {
  if (!msg || typeof msg.rpcId !== 'string') return;
  const siteName = (msg.site && (msg.site.name || msg.site.key)) || '';
  const t0 = Date.now();
  try {
    let data;
    switch (msg.op) {
      case 'home':
        data = await core.fetchHome(msg.site, msg.cfg);
        break;
      case 'category':
        data = await core.fetchCategory(msg.site, msg.t, msg.pg, msg.filters, msg.cfg);
        break;
      case 'search':
        data = await core.search(msg.site, msg.wd, msg.cfg);
        break;
      case 'detail':
        data = await core.detail(msg.site, msg.id, msg.cfg);
        break;
      case 'play':
        data = await core.resolvePlayEpisode(msg.site, msg.flag, msg.epId, msg.cfg);
        break;
      case 'clear':
        core.clearInstances();
        core.clearCaches();
        data = true;
        break;
      case 'status':
        data = core.runtimeStatus();
        break;
      default:
        throw new Error('未知蜘蛛操作: ' + msg.op);
    }
    if (process.send) process.send({ rpcId: msg.rpcId, ok: true, data });
  } catch (e) {
    const em = e.message || String(e);
    report('error', 'spider', `${msg.op} 失败 [${siteName}] 耗时 ${Date.now() - t0}ms: ${em.slice(0, 400)}`);
    if (process.send) process.send({ rpcId: msg.rpcId, ok: false, error: em });
  }
});

// 父进程退出（主服务关闭 / 应用退出）后 IPC 通道断开：主动退出，避免残留孤儿 worker 进程
process.on('disconnect', () => {
  try { process.exit(0); } catch (_) {}
});

if (process.send) process.send({ ready: true });
