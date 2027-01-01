# 本地门禁报告（ci-local）

> 生成时间：2027-01-01 17:09:53 · 结果：**全绿** · 总耗时 6149ms

| 步骤 | 结果 | 耗时 | 说明 |
| --- | --- | --- | --- |
| 语法检查 node --check | PASS | 281ms | 15 个文件全部通过 |
| ESLint | PASS | 995ms | 0 error / 0 warning |
| 前端模块装配一致性 | PASS | 24ms | web/app.js 与 web/src 四模块逐字节一致 |
| 单元自检 unit-smoke | PASS | 404ms | 单元自检：47/47 通过 |
| 接口冒烟全量用例 (:17893) | PASS | 1641ms | 接口冒烟：145/145 通过 |
| 引擎专项 15 用例 (:17890) | PASS | 2804ms | 引擎专项测评：15/15 通过 |

## 门禁覆盖

1. `node --check`：server/ electron/ web/ 全部业务 JS（不含 vendor 与压缩产物）
2. ESLint：0 error / 0 warning（flat config，drpy2 打包运行时与 vendor 已排除）
2b. 前端装配：build-web --check 逐字节一致
2c. 单元自检：unit-smoke.js（curl 响应解析 / logger 容错 / config 宽松解析 / live 解析 / 服务内部函数 / store 备份 / player 纯函数）
3. 接口冒烟：独立数据目录实例 :17893（含运行日志与安全类 O 组）
4. 引擎专项：独立数据目录实例 :17890，15/15

任何版本号变更与打包前必须全绿；用法：`python3 scripts/ci-local.py --report docs/ci-local.md`
