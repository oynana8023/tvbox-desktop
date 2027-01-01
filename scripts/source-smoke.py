"""真实公开源冒烟测试：兼容性 / 播放性 / 流畅性 / 响应时长 / 广告与内容纯洁度。

用法：
    python3 scripts/source-smoke.py --base http://127.0.0.1:17892 \
        --config /path/to/some-public-config.json [--config ...] \
        --limit 40 --workers 8 --report docs/source-smoke.md --json-out /tmp/smoke.json

脚本只验证协议与链路：每个站点依次走 首页 → 分类（首页无片时）→ 搜索 → 详情 → 解析 → 播放列表
→ 首块分片（只读前 --read-kb KB 估算吞吐），不下载正片。订阅文件由调用者通过 --config /
--config-url 传入，不写进仓库；报告与 JSON 里也不记录任何订阅地址、播放地址或域名。
"""
import argparse
import concurrent.futures
import json
import math
import os
import re
import sys
import threading
import time
import urllib.parse

import requests

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36'
UNSAFE = re.compile(r'福利|伦理|写真|色情|情色|成人|里番|无码|有码|偷拍|自拍|三级|禁片|约炮|裸聊|嫩模|av|porn|jav|18禁|18\+', re.I)
PROMO = re.compile(r'最新地址|永久地址|备用地址|发布页|请收藏|收藏本站|本站地址|网址发布|加QQ群|QQ群|加群|微信群|微信公众号|公众号|关注微信|商务合作|广告合作|免费观看|资源网|博彩|赌博', re.I)
URLRE = re.compile(r'https?://[^\s，。,；;]+|www\.[^\s，。,；;]+|[a-z0-9-]+\.(?:com|net|org|cc|tv|vip|xyz|top|club|me|la|io|app|cn|info|pro)(?:/[^\s，。,；;]*)?', re.I)
AD_PATH = re.compile(r'/(ad|ads|adv|advert|advertise|guanggao|gg|sponsor|promo)(?=[/_.-]|$)', re.I)

BASE = 'http://127.0.0.1:17892'
ARGS = None
LOCAL = threading.local()


def sess():
    s = getattr(LOCAL, 's', None)
    if s is None:
        s = requests.Session()
        s.headers['User-Agent'] = UA
        import tvbox_token
        tvbox_token.apply_token(s)
        LOCAL.s = s
    return s


def scrub(msg):
    """报告里不出现任何地址或域名。"""
    s = re.sub(r'https?://\S+', '<url>', str(msg or ''))
    s = re.sub(r'\b[a-z0-9-]+(?:\.[a-z0-9-]+)+(?::\d+)?\b', '<host>', s, flags=re.I)
    return s[:160]


def err_type(msg):
    m = str(msg or '')
    if re.search(r'timeout|timed out|超时', m, re.I):
        return '超时'
    if re.search(r'ENOTFOUND|EAI_AGAIN|getaddrinfo|DNS', m, re.I):
        return 'DNS 失败'
    if re.search(r'ECONNREFUSED|ECONNRESET|socket hang up|disconnected|EPIPE', m, re.I):
        return '连接中断'
    if re.search(r'TLS|SSL|certificate|证书', m, re.I):
        return 'TLS 失败'
    if re.search(r'HTTP \d{3}|返回 HTTP', m):
        x = re.search(r'HTTP (\d{3})', m)
        return 'HTTP ' + x.group(1)
    if re.search(r'解析失败|解析接口|没有可用的 JSON 解析器|不是直链', m):
        return '解析器失败'
    if re.search(r'Unexpected token|Invalid JSON|JSON\.parse|不是 JSON|不是合法 JSON', m, re.I):
        return '数据格式异常'
    if re.search(r'空|empty', m, re.I):
        return '空响应'
    return '其他'


def api(path, timeout=None, **kw):
    t = timeout or ARGS.timeout
    return sess().get(BASE + path, timeout=t, **kw)


def api_json(path, method='GET', body=None, timeout=None):
    t = timeout or ARGS.timeout
    if method == 'POST':
        r = sess().post(BASE + path, json=body, timeout=t)
    else:
        r = sess().get(BASE + path, timeout=t)
    try:
        return r.status_code, r.json()
    except Exception:  # noqa: BLE001
        return r.status_code, {}


def import_config(label, text=None, url=None):
    t0 = time.time()
    body = {'name': label}
    if url:
        body['url'] = url
    else:
        body['text'] = text
    try:
        code, j = api_json('/api/configs', method='POST', body=body, timeout=max(30, ARGS.timeout * 2))
    except Exception as e:  # noqa: BLE001
        return None, '请求失败：' + err_type(e), int((time.time() - t0) * 1000)
    ms = int((time.time() - t0) * 1000)
    if code != 200 or not j.get('ok'):
        return None, scrub(j.get('error') or f'HTTP {code}'), ms
    return j['config'], None, ms


def clear_configs():
    code, st = api_json('/api/state')
    for c in st.get('configs', []):
        api_json('/api/configs/' + urllib.parse.quote(c['id'], safe=''), method='DELETE')


# ---------- 广告数据 ----------
def norm_ads(ads):
    out = []
    for raw in ads or []:
        s = str(raw or '').strip()
        if not s:
            continue
        try:
            has_scheme = bool(re.match(r'^https?://', s, re.I))
            if has_scheme or re.match(r'^[\w.-]+\.[a-z]{2,}(:\d+)?(/.*)?$', s, re.I):
                u = urllib.parse.urlsplit(s if has_scheme else 'http://' + s)
                host = (u.hostname or '').lower()
                path = (u.path + ('?' + u.query if u.query else '')).lower() if u.path and u.path != '/' else ''
            else:
                host, path = s.lower(), ''
        except Exception:  # noqa: BLE001
            host, path = s.lower(), ''
        if host:
            out.append((host, path))
    return out


def host_is_ad(hostname, full_lower, entries):
    h = (hostname or '').lower()
    for host, path in entries:
        if re.match(r'^\d+\.\d+\.\d+\.\d+$', host):
            if h == host:
                return True
            continue
        if h == host or h.endswith('.' + host):
            if not path or path in full_lower:
                return True
    return False


def probe_ad_block(entries):
    """取订阅 ads 里的第一个域名，请求代理层，期望 204 + x-tvbox-adblock=1。"""
    if not entries:
        return None
    host = entries[0][0]
    if not re.match(r'^[\w.-]+$', host):
        return None
    t = time.time()
    try:
        r = api('/api/proxy?url=' + urllib.parse.quote(f'http://{host}/__smoke_ad__.js', safe=''), timeout=8)
        ok = r.status_code == 204 and r.headers.get('x-tvbox-adblock') == '1'
        return {'ok': ok, 'ms': int((time.time() - t) * 1000)}
    except Exception as e:  # noqa: BLE001
        return {'ok': False, 'ms': int((time.time() - t) * 1000), 'err': err_type(e)}


# ---------- 简介净化检测（规则与 web/app.js cleanContent 同步） ----------
def clean_intro(text):
    raw = str(text or '').strip()
    if not raw:
        return raw
    parts = re.split(r'(?<=[。！？!?])|\n', raw)
    kept = []
    for part in parts:
        t = part.strip()
        if not t or PROMO.search(t):
            continue
        cleaned = URLRE.sub('', t)
        cleaned = re.sub(r'\s{2,}', ' ', cleaned).strip()
        if len(cleaned) >= 2:
            kept.append(cleaned)
    out = ''.join(kept).strip()
    return out if len(out) >= 10 else raw


def promo_state(text):
    """返回 (原始是否含推广, 净化后是否仍残留推广)。"""
    raw = str(text or '')
    if not raw.strip():
        return False, False
    has = bool(PROMO.search(raw) or URLRE.search(raw))
    if not has:
        return False, False
    cleaned = clean_intro(raw)
    left = bool(PROMO.search(cleaned) or URLRE.search(cleaned))
    return True, left


# ---------- 单站探测 ----------
def first_uri(text):
    for line in text.splitlines():
        s = line.strip()
        if s and not s.startswith('#'):
            return s
    return ''


def probe_site(cfg_label, cfg, site):
    label = cfg_label
    key_q = urllib.parse.quote(site['key'], safe='')
    rec = {
        'config': label, 'key': site['key'], 'name': site['name'], 'kind': site['kind'],
        'home': '', 'classes': 0, 'videos': 0, 'category': '—', 'search': '—',
        'detail': '', 'sources': 0, 'episodes': 0, 'playUrl': '—',
        'resolve': '', 'parser': '', 'playlist': '', 'variants': 0, 'segments': 0,
        'adsRemoved': 0, 'adsLeft': 0, 'adpath': 0, 'promo': '', 'promoLeft': False,
        'segment': '', 'segBytes': 0, 'ttfb': 0, 'kbps': 0, 'ms': {}, 'note': '',
        'ok': False,
    }
    t_all = time.time()
    try:
        # 1) 首页
        t = time.time()
        code, home = api_json(f'/api/site/{key_q}/home')
        rec['ms']['home'] = int((time.time() - t) * 1000)
        if code != 200:
            rec['home'] = '失败'
            rec['note'] = err_type(home.get('error') or f'HTTP {code}')
            return rec
        rec['home'] = 'OK'
        rec['classes'] = len(home.get('classes') or [])
        videos = home.get('videos') or []
        rec['videos'] = len(videos)

        # 2) 首页没有片时走分类接口
        if not videos and home.get('classes'):
            t = time.time()
            cid = urllib.parse.quote(str(home['classes'][0].get('type_id', '')), safe='')
            ccode, cat = api_json(f'/api/site/{key_q}/category?t={cid}&pg=1')
            rec['ms']['category'] = int((time.time() - t) * 1000)
            if ccode == 200 and cat.get('videos'):
                rec['category'] = 'OK'
                videos = cat['videos']
                rec['videos'] = len(videos)
            else:
                rec['category'] = '失败'
                rec['note'] = '分类无数据：' + err_type(cat.get('error') or f'HTTP {ccode}')
                return rec
        if not videos:
            rec['note'] = '首页无数据'
            return rec
        v0 = videos[0]
        vid = str(v0.get('vod_id', ''))
        vname = str(v0.get('vod_name') or '').strip()

        # 3) 搜索
        if vname:
            wd = re.sub(r'\s+', '', vname)[:4] or vname
            t = time.time()
            scode, sr = api_json(f'/api/site/{key_q}/search?wd=' + urllib.parse.quote(wd, safe=''))
            rec['ms']['search'] = int((time.time() - t) * 1000)
            if scode == 200:
                rec['search'] = f'OK({len(sr.get("videos") or [])})'
            else:
                rec['search'] = '失败'

        # 4) 详情
        t = time.time()
        dcode, d = api_json(f'/api/site/{key_q}/detail?id=' + urllib.parse.quote(vid, safe=''))
        rec['ms']['detail'] = int((time.time() - t) * 1000)
        if dcode != 200 or not d.get('sources'):
            rec['detail'] = '失败'
            rec['note'] = err_type(d.get('error') or '无播放线路')
            return rec
        rec['detail'] = 'OK'
        rec['sources'] = len(d['sources'])
        src0 = d['sources'][0]
        eps = src0.get('episodes') or []
        rec['episodes'] = len(eps)
        if not eps:
            rec['note'] = '线路无剧集'
            return rec
        play_url = eps[0].get('url') or ''
        flag = src0.get('name') or ''
        rec['playUrl'] = 'm3u8' if re.search(r'\.m3u8|/m3u8', play_url, re.I) else ('http' if play_url.startswith('http') else '其他')

        # 简介纯洁度
        content = str(d.get('vod_content') or '')
        if content:
            has, left = promo_state(content)
            rec['promo'] = '含推广' if has else '干净'
            rec['promoLeft'] = left
        else:
            rec['promo'] = '无简介'

        # 5) 解析
        t = time.time()
        rcode, rj = api_json('/api/resolve', method='POST', body={'siteKey': site['key'], 'url': play_url, 'flag': flag}, timeout=max(20, ARGS.timeout))
        rec['ms']['resolve'] = int((time.time() - t) * 1000)
        if rcode != 200 or not rj.get('url'):
            rec['resolve'] = '失败'
            rec['note'] = err_type(rj.get('error') or f'HTTP {rcode}')
            return rec
        rec['resolve'] = 'OK'
        rec['parser'] = '直链' if not rj.get('parser') else '解析器'
        media = rj['url']

        # 6) 播放列表（经代理，检查净化）
        t = time.time()
        pr = api('/api/proxy?url=' + urllib.parse.quote(media, safe=''), timeout=max(20, ARGS.timeout), stream=True)
        ct = (pr.headers.get('content-type') or '').lower()
        rec['ms']['playlist'] = int((time.time() - t) * 1000)
        ads_removed = int(pr.headers.get('x-tvbox-ads', '0') or 0)

        if pr.status_code != 200:
            pr.close()
            rec['playlist'] = '失败'
            rec['note'] = err_type('HTTP ' + str(pr.status_code))
            return rec

        # 直链视频（mp4 等）直接当分片测
        if 'text' not in ct and 'mpegurl' not in ct and (ct.startswith('video/') or ct.startswith('application/octet-stream')) and not re.search(r'\.m3u8', media, re.I):
            pr.close()
            rec['playlist'] = 'OK(直链)'
            rec['segments'] = 1
            seg_url = '/api/proxy?url=' + urllib.parse.quote(media, safe='')
        else:
            chunks = []
            got = 0
            for chunk in pr.iter_content(16384):
                chunks.append(chunk)
                got += len(chunk)
                if got >= 512 * 1024:
                    break
            pr.close()
            body = b''.join(chunks).decode('utf-8', 'replace')
            if '#EXTM3U' not in body:
                rec['playlist'] = '失败'
                rec['note'] = '不是 m3u8'
                return rec
            rec['playlist'] = 'OK(m3u8)'
            rec['adsRemoved'] = ads_removed
            uri = first_uri(body)
            if '#EXT-X-STREAM-INF' in body and uri:
                rec['variants'] = body.count('#EXT-X-STREAM-INF')
                vr = api(uri if uri.startswith('/api/') else '/api/proxy?url=' + urllib.parse.quote(uri, safe=''), timeout=max(20, ARGS.timeout), stream=True)
                vbody = vr.content[:512 * 1024].decode('utf-8', 'replace') if vr.status_code == 200 else ''
                rec['adsRemoved'] += int(vr.headers.get('x-tvbox-ads', '0') or 0)
                vr.close()
                uri = first_uri(vbody)
                body = vbody
                if '#EXTM3U' not in vbody:
                    rec['note'] = '子清单不可读'
                    return rec
            seg_lines = [l.strip() for l in body.splitlines() if l.strip() and not l.strip().startswith('#')]
            rec['segments'] = len(seg_lines)
            entries = cfg.get('_adEntries') or []
            left = adpath = 0
            for s in seg_lines:
                raw = urllib.parse.parse_qs(urllib.parse.urlsplit(s).query).get('url', [s])[0]
                try:
                    u = urllib.parse.urlsplit(raw)
                    host = (u.hostname or '').lower()
                except Exception:  # noqa: BLE001
                    host, u = '', None
                if not host:
                    continue
                if entries and host_is_ad(host, raw.lower(), entries):
                    left += 1
                if u and AD_PATH.search(u.path or ''):
                    adpath += 1
            rec['adsLeft'] = left
            rec['adpath'] = adpath
            if not uri:
                rec['segment'] = '失败'
                rec['note'] = '清单无分片'
                return rec
            seg_url = uri if uri.startswith('/api/') else '/api/proxy?url=' + urllib.parse.quote(uri, safe='')
            if seg_url.startswith('/api/') and not seg_url.startswith('/api/proxy'):
                seg_url = BASE + seg_url
            elif not seg_url.startswith('http'):
                seg_url = BASE + seg_url

        # 7) 分片：读前 --read-kb KB，测 TTFB 与吞吐
        t0 = time.time()
        sr = sess().get(seg_url, timeout=max(20, ARGS.timeout), stream=True)
        ttfb = int((time.time() - t0) * 1000)
        bytes_read = 0
        t1 = time.time()
        for chunk in sr.iter_content(32768):
            bytes_read += len(chunk)
            if bytes_read >= ARGS.read_kb * 1024:
                break
        dt = max(0.001, time.time() - t1)
        sr.close()
        rec['ttfb'] = ttfb
        rec['segBytes'] = bytes_read
        rec['ms']['segment'] = int((time.time() - t0) * 1000)
        if sr.status_code in (200, 206) and bytes_read > 0:
            rec['segment'] = 'OK'
            rec['kbps'] = int(bytes_read / 1024 / dt)
            rec['ok'] = True
        else:
            rec['segment'] = '失败'
            rec['note'] = f'分片 HTTP {sr.status_code}'
    except Exception as e:  # noqa: BLE001
        tag = err_type(e)
        rec['note'] = (rec['note'] + ' | ' if rec['note'] else '') + tag
        if not rec['home']:
            rec['home'] = '失败'
    finally:
        rec['ms']['total'] = int((time.time() - t_all) * 1000)
    return rec


# ---------- 统计 ----------
def pct(values, p):
    if not values:
        return 0
    vals = sorted(values)
    k = max(0, min(len(vals) - 1, int(math.ceil(p / 100 * len(vals))) - 1))
    return vals[k]


def pct_row(values):
    if not values:
        return '—'
    return f'{pct(values, 50)} / {pct(values, 90)} / {max(values)}'


def speed_tier(kbps):
    if kbps >= 1024:
        return '流畅'
    if kbps >= 400:
        return '可看'
    return '偏慢'


# ---------- 报告 ----------
def build_report(summaries, records, started, elapsed):
    lines = []
    lines.append('# 真实公开源冒烟测试报告\n')
    lines.append(f'> 生成时间：{time.strftime("%Y-%m-%d %H:%M:%S")} · 总用时约 {elapsed} 秒 · 并发 {ARGS.workers}\n')
    lines.append('口径：每个订阅依次走 首页 → 分类（首页无片时）→ 搜索 → 详情 → 解析 → 播放列表净化 → 首块分片；分片只读前 '
                 f'{ARGS.read_kb}KB 估算吞吐。报告不记录任何订阅地址、播放地址或域名；站点名仅用于定位。\n')
    ok = [r for r in records if r['ok']]
    home_ok = [r for r in records if r['home'] == 'OK']
    detail_ok = [r for r in records if r['detail'] == 'OK']
    resolve_ok = [r for r in records if r['resolve'] == 'OK']
    lines.append('## 一、兼容性与可播性总览\n')
    lines.append('| 源 | 形式 | 站点数 | CMS | 探测 | 首页 OK | 搜索 OK | 详情 OK | 解析 OK | 列表 OK | 分片 OK | 全链路 OK | 导入耗时 |')
    lines.append('| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
    for s in summaries:
        if s.get('error'):
            lines.append(f'| {s["label"]} | {s.get("form", "单仓")} | - | - | - | - | - | - | - | - | - | 导入失败：{s["error"]} | - |')
            continue
        rs = [r for r in records if r['config'] == s['label']]
        n = len(rs)
        cnt = lambda f: sum(1 for r in rs if f(r))  # noqa: E731
        lines.append(
            f'| {s["label"]} | {s.get("form", "单仓")} | {s["counts"].get("sites", 0)} | {s["counts"].get("supported", 0)} | {n} | '
            f'{cnt(lambda r: r["home"] == "OK")} | {cnt(lambda r: r["search"].startswith("OK"))} | {cnt(lambda r: r["detail"] == "OK")} | '
            f'{cnt(lambda r: r["resolve"] == "OK")} | {cnt(lambda r: r["playlist"].startswith("OK"))} | {cnt(lambda r: r["segment"] == "OK")} | '
            f'{cnt(lambda r: r["ok"])} | {s["import_ms"]}ms |'
        )
    lines.append(f'\n合计探测 {len(records)} 个站点：首页可用 {len(home_ok)}，详情可用 {len(detail_ok)}，解析可用 {len(resolve_ok)}，全链路可播 {len(ok)}（{round(len(ok) / max(1, len(records)) * 100)}%）。\n')

    lines.append('## 二、响应时长（毫秒，p50 / p90 / 最大）\n')
    lines.append('| 阶段 | 样本 | p50 / p90 / 最大 | 说明 |')
    lines.append('| --- | ---: | --- | --- |')
    stage_meta = [
        ('home', '首页', lambda r: r['home'] == 'OK'),
        ('category', '分类', lambda r: r['category'] == 'OK'),
        ('search', '搜索', lambda r: r['search'].startswith('OK')),
        ('detail', '详情', lambda r: r['detail'] == 'OK'),
        ('resolve', '解析', lambda r: r['resolve'] == 'OK'),
        ('playlist', '播放列表（净化）', lambda r: r['playlist'].startswith('OK')),
        ('segment', '分片（首字节+读取）', lambda r: r['segment'] == 'OK'),
        ('total', '单站全链路', lambda r: r['ok']),
    ]
    for k, name, pred in stage_meta:
        vals = [r['ms'][k] for r in records if r['ms'].get(k) is not None and pred(r)]
        lines.append(f'| {name} | {len(vals)} | {pct_row(vals)} | 仅成功样本 |')
    fail_vals = [r['ms'].get('total', 0) for r in records if not r['ok']]
    lines.append(f'| 失败站等待 | {len(fail_vals)} | {pct_row(fail_vals)} | 含超时与报错 |')
    lines.append('')

    lines.append('## 三、播放流畅度\n')
    lines.append('分片吞吐按读取速度分级：≥1024 KB/s 流畅，≥400 KB/s 可看，其余偏慢。\n')
    kbps = [r['kbps'] for r in ok if r['kbps'] > 0]
    if kbps:
        lines.append(f'- 样本 {len(kbps)} 个：中位 {pct(kbps, 50)} KB/s，p10 {pct(kbps, 10)} KB/s，p90 {pct(kbps, 90)} KB/s')
        tiers = {t: sum(1 for k in kbps if speed_tier(k) == t) for t in ('流畅', '可看', '偏慢')}
        lines.append(f'- 分级：流畅 {tiers["流畅"]}，可看 {tiers["可看"]}，偏慢 {tiers["偏慢"]}')
        lines.append(f'- 首字节 TTFB 中位 {pct([r["ttfb"] for r in ok if r["ttfb"] > 0], 50)} ms')
    else:
        lines.append('- 没有取得可用的吞吐样本')
    lines.append('')

    lines.append('## 四、广告与内容纯洁度\n')
    lines.append('| 源 | 广告域名 | 过滤规则 | 解析器 | ads 域名拦截 | m3u8 删除片段 | 残留广告分片 | 疑似广告路径 | 简介含推广 | 净化后残留 |')
    lines.append('| --- | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |')
    for s in summaries:
        if s.get('error'):
            continue
        rs = [r for r in records if r['config'] == s['label']]
        net = s.get('network') or {}
        ab = s.get('adblock')
        abtxt = '—' if ab is None else ('拦截成功' if ab.get('ok') else '未拦截')
        lines.append(
            f'| {s["label"]} | {net.get("ads", 0)} | {net.get("rules", 0)} | {net.get("parses", 0)} | {abtxt} | '
            f'{sum(r["adsRemoved"] for r in rs)} | {sum(r["adsLeft"] for r in rs)} | {sum(r["adpath"] for r in rs)} | '
            f'{sum(1 for r in rs if r["promo"] == "含推广")} | {sum(1 for r in rs if r["promoLeft"])} |'
        )
    lines.append('\n- 「ads 域名拦截」是取当前订阅 ads 列表的第一个域名走代理，命中时应直接 204 且带 `x-tvbox-adblock: 1`，不访问广告服务器；')
    lines.append('- 「m3u8 删除片段」为本轮所有播放列表净化累计删除的广告片段数（响应头 `x-tvbox-ads`）；')
    lines.append('- 「残留广告分片」为净化后的列表里仍命中当前订阅 ads 域名的分片数（应为 0）；')
    lines.append('- 「疑似广告路径」是净化后分片地址里带 /ad/、/ads/、/gg/、/guanggao/ 等广告路径特征的数量，仅作线索提示（阈值宽，可能误报）；')
    lines.append('- 「净化简介」规则与前端 `cleanContent` 一致，只检查详情接口返回的 `vod_content`。\n')

    lines.append('## 五、逐站明细\n')
    lines.append('| 源 | 站点 | 类型 | 首页 | 搜索 | 详情（线路·集） | 解析 | 列表 | 分片 | 吞吐 KB/s | 净化删片 | 耗时 | 备注 |')
    lines.append('| --- | --- | --- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | --- |')
    for r in records:
        note = (r['note'] or '').replace('|', '/')[:44]
        lines.append(
            f'| {r["config"]} | {scrub(r["name"]).replace("|", "/")[:22]} | {r["kind"]} | {r["home"]} | {r["search"]} | '
            f'{r["detail"]}({r["sources"]}·{r["episodes"]}) | {r["resolve"]}{("·" + r["parser"]) if r["parser"] else ""} | {r["playlist"]} | '
            f'{r["segment"]} | {r["kbps"] or "—"} | {r["adsRemoved"]} | {r["ms"].get("total", 0)}ms | {note} |'
        )
    lines.append('')

    lines.append('## 六、失败原因归类\n')
    fails = {}
    for r in records:
        if r['ok']:
            continue
        reason = r['note'] or '未知'
        for part in reason.split(' | '):
            tag = part.split('：')[0][:16]
            fails[tag] = fails.get(tag, 0) + 1
    lines.append('| 原因 | 站点数 |')
    lines.append('| --- | ---: |')
    for k, v in sorted(fails.items(), key=lambda x: -x[1])[:14]:
        lines.append(f'| {k} | {v} |')
    lines.append('')
    return '\n'.join(lines) + '\n'


def expand_local(label, text):
    """返回 [(label, text)]；多仓文件展开为各个子配置（去重、限量）。"""
    try:
        j = json.loads(re.sub(r'^\s*//.*$', '', text, flags=re.M))
    except Exception:  # noqa: BLE001
        return [(label, text, '单仓')]
    urls = j.get('urls') if isinstance(j, dict) else None
    if not isinstance(urls, list) or (isinstance(j.get('sites'), list) and j.get('sites')):
        return [(label, text, '单仓')]
    items = []
    for i, it in enumerate(urls):
        u = (it or {}).get('url') if isinstance(it, dict) else None
        if not isinstance(u, str) or not re.match(r'^https?://', u):
            continue
        if len(items) >= ARGS.depot_max:
            break
        try:
            r = sess().get(u, timeout=15)
            if r.status_code == 200 and r.text.strip():
                items.append((f'{label}#{i + 1}', r.text, '多仓子项'))
        except Exception:  # noqa: BLE001
            pass
    return items or [(label, text, '单仓')]


def run_source(label, text, form, url=None):
    summary = {'label': label, 'form': form, 'counts': {}, 'network': {}, 'import_ms': 0, 'adblock': None}
    cfg, err, ms = import_config(label, text=text, url=url)
    summary['import_ms'] = ms
    if err:
        summary['error'] = err
        print(f'[{label}] 导入失败：{err}', flush=True)
        return summary, []
    summary['counts'] = cfg.get('counts') or {}
    summary['network'] = cfg.get('network') or {}
    summary['name'] = cfg.get('name')
    if cfg.get('depot'):
        summary['depot'] = cfg['depot']
    entries = norm_ads(cfg.get('ads') or [])
    cfg['_adEntries'] = entries
    summary['adblock'] = probe_ad_block(entries)

    sites = [s for s in (cfg.get('sites') or []) if s.get('supported') and not UNSAFE.search(str(s.get('name') or '') + str(s.get('key') or ''))]
    dropped = summary['counts'].get('supported', 0) - len(sites)
    if ARGS.limit and len(sites) > ARGS.limit:
        sites = sites[:ARGS.limit]
    summary['dropped'] = max(0, dropped)
    summary['probed'] = len(sites)
    print(f'[{label}] 导入 {ms}ms · 站点 {summary["counts"].get("sites", 0)} · 可直连 {summary["counts"].get("supported", 0)} · 探测 {len(sites)} · ads {len(entries)} · rules {summary["network"].get("rules", 0)}', flush=True)

    recs = []
    t0 = time.time()
    with concurrent.futures.ThreadPoolExecutor(max_workers=ARGS.workers) as ex:
        futs = {ex.submit(probe_site, label, cfg, s): s for s in sites}
        for f in concurrent.futures.as_completed(futs):
            rec = f.result()
            recs.append(rec)
            mark = 'OK  ' if rec['ok'] else 'FAIL'
            print(f'   [{mark}] {rec["name"][:20]:20} home={rec["home"]:2} detail={rec["detail"]:2} resolve={rec["resolve"]:2} '
                  f'list={rec["playlist"]:9} seg={rec["segment"]:2} {rec["kbps"] or 0}KB/s {rec["ms"].get("total", 0)}ms {rec["note"][:40]}', flush=True)
    print(f'[{label}] 探测完成，用时 {int(time.time() - t0)}s，全链路 {sum(1 for r in recs if r["ok"])}/{len(recs)}', flush=True)
    return summary, recs


def main():
    global BASE, ARGS, LOCAL
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default=os.environ.get('TVBOX_URL', 'http://127.0.0.1:17892'))
    ap.add_argument('--config', action='append', default=[], help='本地配置文件（可多次；多仓文件会自动展开子项）')
    ap.add_argument('--config-url', action='append', default=[], help='远程订阅地址（可多次）')
    ap.add_argument('--limit', type=int, default=40, help='每份源最多探测多少个站点（0 = 全部）')
    ap.add_argument('--depot-max', type=int, default=6, help='多仓文件最多展开几个子配置')
    ap.add_argument('--workers', type=int, default=8)
    ap.add_argument('--timeout', type=float, default=15)
    ap.add_argument('--read-kb', type=int, default=512, help='每个分片最多读取多少 KB 估算吞吐')
    ap.add_argument('--keep', action='store_true', help='保留实例里已有的订阅')
    ap.add_argument('--report', default='')
    ap.add_argument('--json-out', default='')
    args = ap.parse_args()
    ARGS = args
    BASE = args.base.rstrip('/')
    LOCAL = threading.local()

    if not args.config and not args.config_url:
        print('请至少提供一个 --config 或 --config-url')
        return 2
    if not args.keep:
        clear_configs()

    started = time.time()
    summaries, records = [], []
    for path in args.config:
        label = os.path.splitext(os.path.basename(path))[0]
        with open(path, 'r', encoding='utf-8', errors='replace') as f:
            text = f.read()
        for sub_label, sub_text, form in expand_local(label, text):
            s, rs = run_source(sub_label, sub_text, form)
            summaries.append(s)
            records.extend(rs)
    for i, url in enumerate(args.config_url):
        label = f'远程#{i + 1}'
        s, rs = run_source(label, None, '远程', url=url)
        summaries.append(s)
        records.extend(rs)

    elapsed = int(time.time() - started)
    report = build_report(summaries, records, started, elapsed)
    if args.report:
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        with open(args.report, 'w', encoding='utf-8') as f:
            f.write(report)
        print('报告已写入', args.report, flush=True)
    if args.json_out:
        with open(args.json_out, 'w', encoding='utf-8') as f:
            json.dump({'summaries': summaries, 'records': records, 'elapsed': elapsed}, f, ensure_ascii=False, indent=1)
        print('JSON 已写入', args.json_out, flush=True)

    ok = sum(1 for r in records if r['ok'])
    print(f'完成：{len(records)} 站，全链路可播 {ok}，用时 {elapsed}s', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
