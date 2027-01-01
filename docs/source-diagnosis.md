# 订阅导入后不可用：源侧 / 应用侧归因与修复（v0.11.2）

> 触发场景：用户导入 `ztha.top/tvbox/thdj.json`（48 信源 · 48 直连 · 7 直播），首页报「这个信源暂时没有响应 / 蜘蛛工作进程已退出」，直播报「线路清单加载失败」。

## 结论：源侧与应用侧各占一部分，不是单一原因

| 层面 | 判定 | 证据 |
| --- | --- | --- |
| **源侧（主因）** | 订阅与站点大面积失效 | 该订阅地址 `https://ztha.top/tvbox/thdj.json` 与 `http://` 版本当前均返回 **HTTP 404**；48 个站点全为 `CSP 爬虫嗅探` 类，依赖外部 JAR 蜘蛛与源站实时响应。用同类真实 CSP 订阅（88 站）实测首个站返回 `JAR 蜘蛛错误：Cannot invoke "java.io.InputStream.read(byte[])" because "<local4>" is null`；直播 CCTV5+ 的 `manifestLoadError` 为播放器拉取第三方流清单失败，`server/live.js` 解析逻辑无异常 |
| **应用侧（次因，已修）** | worker 超时回收错误被误报为「信源失效」 | 见下方复现 |

## 应用侧根因复现

v0.11.1 为避免「卡死的蜘蛛进程拖垮整个进程池」，在蜘蛛调用超时（45 秒）时执行 `SIGKILL` 回收该 worker。但 `handleDead` 会把**同一 worker 上其他在途请求**统一 reject 成内部文案 `蜘蛛工作进程已退出`，前端又把任意错误统一渲染成「这个信源暂时没有响应」，导致用户无法区分是源站挂了还是应用引擎重启。

本机复现（6 个并发调用 + 1 个 0ms 超时触发回收）：

```
ERR: 蜘蛛执行超时（0 秒）
OK / OK
ERR: 蜘蛛工作进程已退出      ← 连带请求，正是用户截图里的文案
OK / OK
[spider] worker exited: { signal: 'SIGKILL', killedByTimeout: true, pending: 1, ... }
```

## v0.11.2 修复

1. **错误分层**：`server/spider.js` 的 `handleDead` 区分「超时主动回收」与「真异常退出」，不再把内部状态直接抛给界面；连带请求改为「蜘蛛引擎已自动重启（当前站点响应超时，请重试或换源）」，超时请求改为「站点响应超时（45 秒），可能源站不可用或蜘蛛首次加载较慢」。
2. **可观测性**：`handleDead` 记录 `code / signal / killedByTimeout / pending / lastOp`，最近 5 次回收记录随 `GET /api/runtime/status` 的 `restarts` 字段返回，便于定位是超时回收还是 worker 崩溃。
3. **前端归因**：`web/src/ui.js` 对引擎类错误显示「引擎恢复中 / 蜘蛛引擎正在恢复」，并引导重试或「测速找可用信源」，不再一律显示「这个信源暂时没有响应」。

## 用户自查方法

- **看订阅是否还活着**：浏览器直接打开订阅地址；若 404/超时，说明源站已失效，与应用无关，换一个仍有效的订阅即可。
- **看引擎是否重启**：`GET /api/runtime/status` 的 `restarts` 与运行日志中的 `[spider] worker exited`。`killedByTimeout: true` 表示站点超时触发回收（多为源站慢/失效）；`killedByTimeout: false` 且带 `code/signal` 才是应用侧 worker 崩溃，可据此反馈。
- **优先选直连 / CMS 站**：`CSP 爬虫嗅探` 站依赖外部 JAR 与源站，链路上任一环失效都会失败；可用「测速找可用信源」筛出当前能用的站点。
- **直播线路**：`manifestLoadError` 表示第三方直播流不可达或格式不支持，换频道或换直播源验证。

## 回归

- 门禁全绿：语法 14 文件 / ESLint 0 error / 装配一致 / 接口冒烟 **127/127** / 引擎专项 **15/15**
- 回收文案复现：超时请求与连带请求均返回可理解的归因提示，`restarts` 记录可查，worker 池 1.5s 内自愈回 3
