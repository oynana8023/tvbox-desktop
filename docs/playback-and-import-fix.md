# 详情失败与订阅格式导入修复（2027-01-01）

## 一、搜索有结果却无法观看：大整数 ID 精度丢失

**现象**：日志反复出现 `detail 失败 [巨量] (cms-json): 站点未返回详情`，ID 为 `644325035619648000`、`629824109001310200` 等 18~19 位数字。

**实测根因**（`https://api.juliang.live/api/provide/vod/`）：

| 环节 | 原始值 / 结果 |
| --- | --- |
| 搜索接口 JSON 原文 | `"vod_id":644325035619647976` |
| `JSON.parse` 后 | `644325035619648000`（超出 IEEE754 安全整数 2^53，末位被舍入） |
| `ac=videolist&ids=644325035619648000` | `total:0, list:[]` → 报「站点未返回详情」 |
| `ac=videolist&ids=644325035619647976` | `total:1`，返回 2 条线路、40 集直链 m3u8 |

**修复**（`server/cms.js` `parseJsonDocument`）：在 `JSON.parse` 前把 `"vod_id"` / `"id"` 后 ≥16 位数字加引号，保留精确数字字符串；短 ID 行为不变。修复后实测：搜索得到 `644325035619647976`（string）→ 详情返回 2 源 40 集，首集 `https://jimaoys94.com/public/playback/.../smart.m3u8`。

## 二、m3u / txt 直播订阅无法导入

**现象**：`https://cdn.jsdelivr.net/gh/zhaozhaozha/iptv-sources@main/vbsky-huya.m3u` 报「既不是明文 JSON，也不是可识别的 Base64 / AES 加密格式」。

**实测**：该地址返回 115 KB 标准 `#EXTM3U` 直播列表（12 个分组、723 个频道）。原配置解析器只支持 JSON / Base64 / AES / 图片伪装 / 十六进制，未覆盖 m3u / 纯文本频道列表。

**修复**：

- `server/config.js` 新增并导出 `isLiveListText()`、`parseLiveListText()`：识别 `#EXTM3U` / `#EXTINF` / 多行 `频道名,URL` 纯文本列表，内联粘贴时展开为频道 `lives`，Base64 包裹的 m3u 也支持。
- `server/index.js` `loadConfig`：远程 URL 是 m3u/txt 直播列表时，保留订阅 URL 作为一条 live 源（而不是展开成几百条单频道），由直播页 `fetchLive` 解析分组并支持刷新。

**端到端实测**：导入 `vbsky-huya.m3u` → `lives=1`，`/api/live/0` 返回 **12 个分组 / 723 个频道**（首组「央视频道」）。

## 三、`http://饭太硬.top/tv` 的准确归因

实测返回 5 KB HTML「Redirecting...」页面，内含 `router.parklogic.com/tv` 反爬/域名停放跳转脚本，**不是有效 TVBox 订阅**（域名已停放，软件不应模拟其浏览器指纹反爬）。软件侧新增 HTML 响应检测，改为明确提示「该地址返回的是网页而非订阅配置（可能已失效或需要浏览器跳转）」，避免误导为格式解析失败。

## 四、回归验证

- 单元自检 `scripts/unit-smoke.js` 新增 U12 组 5 条（大整数 ID 保真、短 ID 不受影响、m3u/纯文本/Buffer 识别）：**47/47**
- 接口冒烟 `scripts/api-smoke.py` 新增 O9/O9b/O10（m3u URL 导入、直播频道解析、HTML 停放页归因）：**145/145**
- 引擎专项 **15/15**、UI 审核 **13/13**、Electron 实机冒烟全过。
