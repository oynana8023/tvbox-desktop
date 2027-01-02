# TVBox Desktop v0.13.1

**修复打包版蜘蛛工作进程启动即崩溃** —— v0.13.0 真机日志暴露的「蜘蛛引擎异常退出（退出码 1）」风暴、测速 0/29、所有蜘蛛类站点不可用，本版彻底修复。

## 问题现象

打包版导入蜘蛛类配置（csp / JS / PY 站点）后：

- 每秒出现数条「蜘蛛引擎工作进程异常退出 code=1」
- 测速完成 0/29，首页/搜索/详情全部失败「蜘蛛引擎异常退出，请重试」
- 开发模式一切正常，仅安装版出现

## 根因

蜘蛛 worker 以 `ELECTRON_RUN_AS_NODE=1` 纯 Node 模式运行，**纯 Node 无法读取 `app.asar` 归档**。`host.js` 依赖的 npm 包 `cheerio` 被打包在 asar 内，worker 从 `app.asar.unpacked` 目录解析不到 → `MODULE_NOT_FOUND` → 启动即退出码 1，进程池每秒重建形成崩溃风暴。开发模式 `node_modules` 就在源码旁，所以此前测试全绿、打包版才暴露。

## 修复内容

- `asarUnpack` 增加 `node_modules/**`（生产依赖仅 cheerio 一棵树，体积增量约 1 MB），worker 依赖链完整
- `spider-worker.js` 核心模块加载移到异常处理器注册之后并兜底：未来任何模块断链都会把真实错误原因写进应用内运行日志，不再只显示「退出码 1」

## 验收

| 项目 | 结果 |
| --- | --- |
| 单元自检 | 47 / 47 |
| 接口冒烟 | 145 / 145 |
| 引擎专项 | 15 / 15 |
| UI 审计 | 13 / 13 |
| 打包版 worker 冒烟（复刻真实 fork 路径） | ready + status RPC：java / python / dex2jar / bridge 全 true |
| 打包 asar 业务源码一致性 | 11 / 11 |

## 下载

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.13.1.exe`（安装版） | 119,973,216 | `5c68dd202884c5fe7b51d7bc715ea87e39a1915a0ec83b48dfe124690b3c622f` |
| `TVBox-Desktop-0.13.1-portable-win-x64.zip`（便携版） | 148,945,971 | `fe60fc82f998d909ca993e049f900c8b487ebf24d10eed5287a22cea6736cdab` |

> 仅 Windows x64；未做代码签名，SmartScreen 提示时点「更多信息 → 仍要运行」。
> 本项目不内置任何影视内容，也不对第三方订阅源负责，请仅导入你有权使用的合法配置。

完整变更见 [CHANGELOG.md](CHANGELOG.md)，技术细节见 [docs/v0.13-self-check.md](docs/v0.13-self-check.md) 与 [docs/v0.13-recheck.md](docs/v0.13-recheck.md)。
