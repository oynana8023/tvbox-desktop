#!/usr/bin/env python3
"""播放与源解析引擎专项测评（v0.9）

覆盖：宽松配置识别、进程池隔离与并发、首页/详情/单集按需解析、
缓存命中、直链优先探测、解析接口缓存与性能基准。
自带随机端口 mock，不访问外网。
"""
import argparse
import concurrent.futures
import json
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests

MOCK = ''
PARSE_HITS = 0
REPORT = []
BENCH = {}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ct='application/json; charset=utf-8'):
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ct)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        global PARSE_HITS
        u = urllib.parse.urlparse(self.path)
        p = u.path
        q = urllib.parse.parse_qs(u.query)
        one = lambda k: (q.get(k) or [''])[0]  # noqa: E731

        if p == '/cfg.json':
            return self._send(200, json.dumps(self.cfg(), ensure_ascii=False))
        if p == '/cms':
            ac = one('ac')
            if ac == 'list':
                return self._send(200, json.dumps({'class': [{'type_id': '1', 'type_name': '电影'}], 'list': [], 'page': 1, 'pagecount': 1}))
            if ac == 'videolist' and one('ids'):
                return self._send(200, json.dumps({'list': [self.detail()], 'page': 1, 'pagecount': 1}))
            if ac == 'videolist':
                return self._send(200, json.dumps({
                    'class': '不是数组',  # 容错：class 非数组不能崩
                    'list': [self.vod()],
                    'page': 1, 'pagecount': 1,
                }, ensure_ascii=False))
            return self._send(400, 'bad ac', 'text/plain')
        if p == '/drpy-data.json':
            eps = '#'.join(['第%d集$%s/video.m3u8?ep=%d' % (i, MOCK, i) for i in range(1, 25)])
            return self._send(200, json.dumps({
                'classes': [{'type_id': '1', 'type_name': '引擎分类'}],
                'list': [{'vod_id': 'e1', 'vod_name': '引擎测试片', 'vod_pic': '',
                          'vod_remarks': '更新至第24集', 'vod_play_from': '线1',
                          'vod_play_url': eps}],
            }, ensure_ascii=False))
        if p == '/drpy-rule.js':
            eps = '#'.join(['第%d集$%s/video.m3u8?ep=%d' % (i, MOCK, i) for i in range(1, 25)])
            rule = ("var rule={title:'engine',host:'" + MOCK + "',homeUrl:'" + MOCK + "',"
                    "url:'/drpy-data.json',searchUrl:'/drpy-data.json',class_name:'引擎分类',class_url:'1',"
                    "一级:'json:list;vod_name;vod_pic;vod_remarks;vod_id;vod_play_from',"
                    "搜索:'json:list;vod_name;vod_pic;vod_remarks;vod_id;vod_play_from',"
                    "二级:'js:if(input.indexOf(\"http\")===0){VOD={url:input,parse:0,headers:{\"X-Source\":\"engine\"}};}else{VOD={vod_id:input,vod_name:\"引擎测试片\",vod_play_from:\"线1\",vod_play_url:\"" + eps + "\"};}'};")
            return self._send(200, rule, 'application/javascript; charset=utf-8')
        if p == '/slow.json':
            time.sleep(1.5)
            return self._send(200, json.dumps({'list': [{'vod_id': 'slow1', 'vod_name': '慢速片'}]}))
        if p == '/slow-rule.js':
            rule = ("var rule={title:'slow',host:'" + MOCK + "',homeUrl:'" + MOCK + "',"
                    "url:'/slow.json',searchUrl:'/slow.json',class_name:'慢速分类',class_url:'1',"
                    "一级:'json:list;vod_name;vod_pic;vod_remarks;vod_id',"
                    "二级:'js:VOD={vod_id:input,vod_name:\"慢速片\",vod_play_from:\"线1\",vod_play_url:\"第1集$" + MOCK + "/video.m3u8\"};'};")
            return self._send(200, rule, 'application/javascript; charset=utf-8')
        if p == '/parse':
            PARSE_HITS += 1
            return self._send(200, json.dumps({'url': MOCK + '/video.m3u8', 'headers': {'Referer': 'http://demo.local/'}}))
        if p == '/direct-named':
            return self._send(200, '#EXTM3U\n#EXTINF:2.0,\n' + MOCK + '/seg.ts\n', 'application/octet-stream')
        if p == '/video.m3u8':
            return self._send(200, '#EXTM3U\n#EXT-X-ENDLIST\n', 'application/vnd.apple.mpegurl')
        return self._send(404, 'not found', 'text/plain')

    def cfg(self):
        return {
            'sites': [
                {'key': 'c1', 'name': '采集站', 'type': 1, 'api': MOCK + '/cms'},
                {'key': 's1', 'name': 'JS蜘蛛站', 'type': 3, 'api': MOCK + '/drpy2.min.js', 'ext': MOCK + '/drpy-rule.js'},
                {'key': 's2', 'name': '慢速JS站', 'type': 3, 'api': MOCK + '/drpy2.min.js', 'ext': MOCK + '/slow-rule.js'},
                {'key': 'auto_csp', 'name': '省略type的CSP', 'api': 'csp_Auto'},
                {'key': 'auto_js', 'name': '省略type的JS', 'api': MOCK + '/drpy2.min.js', 'ext': MOCK + '/drpy-rule.js'},
            ],
            'parses': [{'name': '引擎解析', 'type': 1, 'url': MOCK + '/parse?url='}],
        }

    def vod(self):
        return {
            'vod_id': 'c1', 'vod_name': '采集片', 'vod_pic': 'upload/a.jpg',
            'vod_remarks': 'HD', 'vod_content': '简介',
        }

    def detail(self):
        v = self.vod()
        v['vod_play_from'] = '线路一'
        v['vod_play_url'] = '第1集$' + MOCK + '/video.m3u8'
        return v


def check(name, cond, detail=''):
    ok = bool(cond)
    REPORT.append((name, ok, str(detail)[:120]))
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  → ' + str(detail)[:180]), flush=True)
    return ok


def main():
    global MOCK
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='http://127.0.0.1:17890')
    ap.add_argument('--report', default='')
    args = ap.parse_args()
    base = args.base.rstrip('/')
    srv = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
    MOCK = 'http://127.0.0.1:' + str(srv.server_address[1])
    threading.Thread(target=srv.serve_forever, daemon=True).start()

    try:
        sess = requests.Session()
        import tvbox_token
        tvbox_token.apply_token(sess)
        api = lambda m, p, **kw: sess.request(m, base + p, timeout=25, **kw)  # noqa: E731
        st = api('GET', '/api/state').json()
        for c in st.get('configs', []):
            api('DELETE', '/api/configs/' + urllib.parse.quote(c['id'], safe=''))

        r = api('POST', '/api/configs', json={'url': MOCK + '/cfg.json', 'name': '引擎专项'})
        cfg = (r.json().get('config') or {})
        counts = cfg.get('counts') or {}
        check('A1 配置识别：省略 type 的 CSP/JS 均识别，counts.spider 含 CSP',
              r.status_code == 200 and counts.get('supported') == 5 and counts.get('spider') == 4, counts)

        rt = api('GET', '/api/runtime/status').json()
        check('A2 蜘蛛进程池就绪（3 个 worker）且宿主统计可用',
              rt.get('workers') == 3 and isinstance(rt.get('host'), dict), rt)

        r = api('GET', '/api/site/c1/home').json()
        pic = (r.get('videos') or [{}])[0].get('vod_pic', '')
        check('A3 CMS 宽松容错：class 非数组不崩溃，相对海报地址补全',
              len(r.get('videos') or []) == 1 and pic == MOCK + '/upload/a.jpg', (r.get('error'), pic))

        t0 = time.time()
        r1 = api('GET', '/api/site/s1/home').json()
        ms1 = round((time.time() - t0) * 1000)
        BENCH['js_home_cold_ms'] = ms1
        check('B1 JS 蜘蛛首页 200（分类+片单）',
              len(r1.get('classes') or []) == 1 and len(r1.get('videos') or []) == 1, (r1.get('error'), ms1))

        t0 = time.time()
        r2 = api('GET', '/api/site/s1/home').json()
        ms2 = round((time.time() - t0) * 1000)
        BENCH['js_home_cached_ms'] = ms2
        check('B2 首页短缓存命中（二次请求更快且结果一致）',
              ms2 <= ms1 + 20 and r1 == r2, (ms1, ms2))

        t0 = time.time()
        d = api('GET', '/api/site/s1/detail', params={'id': 'e1'}).json()
        ms3 = round((time.time() - t0) * 1000)
        BENCH['js_detail_24ep_ms'] = ms3
        eps = (d.get('sources') or [{}])[0].get('episodes') or []
        check('B3 详情 24 集秒开（不再串行解析全部选集）',
              len(eps) == 24 and ms3 < 800, (len(eps), ms3, d.get('error')))

        ep_url = eps[0]['url'] if eps else ''
        r = api('POST', '/api/site/s1/play', json={'flag': '线1', 'id': ep_url}).json()
        check('B4 单集实时解析返回直链并标记蜘蛛来源',
              r.get('url') == ep_url and r.get('parser') == 'drpy', r)

        t0 = time.time()
        r2 = api('POST', '/api/site/s1/play', json={'flag': '线1', 'id': ep_url}).json()
        ms4 = round((time.time() - t0) * 1000)
        BENCH['js_play_cached_ms'] = ms4
        check('B5 单集解析缓存命中', r2.get('url') == ep_url and ms4 < 300, (ms4, r2.get('error')))

        code = api('POST', '/api/site/s1/play', json={'flag': '线1', 'id': ''}).status_code
        check('B6 单集解析缺地址 400', code == 400, code)

        r = api('POST', '/api/site/c1/play', json={'flag': '线路一', 'id': 'https://example.invalid/watch?id=1'}).json()
        check('B7 CMS 站点单集解析走 JSON 解析接口并透传请求头',
              r.get('url') == MOCK + '/video.m3u8' and r.get('parser') == '引擎解析'
              and r.get('headers', {}).get('Referer') == 'http://demo.local/', r)

        # 慢速蜘蛛加载期间主服务必须保持灵敏（verifying 进程池隔离）
        slow_holder = {}

        def slow_home():
            t = time.time()
            slow_holder['res'] = api('GET', '/api/site/s2/home')
            slow_holder['ms'] = round((time.time() - t) * 1000)

        th = threading.Thread(target=slow_home)
        th.start()
        time.sleep(0.25)
        t0 = time.time()
        ping = api('GET', '/api/state')
        ping_ms = round((time.time() - t0) * 1000)
        BENCH['main_service_while_spider_ms'] = ping_ms
        th.join(20)
        slow_ms = slow_holder.get('ms', 0)
        BENCH['slow_spider_home_ms'] = slow_ms
        check('C1 慢速蜘蛛加载期间主服务不被阻塞（< 500ms）',
              ping.status_code == 200 and ping_ms < 500 and slow_holder['res'].status_code == 200,
              (ping_ms, slow_ms))

        # 进程池并发：3 个站点同时请求首页
        t0 = time.time()
        with concurrent.futures.ThreadPoolExecutor(max_workers=3) as ex:
            codes = list(ex.map(lambda k: api('GET', f'/api/site/{k}/home').status_code, ['c1', 's1', 'auto_js']))
        concurrent_ms = round((time.time() - t0) * 1000)
        BENCH['concurrent_3_sites_ms'] = concurrent_ms
        check('C2 多站点首页并发全部 200', codes == [200, 200, 200], (codes, concurrent_ms))

        before = PARSE_HITS
        r = api('POST', '/api/resolve', json={'url': MOCK + '/direct-named'}).json()
        check('D1 无扩展名直链优先探测，不调用解析接口',
              r.get('url') == MOCK + '/direct-named' and PARSE_HITS == before, (r, PARSE_HITS - before))

        target = 'https://example.invalid/only-for-engine-smoke?id=9'
        r1 = api('POST', '/api/resolve', json={'url': target}).json()
        hits_after_first = PARSE_HITS - before
        r2 = api('POST', '/api/resolve', json={'url': target}).json()
        hits_after_second = PARSE_HITS - before
        check('D2 解析结果缓存：同一地址第二次不再打解析接口',
              r1.get('url') == MOCK + '/video.m3u8' and r2.get('url') == r1.get('url') and hits_after_second == hits_after_first,
              (hits_after_first, hits_after_second))

        # 收尾复位
        for c in api('GET', '/api/state').json().get('configs', []):
            api('DELETE', '/api/configs/' + urllib.parse.quote(c['id'], safe=''))
        check('E1 测评结束实例恢复为空', api('GET', '/api/state').json().get('current') is None)

        passed = sum(1 for _, ok, _ in REPORT if ok)
        print(f'\n========== 引擎专项测评：{passed}/{len(REPORT)} 通过 ==========')
        print('性能基准：' + json.dumps(BENCH, ensure_ascii=False))
        if args.report:
            with open(args.report, 'w', encoding='utf-8') as f:
                f.write('# 播放与源解析引擎专项测评（v0.9）\n\n')
                f.write(f'> 通过 **{passed}/{len(REPORT)}** · 实例：`{base}` · 内置 mock，不访问外网\n\n')
                f.write('| # | 用例 | 结果 | 说明 |\n| ---: | --- | --- | --- |\n')
                for i, (name, ok, detail) in enumerate(REPORT, 1):
                    f.write(f'| {i} | {name} | {"通过" if ok else "失败"} | `{detail}` |\n')
                f.write('\n## 性能基准（毫秒）\n\n| 指标 | 数值 |\n| --- | ---: |\n')
                for k, v in BENCH.items():
                    f.write(f'| `{k}` | {v} |\n')
            print('报告已写入 ' + args.report)
        return 0 if passed == len(REPORT) else 1
    finally:
        srv.shutdown()


if __name__ == '__main__':
    sys.exit(main())
