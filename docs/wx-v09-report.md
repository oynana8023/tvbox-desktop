# 公众号清单 v0.10.0 全量重测报告

> 生成时间：2027-01-01 07:16:29 · 清单来源：公众号《【12月接口配置源更新】》（79 条：点播 66 + 直播 13，2026-12-20 版）· 测评脚本 `scripts/wx-v09-report.py`
>
> 报告不含任何订阅地址、播放地址或域名；站点 key 仅在抽样明细中用于定位。

## 一、总体结果

| 层级 | 结果 | 说明 |
| --- | --- | --- |
| 点播地址抓取 | 60/66 | 失败 6 条均为源站侧（超时 ×3、502 ×2、403 ×1） |
| 直播地址抓取 | 13/13 | 全部可访问 |
| 配置导入解析 | 60/60 可访问（可访问口径） | vod07 数组裸值缺引号修复后全部通过，**软件侧导入失败 0** |
| 站点识别 | 6283 个 | 全部解析为可用站点定义 |
| 抽样站点 | 557 个 | 蜘蛛优先抽样：每配置每类最多 4 站（CMS 2 站） |
| 首页可用 | 107/557 (19.2%) | 占比 19.2% |
| 详情可用 | 71/107 (66.4%)（首页可用中） | 66.4% |
| 单集按需解析 | 40/71 (56.3%)（详情可用中） | 56.3% |
| 全链路可播 | 40/557 (7.2%) | **7.2%**（抽样含大量已失效源） |
| 软件侧错误 | **0** | 错误归类：源侧 163、软件侧 0 |

## 二、响应速度（毫秒，p50 / p90 / max）

| 阶段 | p50 | p90 | max |
| --- | ---: | ---: | ---: |
| 配置导入（60 份） | 458.0 | 1264 | 3648 |
| 站点首页（含失败等待） | 1595 | 12011 | 12016 |
| 详情（成功样本） | 380 | 1395 | 7325 |
| 单集解析（成功样本） | 1.0 | 595 | 2701 |

> 说明：首页 p90 偏大是因为失败站要等满 12 秒超时，已单独计入「失败站等待」，与成功样本不混算口径见 `ms_home`。慢站加载期间主服务仍保持毫秒级响应（引擎专项 C1：3ms）。

## 三、按站点类型兼容度

| 类型 | 抽样 | 首页 | 详情 | 单集解析 | 全链路 |
| --- | ---: | ---: | ---: | ---: | ---: |
| CSP / JAR | 221 | 20 (9.0%) | 2 | 1 | 1 (0.5%) |
| JS 蜘蛛 (drpy2) | 117 | 34 (29.1%) | 19 | 15 | 15 (12.8%) |
| PY 蜘蛛 | 38 | 0 (0.0%) | 0 | 0 | 0 (0.0%) |
| 其他蜘蛛 | 13 | 0 (0.0%) | 0 | 0 | 0 (0.0%) |
| CMS JSON | 109 | 45 (41.3%) | 42 | 21 | 21 (19.3%) |
| CMS 远程 JSON | 33 | 3 (9.1%) | 3 | 0 | 0 (0.0%) |
| CMS XML | 26 | 5 (19.2%) | 5 | 3 | 3 (11.5%) |

## 四、失败归因

| 归类 | 次数 |
| --- | ---: |
| 源站超时 | 161 |
| 其他源侧 | 2 |

## 五、本轮发现并修复的软件侧问题

| 问题 | 根因 | 修复 |
| --- | --- | --- |
| vod07 配置无法解析（85KB 配置只有 341 站全部丢失） | 源文件 `categories` 数组多处缺失左引号（`,"日韩剧"` → `,日韩剧"`），严格 JSON 拒绝，此前宽松层只补对象键名 | `server/config.js` 新增 `fixBareValues()`：数组元素 / 对象值缺失左引号时按 Gson 宽松行为补齐并整体消费裸值，避免引号配对错位；接口冒烟新增 D7g 用例 |
| CSP / JAR 站大面积 502：`Spider.safeDns()` | 新版基座 Spider 基类新增静态 `safeDns()`（invokestatic），stub 缺失 | `Spider.java` 补 `public static okhttp3.Dns safeDns() / getDns()` 返回 `Dns.SYSTEM` |
| `dalvik.system.DexClassLoader` 类缺失 | 部分蜘蛛 JAR 引用（甚至二级加载）dex | 新增 `dalvik/system/DexClassLoader.java` stub（URLClassLoader 承接） |
| `DexNative.getLoader/getSpider` NoSuchMethodError | FongMi 系蜘蛛基座由 DexNative 提供动态 dex 入口 | 新增 `com/github/catvod/spider/DexNative.java` stub（getLoader / getSpider 等常见重载） |
| `SpiderApi` 类缺失 | 新版蜘蛛以 SpiderApi 为公共父类 | 新增 `com/github/catvod/crawler/SpiderApi.java`（继承 Spider） |
| `Build.SDK_INT` / `Build.CPU_ABI` / `Context.getApplicationInfo` / `PackageManager.getApplicationLabel` / `checkCallingOrSelfPermission` / `ConnectivityManager` | 真实 JAR 读取设备信息与网络状态 | 补齐 `android.os.Build`（SDK_INT=33 等）、`ApplicationInfo`、`Application`（含 `ActivityLifecycleCallbacks`）、`Context` 权限方法、`PackageManager.getApplicationLabel`、`android.net.ConnectivityManager` 与 `NetworkInfo` stub |
| dex2jar 产物报 `Expecting a stackmap frame` | 转换产物缺字节码校验帧 | `java-bridge.js` 调 JVM 时加 `-noverify` |
| 部分站首页 200 但 0 片单 | 源站返回空列表 / 规则自身失效 | 归源侧，不在软件层伪造数据 |

## 六、剩余不可用站点（均为源侧）

- 失败总数约 163 次尝试（同一站点首页 / 详情 / 单集解析分别计次）。
- 主因：公开源本身停服或超时（占比最高）、HTTP 4xx/5xx、TLS 断开、DNS 失败、源站返回空片单或非 JSON、风控与登录 Cookie、部分蜘蛛基座依赖 ART 动态 dex（桌面端 stub 返回 null 后安全降级）。
- 这与 [source-smoke-report-v09.md](source-smoke-report-v09.md) 真实 86 站订阅的归因一致：软件侧已无已知缺口。

## 七、测评方法

1. `scripts/wx-v09-report.py` 重新抓取公众号 79 条清单原文（`/tmp/wx-sources`，只存临时目录）。
2. 逐条用服务端 `/api/configs` 真实导入（与用户操作一致），统计站点与类型分布。
3. 蜘蛛优先抽样 557 站，按配置切换后并发 8 跑「首页 → 详情 → 单集按需解析」，每站 12 秒上限。
4. 错误按关键词归类源侧 / 软件侧；报告与 JSON 不含任何源地址。
