# 真实公开源冒烟测试报告

> 生成时间：2026-12-31 18:00:35 · 总用时约 226 秒 · 并发 12

口径：每个订阅依次走 首页 → 分类（首页无片时）→ 搜索 → 详情 → 解析 → 播放列表净化 → 首块分片；分片只读前 512KB 估算吞吐。报告不记录任何订阅地址、播放地址或域名；站点名仅用于定位。

## 一、兼容性与可播性总览

| 源 | 形式 | 站点数 | CMS | 探测 | 首页 OK | 搜索 OK | 详情 OK | 解析 OK | 列表 OK | 分片 OK | 全链路 OK | 导入耗时 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| meow | 单仓 | 77 | 77 | 40 | 26 | 23 | 26 | 9 | 7 | 6 | 6 | 14ms |
| lightconer | 单仓 | 624 | 40 | 40 | 14 | 12 | 14 | 6 | 6 | 6 | 6 | 22ms |
| jifeng | 单仓 | 1276 | 31 | 31 | 18 | 8 | 10 | 5 | 5 | 5 | 5 | 23ms |
| laoliubei | 单仓 | 234 | 15 | 15 | 4 | 4 | 4 | 3 | 3 | 3 | 3 | 12ms |
| xiaoma | 单仓 | 62 | 16 | 16 | 7 | 5 | 7 | 3 | 3 | 3 | 3 | 18ms |
| gao0821 | 单仓 | 86 | 7 | 7 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 10ms |
| xhz4k | 单仓 | 53 | 9 | 9 | 3 | 3 | 3 | 0 | 0 | 0 | 0 | 12ms |
| jovian_all | 单仓 | 1814 | 123 | 40 | 17 | 13 | 16 | 9 | 9 | 9 | 9 | 29ms |
| souljian_multi#1 | 多仓子项 | 43 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 19ms |
| souljian_multi#2 | 多仓子项 | 99 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 17ms |

合计探测 198 个 CMS 站点：首页可用 90，详情可用 81，解析可用 36，全链路可播 33（17%）。

## 二、响应时长（毫秒，p50 / p90 / 最大）

| 阶段 | 样本 | p50 / p90 / 最大 | 说明 |
| --- | ---: | --- | --- |
| 首页 | 90 | 1580 / 3165 / 4266 | 仅成功样本 |
| 分类 | 0 | — | 仅成功样本 |
| 搜索 | 69 | 585 / 1956 / 3375 | 仅成功样本 |
| 详情 | 81 | 409 / 796 / 1270 | 仅成功样本 |
| 解析 | 36 | 1 / 1 / 2 | 仅成功样本 |
| 播放列表（净化） | 34 | 846 / 1394 / 1701 | 仅成功样本 |
| 分片（首字节+读取） | 33 | 1685 / 2466 / 2940 | 仅成功样本 |
| 单站全链路 | 33 | 7012 / 8899 / 10849 | 仅成功样本 |
| 失败站等待 | 165 | 10007 / 21728 / 23957 | 含超时与报错 |

## 三、播放流畅度

分片吞吐按读取速度分级：≥1024 KB/s 流畅，≥400 KB/s 可看，其余偏慢。

- 样本 33 个：中位 388 KB/s，p10 177 KB/s，p90 812 KB/s
- 分级：流畅 1，可看 15，偏慢 17
- 首字节 TTFB 中位 529 ms

## 四、广告与内容纯洁度

| 源 | 广告域名 | 过滤规则 | 解析器 | ads 域名拦截 | m3u8 删除片段 | 残留广告分片 | 疑似广告路径 | 简介含推广 | 净化后残留 |
| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| meow | 186 | 0 | 10 | 拦截成功 | 0 | 0 | 0 | 0 | 0 |
| lightconer | 0 | 37 | 82 | — | 0 | 0 | 0 | 0 | 0 |
| jifeng | 0 | 0 | 0 | — | 0 | 0 | 0 | 0 | 0 |
| laoliubei | 0 | 11 | 27 | — | 0 | 0 | 0 | 0 | 0 |
| xiaoma | 1 | 8 | 40 | 拦截成功 | 0 | 0 | 0 | 0 | 0 |
| gao0821 | 0 | 11 | 11 | — | 0 | 0 | 0 | 0 | 0 |
| xhz4k | 4 | 0 | 17 | 拦截成功 | 0 | 0 | 0 | 0 | 0 |
| jovian_all | 0 | 52 | 207 | — | 0 | 0 | 0 | 0 | 0 |
| souljian_multi#1 | 1 | 12 | 4 | 拦截成功 | 0 | 0 | 0 | 0 | 0 |
| souljian_multi#2 | 3 | 6 | 4 | 拦截成功 | 0 | 0 | 0 | 0 | 0 |

- 「ads 域名拦截」是取当前订阅 ads 列表的第一个域名走代理，命中时应直接 204 且带 `x-tvbox-adblock: 1`，不访问广告服务器；
- 「m3u8 删除片段」为本轮所有播放列表净化累计删除的广告片段数（响应头 `x-tvbox-ads`）；
- 「残留广告分片」为净化后的列表里仍命中当前订阅 ads 域名的分片数（应为 0）；
- 「疑似广告路径」是净化后分片地址里带 /ad/、/ads/、/gg/、/guanggao/ 等广告路径特征的数量，仅作线索提示（阈值宽，可能误报）；
- 「净化简介」规则与前端 `cleanContent` 一致，只检查详情接口返回的 `vod_content`。

## 五、逐站明细

| 源 | 站点 | 类型 | 首页 | 搜索 | 详情（线路·集） | 解析 | 列表 | 分片 | 吞吐 KB/s | 净化删片 | 耗时 | 备注 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |
| meow | 1-艾旦 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 563ms | HTTP 403 |
| meow | 2-非凡 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10011ms | 超时 |
| meow | 4-非凡 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10011ms | 超时 |
| meow | 10-如意 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10003ms | 超时 |
| meow | 5-暴风 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10017ms | 超时 |
| meow | 11-暴风 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10011ms | 超时 |
| meow | 13-非凡 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10008ms | 超时 |
| meow | 7-非凡 | cms-json | OK | OK(1) | OK(2·166) | 失败 |  |  | — | 0 | 19807ms | HTTP 502 |
| meow | 9-非凡 | cms-json | OK | OK(1) | OK(2·166) | 失败 |  |  | — | 0 | 19848ms | HTTP 502 |
| meow | 18-量子 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| meow | 8-非凡 | cms-json | OK | OK(1) | OK(2·166) | 失败 |  |  | — | 0 | 20082ms | HTTP 502 |
| meow | 6-非凡 | cms-json | OK | OK(1) | OK(2·166) | 失败 |  |  | — | 0 | 20309ms | HTTP 502 |
| meow | 23-*香奶儿资源 | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 652ms | HTTP 429 |
| meow | 3-非凡 | cms-json | OK | OK(1) | OK(2·166) | 失败 |  |  | — | 0 | 20811ms | HTTP 502 |
| meow | 21-爱胆 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1021ms | HTTP 403 |
| meow | 22-*白嫖资源 | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 1594ms | HTTP 429 |
| meow | 12-量子 | cms-json | OK | OK(20) | OK(2·68) | 失败 |  |  | — | 0 | 22768ms | HTTP 502 |
| meow | 24-樱花 | cms-json | OK | 失败 | OK(1·3) | OK·直链 | OK(m3u8) | 失败 | — | 0 | 4659ms | 分片 HTTP 502 |
| meow | 28-无尽 | cms-json | OK | 失败 | OK(1·1) | OK·直链 | 失败 |  | — | 0 | 3427ms | HTTP 404 |
| meow | 25-最大 | cms-json | OK | OK(20) | OK(1·5) | OK·直链 | OK(m3u8) | OK | 148 | 0 | 7230ms |  |
| meow | 30-无尽 | cms-json | OK | OK(20) | OK(1·1) | OK·直链 | 失败 |  | — | 0 | 3141ms | HTTP 404 |
| meow | 27-樱花 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| meow | 15-量子 | cms-json | OK | OK(20) | OK(2·68) | 失败 |  |  | — | 0 | 21276ms | HTTP 502 |
| meow | 19-量子 | cms-json | OK | OK(20) | OK(2·68) | 失败 |  |  | — | 0 | 21012ms | HTTP 502 |
| meow | 14-量子 | cms-json | OK | OK(20) | OK(2·68) | 失败 |  |  | — | 0 | 21841ms | HTTP 502 |
| meow | 16-量子 | cms-json | OK | OK(20) | OK(2·68) | 失败 |  |  | — | 0 | 22124ms | HTTP 502 |
| meow | 29-速博 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10008ms | 超时 |
| meow | 17-量子 | cms-json | OK | OK(20) | OK(2·68) | 失败 |  |  | — | 0 | 23957ms | HTTP 502 |
| meow | 33-墨斗 | cms-json | OK | OK(1) | OK(1·2) | OK·直链 | OK(m3u8) | OK | 326 | 0 | 7484ms |  |
| meow | 34-魔都 | cms-json | OK | OK(1) | OK(1·2) | OK·直链 | OK(m3u8) | OK | 6653 | 0 | 6090ms |  |
| meow | 36-牛牛 | cms-json | OK | 失败 | OK(1·5) | OK·直链 | OK(m3u8) | OK | 168 | 0 | 7012ms |  |
| meow | 35-最大 | cms-json | OK | OK(20) | OK(1·5) | OK·直链 | OK(m3u8) | OK | 126 | 0 | 8243ms |  |
| meow | 26-红牛 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 19775ms | HTTP 502 |
| meow | 20-量子 | cms-json | OK | OK(20) | OK(2·68) | 失败 |  |  | — | 0 | 20852ms | HTTP 502 |
| meow | 40-橘猫采集 | cms-json | OK | OK(1) | OK(5·6) | OK·直链 | OK(m3u8) | OK | 843 | 0 | 8294ms |  |
| meow | 39-柚子 | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| meow | 31-火狐 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 21421ms | HTTP 502 |
| meow | 32-红牛 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 23481ms | HTTP 502 |
| meow | 37-豪华 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 21134ms | HTTP 502 |
| meow | 38-U酷 | cms-json | OK | OK(2) | OK(2·13) | 失败 |  |  | — | 0 | 21293ms | HTTP 502 |
| lightconer | 👒┃小胡┃资源┃ | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 184ms | DNS 失败 |
| lightconer | 🦁┃四九┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 380ms | DNS 失败 |
| lightconer | 🐯┃奇虎┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 836ms | DNS 失败 |
| lightconer | ⛱┃可可┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1041ms | DNS 失败 |
| lightconer | 🎶明星┃MV | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1508ms | 数据格式异常 |
| lightconer | 🎹┃MTV┃合集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1636ms | 数据格式异常 |
| lightconer | 🛰️飞速┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 3045ms | 数据格式异常 |
| lightconer | 🕹️淘片┃采集 | cms-json | OK | OK(0) | OK(2·1) | OK·直链 | OK(m3u8) | OK | 736 | 0 | 4063ms |  |
| lightconer | 🐯虎牙采集 | cms-json | OK | OK(1) | OK(1·1) | OK·直链 | OK(m3u8) | OK | 402 | 0 | 6655ms |  |
| lightconer | 影视 / 天涯 | cms-json | OK | 失败 | OK(1·8) | OK·直链 | OK(m3u8) | OK | 331 | 0 | 5965ms |  |
| lightconer | 🐉┃索尼┃高清 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| lightconer | 🥗┃非凡┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10014ms | 超时 |
| lightconer | 🥑┃量子┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10014ms | 超时 |
| lightconer | 🌪️暴风影音 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10012ms | 超时 |
| lightconer | 🎏百度┃采集 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 521 | 0 | 10270ms |  |
| lightconer | 影视 / 电影天堂 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| lightconer | 影视 / 建安 | cms-json | OK | OK(20) | OK(1·463) | 失败 |  |  | — | 0 | 4247ms | DNS 失败 |
| lightconer | 影视 / 量子[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10004ms | 超时 |
| lightconer | 影视 / 索尼[直连] | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 10005ms | 超时 |
| lightconer | 影视 / 极速[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| lightconer | 🔥┃小胡┃4K | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 253ms | DNS 失败 |
| lightconer | 百度 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 426 | 0 | 8899ms |  |
| lightconer | 🐻┃熊掌┃高清 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 145ms | DNS 失败 |
| lightconer | 🐓┃爱坤┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 241ms | 连接中断 |
| lightconer | 闪电资源(切) | cms-json | OK | 失败 | OK(1·1) | OK·直链 | OK(m3u8) | OK | 324 | 0 | 7397ms |  |
| lightconer | 🧡┃初恋┃官源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 2703ms | 数据格式异常 |
| lightconer | 影视 / 率率[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 连接中断 |
| lightconer | 影视 / 暴風[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10002ms | 超时 |
| lightconer | ️天堂┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10002ms | 超时 |
| lightconer | 量子资源(切) | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| lightconer | 🦊火狐采集 | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 22276ms | 超时 |
| lightconer | 新浪资源(切) | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10003ms | 超时 |
| lightconer | 影视 / 非凡[直连] | cms-json | OK | OK(1) | OK(2·166) |  |  |  | — | 0 | 21815ms | 超时 |
| lightconer | 🎥┃量子┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10011ms | 连接中断 |
| lightconer | 🎥┃索尼┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10008ms | 超时 |
| lightconer | 红牛资源(切) | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 22237ms | 超时 |
| lightconer | 光速资源(切) | cms-json | OK | OK(2) | OK(2·1) |  |  |  | — | 0 | 21919ms | 超时 |
| lightconer | 🎥┃豪华┃资源 | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 21367ms | 超时 |
| lightconer | 🎥┃光速┃资源 | cms-json | OK | OK(2) | OK(2·1) |  |  |  | — | 0 | 21330ms | 超时 |
| lightconer | 🎥┃红牛┃资源 | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 21728ms | 超时 |
| jifeng | 🟢A·新浪资源(切) | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 110ms | HTTP 502 |
| jifeng | 🟢A·影视 / 暴風[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 133ms | 连接中断 |
| jifeng | 🟢A·影视 / 非凡[直连] | cms-json | OK | OK(1) | OK(2·166) | 失败 |  |  | — | 0 | 1886ms | 数据格式异常 |
| jifeng | 🟢A·光速资源(切) | cms-json | OK | OK(2) | OK(2·1) | 失败 |  |  | — | 0 | 1843ms | 数据格式异常 |
| jifeng | 🟢A·🕹️淘片┃采集 | cms-json | OK | OK(0) | OK(2·1) | OK·直链 | OK(m3u8) | OK | 812 | 0 | 3178ms |  |
| jifeng | 🟢A·影视 / 建安 | cms-json | OK | OK(20) | OK(1·463) | 失败 |  |  | — | 0 | 3386ms | 数据格式异常 |
| jifeng | 🟢A·影视 / 天涯 | cms-json | OK | 失败 | OK(1·8) | OK·直链 | OK(m3u8) | OK | 423 | 0 | 4549ms |  |
| jifeng | 🟢A·⚽酷克┃[体育] | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 2880ms | 分类无数据：HTTP 200 |
| jifeng | 🟢A·红牛资源(切) | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 2271ms | 数据格式异常 |
| jifeng | 🟢A·🌹┃欧乐┃影院 | cms-json-remote | 失败 | — | (0·0) |  |  |  | — | 0 | 749ms | HTTP 404 |
| jifeng | 🟢A·🦊火狐采集 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 2448ms | 数据格式异常 |
| jifeng | 🟢A·🎶明星┃MV | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 832ms | 数据格式异常 |
| jifeng | 🟢A·✋天翼┃搜索 | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 1577ms | 首页无数据 |
| jifeng | 🟢A·☝️优熙┃搜索 | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 820ms | 首页无数据 |
| jifeng | 🟢A·✊百度┃搜索 | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 1987ms | 首页无数据 |
| jifeng | 🟢A·🐥短剧┃搜索 | cms-json-remote | 失败 | — | (0·0) |  |  |  | — | 0 | 400ms | HTTP 404 |
| jifeng | 🟢A·👍移动┃搜索 | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 407ms | 首页无数据 |
| jifeng | 🟢A·✌️123┃搜索 | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 1578ms | 首页无数据 |
| jifeng | 🟢A·🤝迅雷┃搜索 | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 406ms | 首页无数据 |
| jifeng | 🟡B·🎫官采┃[采集] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10ms | DNS 失败 |
| jifeng | 🟢A·闪电资源(切) | cms-json | OK | 失败 | OK(1·1) | OK·直链 | OK(m3u8) | OK | 457 | 0 | 9154ms |  |
| jifeng | 🟢A·🐉┃索尼┃高清 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| jifeng | 🟢A·影视 / 率率[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10006ms | 超时 |
| jifeng | 🟢A·影视 / 电影天堂 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10005ms | 超时 |
| jifeng | 🟢A·影视 / 极速[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10006ms | 超时 |
| jifeng | 🟢A·影视 / 量子[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10005ms | 超时 |
| jifeng | 🟢A·🎏百度┃采集 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 363 | 0 | 10849ms |  |
| jifeng | 🟢A·👊夸克┃搜索 | cms-json-remote | OK | — | (0·0) |  |  |  | — | 0 | 4203ms | 首页无数据 |
| jifeng | 🟢A·影视 / 索尼[直连] | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 连接中断 |
| jifeng | 🟢A·🐯虎牙采集 | cms-json | OK | OK(1) | OK(1·1) | OK·直链 | OK(m3u8) | OK | 277 | 0 | 4259ms |  |
| jifeng | 🟢A·🥑┃量子┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10002ms | 超时 |
| laoliubei | 👒┃小胡┃资源┃ | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 172ms | DNS 失败 |
| laoliubei | 🦁┃四九┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 288ms | DNS 失败 |
| laoliubei | 🐯┃奇虎┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 575ms | DNS 失败 |
| laoliubei | ⛱┃可可┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 761ms | DNS 失败 |
| laoliubei | 🎶明星┃MV | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1270ms | 数据格式异常 |
| laoliubei | 🎹┃MTV┃合集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 2254ms | HTTP 401 |
| laoliubei | 🛰️飞速┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 3177ms | 数据格式异常 |
| laoliubei | 🐯虎牙采集 | cms-json | OK | OK(1) | OK(1·1) | OK·直链 | OK(m3u8) | OK | 286 | 0 | 4032ms |  |
| laoliubei | 🕹️淘片┃采集 | cms-json | OK | OK(0) | OK(2·1) | OK·直链 | OK(m3u8) | OK | 690 | 0 | 4063ms |  |
| laoliubei | 🦊火狐采集 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 5831ms | DNS 失败 |
| laoliubei | 🎏百度┃采集 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 496 | 0 | 8286ms |  |
| laoliubei | 🌪️暴风影音 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10001ms | 超时 |
| laoliubei | 🥑┃量子┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| laoliubei | 🥗┃非凡┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10010ms | 超时 |
| laoliubei | 🐉┃索尼┃高清 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10015ms | 超时 |
| xiaoma | 影视 / 天涯 | cms-json | OK | 失败 | OK(1·8) | OK·直链 | OK(m3u8) | OK | 657 | 0 | 4175ms |  |
| xiaoma | 百度 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 257 | 0 | 7121ms |  |
| xiaoma | 影视 / 电影天堂 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10008ms | 超时 |
| xiaoma | 影视 / 率率[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10004ms | 超时 |
| xiaoma | 影视 / 极速[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10008ms | 超时 |
| xiaoma | 影视 / 量子[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10013ms | 超时 |
| xiaoma | ️天堂┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10002ms | 超时 |
| xiaoma | 影视 / 暴風[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10003ms | 超时 |
| xiaoma | 影视 / 索尼[直连] | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 10012ms | 超时 |
| xiaoma | 量子资源(切) | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10010ms | 超时 |
| xiaoma | 闪电资源(切) | cms-json | OK | 失败 | OK(1·1) | OK·直链 | OK(m3u8) | OK | 375 | 0 | 7105ms |  |
| xiaoma | 新浪资源(切) | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10006ms | 超时 |
| xiaoma | 影视 / 非凡[直连] | cms-json | OK | OK(1) | OK(2·166) | 失败 |  |  | — | 0 | 21336ms | HTTP 404 |
| xiaoma | 影视 / 建安 | cms-json | OK | OK(20) | OK(1·463) | 失败 |  |  | — | 0 | 22083ms | HTTP 404 |
| xiaoma | 红牛资源(切) | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 20822ms | HTTP 404 |
| xiaoma | 光速资源(切) | cms-json | OK | OK(2) | OK(2·1) | 失败 |  |  | — | 0 | 22659ms | HTTP 404 |
| gao0821 | 快帆┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 312ms | DNS 失败 |
| gao0821 | 海外看┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 496ms | 连接中断 |
| gao0821 | 百度┃采集 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 298 | 0 | 6900ms |  |
| gao0821 | 非凡┃采集 | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| gao0821 | 量子┃采集 | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 10011ms | 超时 |
| gao0821 | 暴風┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10008ms | 超时 |
| gao0821 | 索尼┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| xhz4k | 🔥┃小胡┃4K | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 185ms | DNS 失败 |
| xhz4k | 🐻┃熊掌┃高清 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 354ms | DNS 失败 |
| xhz4k | 🐓┃爱坤┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 617ms | 连接中断 |
| xhz4k | 🧡┃初恋┃官源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 3274ms | 数据格式异常 |
| xhz4k | 🎥┃索尼┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10012ms | 超时 |
| xhz4k | 🎥┃量子┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10013ms | 超时 |
| xhz4k | 🎥┃光速┃资源 | cms-json | OK | OK(2) | OK(2·1) | 失败 |  |  | — | 0 | 20617ms | DNS 失败 |
| xhz4k | 🎥┃红牛┃资源 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 20839ms | DNS 失败 |
| xhz4k | 🎥┃豪华┃资源 | cms-json | OK | OK(20) | OK(2·1) | 失败 |  |  | — | 0 | 20963ms | DNS 失败 |
| jovian_all | 👒┃小胡┃资源┃ | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 203ms | DNS 失败 |
| jovian_all | 🦁┃四九┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 522ms | DNS 失败 |
| jovian_all | 🐯┃奇虎┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 731ms | DNS 失败 |
| jovian_all | ⛱┃可可┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1109ms | DNS 失败 |
| jovian_all | 🛰️飞速┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1482ms | 数据格式异常 |
| jovian_all | 🎹┃MTV┃合集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 1349ms | 数据格式异常 |
| jovian_all | 🎶明星┃MV | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 2093ms | 数据格式异常 |
| jovian_all | 🕹️淘片┃采集 | cms-json | OK | OK(0) | OK(2·1) | OK·直链 | OK(m3u8) | OK | 766 | 0 | 4536ms |  |
| jovian_all | 🐯虎牙采集 | cms-json | OK | OK(1) | OK(1·1) | OK·直链 | OK(m3u8) | OK | 388 | 0 | 5708ms |  |
| jovian_all | 影视 / 天涯 | cms-json | OK | 失败 | OK(1·8) | OK·直链 | OK(m3u8) | OK | 576 | 0 | 5394ms |  |
| jovian_all | 🎏百度┃采集 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 346 | 0 | 6860ms |  |
| jovian_all | 🐉┃索尼┃高清 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10006ms | 超时 |
| jovian_all | 🥗┃非凡┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10008ms | 超时 |
| jovian_all | 🌪️暴风影音 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| jovian_all | 🥑┃量子┃资源 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10016ms | 超时 |
| jovian_all | 影视 / 电影天堂 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10010ms | 超时 |
| jovian_all | 影视 / 建安 | cms-json | OK | OK(20) | OK(1·463) | 失败 |  |  | — | 0 | 4836ms | DNS 失败 |
| jovian_all | 影视 / 量子[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10010ms | 连接中断 |
| jovian_all | 影视 / 索尼[直连] | cms-xml | 失败 | — | (0·0) |  |  |  | — | 0 | 10002ms | 超时 |
| jovian_all | 影视 / 极速[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10005ms | 超时 |
| jovian_all | 影视 / 率率[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| jovian_all | 百度 | cms-json | OK | OK(1) | OK(1·12) | OK·直链 | OK(m3u8) | OK | 403 | 0 | 8078ms |  |
| jovian_all | 闪电资源(切) | cms-json | OK | 失败 | OK(1·1) | OK·直链 | OK(m3u8) | OK | 277 | 0 | 7445ms |  |
| jovian_all | 巨量资源2┃刺桐 | cms-json | OK | OK(20) | 失败(0·0) |  |  |  | — | 0 | 4235ms | 其他 |
| jovian_all | 影视 / 暴風[直连] | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| jovian_all | ️天堂┃采集 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| jovian_all | 量子资源(切) | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| jovian_all | 🦊火狐采集 | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 22632ms | 超时 |
| jovian_all | 影视 / 非凡[直连] | cms-json | OK | OK(1) | OK(2·166) |  |  |  | — | 0 | 21703ms | 超时 |
| jovian_all | 新浪资源(切) | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10012ms | 超时 |
| jovian_all | 牛牛资源┃刺桐 | cms-json | OK | 失败 | OK(1·5) | OK·直链 | OK(m3u8) | OK | 177 | 0 | 5184ms |  |
| jovian_all | 360资源┃刺桐 | cms-json | OK | OK(2) | OK(1·1) | OK·直链 | OK(m3u8) | OK | 318 | 0 | 8008ms |  |
| jovian_all | 丫丫资源┃刺桐 | cms-json | OK | 失败 | OK(1·5) | OK·直链 | OK(m3u8) | OK | 931 | 0 | 7398ms |  |
| jovian_all | 猫眼资源┃刺桐 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10012ms | 超时 |
| jovian_all | 茅台资源┃刺桐 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10009ms | 超时 |
| jovian_all | 极速资源┃刺桐 | cms-json | 失败 | — | (0·0) |  |  |  | — | 0 | 10007ms | 超时 |
| jovian_all | 红牛资源(切) | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 21925ms | 超时 |
| jovian_all | 光速资源(切) | cms-json | OK | OK(2) | OK(2·1) |  |  |  | — | 0 | 22510ms | 超时 |
| jovian_all | 优质资源┃刺桐 | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 22083ms | 超时 |
| jovian_all | 豪华资源┃刺桐 | cms-json | OK | OK(20) | OK(2·1) |  |  |  | — | 0 | 21801ms | 超时 |

## 六、失败原因归类

| 原因 | 站点数 |
| --- | ---: |
| 超时 | 76 |
| DNS 失败 | 24 |
| HTTP 502 | 18 |
| 数据格式异常 | 16 |
| HTTP 404 | 8 |
| 连接中断 | 8 |
| 首页无数据 | 7 |
| HTTP 403 | 2 |
| HTTP 429 | 2 |
| 分片 HTTP 502 | 1 |
| 分类无数据 | 1 |
| HTTP 401 | 1 |
| 其他 | 1 |

