# 更新日志

## v0.13.0 — 全量逐行审计修复版 + 复检加固

对 `server/` 15 个文件、`web/src` 四模块、`electron/main.js` 与全部测试脚本逐行自查，修复 **30 处**问题（高危 4 处），复检再加固 4 处暗伤。

### 核心修复

- **host.js**：重写 `curl -i` 响应解析为 `splitCurlResponses` 状态机，解决响应正文含空行即被截断的高危 bug，支持 `-L` 多段响应、1xx 与完整正文；`curlRequest` 参数加 `--`，`syncRequest` 拒绝非 http/https。
- **server/http.js**：响应流最前挂 `res.on('error')`、`settle` 幂等；畸形 `Location` 不再触发 `new URL` 同步抛错与挂起；`pres.on('error')` 与 `res.on('close')` 取消上游。
- **server/cms.js**：18~19 位雪花 ID 在 `JSON.parse` 前加引号保留精确字符串，修复「搜索有结果但详情为空」；搜索归因区分「不支持搜索 / 假搜索 / 403 风控 / 超时」并缓存 10 分钟；`{"code":1,"data":[...]}` 解析与页码规范化。
- **server/config.js**：`dropTrailingCommas` 状态机只删字符串外尾随逗号、重复 site key 去重为 `a_2/a_3`；新增 `isLiveListText` / `parseLiveListText`，支持独立 `.m3u` 订阅与内联粘贴；远程 m3u 保留订阅 URL 为直播源，域名停放页明确提示。
- **server/live.js**：`lastCommaOutsideQuotes` 修复 `tvg-name` 含逗号；支持 `#EXTGRP`、单引号 `group-title`、`#EXTVLCOPT` 与频道去重。
- **安全**：`/token.js` 加 `Sec-Fetch-Site` 校验，静态路径拒 `\0`，非法 JSON 请求统一 400（原 500），`logger.push` 加等级白名单与文本容错。
- **蜘蛛池**：`charged` 修复 clear 广播误减 busy；`runtimeStatusAsync` 修复 `workers:0` 时序；`shutdown()` 清 timer 并 reject 在途 RPC；worker `disconnect` 退出；`getEngine()` 失败重置；Java/Python 桥接路径与编码加固。
- **播放器与 UI**：跨站搜索改 `mapLimit 6` 限流；直链探测格式（hls/flv/mp4/ts）接线到前端 `format`；同片判定改「同站 + vod_id」；外挂字幕支持 GBK 回退与无小时 VTT 时间码；`loadedmetadata` 监听清理；封面图代理 5 秒短超时。
- **Electron 与持久化**：首帧主题色对齐、加载失败自动重试、`before-quit` 回收 worker、主进程异常写入应用内日志；`store` 损坏自动备份 `.corrupt`；设置/订阅/背景图/历史/收藏补审计日志。
- **测试**：新增 `scripts/unit-smoke.js`（U1–U12，47/47），接口冒烟 145/145、引擎 15/15、UI 13/13；Electron 实机与打包版真机通过，自评 9.8/10。

### 产物校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.13.0.exe` | 119,373,898 | `fdc1d1bd215a0ce69626eebd89ec23f5320352a25b8c8c8c284bea0462053f40` |
| `TVBox-Desktop-0.13.0-portable-win-x64.zip` | 148,507,460 | `7937e650886c2d498b915ddd580d71f4414274dcc925ae9233b7aaed52004bba` |

详见 [docs/v0.13-self-check.md](docs/v0.13-self-check.md)、[docs/v0.13-recheck.md](docs/v0.13-recheck.md)、[docs/playback-and-import-fix.md](docs/playback-and-import-fix.md)。

## v0.12.0 — 应用内运行日志 + worker 崩溃自愈

- 修复 `server/http.js` 响应流缺 `error` 监听导致源站中途断连杀掉蜘蛛 worker（测速通过、进站点崩溃的根因）。
- worker 进程补 `uncaughtException` / `unhandledRejection` 兜底保活；修复 `spider-core.js` 切源后缓存清理 require 路径错误。
- 新增应用内运行日志（环形缓冲 600 条，一键复制/清除），覆盖导入、切换、蜘蛛错误、worker 退出、代理失败与播放失败归因。
- 全新可爱风 Logo（猫耳小电视），同步替换应用图标、托盘与 favicon。

## v0.11.x — 自查自纠收口、安全加固、源侧归因

- `web/app.js` 拆为四模块（api/ui/player/shell）装配，产物逐字节一致；ESLint + 一键门禁。
- `/api/*` 随机 token 鉴权、同源校验、CSP；`scripts/soak-test.py` 内存长跑；图文手册 `docs/user-guide.md`。
- 修复自定义背景图在 token 鉴权下的回归、worker 超时级联拖垮、Electron 第二实例锁、订阅 404 与引擎退出归因。

## v0.10.0 及更早

- B 站风格双主题（夜间深空 / 白天清爽）、自绘无边框窗口、托盘与自定义背景图。
- CMS JSON/XML 采集、条件筛选探测、分类总览、直播 m3u/txt（GBK）、跨站搜索、广告拦截与 m3u8 净化、自动换源、外挂字幕、清晰度与多档 HLS。
- 历史版本详细记录见 [docs/README-legacy.md](docs/README-legacy.md)。
