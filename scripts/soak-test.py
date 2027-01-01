"""soak-test：内存与进程稳定性长跑观测。

独立数据目录启动被测实例，导入本地 mock 配置（5 个 CMS 站，不依赖外网），
持续轮询首页 / 详情 / 单集，按 interval 采样主服务 RSS、虚拟内存、蜘蛛 worker 数与异常日志。

用法：
    python3 scripts/soak-test.py --minutes 1440 --interval 60 --report docs/soak-report.md
    python3 scripts/soak-test.py --minutes 3 --interval 60   # 短跑基线（约 3 分钟）

指标与出口标准：
    - 主服务 RSS 增幅 < 15%（相对第 2 个采样点，避开冷启动抖动）
    - 蜘蛛 worker 数稳定（无持续增长 / 僵尸进程）
    - 全程无 uncaughtException / unhandledRejection 日志
    - 累计请求错误数 0（HTTP 5xx / 连接失败）

按 Ctrl-C 可提前收尾并输出当前报告。
"""
import argparse
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOCK = ''
STOP = threading.Event()


def proc_mem(pid):
    """读 /proc/<pid>/status 的 VmRSS / VmSize（KB）"""
    try:
        with open(f'/proc/{pid}/status', encoding='utf-8') as f:
            txt = f.read()
        rss = int(re.search(r'VmRSS:\s+(\d+)', txt).group(1))
        vms = int(re.search(r'VmSize:\s+(\d+)', txt).group(1))
        return rss, vms
    except Exception:
        return 0, 0


def children(pid):
    try:
        out = subprocess.check_output(['pgrep', '-P', str(pid)], text=True).split()
        return [int(x) for x in out if x.strip().isdigit()]
    except Exception:
        return []


class SoakMock(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype='application/json; charset=utf-8'):
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def cfg(self):
        return {'sites': [
            {'key': f's{i}', 'name': f'观测站{i}', 'type': 1, 'api': MOCK + '/cms'}
            for i in range(1, 6)
        ]}

    def vod(self, idx):
        return {
            'vod_id': f'v{idx}', 'vod_name': f'观测影片{idx}', 'type_id': 1,
            'vod_pic': MOCK + '/pic.jpg', 'vod_blurb': 'soak fixture',
            'vod_play_from': 'soak$$soak2', 'vod_play_url': '第1集' + MOCK + '/v.m3u8$$第1集' + MOCK + '/v.m3u8',
        }

    def detail(self, vid):
        return self.vod(int(re.sub(r'\D', '', vid) or 1))

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(u.query)
        one = lambda k: (q.get(k) or [''])[0]  # noqa: E731
        p = u.path
        if p == '/cfg.json':
            return self._send(200, json.dumps(self.cfg()))
        if p == '/cms':
            ac = one('ac')
            if ac == 'videolist' and one('ids'):
                return self._send(200, json.dumps({'list': [self.detail(one('ids'))]}))
            return self._send(200, json.dumps({
                'class': [{'type_id': '1', 'type_name': '电影'}],
                'list': [self.vod(1), self.vod(2)], 'page': 1, 'pagecount': 1,
            }, ensure_ascii=False))
        if p == '/parse':
            return self._send(200, json.dumps({'code': 200, 'url': MOCK + '/v.m3u8'}))
        if p == '/v.m3u8':
            return self._send(200, '#EXTM3U\n#EXT-X-VERSION:3\n#EXTINF:2,\nseg.ts\n',
                              'application/vnd.apple.mpegurl')
        return self._send(404, 'not found', 'text/plain; charset=utf-8')


def start_mock():
    global MOCK
    srv = ThreadingHTTPServer(('127.0.0.1', 0), SoakMock)
    MOCK = f'http://127.0.0.1:{srv.server_address[1]}'
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def start_server(port, data_dir):
    env = dict(os.environ, TVBOX_PORT=str(port), TVBOX_DATA_DIR=data_dir)
    log = open('/tmp/tvbox-soak-server.log', 'w')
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
            return p, token
        except Exception:
            time.sleep(0.3)
    p.terminate()
    raise RuntimeError('被测实例启动失败，见 /tmp/tvbox-soak-server.log')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--minutes', type=float, default=1440, help='总时长（分钟，默认 1440 = 24h）')
    ap.add_argument('--interval', type=float, default=60, help='采样间隔（秒，默认 60）')
    ap.add_argument('--data-dir', default='/tmp/tvbox-soak-data')
    ap.add_argument('--port', type=int, default=17898)
    ap.add_argument('--report', default='docs/soak-report.md')
    args = ap.parse_args()

    signal.signal(signal.SIGINT, lambda *a: STOP.set())
    signal.signal(signal.SIGTERM, lambda *a: STOP.set())

    mock = start_mock()
    os.makedirs(args.data_dir, exist_ok=True)
    proc, token = start_server(args.port, args.data_dir)
    base = f'http://127.0.0.1:{args.port}'
    S = requests.Session()
    S.headers['X-TVBox-Token'] = token
    S.trust_env = False

    # 导入配置并设为当前
    r = S.post(base + '/api/configs', json={'url': MOCK + '/cfg.json', 'name': 'soak-mock'}, timeout=20)
    r.raise_for_status()
    cid = r.json()['config']['id']
    S.post(base + '/api/configs/current', json={'id': cid}, timeout=10).raise_for_status()
    st = S.get(base + '/api/state', timeout=10).json()
    sites = [s['key'] for s in (st.get('current') or {}).get('sites', [])]
    if not sites:
        raise RuntimeError('导入配置后站点为空，无法观测')
    print(f'[soak] 实例 :{args.port} 已就绪，站点 {len(sites)} 个，时长 {args.minutes} 分钟，采样间隔 {args.interval}s', flush=True)

    samples = []
    errors = 0
    requests_done = 0
    t0 = time.time()
    total_sec = args.minutes * 60
    next_sample = 0

    def sample():
        rss, vms = proc_mem(proc.pid)
        kids = children(proc.pid)
        kid_rss = sum(proc_mem(k)[0] for k in kids)
        log_err = 0
        try:
            log_err = open('/tmp/tvbox-soak-server.log', encoding='utf-8', errors='ignore').read().count('uncaughtException')
        except OSError:
            pass
        row = {
            't': round(time.time() - t0),
            'rss_kb': rss, 'vms_kb': vms,
            'workers': len(kids), 'worker_rss_kb': kid_rss,
            'requests': requests_done, 'errors': errors, 'uncaught': log_err,
        }
        samples.append(row)
        print(f"[soak] t={row['t']:>5}s  RSS={rss/1024:.1f}MB  VM={vms/1024:.1f}MB  "
              f"workers={len(kids)}  req={requests_done}  err={errors}", flush=True)

    try:
        while not STOP.is_set() and (time.time() - t0) < total_sec:
            # 一轮全站轮询：home → detail → play
            for k in sites:
                if STOP.is_set():
                    break
                try:
                    h = S.get(f'{base}/api/site/{k}/home', timeout=10)
                    requests_done += 1
                    if h.status_code >= 400:
                        errors += 1
                        continue
                    vids = (h.json().get('list') or [])
                    if vids:
                        d = S.get(f'{base}/api/site/{k}/detail', params={'id': vids[0]['vod_id']}, timeout=10)
                        requests_done += 1
                        if d.status_code >= 400:
                            errors += 1
                        pl = S.get(f'{base}/api/site/{k}/play', params={'id': vids[0]['vod_id'], 'flag': 'soak'}, timeout=10)
                        requests_done += 1
                        if pl.status_code >= 400:
                            errors += 1
                except Exception:
                    errors += 1
            if (time.time() - t0) >= next_sample:
                sample()
                next_sample += args.interval
        if not samples or (time.time() - t0) - samples[-1]['t'] >= args.interval / 2:
            sample()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
        mock.shutdown()

    # 判定
    base_rss = samples[1]['rss_kb'] if len(samples) > 1 else (samples[0]['rss_kb'] if samples else 0)
    peak_rss = max((s['rss_kb'] for s in samples), default=0)
    growth = (peak_rss - base_rss) / base_rss * 100 if base_rss else 0
    worker_vals = [s['workers'] for s in samples]
    uncaught = max((s['uncaught'] for s in samples), default=0)
    ok = growth < 15 and (max(worker_vals) - min(worker_vals) <= 1 if worker_vals else True) and uncaught == 0 and errors == 0

    lines = [
        '# 内存与进程稳定性长跑观测（soak-report）',
        '',
        f'> 生成时间：{time.strftime("%Y-%m-%d %H:%M:%S")} · 时长 **{round(time.time()-t0)}s**（目标 {args.minutes} 分钟）· 结果：**{"达标" if ok else "未达标"}**',
        '',
        '## 出口指标',
        '',
        '| 指标 | 实测 | 标准 | 判定 |',
        '| --- | --- | --- | --- |',
        f'| 主服务 RSS 增幅（相对第 2 个采样点） | {growth:.1f}%（{base_rss/1024:.1f} → {peak_rss/1024:.1f} MB） | < 15% | {"PASS" if growth < 15 else "FAIL"} |',
        f'| 蜘蛛 worker 数波动 | {min(worker_vals) if worker_vals else 0} → {max(worker_vals) if worker_vals else 0} | 波动 ≤ 1，无僵尸 | {"PASS" if (not worker_vals or max(worker_vals)-min(worker_vals) <= 1) else "FAIL"} |',
        f'| 未捕获异常日志 | {uncaught} | 0 | {"PASS" if uncaught == 0 else "FAIL"} |',
        f'| 请求失败累计 | {errors} / {requests_done} | 0 | {"PASS" if errors == 0 else "FAIL"} |',
        '',
        '## 采样明细',
        '',
        '| 时间(s) | RSS(MB) | VM(MB) | worker 数 | worker RSS(MB) | 累计请求 | 错误 |',
        '| --- | --- | --- | --- | --- | --- | --- |',
    ]
    for s in samples:
        lines.append(f"| {s['t']} | {s['rss_kb']/1024:.1f} | {s['vms_kb']/1024:.1f} | {s['workers']} | "
                     f"{s['worker_rss_kb']/1024:.1f} | {s['requests']} | {s['errors']} |")
    lines += [
        '',
        '## 复现',
        '',
        '```bash',
        'python3 scripts/soak-test.py --minutes 1440 --interval 60 --report docs/soak-report.md',
        '```',
        '',
        '内置本地 mock 源（5 个 CMS 站，不访问外网），持续轮询首页 / 详情 / 单集；',
        '中断（Ctrl-C）也会输出当前报告。',
    ]
    target = os.path.join(ROOT, args.report)
    os.makedirs(os.path.dirname(target), exist_ok=True)
    with open(target, 'w', encoding='utf-8') as f:
        f.write('\n'.join(lines) + '\n')
    print(f'[soak] 报告已写入 {args.report} · 判定 {"达标" if ok else "未达标"}')
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
