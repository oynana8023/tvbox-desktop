# TVBox Desktop v0.14.0

**兼容性审计版** —— 对照社区（GitHub / Gitee / 社区文档）高频兼容问题逐项核查，修复 6 处缺口，并把「打包产物」纳入自动验收。

## 修复与新增

- **Native 直播格式**：`lives` 同时兼容 FongMi 新格式与 Native 老格式（`group / channels / urls`，`$源名` 分离）；`/api/live/<n>` 对内联频道直接返回。此前 Native 格式直播源整体丢失，直播页为空。
- **内联 / 本地 m3u**：合并为一个含全部频道的直播源，不再生成上千条单频道直播源。
- **JSON 误判 M3U 加固**：含 `#EXTINF` 去广告正则的 JSON 订阅不再被误判为直播列表。
- **多仓 TXT**：每行一个配置地址的文本正确识别为多仓线路（此前被误判为直播列表并解析失败）。
- **jar 校验声明**：`;md5;` / `;sha256;` 统一解析与校验，不符时明确报错并清理坏缓存；jar 更新后旧转换缓存自动作废。
- **本地订阅文件**：支持 `file://`、`clan://localhost/…`、本机与主目录相对路径。
- **防回归**：新增 `scripts/pack-smoke.js` 打包态冒烟；`ci-local` 新增「打包配置防回退」静态断言。

## 为什么此前没发现 worker 崩溃

验收矩阵缺少「在打包产物上运行蜘蛛链路」一格：开发模式 `node_modules` 就在源码旁，纯 Node 模式的 worker 能正常加载；打包后依赖只在 `app.asar` 内，纯 Node 读不了 asar，才会启动即退出码 1。本次已把该维度固化为 `pack-smoke` 脚本 + 门禁静态断言，详见 [docs/compat-audit.md](./docs/compat-audit.md)。

## 验收

| 项目 | 结果 |
| --- | --- |
| 单元自检 | 52 / 52 |
| 接口冒烟 | 151 / 151 |
| 引擎专项 | 15 / 15 |
| 打包配置防回退 | PASS |
| 打包态冒烟（linux-unpacked，复刻真实 fork 路径） | PASS：worker ready，java / python / dex2jar 全 true |
| 打包 asar 业务源码一致性 | 7 / 7 一致（`package.json` 由 electron-builder 重写属正常） |

## 下载

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.14.0.exe`（安装版） | 119,975,646 | `f621dae8287e5de4fbda2d6385274f4b887fb976b6eb057ebc8f5e750f361162` |
| `TVBox-Desktop-0.14.0-portable-win-x64.zip`（便携版） | 148,948,838 | `dab1e6f2dbe143666e95271b330a12d208db3ffa9a303dfd183aab7fea2a899f` |

> 仅 Windows x64；未做代码签名，SmartScreen 提示时点「更多信息 → 仍要运行」。
> 本项目不内置任何影视内容，也不对第三方订阅源负责，请仅导入你有权使用的合法配置。

完整变更见 [CHANGELOG.md](./CHANGELOG.md)，兼容性核查与已知边界见 [docs/compat-audit.md](./docs/compat-audit.md)。
