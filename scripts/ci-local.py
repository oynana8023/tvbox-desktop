"""ci-local：一键本地门禁。任何版本号变更 / 打包之前先跑一遍，全绿才允许出包。

步骤（任何一步失败立即终止并报告）：
    1. node --check   遍历 server/ electron/ web/（不含 vendor 与压缩产物）
    2. ESLint         npm run lint，要求 0 error 0 warning
    2b. 前端装配      build-web --check，web/app.js 与 web/src 逐字节一致
    2c. 单元自检      unit-smoke.js（纯函数与关键回归点）
    2d. 打包配置防回退 asarUnpack 必含 node_modules / server/runtime / http / cms
    3. 接口冒烟       独立数据目录启动 :17893 实例 → api-smoke.py
    4. 引擎专项       独立数据目录启动 :17890 实例 → engine-smoke.py（15 用例）

用法：
    python3 scripts/ci-local.py                 # 跑全部门禁
    python3 scripts/ci-local.py --skip-lint     # 跳过 lint（不建议）
    python3 scripts/ci-local.py --report docs/ci-local.md

产出：stdout 摘要 + 可选 Markdown 报告（docs/ci-local.md）。
测试实例使用 /tmp 下的独立数据目录，不触碰用户数据；结束自动清理进程。
"""
import argparse
import glob
import os
import subprocess
import sys
import time
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Step:
    def __init__(self, name):
        self.name = name
        self.ok = False
        self.detail = ''
        self.ms = 0


STEPS = []
PROCS = []


class StepFail(Exception):
    pass


def run(cmd, cwd=ROOT, desc='', env_extra=None):
    env = dict(os.environ, **(env_extra or {}))
    r = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, env=env)
    if r.returncode != 0:
        tail = (r.stdout + r.stderr).strip()[-2000:]
        raise StepFail(f"{desc or ' '.join(cmd)} 退出码 {r.returncode}\n{tail}")
    return r


def js_files():
    out = []
    for d in ('server', 'electron'):
        out += glob.glob(os.path.join(ROOT, d, '**', '*.js'), recursive=True)
    out += glob.glob(os.path.join(ROOT, 'web', '*.js'))
    return [p for p in out if 'vendor' not in p and '.min.' not in p]


def start_server(port, data_dir):
    env = dict(os.environ, TVBOX_PORT=str(port), TVBOX_DATA_DIR=data_dir)
    log = open(f'/tmp/tvbox-ci-{port}.log', 'w')
    p = subprocess.Popen(['node', 'server/index.js'], cwd=ROOT, env=env,
                         stdout=log, stderr=subprocess.STDOUT)
    token_file = os.path.join(data_dir, 'api-token')
    for _ in range(50):
        try:
            token = open(token_file).read().strip() if os.path.exists(token_file) else ''
            req = urllib.request.Request(
                f'http://127.0.0.1:{port}/api/state',
                headers={'X-TVBox-Token': token} if token else {})
            urllib.request.urlopen(req, timeout=1).read()
            return p
        except Exception:
            time.sleep(0.3)
    p.terminate()
    raise StepFail(f'测试实例 :{port} 启动失败（见 /tmp/tvbox-ci-{port}.log）')


def stop_all():
    for p in PROCS:
        if p.poll() is None:
            p.terminate()
            try:
                p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                p.kill()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--skip-lint', action='store_true')
    ap.add_argument('--report', default='')
    args = ap.parse_args()
    passed = False
    try:
        # 1. node --check
        t0 = time.time()
        files = js_files()
        for f in files:
            run(['node', '--check', f], desc='node --check')
        mark_step('语法检查 node --check', True,
                  f'{len(files)} 个文件全部通过', time.time() - t0)

        # 2. ESLint
        t0 = time.time()
        if args.skip_lint:
            mark_step('ESLint（跳过）', True, '', time.time() - t0)
        else:
            run(['npx', 'eslint', 'server/', 'electron/', 'web/', '--max-warnings', '0'],
                desc='eslint')
            mark_step('ESLint', True, '0 error / 0 warning', time.time() - t0)

        # 2b. 前端模块装配一致性
        t0 = time.time()
        run([sys.executable, 'scripts/build-web.py', '--check'], desc='build-web --check')
        mark_step('前端模块装配一致性', True, 'web/app.js 与 web/src 四模块逐字节一致', time.time() - t0)

        # 2c. 单元自检（纯函数与关键回归点）
        t0 = time.time()
        r = run(['node', 'scripts/unit-smoke.js'], desc='unit-smoke')
        lines = [l for l in r.stdout.strip().splitlines() if l.strip()]
        okline = next((l for l in lines if '单元自检' in l and '通过' in l), '')
        if not okline or ' 0/' in okline:
            raise StepFail('单元自检未全过：' + ' / '.join(lines[-3:]))
        mark_step('单元自检 unit-smoke', True, okline.strip(), time.time() - t0)

        # 2d. 打包配置防回退（v0.13.1 事故：worker 纯 Node 模式读不了 app.asar，
        #     依赖未解包会启动即崩；这里静态保证关键解包项不被误删）
        t0 = time.time()
        import json as _json
        pkg = _json.load(open(os.path.join(ROOT, 'package.json'), encoding='utf-8'))
        unpack = (pkg.get('build') or {}).get('asarUnpack') or []
        need = ['node_modules/**', 'server/runtime/**/*', 'server/http.js', 'server/cms.js']
        missing = [n for n in need if not any(n == u or n.rstrip('*') == u.rstrip('*') for u in unpack)]
        if missing:
            raise StepFail(f'package.json build.asarUnpack 缺少关键项：{missing}（worker 在打包版会启动即崩）')
        mark_step('打包配置防回退', True, 'asarUnpack 含 node_modules + server/runtime + http/cms', time.time() - t0)

        # 3. 接口冒烟 :17893
        t0 = time.time()
        p = start_server(17893, '/tmp/tvbox-ci-smoke-data')
        PROCS.append(p)
        try:
            r = run([sys.executable, 'scripts/api-smoke.py', '--base', 'http://127.0.0.1:17893'],
                    env_extra={'TVBOX_DATA_DIR': '/tmp/tvbox-ci-smoke-data'})
            lines = [l for l in r.stdout.strip().splitlines() if l.strip()]
            okline = next((l for l in lines if '接口冒烟' in l and '通过' in l), '')
            if not okline or '0 通过' in okline or ' 0/' in okline:
                raise StepFail('接口冒烟未全过：' + ' / '.join(lines[-3:]))
            mark_step('接口冒烟全量用例 (:17893)', True,
                      okline.strip('= '), time.time() - t0)
        finally:
            stop_all()

        # 4. 引擎专项 :17890
        t0 = time.time()
        p = start_server(17890, '/tmp/tvbox-ci-engine-data')
        PROCS.append(p)
        try:
            r = run([sys.executable, 'scripts/engine-smoke.py'],
                    env_extra={'TVBOX_DATA_DIR': '/tmp/tvbox-ci-engine-data'})
            lines = [l for l in r.stdout.strip().splitlines() if l.strip()]
            okline = next((l for l in lines if '15/15' in l), '')
            if not okline:
                raise StepFail('引擎专项未全过：' + ' / '.join(lines[-3:]))
            mark_step('引擎专项 15 用例 (:17890)', True,
                      okline.strip('= '), time.time() - t0)
        finally:
            stop_all()

        passed = True
    except StepFail as e:
        STEPS.append(_mkfail(str(e)))
        stop_all()
    finally:
        stop_all()

    raise SystemExit(report(passed, args.report))


def _mkfail(detail):
    s = Step('（失败步骤）')
    s.ok = False
    s.detail = detail
    s.ms = 0
    return s


def mark_step(name, ok, detail, secs):
    s = Step(name)
    s.ok = ok
    s.detail = detail
    s.ms = int(secs * 1000)
    STEPS.append(s)
    print(f'PASS {name}  ({s.ms}ms)  {detail}')


def report(passed, report_path):
    total_ms = sum(s.ms for s in STEPS)
    print()
    print('========== 本地门禁结果 ==========')
    for s in STEPS:
        mark = 'PASS' if s.ok else 'FAIL'
        first = s.detail.splitlines()[0] if s.detail else ''
        print(f'{mark} {s.name}  ({s.ms}ms)  {first}')
    if not passed:
        print('---------- 失败详情 ----------')
        for s in STEPS:
            if not s.ok and len(s.detail.splitlines()) > 1:
                print(s.detail)
    print(f'========== {"全绿，允许出包" if passed else "未通过，禁止出包"}（总耗时 {total_ms}ms） ==========')
    if report_path:
        lines = [
            '# 本地门禁报告（ci-local）',
            '',
            f'> 生成时间：{time.strftime("%Y-%m-%d %H:%M:%S")} · 结果：**{"全绿" if passed else "未通过"}** · 总耗时 {total_ms}ms',
            '',
            '| 步骤 | 结果 | 耗时 | 说明 |',
            '| --- | --- | --- | --- |',
        ]
        for s in STEPS:
            mark = 'PASS' if s.ok else 'FAIL'
            first = s.detail.splitlines()[0] if s.detail else ''
            lines.append(f'| {s.name} | {mark} | {s.ms}ms | {first} |')
        lines += [
            '',
            '## 门禁覆盖',
            '',
            '1. `node --check`：server/ electron/ web/ 全部业务 JS（不含 vendor 与压缩产物）',
            '2. ESLint：0 error / 0 warning（flat config，drpy2 打包运行时与 vendor 已排除）',
            '2b. 前端装配：build-web --check 逐字节一致',
            '2c. 单元自检：unit-smoke.js（curl 响应解析 / logger 容错 / config 宽松解析 / live 解析 / 服务内部函数 / store 备份 / player 纯函数）',
            '3. 接口冒烟：独立数据目录实例 :17893（含运行日志与安全类 O 组）',
            '4. 引擎专项：独立数据目录实例 :17890，15/15',
            '',
            '任何版本号变更与打包前必须全绿；用法：`python3 scripts/ci-local.py --report docs/ci-local.md`',
        ]
        target = os.path.join(ROOT, report_path)
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, 'w', encoding='utf-8') as f:
            f.write('\n'.join(lines) + '\n')
        print(f'报告已写入 {report_path}')
    return 0 if passed else 1


if __name__ == '__main__':
    main()
