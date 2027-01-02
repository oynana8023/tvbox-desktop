# TVBox Desktop 0.16.0 — 兼容性遗留项清零与完整度 / 纯洁度盘点

把 v0.15.0 登记的 6 项兼容性遗留边界全部落实，并完成项目完整度、纯洁度、代码质量的量化盘点（**综合评分 9.15 / 10**）。完整记录见 [docs/v0.16-audit.md](https://github.com/oynana8023/tvbox-desktop/blob/main/docs/v0.16-audit.md) 与 [docs/compat-audit.md](https://github.com/oynana8023/tvbox-desktop/blob/main/docs/compat-audit.md)。

## 本轮落实

- **type 4（FongMi SiteApi）完整契约**：首页 `filter=true`、分类 `ac=detail` + `ext` 标准 / URL-safe Base64 双编码重试、按分类 ID 分组的 `filters`、不透明集 id 回传站点 `play` 接口、长 `extend` 表单 POST。
- **`getFixUrl` 与 `ext` 筛选器**：`ext` 为网址时先取回内容（10 分钟缓存）并附带 `extend`，支持 `ext` 内的筛选器声明。
- **直播 EPG（XMLTV / `.xml.gz`）**：`tvg-id` / 频道名匹配当前与下一档节目，`/api/live/:idx/epg` 接口，直播卡片显示「正在播」。
- **`proxy://do=live` 直播源**：还原 Base64 或相对路径 `ext`，导入阶段自动展开 redirect 包装并拉取真实频道列表。
- **加固 / native `.so` jar 识别**：转换前识别加固壳并给出可读原因，不再抛出难懂的反射错误。
- **重定向语义**：301/302/303 POST→GET 并丢弃请求体，307/308 保留原方法与请求体。

## 工程卫生与验证

- 清理 11 处未使用模块导出；未使用函数、TODO/FIXME、动态执行、敏感令牌残留均为 0；README 42 个相对链接 0 缺失。
- 门禁全绿：**单元 72/72 · 接口 156/156 · 引擎 15/15 · UI 13/13**；Electron 实机与打包态 worker 冒烟通过，ESLint 0 error / 0 warning。

## 安装包校验

| 文件 | 大小（字节） | SHA-256 |
| --- | ---: | --- |
| `TVBox-Desktop-Setup-0.16.0.exe` | 119,985,823 | `ff108a856399efaa6c7a571e9cdac24538a0bc011612c48cbbdba02c9855ba1b` |
| `TVBox-Desktop-0.16.0-portable-win-x64.zip` | 148,961,708 | `ff38495b19355449fe9ac7fd78b4436d922bf8f3687dfa14cff40220cb0fe706` |

已知边界：加固 jar 的实际执行（需 Android 原生模拟）、非 txt 的 `proxy://` 代理、EPG `{channel}` 动态模板、个别非标准加密 type 4 站点。
