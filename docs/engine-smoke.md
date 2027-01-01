# 播放与源解析引擎专项测评（v0.9）

> 通过 **15/15** · 实例：`http://127.0.0.1:17890` · 内置 mock，不访问外网

| # | 用例 | 结果 | 说明 |
| ---: | --- | --- | --- |
| 1 | A1 配置识别：省略 type 的 CSP/JS 均识别，counts.spider 含 CSP | 通过 | `{'sites': 5, 'supported': 5, 'spider': 4}` |
| 2 | A2 蜘蛛进程池就绪（3 个 worker）且宿主统计可用 | 通过 | `{'ok': True, 'js': True, 'java': True, 'python': True, 'dex2jar': True, 'bridge': True, 'workers': 3, 'poolSize': 3, 'ho` |
| 3 | A3 CMS 宽松容错：class 非数组不崩溃，相对海报地址补全 | 通过 | `(None, 'http://127.0.0.1:36771/upload/a.jpg')` |
| 4 | B1 JS 蜘蛛首页 200（分类+片单） | 通过 | `(None, 13)` |
| 5 | B2 首页短缓存命中（二次请求更快且结果一致） | 通过 | `(13, 1)` |
| 6 | B3 详情 24 集秒开（不再串行解析全部选集） | 通过 | `(24, 2, None)` |
| 7 | B4 单集实时解析返回直链并标记蜘蛛来源 | 通过 | `{'ok': True, 'url': 'http://127.0.0.1:36771/video.m3u8?ep=1', 'headers': {}, 'parser': 'drpy'}` |
| 8 | B5 单集解析缓存命中 | 通过 | `(1, None)` |
| 9 | B6 单集解析缺地址 400 | 通过 | `400` |
| 10 | B7 CMS 站点单集解析走 JSON 解析接口并透传请求头 | 通过 | `{'ok': True, 'url': 'http://127.0.0.1:36771/video.m3u8', 'headers': {'Referer': 'http://demo.local/'}, 'parser': '引擎解析'}` |
| 11 | C1 慢速蜘蛛加载期间主服务不被阻塞（< 500ms） | 通过 | `(3, 1515)` |
| 12 | C2 多站点首页并发全部 200 | 通过 | `([200, 200, 200], 118)` |
| 13 | D1 无扩展名直链优先探测，不调用解析接口 | 通过 | `({'ok': True, 'url': 'http://127.0.0.1:36771/direct-named', 'headers': {}, 'parser': ''}, 0)` |
| 14 | D2 解析结果缓存：同一地址第二次不再打解析接口 | 通过 | `(1, 1)` |
| 15 | E1 测评结束实例恢复为空 | 通过 | `` |

## 性能基准（毫秒）

| 指标 | 数值 |
| --- | ---: |
| `js_home_cold_ms` | 13 |
| `js_home_cached_ms` | 1 |
| `js_detail_24ep_ms` | 2 |
| `js_play_cached_ms` | 1 |
| `main_service_while_spider_ms` | 3 |
| `slow_spider_home_ms` | 1515 |
| `concurrent_3_sites_ms` | 118 |
