<div align="center">

<img src="docs/screenshots/logo.png" alt="TVBox Desktop Logo" width="168" />

# TVBox Desktop

**一个好看、好用、够稳的 TVBox / CatVod 桌面客户端**

[![Version](https://img.shields.io/badge/version-0.16.0-fb7299?style=for-the-badge)](https://github.com/oynana8023/tvbox-desktop/releases)
[![Electron](https://img.shields.io/badge/Electron-45-00aeec?style=for-the-badge)](https://www.electronjs.org/)
[![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-8b949e?style=for-the-badge)](./package.json)
[![License](https://img.shields.io/badge/license-MIT-3fb950?style=for-the-badge)](./LICENSE)
[![Tests](https://img.shields.io/badge/ci-72%20unit%20%2B%20156%20api%20%2B%2015%20engine-2da44e?style=for-the-badge)](./docs/ci-local.md)

> 和 TVBox 一样，它只是一个**播放器外壳**：负责读懂配置、适配采集接口、测速换源、拦截广告、流畅播放。
> **不内置任何影视内容，也不捆绑任何订阅源**——只导入你自己信任的合法配置。

</div>

---

## ✨ 为什么选择它

| 亮点 | 说明 |
| --- | --- |
| 🧩 **宽松解析，不挑配置** | 明文 JSON、Base64、`2423` AES 加密、多仓 `urls`、注释 / 尾随逗号 / 字符串裸换行都能解析；连 `http://域名/tv` 返回停放页、`.m3u` 直播订阅也能给出明确归因 |
| 🛡️ **蜘蛛隔离，慢源不卡界面** | 3 个 fork 子进程 + IPC RPC + 45s 超时强杀 + 崩溃自愈 + 退出回收，JS / JAR / CSP / PY 运行时互不拖累 |
| 🔍 **真搜索，会归因** | 跨站流式搜索并限流 6 路；区分「源站不支持搜索」「假搜索」「403 风控」「超时」，失败站可单独重试，不再把失败笼统报成异常 |
| ▶️ **搜索出来就能看** | 修复 18~19 位雪花 ID 经 `JSON.parse` 精度丢失导致的「详情为空」；直链首包探测自动识别 `hls / flv / mp4 / ts` 并接线到播放器 |
| 📺 **点播 + 直播双模** | 支持 CMS 采集点播与 m3u / txt / GBK 直播列表；直播态隐藏进度条、换源、续播，专注看频道 |
| 🧹 **广告拦截与简介净化** | 代理层按 `ads` 拒绝广告域名、按 `rules` 剔除 m3u8 广告分片，并过滤简介里的推广话术 |
| 🔐 **本地安全** | 主进程 HTTP 仅监听 `127.0.0.1`，随机 token 鉴权 + `Sec-Fetch-Site` 校验，网页无法跨源偷取 token |
| 🎨 **双主题 · B 站风格** | 夜间「深空」/ 白天「清爽」，统一设计令牌；自绘无边框窗口、托盘、自定义背景图、明暗切换 |
| 🧪 **工程化质量护栏** | ESLint + 一键门禁（单元 / 接口 / 引擎 / UI / Electron 实机）、应用内运行日志一键复制、内存长跑观测 |

---

## 🖼️ 界面预览

| 发现页（夜间） | 跨站搜索 |
| :---: | :---: |
| ![发现页](docs/screenshots/home.png) | ![跨站搜索](docs/screenshots/search.png) |

| 详情与选集 | 播放器 |
| :---: | :---: |
| ![详情页](docs/screenshots/detail.png) | ![播放器](docs/screenshots/player.png) |

| 直播列表 | 白天主题 |
| :---: | :---: |
| ![直播](docs/screenshots/live.png) | ![白天主题](docs/screenshots/day-theme.png) |

| 配置导入 | 设置抽屉 |
| :---: | :---: |
| ![配置导入](docs/screenshots/config.png) | ![设置抽屉](docs/screenshots/settings.png) |

完整图文手册见 [docs/user-guide.md](docs/user-guide.md)。

---

## 🚀 快速开始

### 1. 获取程序

从 [Releases](https://github.com/oynana8023/tvbox-desktop/releases) 下载 `v0.16.0` 安装包：

| 文件 | 说明 |
| --- | --- |
| `TVBox-Desktop-Setup-0.16.0.exe` | Windows x64 安装版，可自定义安装目录、创建桌面与开始菜单快捷方式 |
| `TVBox-Desktop-0.16.0-portable-win-x64.zip` | Windows x64 便携版，解压即用，删目录即卸载 |

> 无需安装 Node.js。HLS / FLV 播放库与 drpy2 JS 引擎已内置；使用 `csp_*` / `.jar` 蜘蛛需要本机 JRE 8+，使用 `.py` 蜘蛛需要 Python 3 + `requests`。
> 程序未做代码签名，Windows SmartScreen 提示时点「更多信息 → 仍要运行」。

数据统一保存在 `~/.tvbox-desktop/state.json`（可用 `TVBOX_DATA_DIR` 覆盖），安装版与便携版可互换、升级不丢数据。

### 2. 导入影视源

打开程序 → 点击右上角「导入订阅」→ 粘贴**订阅地址**或**配置 JSON 文本** → 确定。
界面会显示「信源数 / 直连数 / 蜘蛛数 / 广告域名 / 规则 / 解析器」，并自动测速排序。

也可以直接粘贴下面这份**实测全通（搜索 + 详情 + 播放）**的入门配置：

```json
{
  "name": "实测全通直连源（搜索+详情+播放）",
  "sites": [
    { "key": "s01", "name": "🕹️淘片·采集", "type": 1, "api": "https://taopianapi.com/cjapi/mc/vod/json.html" },
    { "key": "s02", "name": "🐯虎牙采集", "type": 1, "api": "https://www.huyaapi.com/api.php/provide/vod/from/hym3u8" },
    { "key": "s03", "name": "40-橘猫采集", "type": 1, "api": "http://www.zitv.cc/api.php/provide/vod/" },
    { "key": "s04", "name": "🅱️非凡影集", "type": 1, "api": "https://api.ffzyapi.com/api.php/provide/vod/from/ffm3u8/" }
  ]
}
```

同一份配置也保存在 [verified-sources.json](verified-sources.json)。另有 [verified-browse-extra.json](verified-browse-extra.json) 收录 20 个**仅浏览、不支持搜索**的补充站，适合扩充发现页。

> ⚠️ 以上均为**第三方公开采集接口**，可用性、速度与内容由源站决定，可能随时失效或变更；本项目不对源站做任何背书，也不提供内容。请仅导入你有权使用的合法源，并遵守所在地区的法律法规。

### 3. 从源码运行 / 离线演示

```bash
npm install
npm start              # 启动桌面端
npm run dev            # 仅浏览器调试：http://127.0.0.1:17890

# 不联网的本地演示源（虚构剧集 + 纯色 HLS，覆盖导入→浏览→搜索→播放→换源全链路）
npm run demo           # 终端 A：http://127.0.0.1:18080
npm run dev            # 终端 B
# 打开 http://127.0.0.1:17890/?demo=1
```

---

## 🔌 兼容的接口与配置格式

| 类别 | 支持情况 |
| --- | --- |
| **TVBox / CatVod 配置** | `sites` / `lives` / `parses` / `ads` / `parseAds` / `rules` / `hosts` / `headers` / `hide` 等字段；明文 JSON、Base64、`2423` 前缀 AES（ECB/CBC）、注释与尾随逗号容错 |
| **多仓订阅** | 顶层 `urls` 识别为多仓，按顺序尝试前 6 个条目取第一个可用项；单个远程 `.m3u` 订阅自动保留为直播源 |
| **采集站 `type`** | `0` XML（含 `<dl><dd flag>` 兜底）、`1` JSON、`4` 远程 JSON；`ac=list` 单独取分类并缓存；站点 `header`、UA / Referer 逐站生效 |
| **蜘蛛运行时** | `drpy2` JS（`vm` 沙箱 + 宿主能力注入）、`csp_*` / `.jar`（Java 桥接）、`.py`（Python 桥接），由 3 进程 worker 池隔离执行 |
| **解析接口 `parses`** | `type 1` JSON 解析接口（`GET endpoint + url`）本地直连调用；按 `site.playUrl`（`json:` / `parse:名字`）或线路 `flag` 匹配最多试 4 个；`type 0` WebView 解析不实现 |
| **直播列表** | `lives` 中的 m3u / m3u8 / txt：`#EXTM3U`、`#EXTINF`、`#EXTGRP`、`#EXTVLCOPT`、`group-title`、`地址\|User-Agent=..&Referer=..`、GBK / GB2312、Base64 包裹、内联粘贴 |
| **视频格式** | HLS（`.m3u8`，含多档清晰度 / 多音轨）、FLV、MP4、TS；无扩展名直链先做首包探测；m3u8 相对地址自动经本地代理改写 |
| **字段精度** | 18~19 位雪花 ID 以精确字符串保留，避免 `JSON.parse` 精度丢失导致详情失败 |
| **播放器能力** | hls.js + 原生 `<video>`、倍速 0.5×–3×、外挂 `.srt` / `.vtt`（GBK 回退）、片头跳过 / 片尾下一集、画面比例、画中画、无痕播放、续播、自动换源 |

兼容性实测记录见 [docs/wx-source-compatibility.md](docs/wx-source-compatibility.md) 与 [docs/source-search-diagnosis.md](docs/source-search-diagnosis.md)。

---

## 🧭 功能一览

- **发现页**：继续观看、分类标签、分类总览、**采集站原生筛选器**（自动读取站点声明的 `class / genre / area / year / order` 并支持叠加）+ 固定筛选兜底（自动探测源站是否真的支持筛选）、海报网格、骨架屏、懒加载、分页。
- **跨站搜索**：按站分组流式回填，结果数 / 成功站 / 失败站 / 用时汇总，失败站单独重试，搜索历史最多 10 条。
- **详情页**：净化简介、继续播放、收藏、换源搜索、线路 tabs、选集网格（超 12 集可倒序）、信源无响应归因与测速引导。
- **播放页**：进度条与缓冲、清晰度、倍速、外挂字幕、片头片尾、画面比例、画中画、音量滚轮、多音轨、自动下一集与预载、失败卡片与自动换源。
- **直播页**：分组标签、频道卡、大列表分批显示、5 分钟缓存与强制刷新、直播专用失败卡片。
- **桌面体验**：无边框自绘标题栏、托盘最小化、关闭行为可选、记住窗口位置、单实例锁、双主题 + 自定义背景图、应用内运行日志（一键复制 / 清除）。

快捷键速查：`Ctrl+K` 搜索 · `Esc` 逐层关闭 · `空格` 播放/暂停 · `← →` 快退/快进 · `↑ ↓` 音量 · `M` 静音 · `N` 下一集 · `F` 全屏 · `C` 清晰度 · `[ ]` 倍速 · `S` 字幕 · `P` 画中画。

---

## 🏗️ 项目结构

```text
electron/                 主进程：窗口、托盘、单实例、位置记忆、通知
  main.js / preload.js
server/
  index.js                HTTP 服务、路由、媒体代理、解析、测速、配置管理
  config.js               配置宽松解析 / 解密 / 归一化 / 直播订阅识别
  cms.js                  采集站适配、缓存、原生筛选器、雪花 ID 精度保护
  live.js                 直播列表解析（m3u / txt / GBK）
  http.js / logger.js / store.js / spider.js
  runtime/                drpy2 沙箱、worker、Java / Python 桥接、host.js
web/
  index.html / styles.css / app.js（由 src/ 四模块装配）
  src/                    api.js / ui.js / player.js / shell.js
  vendor/hls.min.js
scripts/                  演示源、门禁、单元/接口/引擎/UI/实机测试、截图脚本
docs/                     用户手册、自查复检报告、源站诊断与测试记录
build/                    应用图标与托盘图标
verified-sources.json     实测全通直连源
verified-browse-extra.json 实测浏览补充源
```

主进程启动一个只监听 `127.0.0.1` 的本地服务（随机端口），渲染层通过 HTTP API 访问它；浏览器模式与 Electron 模式共用同一套代码。本地服务只接受同源请求（校验 `Host` 与 `Origin`），`/api/*` 另要求随机 token 鉴权（支持 `X-TVBox-Token` 头或 `?token=` 参数，用于 `<video>` 等无法带自定义头的场景）；token 在服务启动时生成并写入数据目录 `api-token`（0600），页面通过同源外链 `/token.js` 注入，测试脚本通过 `scripts/tvbox_token.py` 读取。

---

## 🧪 开发与门禁

```bash
npm install
npm run lint                  # ESLint
npm run build:web             # 由 web/src 四模块装配 web/app.js
python3 scripts/ci-local.py   # 一键门禁：语法 / ESLint / 装配 / 单元 / 接口 / 引擎
python3 scripts/ui-audit.py   # UI 量化审核（双主题对比度、热区、键盘行为）
python3 scripts/e2e-electron.py   # Electron 实机冒烟（xvfb）
python3 scripts/soak-test.py      # 内存与进程长跑观测
npm run pack:win              # 打包 Windows x64（NSIS + zip）
```

当前门禁：**单元 72/72 · 接口 156/156 · 引擎 15/15 · UI 13/13**，Electron 实机与打包版验证通过，详见 [docs/ci-local.md](docs/ci-local.md)、[docs/v0.13-self-check.md](docs/v0.13-self-check.md) 与 [docs/v0.13-recheck.md](docs/v0.13-recheck.md)。

---

## 📦 发行版 v0.16.0

| 产物 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.16.0.exe` | 119,985,823 | `ff108a856399efaa6c7a571e9cdac24538a0bc011612c48cbbdba02c9855ba1b` |
| `TVBox-Desktop-0.16.0-portable-win-x64.zip` | 148,961,708 | `ff38495b19355449fe9ac7fd78b4436d922bf8f3687dfa14cff40220cb0fe706` |

v0.16.0 落实全部兼容性遗留边界（type 4 契约 / EPG / proxy 直播 / 加固 jar 识别 / 重定向语义）并完成完整度与纯洁度盘点，完整变更见 [CHANGELOG.md](CHANGELOG.md)、[docs/v0.16-audit.md](docs/v0.16-audit.md) 与 [docs/compat-audit.md](docs/compat-audit.md)。

---

## 📚 文档导航

| 文档 | 内容 |
| --- | --- |
| [docs/user-guide.md](docs/user-guide.md) | 终端用户图文使用手册 |
| [docs/sources.md](docs/sources.md) | 影视源选择、导入格式与接口兼容速查 |
| [docs/playback-and-import-fix.md](docs/playback-and-import-fix.md) | 搜索有结果无法播放、m3u 导入与停放页归因修复 |
| [docs/source-search-diagnosis.md](docs/source-search-diagnosis.md) | 搜索失败 / 超时 / 非法 JSON 归因实测 |
| [docs/v0.16-audit.md](docs/v0.16-audit.md) | v0.16.0 完整度、纯洁度、代码质量盘点与评分 |
| [docs/v0.15-audit.md](docs/v0.15-audit.md) | v0.15.0 全维度盘点、评分与打磨记录 |
| [docs/compat-audit.md](docs/compat-audit.md) | 兼容性审计、打包态盲区复盘与已实现/未实现边界 |
| [docs/v0.13-self-check.md](docs/v0.13-self-check.md) | v0.13.0 逐行审计 30 处修复与评分 |
| [docs/v0.13-recheck.md](docs/v0.13-recheck.md) | 修复后复检与暗伤加固 |
| [docs/README-legacy.md](docs/README-legacy.md) | 历史版本详细变更记录归档 |

---

## 🤝 贡献与许可

欢迎提交 Issue（[Bug 反馈模板](.github/ISSUE_TEMPLATE/bug_report.yml)）与 Pull Request，请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

本项目基于 [MIT License](LICENSE) 开源。

> **免责声明**：本项目仅为技术演示与本地播放工具，不提供、不存储、不分发任何影视内容，也不对第三方订阅源的合法性、可用性或内容负责。使用者应确保所用资源已获合法授权，并自行承担相应责任。
