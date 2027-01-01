# TVBox Desktop

兼容 **TVBox / CatVod 配置格式** 的桌面客户端（Electron）。定位和 TVBox 一样：只是一个**壳**——负责读懂配置、适配采集站接口、测速、换源、过滤广告、播放，**不内置任何影视内容，也不推荐任何源**。

```
订阅地址 / 配置文本 ──► 宽松解析·解密 ──► 站点/解析/广告规则 ──► 发现 · 分类 · 筛选 · 跨站搜索 ──► 测速排序
                                                                        │
                   继续观看 · 历史 · 收藏 ◄── 播放器（点播 + 直播）◄── 自动换源
                                                    ▲
                                            直播页（lives：m3u / txt）
```

当前版本 **0.13.0**：**全项目逐行审计修复版**——对 server/ 15 个文件、web/src 四模块、electron/main.js 与全部测试脚本做逐行自查，修复 **30 处**问题（高危 4 处）：① `host.js` curl -i 响应解析重写（正文含空行即截断的高危 bug，实测复现），支持 -L 多段响应与 1xx；② `/token.js` 补 `Sec-Fetch-Site` 校验，任意网页无法跨源偷取 API token；③ 跨站搜索从全并发改 **mapLimit 6** 限流，几十站同时搜索不再压垮蜘蛛池；④ 直链探测格式（hls/flv/mp4/ts）接线到前端 `format` 字段，无扩展名直链不再误判播放器；⑤ 播放器同片判定改为「同站 + vod_id」（不同站同名片不再串进度）、外挂字幕支持 **GBK 自动回退**与无小时 VTT 时间码、loadedmetadata 监听清理；⑥ 蜘蛛池：clear 广播不再误减 busy、引擎加载失败不再永久毒化、退出回收 worker、状态查询时序修复；⑦ 设置/订阅/背景图/历史/收藏补审计日志，非法 JSON 请求 400（原 500）；⑧ store 损坏自动备份 `.corrupt`；⑨ Electron 首帧主题色对齐、加载失败自动重试、主进程异常写入应用内日志。**新增 `scripts/unit-smoke.js` 单元自检 37 用例并接入一键门禁，接口冒烟新增 O 组安全用例**——门禁 **142/142 + 15/15 + 37/37 全绿**，UI 审核 13/13，Electron 实机全过，复评 **9.6/10**，详见 [docs/v0.13-self-check.md](docs/v0.13-self-check.md)。v0.12.0 说明：**应用内运行日志 + worker 崩溃自愈 + 全新可爱风 Logo**——针对用户实测报「蜘蛛引擎异常退出（退出码 1）」真实复现并修复：① `server/http.js` 响应流缺 `error` 监听，源站中途断连会未捕获异常杀掉蜘蛛 worker（测速能过、进站点就崩的根因），已补监听与防重复结算；② worker 进程补 `uncaughtException` / `unhandledRejection` 兜底保活，游离异常不再杀进程；③ 修复 `spider-core.js` 切源后缓存清理静默失败的 require 路径错误；④ 新增**应用内运行日志**：环形缓冲 600 条，记录导入/切换/蜘蛛错误/worker 退出/代理失败/播放失败（MEDIA_ERR 归因），设置抽屉一键复制、一键清除（新增 L1–L5 用例，接口冒烟 **132/132**）；⑤ 全新 AI 生成可爱风 Logo（猫耳小电视），同步替换应用图标、托盘、favicon。 Electron 实机与 UI 审核 **13/13**、50 张截图零错误，详见 [docs/v0.12-log-system.md](docs/v0.12-log-system.md)。当前 v0.13.0 逐行审计修复版（含复检加固）：`TVBox-Desktop-Setup-0.13.0.exe`（119,373,898 字节，sha256 `fdc1d1bd215a0ce69626eebd89ec23f5320352a25b8c8c8c284bea0462053f40`）与 `TVBox-Desktop-0.13.0-portable-win-x64.zip`（148,507,460 字节，sha256 `7937e650886c2d498b915ddd580d71f4414274dcc925ae9233b7aaed52004bba`），`app.asar` 业务源码与仓库逐字节一致，解包运行时 8 个文件齐全（drpy2 引擎、worker、Java/Python 桥接）；打包版真机启动验证通过（`version 0.13.0`、3 worker、java/python/dex2jar/bridge 全就绪），详见 [docs/v0.13-self-check.md](docs/v0.13-self-check.md) 与 [docs/v0.13-recheck.md](docs/v0.13-recheck.md)。另针对用户实测的「搜索大量失败/超时/非法 JSON」做过源站归因实测与软件侧修复（不支持搜索的站准确归因并自动静默跳过、封面代理 5 秒短超时），单元自检扩至 42/42，详见 [docs/source-search-diagnosis.md](docs/source-search-diagnosis.md)。另修复「搜索有结果但详情失败」的 18~19 位雪花 ID 精度丢失，以及 m3u/txt 直播订阅与域名停放页的导入归因，单元自检 47/47、接口冒烟 145/145，详见 [docs/playback-and-import-fix.md](docs/playback-and-import-fix.md)。v0.11.2 说明：**源侧/应用侧归因与提示修复版**——针对用户导入订阅后首页报「蜘蛛工作进程已退出」的问题做真实复现与修复：确认订阅地址已 404（源侧主因）、区分超时回收与真异常退出、给出可理解的归因提示、`/api/runtime/status` 暴露 `restarts` 诊断记录、前端区分「引擎恢复中」与「信源失效」，详见 [docs/source-diagnosis.md](docs/source-diagnosis.md)。v0.11.1 说明：**二次体检修复版**——修复自定义背景图在 token 鉴权下的功能回归、蜘蛛 worker 超时不终止的级联拖垮、Electron 第二实例锁、脚本 token 适配与文档口径，接口冒烟 **127/127**，复评 **9.4/10**，详见 [docs/v0.11.1-self-check.md](docs/v0.11.1-self-check.md)。v0.11.0 说明：**自查自纠收口 + 安全加固 + 质量护栏**——ESLint + 一键门禁（任一失败禁止出包）、`/api/*` 随机 token 鉴权、`scripts/soak-test.py` 内存长跑观测、`web/app.js` 拆为四模块装配（产物逐字节一致）、面向终端用户的图文手册 `docs/user-guide.md`，复评 **9.3/10**，详见 [docs/v0.11-verification.md](docs/v0.11-verification.md)。

## 界面：两套主题

两套主题对标哔哩哔哩的简洁设计语言，共用同一套组件和一份 CSS，切换的是设计令牌（颜色、圆角、阴影）加少量布局细节：

### 夜间 · 深空（默认）

深灰底上的品牌粉强调，像 B 站深色模式那样克制、清晰、层次分明：

| 要素 | 做法 |
| --- | --- |
| 底色 | 深灰底 `#14161a`、面板 `#1c1f26`、中性白字 `#f1f2f3`；强调色用加深品牌粉 `#c94573`（白字对比度 4.58），装饰与图形用 B 站品牌粉 `#fb7299`，辅助色 B 站蓝 `#00aeec` |
| 字 | 全套无衬线（Noto Sans CJK SC），标题不再使用宋体；字段标签保留等宽小号大写 |
| 形状 | 8px 基准圆角、胶囊按钮与分段控件、细线分隔；导航与信源选中态改为浅粉胶囊，不再用厚重竖条 |
| 卡片 | 16:9 封面 8px 圆角，悬停上浮 3px + 粉色描边柔影；标题悬停变粉 |
| 占位 | 没海报的影片用同风格排版占位（NO.编号 + 片名 + 年份/分类），和真海报不打架 |

### 白天 · 清爽

B 站浅色模式同款浅灰底 + 纯白卡片，轻投影替代玻璃叠层：

| 要素 | 做法 |
| --- | --- |
| 底色 | 浅灰底 `#f6f7f8`，卡片/面板纯白；两团极淡的粉/蓝柔光缓慢漂移 |
| 字 | 墨色 `#18191c`、说明文字 `#696e75`（对比度 ≥4.75） |
| 强调 | 加深品牌粉 `#be3d6b`（白字对比度 5.16）；标签/辅助色统一加深到可读对比度 |
| 形状 | 8 / 12 / 16px 圆角；按钮、分段、搜索框都是胶囊与圆角控件 |
| 玻璃 | 标题栏、侧栏、搜索下拉、设置抽屉、弹窗纯白 + 轻投影；背景图可选本地图片铺满整窗（JPEG） |

### 播放器（对标 B 站播放页）

| 部位 | 做法 |
| --- | --- |
| 进度条 | 通栏悬浮在控制条上方：3px 轨道悬停变 5px、品牌粉填充、白色圆形拖点、悬停时间气泡、缓冲条、拖拽 seek |
| 控制条 | 左侧播放/暂停 + 下一集 + 时间；右侧清晰度 / 倍速 / 字幕 / 画中画 / 更多 / 音量 / 片单 / 全屏，全部圆角悬停高亮，倍速与清晰度为胶囊样式 |
| 音量 | 悬停展开滑块 + 滚轮直接调音量；静音一键切换 |
| 状态 | 加载 / 提示改为居中半透明胶囊（毛玻璃），不再用带边框的大块卡片 |
| 中央按钮 | 暂停时画面中央浮现半透明圆形播放按钮，悬停变粉，点击即播 |
| 克制 | 颗粒关闭、`prefers-reduced-motion` 下柔光静止、播放器画面区仍保持影厅暗色 |

两套的令牌都在 `web/styles.css` 顶部：`:root` 是夜间，`html[data-theme='day']` 是白天；组件规则只写一遍。

## 功能

### 配置与信源

| 模块 | 说明 |
| --- | --- |
| 配置导入 | 订阅地址或直接粘贴文本；自动识别明文 JSON、Base64、`2423` 前缀 AES（ECB/CBC） |
| 宽松解析 | 真实公开配置常带 `//` `/* */` 注释、尾随逗号、字符串里的裸换行/控制字符——严格解析失败后自动走状态机清洗再解析 |
| 多仓（Depots） | 顶层只有 `urls` 没有 `sites` 时识别为多仓，按顺序尝试前 6 个条目、取第一个能用的；界面标注「多仓 N 选 1」（暂不支持手动挑选条目） |
| 订阅管理 | 多订阅切换、刷新、删除；显示「信源数 / 直连数 / 蜘蛛数 / 广告域名 / 规则 / 解析器」与更新时间；可选启动时静默更新 |
| 采集站适配 | `type 0` XML、`type 1` JSON、`type 4` 远程 JSON，统一成影片 / 线路 / 分集模型；站点头（`header`）、UA / Referer 逐站生效；`ac=list` 单独取分类并缓存 |
| 网络上下文 | 读取配置里的 `hosts`（主机名映射，`*` 通配）、`headers`（按域名匹配的请求头）并应用到采集请求、解析请求与代理 |
| 解析器 | `parses` 里 `type 1` 的 JSON 解析接口（`GET endpoint + url`）可在本地直连调用；按 `site.playUrl`（`json:` / `parse:名字`）或线路 `flag` 匹配度从近到远最多试 4 个；`type 0`（WebView 网页解析）不实现 |
| 广告与净化 | 读取 `ads` / `parseAds`（广告域名与 URL）和 `rules`（按 hosts + regex 删除 m3u8 广告段），在代理层拦截与剔除；`cleanContent` 净化详情页简介里的推广话术；设置里可分别关闭 |
| 信源测速 | 并发 6 路；状态（可用 / 偏慢 / 失败 / 未测）、延迟、响应条、最快与当前标签；失败给出原因 |
| 隐藏站点 | `hide:1` 默认不显示，侧栏提示「另有 N 个信源隐藏」，筛选时仍能找到 |

### 浏览 · 搜索 · 片库

| 模块 | 说明 |
| --- | --- |
| 发现页 | 继续观看（选了分类或筛选时自动收起）、分类标签 + 「全部分类 →」、条件筛选条、海报网格、骨架屏、懒加载、分页加载更多；副标题给出影片数 / 页码 / 已选分类 / 筛选摘要；空结果区分「没有符合条件的影片」并可一键清除条件 |
| 条件筛选 | 地区（大陆 / 香港 / 台湾 / 美国 / 韩国 / 日本 / 英国 / 法国 / 德国 / 泰国 / 印度）、年份（近 10 年）、排序（默认 / 最热 / 高分）；组合后以 `area/year/order/lang` 发给采集站。服务端把「筛选后结果」与「不筛选基线」做签名比对（页码 / 总页数 / 条数 / 前 8 个 vod_id）：不同 ⇒ 支持，相同 ⇒ 不支持；前端遇到不支持会清空条件、toast 说明，之后该站固定显示「这个信源不支持按条件筛选，已显示全部内容」。结果短缓存 45 秒 |
| 分类总览 | 侧栏「分类」：把信源全部分类按 电影 / 剧集 / 综艺 / 动漫 / 纪录 / 短剧 / 类型 分组，每格显示序号、分类名与箭头；点进去就是该分类的发现页。加载 / 空态 / 失败（重试、去发现页）齐备 |
| 直播 | 侧栏「直播」：左侧直播源列表，右侧分组标签 + 频道卡。支持 m3u（`group-title`、`#EXTVLCOPT`、`地址|User-Agent=..&Referer=..`）与 txt（`分组,#genre#`），GBK / GB2312 自动识别；分组超过 14 个先折叠、频道超过 240 个分批「再显示 240 个」；5 分钟缓存，可强制刷新；源里没有频道 / 地址为空 / 超时分别给出原因 |
| 跨站搜索 | 按站分组、逐站流式回填；摘要给出结果数 / 有结果站点数 / 失败数 / 用时；每组可折叠，失败站可单独重试；带搜索历史（最多 10 条） |
| 详情 | 海报与信息、净化后的简介、主按钮（播放第 1 集 / 继续播放 · 第 N 集）、从头播放、收藏、换源搜索、上次看到、线路 tabs、选集网格（超 12 集可倒序）；信源无响应时给出原因 + 「重试 / 测速找可用信源」 |
| 观看历史 | 最多 200 条，记录站点、线路、集数、进度、时长；单条删除、清空（二次确认）；一部片只保留最近一条记录 |
| 收藏 | 最多 300 条，卡片书签角标，可随时取消 |
| 继续观看 | 首页顶部轨道，显示集名与已看百分比，带进度条，可直接移除；只收真正播过的记录，按片名去重 |

### 播放器

| 模块 | 说明 |
| --- | --- |
| 播放 | hls.js + 原生 `<video>`，本地代理解决跨域 / Referer；m3u8 相对地址自动改写；多线路、选集；非直链先走 `/api/resolve` 解析 |
| 清晰度 | 多档主清单时控制条出现清晰度按钮：自动（按网速切换，可按偏好预选上限）或手动锁定某一档；单档流自动隐藏按钮并按「原画」处理 |
| 倍速 | 0.5× – 3× 共 7 档：`0.5 / 0.75 / 1 / 1.25 / 1.5 / 2 / 3`，菜单选取或 `[` `]` 逐档，跨集记忆 |
| 外挂字幕 | 本地 `.srt` / `.vtt` 文件或字幕 URL（同样走代理）；时间轴 ±0.5 秒可调、字号小三档、可关闭；样式避让底部控制条 |
| 片头片尾 | 全局默认秒数在设置里改，单剧可在「更多」里覆盖；播放到片头自动跳过并提示，片尾到点自动下一集 |
| 画面比例 | 适应窗口 / 填满窗口 / 16:9 拉伸 / 4:3 拉伸 四档，记住偏好 |
| 画中画 | 浏览器/PiP 可用时显示按钮，`P` 键或按钮切换；不可用时按钮自动隐藏 |
| 更多菜单 | 画面比例、片头片尾、复制播放直链、重新加载当前集、多音轨切换（hls.js 暴露多条音轨时） |
| 无痕播放 | 设置里开启后不写观看历史、不更新续播进度，顶栏显示「无痕」chip |
| 广告拦截 | 代理层直接拒绝广告域名请求（返回 204），m3u8 按配置 `rules` 与 `ads` 删除广告分片（保留 `#EXT-X-ENDLIST`）；起播后提示「已过滤 N 个广告片段，拦截 M 次广告请求」，并通过 `x-tvbox-ads` 响应头回报删除数量 |
| 简介净化 | 按句剔除「最新地址 / 收藏本站 / QQ 群 / 公众号 / 商务合作」等推广话术和裸 URL，剩余过短时回退原文 |
| 自动下一集 | 默认开启，播完出现卡片：下一集名 + 6 秒倒计时，可「立即播放 / 取消」；最后一集给「重播本集 / 返回详情」；设置里可关闭 |
| 预载下一集 | 时长 ≥ 45 秒且播放过 55% 后，后台解析下一集并预取首个分片的前 64KB |
| 控制条 | 进度条拖拽（含缓冲与悬停时间）、播放 / 暂停、下一集、时间、清晰度、倍速、字幕、音量、更多、片单、画中画、全屏 |
| 自动换源 | 见下文「自动换源策略」 |
| 失败处理 | 致命错误映射成中文原因（含解析接口失败原因），9 秒未起播判超时；失败卡片提供重试、换源查找、关闭 |
| 直播模式 | 直播频道复用同一个播放器：隐藏进度条 / 下一集 / 自动换源 / 片单 / 侧栏，时间显示「直播中 / LIVE」，顶栏只留「直播」标记；不写观看历史与续播、不预载、不跳片头片尾、不自动换源；流断开时给直播专用卡片（重试 / 返回直播列表） |
| 续播 | 每 5 秒、切集、关闭时记录进度；再次播放从上次位置继续；换源时带当前进度 |
| 偏好记忆 | 音量、静音、倍速、清晰度偏好、画面比例、字幕字号、片单开合存本地；播放器打开时鼠标静止 2.8 秒隐藏控件，点击视频暂停 |

**快捷键**

| 位置 | 按键 | 作用 |
| --- | --- | --- |
| 全局 | `Ctrl+K` / `Ctrl+F` | 聚焦顶栏搜索框 |
| 全局 | `Esc` | 逐层关闭：确认框 → 搜索历史 → 字幕/更多弹层 → 播放器菜单 → 配置弹窗 → 全屏 → 播放器 → 详情 |
| 全局 | `F12` / `Ctrl+R` | 开发者工具 / 刷新（Electron） |
| 播放器 | `空格` / 点击视频 | 播放 / 暂停 |
| 播放器 | `←` `→` | 后退 / 前进 10 秒 |
| 播放器 | `↑` `↓` | 音量 ±5% |
| 播放器 | `M` | 静音切换 |
| 播放器 | `N` | 下一集 |
| 播放器 | `F` | 全屏 |
| 播放器 | `C` | 清晰度菜单（单档时提示只有一档） |
| 播放器 | `[` / `]` | 减速 / 加速一档 |
| 播放器 | `S` | 外挂字幕弹层 |
| 播放器 | `P` | 画中画 |

### 桌面端

| 模块 | 说明 |
| --- | --- |
| 窗口 | 无边框自绘标题栏：最小化、最大化 / 还原、关闭；最小 1060×680，默认 1320×860 |
| 关闭行为 | 最小化到托盘（默认）/ 彻底退出 / 每次询问；隐藏前先暂停播放 |
| 托盘 | 显示主界面、退出；首次隐藏弹一次系统通知（只提示一次，可在设置里改行为） |
| 记住窗口 | 尺寸、位置、最大化；恢复前校验是否仍在某块屏幕工作区内；可关闭 |
| 单实例 | 重复启动唤起已有窗口 |
| 外观 | 夜间「深空」/ 白天「清爽」两套 B 站风格主题，标题栏、侧栏、弹窗一起换；自定义背景图（本地图片压缩后存数据目录）；标题栏有切换按钮，设置 → 外观里可切换主题、选图与清除 |
| 数据 | `~/.tvbox-desktop/state.json`（`TVBOX_DATA_DIR` 可覆盖）；设置里有「打开数据目录」 |

设置抽屉里可以改：界面主题与背景图、关闭行为、记住窗口位置、自动换源、自动下一集、测速超时、启动时自动更新订阅、广告拦截、净化简介、无痕播放、默认清晰度、跳过片头/片尾秒数、打开数据目录、查看完整快捷键、版本信息。

## 下载与安装

两种形态，按需要选一种：

| 形态 | 文件 | 怎么用 |
| --- | --- | --- |
| 安装版 | `TVBox-Desktop-Setup-0.13.0.exe` | 见下方产物表；双击进入安装向导：可改安装目录，创建桌面与开始菜单快捷方式，装完自动启动；卸载走 Windows「设置 → 应用」（显示名 `TVBox Desktop 0.13.0`） |
| 便携版 | `TVBox-Desktop-0.13.0-portable-win-x64.zip` | 见下方产物表；解压到任意目录，双击 `TVBox Desktop.exe` 即用；拷到 U 盘或换目录不用重装，删掉文件夹即卸载 |

两者都是 **Windows x64**，不需要装 Node.js；HLS / FLV 播放库与 drpy2 JS 蜘蛛引擎已内置，JS / CSP / JAR / PY 蜘蛛全部在 3 个独立工作进程中运行，慢源不会阻塞界面。若要用 `csp_*` / `.jar` 蜘蛛请本机安装 JRE 8+，要用 `.py` 蜘蛛请安装 Python 3 与 `requests`。

- **数据与程序分开**：订阅、设置、历史、收藏统一存在 `~/.tvbox-desktop/state.json`（设置里有「打开数据目录」）。安装版与便携版可以互相切换，升级版本也不会丢数据。
- **未做代码签名**：首次运行 Windows SmartScreen 可能提示「Windows 已保护你的电脑」，点「更多信息 → 仍要运行」即可；批量分发给他人时请自行用证书签名（见「打包」）。

## 快速开始

从源码运行：

```bash
# 1. 安装依赖（Electron 二进制若未自动下载：ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js）
npm install

# 2. 启动桌面端
npm start
```

只想在浏览器里看界面 / 调试：

```bash
npm run dev          # http://127.0.0.1:17890
```

### 演示（不联网、不含任何真实内容）

仓库自带一个本地演示源：虚构剧集 + ffmpeg 生成的纯色 HLS 视频，用来验证从导入到播放、换源的整条链路，也覆盖这一版新增的广告过滤、清晰度、字幕、片头片尾、解析接口。

```bash
npm run demo         # 终端 A：演示源 http://127.0.0.1:18080
npm run dev          # 终端 B：客户端
# 浏览器打开 http://127.0.0.1:17890/?demo=1
# 或在客户端里点「载入演示源」/「导入订阅」填入地址
```

演示源有 24 部虚构剧、6 个分类、每站 3 页（每页 8 条），以及 7 个特点不同的站点：

| 站点 | 类型 | 用来验证 |
| --- | --- | --- |
| 演示站 A · JSON | CMS JSON | 正常浏览、搜索、播放、条件筛选（地区 / 年份 / 排序） |
| 演示站 B · 慢速/坏线路 | JSON，延迟 320ms | 慢站不阻塞；两条线路都是 404 → 自动换源 |
| 演示站 C · XML | CMS XML | XML 列表 / 详情 / 分页 / `<dl><dd flag>` 兜底；故意忽略筛选参数 → 验证「不支持筛选」降级 |
| 演示站 D · 故障站点 | JSON，返回 500 | 测速标红、首页错误空态、搜索失败可重试 |
| 演示站 E · JAR 蜘蛛 | type 3 | 侧栏标 `CSP`，进入 JAR 运行时并提示缺少 spider.jar |
| 演示站 F · 隐藏站点 | JSON，`hide:1` | 默认不显示、筛选可见、测速表淡显 |
| 演示站 G · XML 备份 | CMS XML | 换源备选 |

演示配置还专门挂了：3 档清晰度（480P / 360P / 240P）的主清单、夹在 m3u8 里的 2 段广告分片 + 末尾 1 段广告（配 `rules` 与 `ads` 各删一部分）、《第七次日落》第 1 集需要走 `type 1` JSON 解析器、简介里带推广话术、一份 SRT 字幕。

`demo/wall.jpg` 是给「设置 → 外观 → 背景图」试用的演示壁纸（程序生成的黄昏山景，无版权问题），上传后白色玻璃会透出它。

演示配置的 `lives` 里挂了两条直播列表：`演示直播 · M3U`（`/live.m3u8`，3 个频道 2 个分组，带 `group-title`）与 `演示直播 · TXT（GBK）`（`/live.txt` 读取 `demo/live-gbk.txt`，GBK 编码，同样的 3 个频道 2 个分组）。点任一频道直接起播演示 HLS，Esc 回到直播列表。

另外特意放了三类「不好看」的数据：24 集长剧与 18 字片名（《在世界尽头与你重逢的那个夏天》）、无海报的《潮汐之下》、需要翻到第 2 / 3 页的剧。配置提供三个版本，读取结果一致：

- `http://127.0.0.1:18080/config.json`
- `http://127.0.0.1:18080/config-b64.txt`
- `http://127.0.0.1:18080/config-enc.txt`（`2423` 加密）

## 目录结构

```
electron/main.js          主进程：窗口、托盘、关闭行为、单实例、位置记忆、通知
electron/preload.js       contextBridge 暴露窗口控制（desktop.*）
server/index.js           HTTP 服务：路由、静态资源、代理（广告拦截/头注入）、解析、测速、配置管理
server/config.js          配置宽松解析 / 解密 / 归一化（sites、ads、rules、hosts、headers、parses、多仓）
server/cms.js             采集站适配（JSON / XML 解析、分类/结果缓存、筛选探测、线路分集拆分）
server/live.js            直播列表解析（m3u / txt / GBK 自动识别）与 5 分钟缓存
server/http.js            零依赖 HTTP 客户端（重定向、超时、gzip / br、hosts 映射、首部注入）
server/store.js           本地持久化（state.json：配置、设置、健康、历史、收藏）
web/index.html            页面骨架
web/styles.css            B 站风格双主题设计体系
web/app.js                渲染层逻辑（原生 JS，无框架、无构建）
web/vendor/hls.min.js     hls.js
build/                    icon.png（512，mac / linux）/ icon.ico（16–256 多尺寸，Windows）/ tray.png（32），由 make-icons.py 生成
scripts/mock-source.js    本地演示源
scripts/make-icons.py     图标生成
scripts/shoot.py          演示链路多场景截图验收（Playwright，50 张，含「无小字」断言）
scripts/e2e-electron.py   真实 Electron 壳冒烟（xvfb）
scripts/api-smoke.py      全接口冒烟（99 项，自带 mock 源，不访问外网）
scripts/ui-audit.py       UI 综合审核（双主题对比度、控件热区、弹窗键盘行为、设置分组）
scripts/source-smoke.py   真实公开源冒烟（配置 → 搜索 / 详情 / 解析 / 首片，量时长、吞吐与广告净化）
scripts/real-ui-check.py  真实源在界面层的详情/播放走查（Playwright）
docs/smoke-test.md        不同用户视角的冒烟测试记录
docs/real-source-report.md 早期真实公开源实测（v0.3 口径，保留）
docs/source-smoke-report.md 真实公开源冒烟报告（v0.6 口径，脚本生成，不含地址与域名）
docs/api-smoke.md         全接口冒烟报告（脚本生成）
docs/v0.3-verification.md v0.3.0 验证记录与数据
docs/v0.4-verification.md v0.4.0 验证记录与数据（筛选探测、直播解析、大列表分批）
docs/v0.5-verification.md v0.5.0 验证记录（两套主题令牌对照、标题栏、背景图链路、接口边界）
docs/v0.6-verification.md v0.6.0 验证记录（真实源冒烟、全接口冒烟、去小字对照、打包与产物核对）
docs/v0.6-evaluation.md   v0.6.0 多角度评测体检（用户 / 开发者 / 审美 / UI / 功能 / 结构 / 代码）
docs/v0.7-audit.md        v0.7.0 全项目综合审核（历史未完成项复盘、维度判定、修复清单与冒烟结果）
docs/v0.7-ui-audit.md     v0.7.0 UI 量化审核报告（脚本生成）
docs/wx-source-compatibility.md 公开接口清单兼容性实测与「源 / 软件」归因
docs/wx-source-smoke.md   公开接口清单三批真实链路报告（191 + 46 + 174 站，脚本生成，不含地址与域名）
docs/wx-v09-report.md     v0.9.0 公众号 79 条清单全量重测报告（正确率/速度/兼容度）
docs/v0.10-ui-audit.md    v0.10.0 B 站风格双主题 UI 审核报告
docs/v0.10-self-check.md  v0.10.0 自查自纠报告（多维度评分与缺陷修复记录）
docs/v0.11-plan.md        v0.11.0 版本计划（遗留不足分三批次收口与出口标准）
docs/v0.11-verification.md v0.11.0 全程验证记录与产物核对
docs/v0.12-log-system.md   运行日志系统与 worker 崩溃自愈说明（退出码 1 根因链、日志用法与归因指引）
docs/v0.11.1-self-check.md v0.11.1 二次体检报告（5 处修复、实测证据与 9.4/10 评分）
docs/source-diagnosis.md  订阅导入不可用的源侧/应用侧归因与自查方法
docs/user-guide.md        面向终端用户的图文使用手册（全真实截图）
docs/ci-local.md          本地门禁报告（ci-local 脚本生成）
docs/soak-report.md       内存与进程稳定性观测报告（soak-test 脚本生成）
scripts/tvbox_token.py    测试脚本读取被测实例 API token 的公共 helper
scripts/build-web.py      把 web/src 四模块装配为 web/app.js
web/src/                  前端四个源码模块（api / ui / player / shell）
eslint.config.js          ESLint flat config（vendor 与 drpy2 打包运行时已排除）
demo/hls/                 演示用 HLS 视频（3 档清晰度、含广告段）
demo/subs/                演示用 SRT 字幕
demo/live-gbk.txt         演示用 GBK 编码直播列表
demo/wall.jpg             演示用背景图（设置 → 外观 → 背景图 试用）
```

主进程启动一个只监听 `127.0.0.1` 的本地服务（随机端口），渲染层通过 HTTP API 访问它；浏览器模式与 Electron 模式共用同一套代码。本地服务只接受同源请求（校验 `Host` 与 `Origin`），代理响应不带通配 CORS 头；`/api/*` 另要求随机 token 鉴权（支持 `X-TVBox-Token` 头或 `?token=` 参数，用于 `<video>` 等无法带自定义头的场景）：token 在服务启动时生成并写入数据目录 `api-token`（0600），页面通过同源外链 `/token.js` 注入，调试脚本通过 `scripts/tvbox_token.py` 读取。

## 本地 API（供调试 / 二次开发）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/state` | 配置列表、当前订阅、设置、健康状态、片库、版本号 `version`（来自 `package.json`） |
| POST | `/api/configs` | 新增订阅（`{ url }` 或 `{ text }`） |
| POST | `/api/configs/current` | 切换当前订阅 |
| POST | `/api/configs/refresh` | 刷新远程订阅 |
| DELETE | `/api/configs/:id` | 删除订阅 |
| PUT | `/api/settings` | 修改设置（theme = night / day，background = 背景图地址或空，closeAction / autoSwitch / autoNext / healthTimeout / autoRefreshConfig / rememberWindow / adblock / cleanContent / incognito / skipIntro / skipOutro / window）；theme 与 background 只收合法值 |
| POST / GET / DELETE | `/api/background` | 自定义背景图：POST `{ data }` 为 JPEG dataURL（解出 ≤4MB），存数据目录 `background.jpg`；GET 返回图片（`no-store`）；DELETE 删除 |
| GET | `/api/library` | 历史 + 收藏 |
| POST / DELETE | `/api/library/history` | 新增一条历史 / 清空历史 |
| DELETE | `/api/library/history/:site:vodId` | 删除单条历史 |
| POST | `/api/library/favorites` | 收藏 |
| DELETE | `/api/library/favorites/:site:vodId` | 取消收藏 |
| POST | `/api/health` | 测速（可传 `{ keys }` 只测部分站点） |
| GET | `/api/site/:key/home` `/category?t=&pg=&area=&year=&order=&lang=` `/search?wd=` `/detail?id=` | 站点数据（统一模型）；带 `area/year/lang` 时响应多一个 `filter: { queried, supported }`，`supported` 为 `null` 表示只按 `order` 排序、无法用集合比对 |
| GET | `/api/live/:index` | 解析当前订阅 `lives[index]` 的直播列表 → `{ ok, name, total, groups: [{ name, channels: [{ name, url, headers }] }] }`；`?refresh=1` 跳过缓存 |
| POST | `/api/resolve` | 播放地址解析：`{ siteKey, url, flag }` → `{ ok, url, headers, parser }`；直链快路径、`playUrl` 指定解析器、按 flag 排序尝试 type 1 解析接口 |
| GET | `/api/proxy?url=&ref=&ua=&h=` | 媒体与清单代理（m3u8 重写、Range / HEAD 透传、广告域名 204、规则与广告分片删除、`h` 为 base64 的自定义头白名单）；m3u8 响应带 `x-tvbox-ads` |
| GET | `/api/adblock/stats?since=` | 广告拦截统计：`{ enabled, ads, rules, blocked, filtered, recent }`，供前端提示本次过滤数量 |

页面支持直达参数便于调试：`?demo=1`、`?view=home|live|catalog|search|detail|health|history|favorites|settings|config`，配合 `wd=`、`site=&id=`、`run=1`。

## 真实公开源兼容层

TVBox 生态里公开订阅的格式远比文档里的复杂，这一版按「能读、能连、能播」三层做了兼容：

| 配置字段 | 处理方式 |
| --- | --- |
| 注释 / 尾随逗号 / 控制字符 | 宽松清洗后再解析，最大限度接受真实订阅文本 |
| `sites[].header` / `ua` / `referer` / `timeout` | 逐站生效于首页、分类、搜索、详情与解析请求 |
| `hosts` | `原主机=目标主机` 映射，带 `*` 通配与子域匹配，仅作用于本进程发起的请求 |
| `headers` | 按域名匹配的请求头，采集与代理请求统一注入 |
| `ads` / `parseAds` | 域名与完整 URL 清单：代理命中直接 204；m3u8 里指向广告域名的分片连同 `#EXTINF` 一起删 |
| `rules[]` | `hosts` 命中当前清单地址时，用 `regex` 删除匹配的广告段（`#EXT-X-DISCONTINUED` 夹心段、单独广告片等），并保证不把清单删空 |
| `parses[]` | `type 1` 的 JSON 接口可直连；`type 0` WebView 网页解析不实现（见「兼容范围」） |
| 多仓 `urls` | 自动取第一个可用条目，界面标注明细 |
| `playUrl` / 线路 `flag` | 线路自带 `json:` 前缀时走指定解析器；`parse:名字` 按名称找；否则按 flag 与解析器名称的包含关系排序取前 4 个试 |

**广告拦截边界**：能拦的是独立请求的广告域名、m3u8 广告分片、详情页推广话术。源站把水印/广告直接压进视频画面（烧录字幕）时无法去除——这不是客户端能解决的问题。

## 自动换源策略

触发条件：hls.js 致命错误、`video` error、9 秒内没有起播。流程：

1. 当前站点加入 `tried`，本轮不再回头；
2. 候选站点按健康度排序：能用的优先，再按延迟升序；
3. 逐站按剧名搜索，取同名结果（没有同名才取第一条）并拉详情；
4. 优先匹配同名集（第 3 集换源后仍是第 3 集）；匹配不到退回集序号；
5. 带着当前播放位置继续播放，标题栏副标题与历史更新为新站点，并提示「已自动换源：站点 · 线路」；
6. 同时删掉原站点留下的那条记录（包括 0 秒的失败尝试），历史按片名合并，避免同一部剧出现两条；
7. 全部失败：显示失败卡片（重试 / 换源查找 / 关闭），不无限转圈。

可在播放器顶部 chip 或设置里随时关闭自动换源。

## 测试与验收

```bash
npm run demo                                             # 演示源
TVBOX_DATA_DIR=/tmp/tvbox-test npm run dev               # 被测实例（17890）
TVBOX_URL=http://127.0.0.1:17890 npm run shoot           # 演示链路走一遍并写 screenshots/（50 张）
python3 scripts/e2e-electron.py                          # 真实 Electron 壳（需 xvfb-run）

# 全接口冒烟（独立实例 17893，会清空该实例数据；自带 mock 源，不访问外网）
TVBOX_DATA_DIR=/tmp/tvbox-api TVBOX_PORT=17893 npm run dev
npm run test:api -- --base http://127.0.0.1:17893 --report docs/api-smoke.md

# 一键本地门禁（任何版本号变更与打包前必须全绿）：语法检查 → ESLint → 接口冒烟 → 引擎专项
npm run lint                                              # 仅 ESLint（0 error / 0 warning）
python3 scripts/ci-local.py --report docs/ci-local.md     # 全部门禁，约 6 秒

# 内存与进程稳定性长跑观测（内置 mock 源，不访问外网）
python3 scripts/soak-test.py --minutes 1440 --interval 60 --report docs/soak-report.md

# UI 综合审核（双主题对比度、控件热区、弹窗键盘行为）
python3 scripts/ui-audit.py --base http://127.0.0.1:17890 --report docs/v0.7-ui-audit.md
# 真实公开源冒烟（独立实例 17892；不下载正片，只读首片 512KB）
TVBOX_DATA_DIR=/tmp/tvbox-v7 TVBOX_PORT=17892 npm run dev
npm run test:sources -- --base http://127.0.0.1:17892 --config 订阅.txt --report docs/source-smoke-report.md
# 真实源在界面层的走查（详情 → 播放 → 清晰度菜单）
TVBOX_URL=http://127.0.0.1:17891 python3 scripts/real-ui-check.py --site <key> --id <vodId>
```

- `scripts/api-smoke.py` 带一个随机端口的 mock 源（配置 JSON / Base64 / 多仓、CMS、drpy2 JS 蜘蛛规则、JSON 解析器、含广告分片的 m3u8、直播 m3u、分片、广告域名），按 A–N 共 14 组 127 项覆盖全部 `/api/*`：状态、页面与安全（伪造 Host / 跨站 Origin 拒绝、静态缺文件 404、畸形转义 400、越界路径、严格 CSP、FLV 引擎加载）、无配置态、配置导入与切换、站点与蜘蛛运行时（`/api/runtime/status`、JS 蜘蛛首页 / 分类 / 详情 / 搜索、CSP/JAR 站进入运行时而不再 400 拦截）、单集按需解析（`/api/site/:key/play` 与 3 进程工作池）、解析（JSON / JSONP / 纯文本 / 多解析器 / 无扩展名直链探测）、代理与净化（含 FLV 流）、设置（白名单、类型收敛、数值钳制）、背景图（含 URL 带 token 直接加载与无 token 401）、历史与收藏、测速、直播、收尾复位、token 鉴权 N1–N5。结果 127/127（含 `#` 注释、顶层数组、键名补引号、图片伪装、`2423` hex 加密、宽松转义、数组裸值缺引号、`storeHouse` 多仓、逗号后注释+尾随垃圾、`;pk;` 外部密钥、嵌套多仓用例），明细见 [docs/api-smoke.md](docs/api-smoke.md)。另有 `scripts/engine-smoke.py` 引擎专项 **15/15**（进程池隔离、24 集详情秒开、缓存命中、直链优先与性能基准），明细见 [docs/engine-smoke.md](docs/engine-smoke.md)。
- `scripts/source-smoke.py` 对公开订阅逐站跑「首页 → 分类（首页空时）→ 搜索 → 详情 → 解析 → 播放列表净化 → 首片前 512KB」，分别统计成功样本的 p50 / p90 / max 与失败站等待、首片吞吐分级（≥1024 KB/s 流畅 / ≥400 可看 / 其余偏慢）、广告域名拦截与 m3u8 删除片段数、残留广告分片、疑似广告路径与简介推广；报告里 URL 与域名一律替换为 `<url>` / `<host>`。本轮 10 份配置 / 198 站，结果见 [docs/source-smoke-report.md](docs/source-smoke-report.md)。
- `scripts/shoot.py` 会先清空目标实例的数据，从引导页开始走完整链路：引导 → 发现页 → 搜索（含失败信源）→ 详情（含净化）→ 播放 → 广告过滤提示 → 清晰度菜单 → 外挂字幕 → 更多菜单 → 片头跳过 → 片单 → 下一集卡片 → 收藏与续播 → 继续观看 → 历史 → 收藏页 → 自动换源 → 长片名 → 无海报 → 测速 → 设置 → 订阅管理 → 故障信源 → 窄窗口（1060×680）→ v0.4 发现页筛选条 / 筛选菜单 / 地区筛选 / 地区+年份+排序 / 清除条件 / XML 站不支持筛选的降级 / 分类总览 / 瓦片进入分类 / 直播页 / GBK TXT 直播源 / 直播播放（不写历史）/ 直播失败卡片与返回 → 窄窗口发现页 / 分类 / 直播 → v0.5：标题栏切白天 → 白天直播 / 发现 / 设置（含外观：主题分段、背景图） / 详情 / 窄窗口 → 上传 `demo/wall.jpg` 的白天与夜间壁纸 → 清除并复位 → v0.6：设置抽屉、订阅弹窗、测速、搜索空态四个界面不得出现任何说明小字（`.hint / .set-desc / .pd-hint / .empty-text / .empty-note / .steps / .side-foot / .live-more-note` 计数必须为 0）。结束时要求控制台错误为 `none`。
- `scripts/e2e-electron.py` 在 Xvfb 下验证真实壳：空数据启动与 `desktop.info`、关闭到托盘（进程存活、提示标记落盘、尺寸保存）、彻底退出（退出码 0）、屏幕内位置精确恢复、屏幕外坐标被拉回可见区。
- 打包验证：`npm run pack:win` 后 `dist/` 里同时有 `TVBox-Desktop-Setup-0.10.0.exe`（NSIS 安装包，118,809,358 字节，sha256 `782305cea28f4be104e84c5365687ad60e45985c883cf54f9355e039f9a28a57`）与 `TVBox-Desktop-0.10.0-portable-win-x64.zip`（便携版，148,095,158 字节，sha256 `06d1c7492f2a4c63e754c2859ec38b636e28f70963ba57195bc887a07999cd2c`）；`7z l` 可核对安装包结构，`unzip -l` 可核对便携版清单；打包后的 `app.asar`（6,470,801 字节、1246 条目）配 `asarUnpack: ["server/runtime/**/*", "server/http.js", "server/cms.js"]`，`app.asar.unpacked/server/runtime` 解包 248 个运行时文件（drpy2 引擎、3 进程蜘蛛工作池、Java 桥接与 dex2jar、Android 兼容 stub、Python 桥接），用本机 Electron 跑过完整实机冒烟（`info.version == 0.10.0`）：进程池 3 worker、内置 JS 蜘蛛首页/详情/单集按需解析、真实 86 站订阅导入 `supported=86`、`csp_Bili` 首页 33 个分类，以及**打包版界面真机点击起播**（导入 → 首页卡片 → 详情 3 集 → 点击第 2 集 → 命中 `/api/proxy` 4 次、`readyState=4`、播放进度 2.3s、控制台 0 错误，截图 `screenshots/v10-asar-real-play.png`）。v0.11.0 打包产物：`TVBox-Desktop-Setup-0.11.0.exe`（118,811,082 字节，sha256 `af538908e1a902bb803d7b0d9e19f0251cfc821d5ccddc5942fa1b1246d5056f`）与 `TVBox-Desktop-0.11.0-portable-win-x64.zip`（148,141,412 字节，sha256 `591fb0fbf88507503505aca9d626f5ae962a0c1205a2ee690de289440f5f8a34`），打包版真机点击起播同样通过（导入 200、详情 3 集、MSE `blob:` 进度 2.44s、无 token 请求 401 拦截，详见 [docs/v0.11-verification.md](docs/v0.11-verification.md)）。当前 v0.11.1 体检修复版：`TVBox-Desktop-Setup-0.11.1.exe`（118,811,508 字节，sha256 `6c417ce205f81568e18047ab524d01e490e461303ddf19d2b98c422d1d3e3de4`）与 `TVBox-Desktop-0.11.1-portable-win-x64.zip`（148,141,954 字节，sha256 `c57ede3838c518cbefdc01a024dae05ad8da63216e843404c0aef908b6201c7e`），`app.asar` 6,659,352 字节；打包版真机点击起播通过（导入 200、详情 3 集、MSE `blob:` 进度 2.48s、命中 `/api/proxy` 4 次），详见 [docs/v0.11.1-self-check.md](docs/v0.11.1-self-check.md)。当前 v0.11.2 归因修复版：`TVBox-Desktop-Setup-0.11.2.exe`（118,812,111 字节，sha256 `fced5a82b2159d43c816a8dfb02cb24aaaaba854e56ef23e4bbaff531bad5a45`）与 `TVBox-Desktop-0.11.2-portable-win-x64.zip`（148,142,914 字节，sha256 `b208855ea55b7a53bf508b8adb920979bdc4bace3eec6baf1d0469274e232230`），`app.asar` 6,661,357 字节，打包版真机起播通过（MSE `blob:` 进度 2.44s），详见 [docs/source-diagnosis.md](docs/source-diagnosis.md)。当前 v0.12.0 日志与自愈版：`TVBox-Desktop-Setup-0.12.0.exe`（119,366,734 字节，sha256 `3b0652a612977ac357d6a7dba9191502decae15cd80580d2d049b4a1fba00f14`）与 `TVBox-Desktop-0.12.0-portable-win-x64.zip`（148,498,145 字节，sha256 `cbf758b001cbe4629f24b1e3d99e5f956be964742e4f8cdc961874ae545a702d`），`app.asar` 6,924,886 字节，打包版真机起播通过（MSE `blob:` 进度 2.48s、命中 `/api/proxy` 4 次），详见 [docs/v0.12-log-system.md](docs/v0.12-log-system.md)。v0.6.0 的大小与核对见 [docs/v0.6-verification.md](docs/v0.6-verification.md) 第 6 节。
- 用户视角的检查项与过程见 [docs/smoke-test.md](docs/smoke-test.md)；公开接口清单的逐条实测与归因见 [docs/wx-source-compatibility.md](docs/wx-source-compatibility.md)、[docs/wx-source-smoke.md](docs/wx-source-smoke.md)；v0.3 旧口径的真实源数据见 [docs/real-source-report.md](docs/real-source-report.md)；v0.5 主题与背景图的令牌、数据与边界见 [docs/v0.5-verification.md](docs/v0.5-verification.md)；v0.6 的全部验证记录见 [docs/v0.6-verification.md](docs/v0.6-verification.md)，多角度评测见 [docs/v0.6-evaluation.md](docs/v0.6-evaluation.md)。

**真实源实测摘要**（三份公开订阅、57 个 CMS 站点）：首页可用 29 个、详情可用 29 个、全链路可播 8 个，其中 2 个在界面里实际起播到 2516×1080。失败集中在：公开源本身停服/超时（TLS 断开、连接超时）、站点限流（403/429）、第三方解析接口挂掉（404/502）、以及个别站点分片 502。真实 CMS 多数只提供单档清晰度，清晰度菜单在单档流上按设计隐藏，多档主清单在演示源与单测中验证。

**v0.6 真实源冒烟**（10 份公开订阅、198 个站点；每站跑首页 → 搜索 → 详情 → 解析 → 净化后的播放列表 → 首片 512KB）：首页可用 90、详情可用 81、解析可用 36、全链路可播 33（17%）。成功样本的响应时长（p50 / p90 / max，毫秒）：首页 1580 / 3165 / 4266、搜索 585 / 1956 / 3375、详情 409 / 796 / 1270、解析 1 / 1 / 2、播放列表 846 / 1394 / 1701、首片请求 1685 / 2466 / 2940、全链路 7012 / 8899 / 10849；失败站平均等待 10.0 秒（中位）/ 23.9 秒（最大），已单列不混入耗时统计。首片吞吐中位 388 KB/s（p10 177 / p90 812），流畅 1 / 可看 15 / 偏慢 17，首字节中位 529 ms。广告：配置里能找到的 5 个广告域名走代理全部 204 拦截成功（`x-tvbox-adblock: 1`）；本轮真实列表没有可删片段，删除 0、残留广告分片 0、疑似广告路径 0、简介推广 0（命中路径由 `api-smoke.py` 的 mock 列表验证：rules 删 1 段 + ads 删 1 段，响应头 `x-tvbox-ads: 2`）。逐站明细与失败归类见 [docs/source-smoke-report.md](docs/source-smoke-report.md)。

**v0.4 真实源复测**：条件筛选在真实 CMS 站上呈两极——`3-非凡`（`api.ffzyapi.com`）的动漫 / 动作 / 喜剧分类 `supported:true`（动作片 233 页，按地区 / 年份筛选结果变化）；天涯、百度、红牛、闪电、光速等站直接忽略参数（返回与基线完全一致），界面按设计降级提示。直播列表实测：`有效期27年7月` 20 个频道 / 6 个分组、`自动更新` 247 个频道、`手动不知何时更新`（x.txt，UTF-8）5489 个频道 / 85 个分组（首组名为源站自身乱码）、`咪咕` 的 interface.txt 只有 `#EXTM3U` 头没有频道、`一起看` 地址为空、`音乐所` 超时——三种失败都在界面上给出原因。数据详见 [docs/v0.4-verification.md](docs/v0.4-verification.md)。

## 兼容范围（重要）

| 站点 / 能力 | 支持 | 说明 |
| --- | --- | --- |
| `type 0` XML 采集站 | ✅ | 完整支持列表 / 分类 / 搜索 / 详情 / 线路 |
| `type 1` JSON 采集站 | ✅ | 同上 |
| `type 4` 远程 JSON | ✅ | 按 JSON 采集站处理 |
| `parses` 中 `type 1` 解析接口 | ✅ | 直连 JSON 接口，按 flag 排序最多试 4 个 |
| `parses` 中 `type 0` WebView 解析 | ❌ 不实现 | 需要内嵌浏览器执行网页脚本，主要用于绕过正版平台的付费/登录限制，超出本项目边界 |
| `type 3` `.js` 蜘蛛（drpy2 / drpy） | ✅ 内置 | 内置 drpy2 引擎 + Node `vm` 沙箱，自动注入 `req / pdfh / pdfa / pd / joinUrl / local / batchFetch` |
| `type 3` `csp_*` / `.jar` / dex 蜘蛛 | ✅ Java 桥接 | 自动下载 jar、识别 Android dex 并转换为 JVM jar、反射调用 `com.github.catvod.spider.*`；需本机安装 JRE 8+ |
| `type 3` `.py` 蜘蛛 | ✅ Python 桥接 | 需本机安装 Python 3 与 `requests` |
| `lives` 直播（m3u / txt） | ✅ | 直播页 + 直播播放；m3u / txt，GBK 自动识别；不做 EPG、回看、台标 |
| `wallpaper` / `notice` / `flags` | ⏳ 已读入 | 界面未展示 |

蜘蛛站点不再被拦截：侧栏按真实类型显示 `JS / CSP / JAR / PY`，点击后走对应运行时加载首页、分类、搜索、详情与播放。订阅里相对路径的 `./lib/drpy2.min.js`、`./js/*.js`、`./json/*.json`、`./jar/*.jar`、`./spider.jar`（含伪装成 `.txt` 的 dex jar）都会基于订阅地址解析。

- **JS 蜘蛛**：内置 `server/runtime/drpy2.mjs` + `drpy-core-lite.min.mjs`，每站点独立 `vm` 上下文，宿主注入 drpy2 对接规范要求的全部全局；无需 Java / Python。
- **CSP / JAR 蜘蛛**：`csp_Xxx` 映射到 jar 内 `com.github.catvod.spider.Xxx`；`dex2jar` 转换结果按 jar 地址缓存到 `~/.tvbox-desktop/spider-cache/`；`server/runtime/java/` 提供 Android Context / SharedPreferences / Uri / WebView 等兼容 stub。未安装 Java 时会明确提示安装 JRE 8+，而不是笼统报「不支持」。
- **PY 蜘蛛**：子进程调用 `server/runtime/py-bridge.py`，兼容 `init / home / category / search / detail / play` 约定。

具体站点能否播仍取决于源站是否存活、是否需要登录 Cookie 或风控签名——软件负责把运行时和调用链路打通，不再把「能力边界」当成挡箭牌。

## 打包

打包工具在 `devDependencies` 里（`npm install` 会一并装好）：

```bash
npm run pack:win     # 一次产出安装版 + 便携版
npm run pack:mac     # 需在 macOS 上执行
npm run pack:linux
```

`npm run pack:win` 的产物都在 `dist/`：

| 文件 | 说明 |
| --- | --- |
| `TVBox-Desktop-Setup-0.13.0.exe` | NSIS 安装向导（非一键）：可选安装目录、创建桌面与开始菜单快捷方式、写卸载项 |
| `TVBox-Desktop-0.13.0-portable-win-x64.zip` | 便携版，解压即用 |
| `win-unpacked/` | 两个包共同的未压缩目录（调试用）：`TVBox Desktop.exe` + `resources/app.asar` + `resources/app.asar.unpacked` |

- 打包范围：`electron/`、`server/`、`web/`、`package.json` 与 `build/icon.png`、`build/tray.png`；`server/runtime/**/*`、`server/http.js`、`server/cms.js` 按 `asarUnpack` 解包到 `app.asar.unpacked`，供独立 Node / Java / Python 蜘蛛工作进程读取；Electron 主进程 fork 工作进程时清空 `execArgv` 并设置 `ELECTRON_RUN_AS_NODE=1`；`electronLanguages` 只保留 `zh-CN` / `en-US` 两个语言包；压缩级别 `maximum`。
- 图标：`npm run icons` 重新生成 `build/icon.png`（512，mac / linux）、`build/icon.ico`（16 / 24 / 32 / 48 / 64 / 128 / 256 七档，Windows 安装包与 exe 资源）、`build/tray.png`（32，托盘）。
- exe 的版本资源（产品名、文件版本、版权）来自 `package.json` 的 `version` / `productName` / `copyright`，发版改版本号即可。
- 在 Linux 上交叉构建 Windows 包需要 `wine`（改写 exe 资源、生成卸载器）与 `xvfb-run`（wine 需要显示）：`xvfb-run -a npm run pack:win`；macOS 包只能在 macOS 上构建。
- 产物未签名。需要签名时自备证书并设置 `CSC_LINK` / `CSC_KEY_PASSWORD` 后重新打包。

## 说明与边界

- 本项目只提供客户端能力，**不附带、不推荐任何影视源**；导入什么订阅、看什么内容由使用者自行负责，请确保来源合法。测试中用过公开订阅只用于验证协议兼容性，订阅地址、播放地址与内容都不会写进仓库。
- 对来源不明的配置保持警惕：`.jar` 与远程 `.js` 本质是可执行代码，v0.8.0 起会在本机执行它们（JS 在独立 `vm` 沙箱，JAR 由独立 Java 子进程加载；v0.9.0 起全部蜘蛛在 3 个独立工作进程中执行）。请只导入可信来源，不要在存放敏感资料的机器上运行来路不明的订阅；JAR 蜘蛛还需本机自行安装 JRE 8+。
- 所有数据（订阅地址、历史、收藏、设置）只存在本机数据目录，不上传任何地方；代理只处理本机请求，`h` 参数只接受 UA / Referer / Origin / Cookie / Accept / Accept-Language 白名单头。
- 广告拦截依赖配置里的 `ads` 与 `rules`，以及源站把广告做成独立请求或独立分片；硬编码水印、画面内广告无法处理。
- 条件筛选只能在**源站自己支持**的前提下工作：很多公开 CMS 站会直接忽略 `area/year/order/lang`，此时界面会清空条件并明确提示「这个信源不支持按条件筛选」，不会假装筛过；仅排序（`order`）无法用结果集合判断是否生效，按源站响应返回。
- 直播只做列表解析与播放：不做 EPG 节目单、回看、台标；源站列表里没有频道、地址为空或超时会分别给出原因。
- **界面不写说明小字**：从 v0.6.0 起，开关下面的解释、空状态下的说明段、面板里的辅助提示全部删除——功能含义由标签、占位符与按钮文字本身承担。订阅导入支持明文 JSON、Base64、2423 与多仓，界面上不再写这行字，粘贴即可；解析失败会直接显示错误原文。
- **外观**：白天「清透」的柔光是 CSS 动画，`prefers-reduced-motion: reduce` 时静止；背景图只收 JPEG（前端统一压缩转换，PNG 透明会被压成底色），不支持 GIF / SVG / 动图；夜间主题贴了壁纸时只有主区透出，侧栏与标题栏保持实底深色；播放器画面区不换主题。字体依赖系统（Noto Serif / 宋体 / 无衬线），不打包字体文件。
- **安装包与便携版是在 Linux 上交叉构建的**：两个产物的文件结构、内嵌负载（`app-64.7z`）、卸载器已核对；安装向导本身没有在 Windows 实机上点过（wine 下静默安装未走通，判为环境限制）。两个产物都未签名，首次运行可能弹 SmartScreen；macOS / Linux 包未构建。
- 已知未覆盖：托盘点击与通知点击未在无桌面环境的自动化里验证；Windows / macOS 实机未验证；WebView 解析不做；多仓不能手动换条目；部分蜘蛛站需要登录 Cookie / 风控签名或源站已失效，仍取决于源站本身。完整清单见 [docs/smoke-test.md](docs/smoke-test.md) 末尾。
