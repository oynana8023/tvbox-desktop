# 参与贡献

感谢你愿意改进 TVBox Desktop。请遵守以下约定，让维护与回归测试都更轻松。

## 开发环境

- Node.js 22+、npm、Python 3.11+
- 依赖安装：`npm install`
- 桌面端启动：`npm start`；仅浏览器调试：`npm run dev`

## 提交前必须通过的门禁

```bash
npm run lint                  # ESLint 0 error / 0 warning
python3 scripts/ci-local.py   # 语法 + ESLint + 装配 + 单元 + 接口 + 引擎
python3 scripts/ui-audit.py   # 若改动 web/ 或样式
python3 scripts/e2e-electron.py   # 若改动 electron/
```

任何版本号变更与打包前，门禁必须全绿。`web/app.js` 由 `web/src/{api,ui,player,shell}.js` 经 `scripts/build-web.py` 装配，请修改源码模块后运行 `npm run build:web`，不要手改产物。

## 代码约定

- 主进程与服务端用 CommonJS；`web/src` 四模块为无框架 IIFE，跨模块注释是装配设计，请按整体产物校验语法。
- 涉及外部响应解析时，必须为流挂 `error` 监听并保证回调幂等结算；不得把未校验的外部 URL 直接交给 `new URL`。
- 涉及大整数 ID（`vod_id` / `id`）时保持字符串精度，避免 `JSON.parse` 破坏 18~19 位雪花 ID。
- 不要向仓库写入真实订阅地址、播放地址、Cookie、Token 或用户数据。

## Issue 与 PR

- 报 Bug 请使用 [Bug 反馈模板](.github/ISSUE_TEMPLATE/bug_report.yml)，附上版本、系统、复现步骤与**应用内运行日志**（设置抽屉 → 一键复制）。请先区分「源站失效/风控」与「客户端缺陷」。
- PR 请说明改动动机、影响范围与验证结果；一次只做一件事，避免无关重构。

## 许可

提交即视为同意以 [MIT License](LICENSE) 发布你的贡献。
