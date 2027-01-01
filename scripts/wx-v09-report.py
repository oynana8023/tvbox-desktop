"""v0.9.0 公众号 79 条清单全量重测：正确率 / 响应速度 / 兼容度 / 软件侧 vs 源侧归因。

用法：
  1) python3 /tmp/wx-fetch.py            # 抓取清单原始文件（只存 /tmp）
  2) TVBOX_WX_PORT=17988 python3 scripts/wx-v09-report.py
报告只写统计与归因，不含任何订阅地址、播放地址或域名。
"""
import concurrent.futures
import json
import os
import re
import statistics
import sys
import time
import traceback
from collections import Counter, defaultdict

import requests

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = int(os.environ.get('TVBOX_WX_PORT', '17988'))
BASE = f'http://127.0.0.1:{PORT}'
DATA = os.environ.get('TVBOX_WX_DATA', '/tmp/wx-v09-data')
FETCH = '/tmp/wx-fetch.json'
OUT_JSON = '/tmp/wx-v09-report.json'
OUT_MD = os.path.join(ROOT, 'docs', 'wx-v09-report.md')
S = requests.Session()
S.trust_env = False
import tvbox_token
tvbox_token.apply_token(S)

URL_RE = re.compile(r'https?://[^\s"\'<>]+', re.I)
HOST_RE = re.compile(r'\b(?:[a-z0-9-]+\.)+[a-z]{2,}\b', re.I)

# 软件侧缺陷特征：栈、桩缺失、模块缺失、脚本语法/运行时错误、工作池异常
SOFT_PAT = re.compile(
    r'NoSuchMethodError|NoSuchFieldError|ClassNotFound|NoClassDefFound|'
    r'Cannot find module|EPIPE|EADDRINUSE|TypeError|ReferenceError|SyntaxError|'
    r'Unexpected token|Unexpected end of input|is not a function|is not defined|'
    r'Cannot read propert|内部错误|worker|spider-worker|java-bridge|dex2jar|'
    r'返回非 JSON|JSON\.parse|ECONNRESET.*socket hang up|spawnSync', re.I)
# 源侧特征
SRC_PAT = re.compile(
    r'timed? ?out|timeout|ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|'
    r'SSL|TLS|CERTIFICATE|certificate|403|404|502|503|504|401|429|'
    r'Forbidden|Not Found|Bad Gateway|Gateway Timeout|Unauthorized|Too Many Requests|'
    r'登录|cookie|风控|验证码|签名|失效|空内容|非 JSON|HTML|challenge|'
    r'DNS|网络不可达|连接超时|读取超时|拒绝连接|RemoteDisconnected|Connection reset',
    re.I)


def sanitize(text):
    text = URL_RE.sub('<url>', str(text or ''))
    return HOST_RE.sub('<host>', text)


def classify(err):
    e = str(err or '')
    if not e:
        return 'unknown'
    if SOFT_PAT.search(e):
        return 'software'
    if SRC_PAT.search(e):
        return 'source'
    return 'other'


def api(path, method='GET', body=None, timeout=20, params=None):
    kwargs = {'timeout': timeout}
    if body is not None:
        kwargs['json'] = body
    if params is not None:
        kwargs['params'] = params
    r = S.request(method, BASE + path, **kwargs)
    return r


def state():
    return json.load(open(os.path.join(DATA, 'state.json'), encoding='utf-8'))


def current_sites():
    st = state()
    cfg = next((c for c in st.get('configs', []) if c.get('id') == st.get('currentId')), None)
    return cfg or {}


def pct(a, b):
    return round(100.0 * a / b, 1) if b else 0.0


def stats(vals):
    if not vals:
        return {'count': 0, 'p50': 0, 'p90': 0, 'max': 0}
    v = sorted(vals)
    return {
        'count': len(v),
        'p50': round(statistics.median(v), 1),
        'p90': round(v[min(len(v) - 1, int(len(v) * 0.9))], 1),
        'max': round(v[-1], 1),
    }


def probe_site(item):
    """单站走 首页 → 详情 → 单集解析，记录每一步耗时与失败归因。"""
    key, kind, vod_idx = item['key'], item['kind'], item['vod']
    out = {'vod': vod_idx, 'key': key, 'kind': kind, 'home': None, 'detail': None, 'play': None}

    t0 = time.time()
    try:
        r = api(f'/api/site/{requests.utils.quote(key, safe="")}/home', timeout=12)
        ms = round((time.time() - t0) * 1000)
        data = r.json() if r.ok else {}
        vids = data.get('videos') or []
        ok = r.ok and len(vids) > 0
        out['home'] = {'ok': ok, 'ms': ms, 'status': r.status_code, 'count': len(vids),
                       'classes': len(data.get('classes') or []),
                       'err': sanitize(data.get('error'))[:160] if not ok else ''}
        if not ok:
            return out
    except Exception as e:
        out['home'] = {'ok': False, 'ms': round((time.time() - t0) * 1000), 'status': 0,
                       'count': 0, 'classes': 0, 'err': sanitize(str(e))[:160]}
        return out

    vid = vids[0]
    vid_id = vid.get('vod_id') or ''
    if not vid_id:
        out['detail'] = {'ok': False, 'ms': 0, 'status': 0, 'eps': 0, 'err': '首页视频缺少 vod_id'}
        return out

    t0 = time.time()
    try:
        r = api(f'/api/site/{requests.utils.quote(key, safe="")}/detail',
                params={'id': vid_id}, timeout=12)
        ms = round((time.time() - t0) * 1000)
        data = r.json() if r.ok else {}
        sources = data.get('sources') or []
        eps = sum(len(s.get('episodes') or []) for s in sources)
        ok = r.ok and eps > 0
        out['detail'] = {'ok': ok, 'ms': ms, 'status': r.status_code, 'eps': eps,
                         'err': sanitize(data.get('error'))[:160] if not ok else ''}
        if not ok:
            return out
    except Exception as e:
        out['detail'] = {'ok': False, 'ms': round((time.time() - t0) * 1000), 'status': 0,
                         'eps': 0, 'err': sanitize(str(e))[:160]}
        return out

    ep = next((e for s in sources for e in (s.get('episodes') or []) if e.get('url')), None)
    if not ep:
        return out
    t0 = time.time()
    try:
        r = api(f'/api/site/{requests.utils.quote(key, safe="")}/play', method='POST',
                body={'flag': (sources[0] or {}).get('name') or '', 'id': ep['url']}, timeout=12)
        ms = round((time.time() - t0) * 1000)
        data = r.json() if r.ok else {}
        ok = r.ok and bool(data.get('url'))
        out['play'] = {'ok': ok, 'ms': ms, 'status': r.status_code,
                       'err': sanitize(data.get('error'))[:160] if not ok else ''}
    except Exception as e:
        out['play'] = {'ok': False, 'ms': round((time.time() - t0) * 1000), 'status': 0,
                       'err': sanitize(str(e))[:160]}
    return out


def main():
    fetched = json.load(open(FETCH, encoding='utf-8'))
    vod_items = [x for x in fetched if x['kind'] == 'vod']
    live_items = [x for x in fetched if x['kind'] == 'live']
    assert len(vod_items) == 66 and len(live_items) == 13

    ready = api('/api/state', timeout=5)
    assert ready.ok, '测评服务未就绪'
    try:
        runtime = api('/api/runtime/status', timeout=20).json()
    except Exception as e:
        runtime = {'error': sanitize(str(e))[:160]}

    configs = []
    samples_by_cfg = []
    errors = []

    # 阶段一：串行导入全部配置，记录各配置的站点快照（避免探测期间 current 被切换）
    for item in vod_items:
        idx = item['idx']
        rec = {'vod': idx, 'fetch_status': item['status'], 'fetch_bytes': item['bytes'],
               'fetch_error': sanitize(item.get('error', ''))[:160]}
        if item['status'] != 200 or not item['bytes']:
            rec['import'] = {'ok': False, 'reason': '源站不可访问'}
            configs.append(rec)
            continue

        t0 = time.time()
        try:
            r = api('/api/configs', method='POST',
                    body={'url': item['url'], 'name': f'vod{idx:02d}'}, timeout=25)
            ms = round((time.time() - t0) * 1000)
            if not r.ok:
                raise RuntimeError(r.json().get('error') or f'HTTP {r.status_code}')
            rec_cfg = r.json()['config']
            cid, sites = rec_cfg['id'], rec_cfg.get('sites') or []
            counts = rec_cfg.get('counts') or {}
            kinds = Counter(s.get('kind') or 'cms' for s in sites)
            rec['import'] = {'ok': True, 'ms': ms, 'sites': len(sites),
                             'counts': counts, 'kinds': dict(kinds)}
            # 抽样：蜘蛛优先，每类最多 4 站；CMS 最多 2 站
            by_kind = defaultdict(list)
            for s in sites:
                if s.get('supported') is False:
                    continue
                by_kind[s.get('kind') or 'cms'].append(s)
            samples = []
            for k, lst in by_kind.items():
                cap = 2 if k == 'cms' else 4
                for s in lst[:cap]:
                    samples.append({'vod': idx, 'key': s['key'], 'kind': k})
            samples_by_cfg.append((cid, samples))
        except Exception as e:
            rec['import'] = {'ok': False, 'ms': round((time.time() - t0) * 1000),
                             'reason': sanitize(str(e))[:200], 'class': classify(e)}
        configs.append(rec)
        if idx % 10 == 0:
            print(f'[import] vod{idx:02d} configs={len(configs)}', flush=True)

    print(f'[import done] configs={len(configs)} groups={len(samples_by_cfg)}', flush=True)

    # 阶段二：逐份切换为当前配置，并发探测该配置的抽样站点
    results = []
    total_samples = sum(len(s) for _, s in samples_by_cfg)
    done = 0
    for cid, samples in samples_by_cfg:
        if not samples:
            continue
        try:
            sw = api('/api/configs/current', method='POST', body={'id': cid}, timeout=10)
            if not sw.ok:
                raise RuntimeError('切换当前配置失败')
        except Exception as e:
            errors.append(f'switch {cid}: {sanitize(str(e))[:200]}')
            continue
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
            futs = [ex.submit(probe_site, s) for s in samples]
            for f in concurrent.futures.as_completed(futs):
                try:
                    results.append(f.result())
                except Exception as e:
                    errors.append(sanitize(traceback.format_exc())[:400])
                done += 1
        if done % 50 < 8:
            print(f'[probe] {done}/{total_samples}', flush=True)
    print(f'[probe done] {done}/{total_samples}', flush=True)

    report = {
        'generated_at': time.strftime('%Y-%m-%d %H:%M:%S'),
        'runtime': runtime,
        'fetch': {'vod_total': 66, 'vod_ok': sum(1 for x in vod_items if x['status'] == 200 and x['bytes']),
                  'live_total': 13, 'live_ok': sum(1 for x in live_items if x['status'] == 200 and x['bytes'])},
        'configs': configs,
        'samples': results,
        'errors': errors,
    }
    json.dump(report, open(OUT_JSON, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)

    # ---- 汇总 ----
    imp_ok = [c for c in configs if c['import'].get('ok')]
    imp_fail = [c for c in configs if not c['import'].get('ok') and c['fetch_status'] == 200]
    all_sites = sum(c['import'].get('sites', 0) for c in imp_ok)
    kind_totals = Counter()
    for c in imp_ok:
        kind_totals.update(c['import'].get('kinds') or {})

    home_ok = [r for r in results if (r['home'] or {}).get('ok')]
    detail_ok = [r for r in results if (r['detail'] or {}).get('ok')]
    play_ok = [r for r in results if (r['play'] or {}).get('ok')]
    full_ok = [r for r in results if (r['home'] or {}).get('ok') and (r['detail'] or {}).get('ok')
               and (r['play'] or {}).get('ok')]

    fail_msgs = []
    for r in results:
        for stage in ('home', 'detail', 'play'):
            d = r[stage]
            if d and not d.get('ok') and d.get('err'):
                fail_msgs.append((stage, r['kind'], classify(d['err']), d['err']))
    cls = Counter(x[2] for x in fail_msgs)

    summary = {
        'fetch_vod': f"{report['fetch']['vod_ok']}/{66}",
        'fetch_live': f"{report['fetch']['live_ok']}/13",
        'import_ok': f"{len(imp_ok)}/60 可访问",
        'import_fail_software': sum(1 for c in imp_fail if c['import'].get('class') == 'software'),
        'sites_total': all_sites,
        'kind_totals': dict(kind_totals),
        'samples': len(results),
        'home': f'{len(home_ok)}/{len(results)} ({pct(len(home_ok), len(results))}%)',
        'detail': f'{len(detail_ok)}/{len(home_ok)} ({pct(len(detail_ok), len(home_ok))}%)',
        'play': f'{len(play_ok)}/{len(detail_ok)} ({pct(len(play_ok), len(detail_ok))}%)',
        'full': f'{len(full_ok)}/{len(results)} ({pct(len(full_ok), len(results))}%)',
        'ms_home': stats([r['home']['ms'] for r in results if r['home']]),
        'ms_detail': stats([r['detail']['ms'] for r in detail_ok]),
        'ms_play': stats([r['play']['ms'] for r in play_ok]),
        'ms_import': stats([c['import']['ms'] for c in imp_ok]),
        'error_classes': dict(cls),
        'software_errors': [{'stage': a, 'kind': b, 'err': d} for a, b, c, d in fail_msgs if c == 'software'][:40],
    }
    json.dump(summary, open('/tmp/wx-v09-summary.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
