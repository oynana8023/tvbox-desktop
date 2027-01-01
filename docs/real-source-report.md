# 真实公开源兼容性实测报告

> 生成时间：2026-12-31 15:32:48

测试方法：导入公开 TVBox 订阅 → 枚举 type 0/1 的 CMS 站点 → 走本机服务端接口验证 首页/分类 → 详情/线路 → 播放地址解析 → m3u8 净化 → 首块分片可读（分片只读取前 2KB，不下载正片）。

只验证协议与链路是否通，不把任何订阅、播放地址或内容写入仓库；订阅是否可用、内容是否合法由使用者自行判断。

## 总览

| 订阅 | 站点数 | 可用 CMS | 蜘蛛 | 广告域名 | 规则 | 解析器 | 探测 CMS | 首页可用 | 详情可用 | 全链路可播 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gao0821.raw | 86 | 7 | 79 | 0 | 11 | 11 | 7 | 1 | 1 | 1 |
| xiaoma.raw | 62 | 16 | 46 | 1 | 8 | 40 | 16 | 7 | 7 | 2 |
| meow.raw | 77 | 77 | 0 | 186 | 0 | 10 | 34 | 21 | 21 | 5 |

## 逐站结果

| 订阅 | 站点 | 类型 | 首页 | 分类/条数 | 详情线路 | 解析 | m3u8 | 首片 | 总耗时 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: | --- |
| gao0821.raw | 快帆┃采集 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 416ms | getaddrinfo ENOTFOUND api.kuaifan.tv |
| gao0821.raw | 海外看┃采集 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 629ms | Client network socket disconnected before secure TLS connection was es |
| gao0821.raw | 百度┃采集 | cms-json | OK | 54/20 | OK(1线·53集) | OK 直链 | OK | OK | 5490ms |  |
| gao0821.raw | 量子┃采集 | cms-xml | 失败 | 0/0 | (0线·0集) |   |  |  | 10030ms | Client network socket disconnected before secure TLS connection was es |
| gao0821.raw | 暴風┃采集 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10410ms | Client network socket disconnected before secure TLS connection was es |
| gao0821.raw | 索尼┃采集 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10450ms | Client network socket disconnected before secure TLS connection was es |
| gao0821.raw | 非凡┃采集 | cms-xml | 失败 | 0/0 | (0线·0集) |   |  |  | 12059ms | 请求超时 |
| xiaoma.raw | 影视 / 天涯 | cms-json | OK | 39/20 | OK(1线·51集) | OK 直链 | OK | OK | 4087ms |  |
| xiaoma.raw | 影视 / 索尼[直连] | cms-xml | 失败 | 0/0 | (0线·0集) |   |  |  | 10027ms | Client network socket disconnected before secure TLS connection was es |
| xiaoma.raw | 影视 / 极速[直连] | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10047ms | Client network socket disconnected before secure TLS connection was es |
| xiaoma.raw | 影视 / 量子[直连] | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10127ms | Client network socket disconnected before secure TLS connection was es |
| xiaoma.raw | 影视 / 率率[直连] | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10196ms | Client network socket disconnected before secure TLS connection was es |
| xiaoma.raw | 影视 / 电影天堂 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 12023ms | 请求超时 |
| xiaoma.raw | 百度 | cms-json | OK | 54/20 | OK(1线·53集) | OK 直链 | OK | 失败 | 9661ms | 分片 HTTP 502 |
| xiaoma.raw | 影视 / 暴風[直连] | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10010ms | Client network socket disconnected before secure TLS connection was es |
| xiaoma.raw | 闪电资源(切) | cms-json | OK | 59/20 | OK(1线·10集) | OK 直链 | OK | OK | 9025ms |  |
| xiaoma.raw | 影视 / 建安 | cms-json | OK | 21/20 | OK(2线·222集) | 失败  |  |  | 22056ms | 解析失败：巧计：解析接口返回 HTTP 404 |
| xiaoma.raw | ️天堂┃采集 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 12012ms | 请求超时 |
| xiaoma.raw | 量子资源(切) | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 12226ms | 请求超时 |
| xiaoma.raw | 影视 / 非凡[直连] | cms-json | OK | 31/20 | OK(2线·573集) | 失败  |  |  | 24699ms | 解析失败：巧计：解析接口返回 HTTP 404 |
| xiaoma.raw | 新浪资源(切) | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 12026ms | 请求超时 |
| xiaoma.raw | 红牛资源(切) | cms-json | OK | 44/20 | OK(2线·1集) | 失败  |  |  | 22323ms | 解析失败：巧计：解析接口返回 HTTP 404 |
| xiaoma.raw | 光速资源(切) | cms-json | OK | 44/20 | OK(2线·2集) | 失败  |  |  | 21989ms | 解析失败：巧计：解析接口返回 HTTP 404 |
| meow.raw | 4-非凡 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 124ms | Client network socket disconnected before secure TLS connection was es |
| meow.raw | 1-艾旦 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 730ms | 站点返回 HTTP 403 |
| meow.raw | 5-暴风 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10197ms | Client network socket disconnected before secure TLS connection was es |
| meow.raw | 10-如意 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10033ms | Client network socket disconnected before secure TLS connection was es |
| meow.raw | 2-非凡 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 12080ms | 请求超时 |
| meow.raw | 13-非凡 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 37ms | 站点返回 HTTP 502 |
| meow.raw | 8-非凡 | cms-json | OK | 31/20 | OK(2线·573集) | 失败  |  |  | 19788ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 6-非凡 | cms-json | OK | 31/20 | OK(2线·573集) | 失败  |  |  | 20055ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 9-非凡 | cms-json | OK | 31/20 | OK(2线·573集) | 失败  |  |  | 20123ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 3-非凡 | cms-json | OK | 31/20 | OK(2线·573集) | 失败  |  |  | 21685ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 11-暴风 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 12017ms | 请求超时 |
| meow.raw | 7-非凡 | cms-json | OK | 31/20 | OK(2线·573集) | 失败  |  |  | 22630ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 18-量子 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10011ms | Client network socket disconnected before secure TLS connection was es |
| meow.raw | 12-量子 | cms-json | OK | 40/20 | OK(2线·5集) | 失败  |  |  | 21426ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 21-爱胆 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 724ms | 站点返回 HTTP 403 |
| meow.raw | 22-*白嫖资源 | cms-xml | 失败 | 0/0 | (0线·0集) |   |  |  | 635ms | 站点返回 HTTP 429 |
| meow.raw | 23-*香奶儿资源 | cms-xml | 失败 | 0/0 | (0线·0集) |   |  |  | 664ms | 站点返回 HTTP 429 |
| meow.raw | 14-量子 | cms-json | OK | 40/20 | OK(2线·5集) | 失败  |  |  | 22998ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 24-樱花 | cms-json | OK | 33/20 | OK(1线·3集) | OK 直链 | OK | 失败 | 6693ms | 分片 HTTP 502 |
| meow.raw | 16-量子 | cms-json | OK | 40/20 | OK(2线·5集) | 失败  |  |  | 22265ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 17-量子 | cms-json | OK | 40/20 | OK(2线·5集) | 失败  |  |  | 23561ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 15-量子 | cms-json | OK | 40/20 | OK(2线·5集) | 失败  |  |  | 24587ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 19-量子 | cms-json | OK | 40/20 | OK(2线·5集) | 失败  |  |  | 23237ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 25-最大 | cms-json | OK | 0/20 | OK(1线·12集) | OK 直链 | OK | OK | 13849ms |  |
| meow.raw | 27-樱花 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10041ms | Client network socket disconnected before secure TLS connection was es |
| meow.raw | 28-无尽 | cms-json | OK | 63/20 | OK(1线·1集) | OK 直链 | OK | OK | 7545ms |  |
| meow.raw | 30-无尽 | cms-json | OK | 63/20 | OK(1线·1集) | OK 直链 | OK | OK | 5848ms |  |
| meow.raw | 20-量子 | cms-json | OK | 0/20 | OK(2线·5集) | 失败  |  |  | 28794ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 29-速博 | cms-json | 失败 | 0/0 | (0线·0集) |   |  |  | 10021ms | Client network socket disconnected before secure TLS connection was es |
| meow.raw | 26-红牛 | cms-json | OK | 44/20 | OK(2线·1集) | 失败  |  |  | 21352ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 33-墨斗 | cms-json | OK | 42/20 | OK(1线·682集) | OK 直链 | OK | OK | 8457ms |  |
| meow.raw | 34-魔都 | cms-json | OK | 0/20 | OK(1线·682集) | OK 直链 | OK | OK | 12079ms |  |
| meow.raw | 31-火狐 | cms-json | OK | 48/20 | OK(2线·1集) | 失败  |  |  | 20530ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |
| meow.raw | 32-红牛 | cms-json | OK | 44/20 | OK(2线·1集) | 失败  |  |  | 21777ms | 解析失败：解析1.4：解析接口返回 HTTP 502 |

## 说明

- 公开订阅里 90% 以上的站点是 type 3 爬虫（JAR/JS/PY 运行时），这部分不在桌面端支持范围，因此不计入“可用 CMS”；
- 首页失败多数是域名在大陆网络不可达、证书过期或站点已停服，不代表解析逻辑有误；
- “解析”一列为“直链”表示无需解析；JSON 解析器的有效性取决于第三方接口是否仍可用；
- 广告过滤效果以响应头 `x-tvbox-ads` 记录的被删除广告片段数为准。

