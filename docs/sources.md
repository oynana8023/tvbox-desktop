# 影视源与接口兼容速查

TVBox Desktop 只提供播放器外壳，**不内置、不推荐、不分发任何影视内容**。以下清单仅用于说明配置格式与协议兼容性，所有站点均为第三方公开接口，可用性与合法性由源站及使用者自行负责。

## 1. 导入方式

程序右上角「导入订阅」支持三种输入：

1. **订阅 URL**：指向 TVBox JSON 配置、多仓 `urls` 配置、Base64 / `2423` 加密文本，或单个 `.m3u` / `.m3u8` 直播订阅。
2. **配置文本**：直接粘贴 JSON（允许 `//`、`/* */` 注释与尾随逗号）、Base64 字符串或 `2423` 前缀加密串。
3. **直播列表文本**：直接粘贴 `#EXTM3U` / `#EXTINF` 的 m3u 内容或 `频道名,URL` / `分组,#genre#` 的 txt 内容。

导入后可在「订阅管理」里切换、刷新、删除，并查看信源数、直连数、蜘蛛数、广告域名、规则与解析器数量。

## 2. 实测全通直连源（搜索 + 详情 + 播放）

来源：[verified-sources.json](../verified-sources.json)。以下 4 站在实测中「首页 → 搜索 → 详情 → 直链首包 200」全链路通过：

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

另有 [verified-browse-extra.json](../verified-browse-extra.json) 收录 20 个**仅浏览、不支持搜索**的 CMS 站，可用来扩充发现页；搜索时客户端会准确归因「该站不支持搜索（源站限制）」并静默跳过，不会误报异常。

## 3. 直播订阅格式

### m3u / m3u8

```m3u
#EXTM3U
#EXTGRP:央视
#EXTINF:-1 tvg-name="CCTV1" group-title="央视",CCTV-1 综合
http://example.com/live/cctv1.m3u8|User-Agent=Mozilla/5.0&Referer=http://example.com/
#EXTVLCOPT:http-user-agent=Mozilla/5.0
#EXTINF:-1 group-title='卫视',浙江卫视
http://example.com/live/zj.m3u8
```

支持 `#EXTGRP`、`#EXTINF` 属性（`tvg-name` 含逗号也能正确解析）、单引号 `group-title`、`#EXTVLCOPT`、地址竖线后的 `User-Agent` / `Referer` 参数与频道去重。

### txt

```text
央视,#genre#
CCTV-1 综合,http://example.com/live/cctv1.m3u8
浙江卫视,http://example.com/live/zj.m3u8
```

UTF-8 / GBK / GB2312 自动识别，5 分钟缓存，可在直播页强制刷新。

## 4. 配置字段兼容表

| 字段 | 支持 | 说明 |
| --- | :---: | --- |
| `sites[].type` = `0` / `1` / `4` | ✅ | XML / JSON / 远程 JSON 采集站，统一为影片 / 线路 / 分集模型 |
| `sites[].api` / `header` / `ua` / `referer` / `timeout` | ✅ | 逐站生效于首页、分类、搜索、详情、解析 |
| `sites[].hide` = `1` | ✅ | 默认隐藏，筛选可见 |
| `sites[].playUrl` | ✅ | `json:` / `parse:名字` 指定解析器 |
| `sites[].categories` | ✅ | 自定义分类与筛选值映射 |
| `lives` | ✅ | m3u / txt 直播列表，支持 URL / Base64 / 内联文本 |
| `parses[].type` = `1` | ✅ | JSON 解析接口 `GET endpoint + url`，最多试 4 个 |
| `parses[].type` = `0` | ❌ | WebView 网页解析不实现 |
| `ads` / `parseAds` | ✅ | 代理层拒绝广告域名（204），m3u8 移除指向广告域名的分片 |
| `rules` | ✅ | `hosts` + `regex` 删除 m3u8 广告段 |
| `hosts` / `headers` | ✅ | 主机名映射（支持 `*` 通配）与按域名注入请求头 |
| `urls`（多仓） | ✅ | 顺次尝试前 6 个条目，取第一个可用项 |
| `type 3` `.js` 蜘蛛（drpy2） | ✅ | 内置 drpy2 引擎 + `vm` 沙箱 |
| `type 3` `csp_*` / `.jar` / dex | ✅ | Java 桥接，需本机 JRE 8+ |
| `type 3` `.py` 蜘蛛 | ✅ | Python 桥接，需 Python 3 + `requests` |
| `wallpaper` / `notice` / `flags` | ⏳ | 已读入，界面暂未展示 |

## 5. 常见失败归因

| 现象 | 原因与处理 |
| --- | --- |
| 导入提示「该地址返回的是网页而非订阅配置」 | 订阅地址已变成域名停放页或 404，需换源站提供的有效地址 |
| 搜索显示「暂不支持搜索（源站限制）」 | 源站没有搜索接口或返回固定提示，属源站能力边界，客户端会静默跳过 |
| 搜索显示「源站风控」 | 源站返回 403/429，可稍后重试或换源 |
| 搜索有结果但详情为空 | 常见于 18~19 位雪花 ID 精度丢失；v0.13.0 已修复 |
| 测速通过但进站点崩溃 | 多为源站中途断连；v0.12.0 起响应流错误已兜底 |
| `.jar` / `.py` 蜘蛛报缺少运行时 | 本机安装 JRE 8+ 或 Python 3 + `requests` |

更多实测记录见 [source-search-diagnosis.md](source-search-diagnosis.md)、[playback-and-import-fix.md](playback-and-import-fix.md) 与 [wx-source-compatibility.md](wx-source-compatibility.md)。
