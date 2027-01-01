# TVBox Desktop v0.13.0

**全量逐行审计修复版 + 复检加固** —— 对 `server/` 15 个文件、`web/src` 四模块、`electron/main.js` 与全部测试脚本逐行自查，修复 30 处问题（高危 4 处），复检再加固 4 处暗伤。

## 主要修复

- **curl -i 响应解析重写**：正文含空行即被截断的高危 bug，改为状态机 `splitCurlResponses`，支持 `-L` 多段响应与 1xx。
- **搜索有结果但详情失败**：修复 18~19 位雪花 ID 经 `JSON.parse` 精度丢失；搜索归因区分「不支持搜索 / 假搜索 / 403 风控 / 超时」并限流 6 路。
- **直播与订阅导入**：支持独立 `.m3u` 订阅、内联 m3u/txt 粘贴、域名停放页明确提示；修复 `tvg-name` 含逗号、`#EXTGRP`、单引号 `group-title`、`#EXTVLCOPT`。
- **安全加固**：`/token.js` 补 `Sec-Fetch-Site` 校验、静态路径拒 `\0`、非法 JSON 请求统一 400、日志等级白名单。
- **蜘蛛池与稳定性**：clear 广播不再误减 busy、状态查询时序修复、`shutdown()` 结算在途 RPC、畸形 `Location` 不再挂起、`store` 损坏自动备份。
- **播放器与 UI**：直链探测格式接线到 `format`、同片判定改「同站 + vod_id」、外挂字幕 GBK 回退与无小时 VTT 时间码、封面代理 5 秒短超时。
- **Electron**：首帧主题色对齐、加载失败自动重试、退出回收 worker、主进程异常写入应用内日志。

## 门禁与验收

| 项目 | 结果 |
| --- | --- |
| 单元自检 | 47 / 47 |
| 接口冒烟 | 145 / 145 |
| 引擎专项 | 15 / 15 |
| UI 审核 | 13 / 13 |
| Electron 实机 / 打包版真机 | 通过 |
| 复评 | 9.8 / 10 |

## 下载与校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.13.0.exe` | 119,373,898 | `fdc1d1bd215a0ce69626eebd89ec23f5320352a25b8c8c8c284bea0462053f40` |
| `TVBox-Desktop-0.13.0-portable-win-x64.zip` | 148,507,460 | `7937e650886c2d498b915ddd580d71f4414274dcc925ae9233b7aaed52004bba` |

> 仅 Windows x64；未做代码签名，SmartScreen 提示时点「更多信息 → 仍要运行」。
> 本项目不内置任何影视内容，也不对第三方订阅源负责，请仅导入你有权使用的合法配置。

完整变更见 [CHANGELOG.md](CHANGELOG.md)，技术细节见 [docs/v0.13-self-check.md](docs/v0.13-self-check.md) 与 [docs/v0.13-recheck.md](docs/v0.13-recheck.md)。
