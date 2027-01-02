# 兼容性审计与防回归（v0.16.0 更新）

> 起因：v0.13.1 修复了「打包版蜘蛛 worker 启动即崩」——一个开发模式全绿、仅安装版暴露的缺陷。本文复盘为什么会漏测、对照社区高频兼容问题逐项核对现状，并记录本轮修复与已知边界。

## 1. 为什么前期测试没发现（测试矩阵缺口复盘）

v0.13.0 的验收覆盖了语法、单测、接口冒烟、引擎专项、Electron 实机与打包版启动验证，但存在一个**结构性盲区**：

| 维度 | 开发模式（源码目录） | 打包版（asar） | 此前是否覆盖打包版该维度 |
| --- | --- | --- | --- |
| 主进程 / HTTP 服务 / CMS 直连 | 正常 | 正常（Electron 主进程的 fs 由 Electron 补丁接管 asar） | ✅ 覆盖 |
| 蜘蛛 worker（JS / JAR / PY） | `node_modules` 就在源码旁，可正常 require | **以 `ELECTRON_RUN_AS_NODE=1` 纯 Node 运行，读不了 asar** | ❌ **未覆盖** |

`cheerio`（`host.js` 的依赖）在打包后只存在于 `app.asar` 内，纯 Node 模式的 worker 从 `app.asar.unpacked` 目录解析不到 → `MODULE_NOT_FOUND` → 启动即退出码 1。开发模式永远复现不了，而此前打包版真机验证走的是 CMS 配置链路（不触发 worker fork），于是全绿。

**结论**：不是某个函数写错，而是验收矩阵少了「在打包产物上运行蜘蛛链路」这一格。本轮把它补成两个自动化关卡：

1. `scripts/pack-smoke.js`——对打包产物复刻主进程 `launchWorker` 的 fork 参数，验证 `app.asar.unpacked` 含 `node_modules/cheerio` 与 `server/runtime/spider-worker.js`，worker 能 ready 并响应 `status` RPC。
2. `scripts/ci-local.py` 新增「打包配置防回退」——静态断言 `build.asarUnpack` 必含 `node_modules/**`、`server/runtime/**/*`、`server/http.js`、`server/cms.js`，防止日后误删解包项。

## 2. 对照社区高频问题的逐项核查

参考来源：GitHub 桌面 TVBox 类项目兼容性文档（yingzhou 等）、webtv / MarcoMovie 的 issue 与发布说明、Gitee 影视仓相关仓库、社区配置聚合统计（约 500 站里 406 个为 jar 蜘蛛）。

| 社区高频项 | 我们的现状 |
| --- | --- |
| 宽松 JSON（注释 / 尾逗号 / 未加引号键名） | ✅ 已支持（状态机去尾逗号、注释剥离、宽松键名） |
| `2423` 前缀 AES-CBC、`地址;pk;密钥` AES-ECB、图片藏配置（`8字符**` + base64） | ✅ 已支持 |
| 多仓 `{"urls":[...]}` / `storeHouse` | ✅ 已支持（首个可用自动回退、可选子仓） |
| **多仓 TXT（每行一个地址）** | ✅ **本轮新增**（此前会被误判为直播列表） |
| **JSON 含 `#EXTINF` 去广告规则被误判为 M3U** | ✅ **本轮加固**（先判 `{`/`[` 结构再判内容） |
| **Native 老格式 `lives`（`group/channels/urls`，`$` 分隔源名）** | ✅ **本轮新增**（此前只保留 `name/url`，这类直播源整体丢失） |
| FongMi 新格式 `lives`（`{name,url,type,ua}`） | ✅ 已支持；`url` 远程 m3u/txt 保留为直播源，本地 m3u 文件解析为内联频道 |
| 远程 m3u 与纯文本 `#genre#` 直播 | ✅ 已支持（`#EXTGRP`、`#EXTVLCOPT`、`tvg-name` 含引号逗号、`|` 附带请求头） |
| `proxy://do=live&type=txt&ext=<Base64/路径>` 直播源 | ✅ **v0.16.0 已实现**：导入阶段直接还原 ext 指向的真实列表地址并展开频道（无需本地代理服务） |
| **spider / jar 带 `;md5;` / `;sha256;` 校验值** | ✅ **本轮修复**：此前只剥 `;md5;`，带 `;sha256;` 的地址会被整体当 URL 下载；现在两种都解析并在下载/缓存命中时校验，不符给出明确报错 |
| 伪装成 `.png` 的 jar | ✅ 按文件魔数识别（与扩展名无关） |
| **本地订阅文件（`file://`、`clan://localhost/…`、本机路径）** | ✅ **本轮新增** |
| HTTPS 证书宽松（自签 / 过期可用，对齐 TVBox） | ✅ 默认宽松（`http.js` 的 `insecure = true`），与安卓端一致 |
| gzip / deflate / br 解压、GBK 编码回退 | ✅ 已支持 |
| hosts / headers 按域名注入、广告域名过滤、m3u8 去广告 | ✅ 已支持 |
| `searchable: 0` / `hide` / `filterable` / `categories` / `timeout` | ✅ 已支持 |
| type 3：`csp_*`（dex→JVM 桥接）、`.js`（drpy2，Node 侧 vm 沙箱）、`.py`（Python 桥接） | ✅ 三层都有；本轮修复打包态依赖解析 |
| type 3 加固/native `.so` 的 jar | ✅ **v0.16.0 已实现**：按中央目录条目与 stub 标记识别加固壳/原生库，加载前给出「加固包无法在桌面 JVM 运行」的明确原因 |
| type 4 FongMi SiteApi 契约（`filter=true`、`ac=detail`、`ext` 标准/URL-safe Base64、不透明集 id、`play` 接口、长 extend 表单 POST） | ✅ **v0.16.0 已实现** |
| type 0/1 的 `ext` 为网址时先取回内容（getFixUrl） | ✅ **v0.16.0 已实现**：按网址缓存 10 分钟，附带 `extend` 参数 |
| **CMS 分类原生筛选器（`filters` 声明 + `class / genre` 等动态键）** | ✅ **v0.15.0 已实现**（白名单键 + 保留字保护 + 前端按站点声明切换筛选条） |
| 订阅地址里的 GitHub 加速代理前缀（`gh-proxy.org/https://raw…`） | ✅ **v0.15.0 已实现回退**：代理失败时自动直连内层原始地址 |
| 直播 EPG（XMLTV / `.xml.gz`、`tvg-id` / 频道名匹配、当前与下一档） | ✅ **v0.16.0 已实现**：配置保留 `epg` 字段，直播卡片显示「正在播」 |
| 播放器解码：HLS 加密 KEY、m3u8 代理重写、Range 透传、外挂字幕（含 GBK） | ✅ 已支持 |
| HTTP 重定向语义（301/302/303 POST→GET、307/308 保留 POST 与请求体） | ✅ **v0.16.0 已实现** |

## 3. 本轮修复清单（v0.14.0）

1. **Native 直播格式支持**（`server/config.js`、`server/index.js`）
   - `lives` 归一化保留 `channels`（`name` + `urls`）、`type`、`ua`；`http://…$源名` 自动剥离 `$` 后缀作为可播地址，同时保留 `urls` 列表。
   - `/api/live/<n>` 对内联频道直接返回分组，不再要求网络拉取。
   - 内联粘贴 / 本地 m3u 解析为「一个含全部频道的直播源」，而不是每频道一个直播源（此前会生成上千条直播源且点开报错）。
2. **JSON 误解 M3U 加固**（`server/config.js`）：`isLiveListText` 先判 `{`/`[` 起始，且纯文本分支只认「频道名,地址」形态。
3. **多仓 TXT**（`server/config.js`）：每行一个 http(s) 地址识别为 depot 线路列表。
4. **jar 校验声明**（`server/config.js`、`server/runtime/java-bridge.js`、`unit-smoke`）：`;md5;` / `;sha256;` 统一解析；下载后与缓存命中时按声明校验，不符时删除临时文件并给出「校验失败…源站可能已更新」的明确错误；jar 内容变化后旧的 dex→JVM 转换结果自动作废。
5. **本地订阅文件**（`server/index.js`）：支持 `file://`、`clan://localhost/…`（相对路径按用户主目录）、本机绝对/相对路径；刷新订阅会重新读盘。
6. **回归防线**：新增 `scripts/pack-smoke.js`、`ci-local` 的「打包配置防回退」项、单测 U13a–U13e、接口用例 L5/L5b/L6/O11/O11b/O11c。

## 4. 验证记录

| 关卡 | 结果 |
| --- | --- |
| `ci-local.py` | 语法 15 文件、ESLint 0/0、装配一致、单元 52/52、打包配置防回退 PASS、接口 151/151、引擎 15/15 |
| `node scripts/pack-smoke.js --app-dir dist/linux-unpacked` | PASS：worker ready，status RPC 正常（java/python/dex2jar 均 true） |
| 真实中文域名配置导入（`https://盒子迷.top/禁止贩卖`） | 29 站点 + 5 直播源，`剧圈` 首页/搜索/详情/解析全通（上一轮实测留档） |

## 5. v0.16.0 落实清单（对照上版遗留边界）

1. **type 4（FongMi SiteApi）完整契约**：首页 `filter=true`、分类 `ac=detail&ext=Base64(JSON)`（标准与 URL-safe 双编码重试）、`filters` 按分类 ID 分组读取、`ext` 为网址时的 getFixUrl、长 `extend` 自动改表单 POST、不透明集 id 回传给站点 `play` 接口解析。
2. **重定向语义**：301/302/303 跟随 POST 时转 GET 并丢弃请求体；307/308 保留原方法与请求体。
3. **直播 EPG**：XMLTV / gzip 解析、`tvg-id` 与频道名归一匹配、当前/下一档节目、5 分钟缓存、直播卡片「正在播」展示与 `/api/live/:idx/epg` 接口。
4. **`proxy://do=live` 直播**：还原 Base64（含 URL-safe、无 padding）或相对路径 ext，导入阶段展开 redirect 包装，运行期非法地址给出明确归因。
5. **加固 / native jar 识别**：中央目录条目与 stub 字符串识别 360/腾讯/阿里/百度等加固壳与 `.so` 原生库，转换前直接给出可读原因。
6. **回归防线**：单测 U16–U20、接口用例 L6/L6b，总计单元 72/72、接口 156/156、引擎 15/15。

## 6. 仍存在的边界（诚实登记）

- 加固/native jar 的**实际执行**（需要 unidbg 等 Android 原生模拟，工程量大；当前做到准确识别与降级说明）。
- 非 txt 类型的 `proxy://` 直播代理（如 spider 动态生成 EPG/播放列表的代理协议）。
- EPG 使用 `{channel}` 模板的动态节目单接口（当前仅支持 XMLTV 静态地址）。
- 部分 type 4 站点使用非标准加密/签名扩展，需逐站适配。
