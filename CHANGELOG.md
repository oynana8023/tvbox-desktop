# 更新日志

## v0.16.0 — 兼容性遗留项清零、项目完整度与纯洁度盘点

把上一版登记的 6 项兼容边界全部落实，并完成完整度、纯洁度、代码质量三维盘点，综合评分 9.15 / 10。详见 [docs/v0.16-audit.md](docs/v0.16-audit.md) 与 [docs/compat-audit.md](docs/compat-audit.md)。

### 新增与修复

- **type 4（FongMi SiteApi）契约**：首页 `filter=true`，分类 `ac=detail` + `ext=Base64(JSON)`（标准 / URL-safe 双编码重试），`filters` 按分类 ID 分组读取，不透明集 id 回传给站点 `play` 接口解析，长 `extend` 自动改用表单 POST。
- **`getFixUrl` 与 `ext` 筛选器**：type 0/1 的 `ext` 为网址时先取回内容（10 分钟缓存）并附带 `extend`，同时支持 `ext` 内的筛选器声明。
- **直播 EPG（XMLTV / `.xml.gz`）**：保留 `epg` 字段，`tvg-id` / 频道名归一匹配当前与下一档节目，新增 `/api/live/:idx/epg` 接口与直播卡片「正在播」展示。
- **`proxy://do=live` 直播源**：还原 Base64（含 URL-safe、无 padding）或相对路径 `ext`，导入阶段自动展开 redirect 包装并拉取真实频道列表；非法地址给出明确归因。
- **加固 / native `.so` jar 识别**：按中央目录条目与 stub 标记识别 360 / 腾讯 / 阿里 / 百度等加固壳与原生库，转换前直接给出可读原因，不再抛出难懂的反射错误。
- **重定向语义**：301/302/303 跟随 POST 时转 GET 并丢弃请求体；307/308 保留原方法与请求体。
- **完整度与纯洁度**：清理 11 处未使用模块导出，`.gitignore` 排除 `build/logo-src/` 构建源图（本地保留）；单测 72/72（新增 U16–U20）、接口 156/156（新增 L6b）、引擎 15/15、UI 13/13、Electron 实机全绿。

### 产物校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.16.0.exe` | 119,985,823 | `ff108a856399efaa6c7a571e9cdac24538a0bc011612c48cbbdba02c9855ba1b` |
| `TVBox-Desktop-0.16.0-portable-win-x64.zip` | 148,961,708 | `ff38495b19355449fe9ac7fd78b4436d922bf8f3687dfa14cff40220cb0fe706` |

## v0.15.0 — 全面盘点评分与打磨：采集站原生筛选器、加速代理回退、工程卫生

跨维度盘点（美术审美 / UI / 底层逻辑 / 兼容性 / 代码质量 / 体验 / 性能 / 测试）并落地可修项，综合评分 9.0 / 10。详见 [docs/v0.15-audit.md](docs/v0.15-audit.md)。

### 新增与修复

- **采集站原生筛选器**：解析采集站分类响应里声明的 `filters`（苹果 CMS `{key,name,value:[{n,v}]}`），支持 `class / genre` 等站内筛选键并可叠加；协议保留字（`ac / wd / t / pg / ids …`）禁止被覆盖，值除控制字符、限长 40、最多 8 字段；无声明时回退原有「地区 / 年份 / 排序」。这对使用 `class=` 的采集站是此前点不动的功能。
- **加速代理前缀回退**：订阅地址为 `https://gh-proxy.org/https://raw.githubusercontent.com/…` 等 13 个常见加速域时，代理失败（网络错误或 HTTP ≥400）自动回退直连内层原始地址，并记录一条日志。
- **鉴权比较改为恒定时间**：API token 校验改为 SHA-256 + `timingSafeEqual`。
- **正式版默认关闭 F12 开发者工具**：仅源码运行或 `TVBOX_DEVTOOLS=1` 时开启，避免误触停留在调试界面。
- **回归用例**：单测 57/57（新增 U14a–U14d、U15a）、接口 155/155（新增 O12a–O12d）；核心版型为 `server/cms.js` 的筛选键白名单与 `normalizeFilters`。

### 产物校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.15.0.exe` | 119,977,477 | `3672de4e01c25264ba23c8686ed81ba30e8c8822e0609f519d09dc6ae9e2eb26` |
| `TVBox-Desktop-0.15.0-portable-win-x64.zip` | 148,951,345 | `6f5403a4af5e0e8757520ac04808893bfe247443b732a8e7400a1bfa13f29380` |

## v0.14.0 — 兼容性审计：Native 直播、多仓 TXT、jar 校验、本地订阅与打包态防回归

对照社区（GitHub / Gitee / 社区文档）高频兼容问题逐项核查，修复 6 处缺口，并补齐「打包产物」验收关卡。详见 [docs/compat-audit.md](docs/compat-audit.md)。

### 修复与新增

- **Native 直播格式**：`lives` 归一化同时兼容 FongMi 新格式与 Native 老格式（数组每项一个分组，`channels[].urls` 用 `$源名` 分隔）；`/api/live/<n>` 对内联频道直接返回，不再要求网络拉取。此前 Native 格式的直播源整体丢失、直播页为空。
- **内联 m3u / 本地 m3u 解析**：合并为**一个含全部频道的直播源**（此前生成上千条单频道直播源且点开报错）。
- **JSON 误判 M3U 加固**：含 `#EXTINF` 去广告正则的 JSON 不再被误判为直播列表；纯文本分支只认「频道名,地址」形态。
- **多仓 TXT**：每行一个配置地址的文本识别为 depot 线路列表（此前被当直播列表解析失败）。
- **jar 校验声明**：`;md5;` 与 `;sha256;` 统一解析；下载与缓存命中时按声明校验完整性，不符明确报错并删除坏缓存；jar 更新后旧 dex→JVM 转换缓存自动作废。
- **本地订阅文件**：支持 `file://`、`clan://localhost/…`、本机与主目录相对路径；刷新会重新读盘。
- **防回归**：新增 `scripts/pack-smoke.js`（打包产物上复刻 fork 参数验证 worker 可启动）；`ci-local` 新增「打包配置防回退」静态断言；单测 52/52（新增 U13a–U13e）、接口 151/151（新增 L5/L5b/L6/O11 组）。

### 产物校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.14.0.exe` | 119,975,646 | `f621dae8287e5de4fbda2d6385274f4b887fb976b6eb057ebc8f5e750f361162` |
| `TVBox-Desktop-0.14.0-portable-win-x64.zip` | 148,948,838 | `dab1e6f2dbe143666e95271b330a12d208db3ffa9a303dfd183aab7fea2a899f` |

## v0.13.1 — 修复打包版蜘蛛工作进程启动即崩溃

用户真机日志反馈：打包版导入蜘蛛类配置后「蜘蛛引擎异常退出（退出码 1）」风暴、测速 0/29、所有 csp/js 站点无法使用（开发模式正常）。

### 根因与修复

- **根因**：蜘蛛 worker 以 `ELECTRON_RUN_AS_NODE=1` 纯 Node 模式 fork，纯 Node 读不了 `app.asar`；`host.js` 的 `require('cheerio')`（npm 依赖打包在 asar 内）从 `app.asar.unpacked` 目录解析不到 → `MODULE_NOT_FOUND` → worker 启动即退出码 1，池子每秒重建形成崩溃风暴。开发模式 `node_modules` 就在源码旁，所以全绿、打包版才爆雷。
- **修复**：`asarUnpack` 增加 `node_modules/**`（生产依赖仅 cheerio 一棵树，体积增量约 1 MB），worker 启动即可解析完整依赖链；`spider-worker.js` 把核心模块加载移到 `uncaughtException` 处理器注册之后并包 `try/catch`，未来任何断链都会把真实 `MODULE_NOT_FOUND` 原因回传应用内运行日志，不再只留「退出码 1」。
- **验证**：门禁全绿（unit 47/47、api 145/145、engine 15/15、UI 13/13）；以打包产物复刻真实 fork 路径冒烟——worker ready、`status` RPC 返回 java/python/dex2jar/bridge 全 true；新包 asar 内业务源码 11/11 与源码一致，`app.asar.unpacked/node_modules` 含 cheerio 整棵树。

### 产物校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.13.1.exe` | 119,973,216 | `5c68dd202884c5fe7b51d7bc715ea87e39a1915a0ec83b48dfe124690b3c622f` |
| `TVBox-Desktop-0.13.1-portable-win-x64.zip` | 148,945,971 | `fe60fc82f998d909ca993e049f900c8b487ebf24d10eed5287a22cea6736cdab` |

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
