"""接口冒烟：把本机服务的每个 /api/* 都走一遍，覆盖正常、异常与边界输入。

用法：
    python3 scripts/api-smoke.py --base http://127.0.0.1:17893 --report docs/api-smoke.md

脚本内置一个随机端口的 mock 源（配置 / CMS / 直播 / m3u8 / 分片 / 广告域名），不访问外网。
⚠️ 会清空该实例的订阅、观看记录、收藏、背景图与主题设置，请只用独立数据目录的测试实例。
"""
import argparse
import base64
import json
import os
import sys
import threading
import time
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import requests

BASE = ''
MOCK = ''
REPORT = []
STATE = {'calls': 0}


# ---------------------------------------------------------------- mock 源
class MockHandler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype='application/json; charset=utf-8', extra=None):
        if isinstance(body, str):
            body = body.encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def do_GET(self):
        STATE['calls'] += 1
        u = urllib.parse.urlsplit(self.path)
        q = urllib.parse.parse_qs(u.query)
        one = lambda k: (q.get(k) or [''])[0]  # noqa: E731
        p = u.path
        if p == '/cfg.json':
            return self._send(200, json.dumps(self.cfg()))
        if p == '/cfg.live.m3u':
            body = ('#EXTM3U\n#EXTINF:-1 tvg-name="CCTV1" group-title="央视频道",CCTV1\n'
                    'http://a/1.m3u8\n#EXTINF:-1,湖南卫视\nhttp://a/2.m3u8\n')
            return self._send(200, body, 'application/vnd.apple.mpegurl')
        if p == '/cfg.park.html':
            return self._send(200, '<!doctype html><html><body>Redirecting...</body></html>', 'text/html; charset=utf-8')
        if p == '/cfg.b64':
            raw = json.dumps(self.cfg()).encode('utf-8')
            return self._send(200, base64.b64encode(raw).decode('ascii'), 'text/plain; charset=utf-8')
        if p == '/cfg.hash.json':
            return self._send(200, '// 行注释 [含方括号]\n# type1 聚合\n{"sites":[\n####"spider":"x",\n{"key":"h1","name":"注释站","type":1,"api":"' + MOCK + '/cms", ext":{"token":"ok"}}\n]}', 'text/plain; charset=utf-8')
        if p == '/cfg.array.json':
            return self._send(200, json.dumps([{'key': 'a1', 'name': '顶层数组站', 'type': 1, 'api': MOCK + '/cms'}]), 'text/plain; charset=utf-8')
        if p == '/cfg.img.jpg':
            # 图片伪装格式：图片字节 + [A-Za-z0-9]{8}** 标记 + base64(JSON)
            payload = json.dumps(self.cfg()).encode('utf-8')
            import base64 as _b64
            body = (b'\xff\xd8\xff\xe0' + b'\x00' * 64 +
                    b'MltRdYhp**' + _b64.b64encode(payload))
            return self._send(200, body, 'image/jpeg')
        if p == '/cfg.hex.txt':
            # 2423 纯 hex AES-CBC 自解密：hex("$#key#$") + 密文hex + 13 字符 iv 串
            from Crypto.Cipher import AES as _AES
            from Crypto.Util.Padding import pad as _pad
            key = 'smokekey'.ljust(16, '0').encode('latin-1')
            iv = '1700000000001'.ljust(16, '0').encode('latin-1')
            ct = _AES.new(key, _AES.MODE_CBC, iv).encrypt(_pad(json.dumps(self.cfg()).encode('utf-8'), 16))
            head = ('$#' + 'smokekey' + '#$').encode('latin-1').hex()
            body = head + ct.hex() + '1700000000001'.encode('latin-1').hex()
            return self._send(200, body, 'text/plain; charset=utf-8')
        if p == '/cfg.loose.json':
            # 宽松 JSON：字符串内裸换行、\' 转义、未加引号的值
            body = ('{"sites":[{"key":"loose","name":"宽松转义站","type":1,"api":"' + MOCK + '/cms",\n'
                    '"ext":"{\\\'免嗅\\\':\'1\',\n  \\"flag\\":\\"ok\\"}",\n'
                    '"note":宽松裸值}]}\n')
            return self._send(200, body, 'text/plain; charset=utf-8')
        if p == '/cfg.bare.json':
            # Gson 宽松：数组元素缺失左引号（源文件语法错误，安卓端可容忍）
            body = ('{"sites":[{"key":"bare","name":"裸值站","type":1,"api":"' + MOCK + '/cms",\n'
                    '"categories":["国产剧","战争片",日韩剧","欧美剧"]}]}\n')
            return self._send(200, body, 'text/plain; charset=utf-8')
        if p == '/cfg.store.json':
            # storeHouse 多仓格式（sourceName / sourceUrl）
            return self._send(200, json.dumps({'storeHouse': [
                {'sourceName': '仓一', 'sourceUrl': MOCK + '/cfg.json'},
                {'sourceName': '空仓', 'sourceUrl': ''},
            ]}), 'text/plain; charset=utf-8')
        if p == '/cfg.multi.json':
            return self._send(200, json.dumps({'urls': [
                {'name': '子项一', 'url': MOCK + '/cfg.json'},
                {'name': '坏子项', 'url': MOCK + '/nope.json'},
            ]}, ensure_ascii=False))
        if p == '/cfg.comma.json':
            # 逗号后紧跟 // 注释 + JSON 主体后的尾随垃圾字符
            body = ('{"sites":[{"key":"c1","name":"注释站一","type":1,"api":"' + MOCK + '/cms"},//逗号后行注释\n'
                    '{"key":"c2","name":"注释站二","type":1,"api":"' + MOCK + '/cms"}]}TRAILING-JUNK')
            return self._send(200, body, 'text/plain; charset=utf-8')
        if p == '/cfg.pk.txt':
            # ;pk;密钥 外部密钥 AES-128-ECB 密文（hex）
            from Crypto.Cipher import AES as _AES
            from Crypto.Util.Padding import pad as _pad
            key = 'smokekey'.ljust(16, '0').encode('latin-1')
            ct = _AES.new(key, _AES.MODE_ECB).encrypt(_pad(json.dumps(self.cfg()).encode('utf-8'), 16))
            return self._send(200, ct.hex(), 'text/plain; charset=utf-8')
        if p == '/cfg.nested.json':
            return self._send(200, json.dumps({'urls': [
                {'name': '外层坏项', 'url': MOCK + '/nope.json'},
                {'name': '内层多仓', 'url': MOCK + '/cfg.multi.json'},
            ]}, ensure_ascii=False))
        if p == '/nope.json':
            return self._send(404, 'not found', 'text/plain; charset=utf-8')
        if p == '/cms':
            ac = one('ac')
            if ac == 'list':
                return self._send(200, json.dumps({
                    'class': [{'type_id': '1', 'type_name': '电影'}], 'list': [], 'page': 1, 'pagecount': 1,
                }, ensure_ascii=False))
            if ac == 'videolist' and one('ids'):
                return self._send(200, json.dumps({'list': [self.detail(one('ids'))]}, ensure_ascii=False))
            if ac == 'videolist' and one('wd'):
                vids = [self.vod(1), self.vod(2)] if one('wd') not in ('没有',) else []
                return self._send(200, json.dumps({'list': vids, 'page': 1, 'pagecount': 1}, ensure_ascii=False))
            if ac == 'videolist':
                vids = [self.vod(1), self.vod(2)]
                if one('class') == '动作':
                    vids = [self.vod(1)]
                return self._send(200, json.dumps({
                    'class': [{'type_id': '1', 'type_name': '电影'}],
                    'filters': [
                        {'key': 'class', 'name': '类型', 'value': [{'n': '动作', 'v': '动作'}, {'n': '喜剧', 'v': '喜剧'}]},
                        {'key': 'area', 'name': '地区', 'value': [{'n': '大陆', 'v': '大陆'}]},
                    ],
                    'list': vids, 'page': 1, 'pagecount': 1,
                }, ensure_ascii=False))
            return self._send(400, 'bad ac', 'text/plain; charset=utf-8')
        if p == '/bad':
            return self._send(500, 'boom', 'text/plain; charset=utf-8')
        if p == '/parse':
            if not one('url'):
                return self._send(400, '{"code":400,"msg":"缺少地址"}')
            return self._send(200, json.dumps({'code': 200, 'url': MOCK + '/video.m3u8'}))
        if p == '/parse.jsonp':
            return self._send(200, 'callback(' + json.dumps({'url': MOCK + '/video.m3u8'}) + ');', 'application/javascript')
        if p == '/parse.txt':
            return self._send(200, MOCK + '/video.m3u8', 'text/plain; charset=utf-8')
        if p == '/direct-named':
            return self._send(200, '#EXTM3U\n#EXTINF:2.0,\n' + MOCK + '/seg.ts?i=0\n', 'application/octet-stream')
        if p == '/stream.flv':
            return self._send(200, b'FLV\x01' + b'\x00' * 16, 'video/x-flv')
        if p == '/video.m3u8':
            return self._send(200, '\n'.join([
                '#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:2',
                '#EXTINF:2.0,', MOCK + '/seg.ts?i=0',
                '#EXTINF:2.0,', 'http://ads.example.com/ad.ts',
                '#EXTINF:1.0,', MOCK + '/rule-ad.ts',
                '#EXTINF:2.0,', MOCK + '/seg.ts?i=1',
                '#EXT-X-ENDLIST', '',
            ]), 'application/vnd.apple.mpegurl')
        if p == '/live.m3u':
            return self._send(200, '\n'.join([
                '#EXTM3U',
                '#EXTINF:-1 tvg-name="测试台一" group-title="测试",测试台一', MOCK + '/live1.m3u8',
                '#EXTINF:-1 group-title="测试",测试台二', MOCK + '/live2.m3u8', '',
            ]), 'audio/x-mpegurl')
        if p == '/drpy-data.json':
            return self._send(200, json.dumps({
                'classes': [{'type_id': '1', 'type_name': '蜘蛛分类'}],
                'list': [{
                    'vod_id': 's1', 'vod_name': '蜘蛛测试片', 'vod_pic': '',
                    'vod_remarks': '第1集', 'vod_play_from': '线1',
                    'vod_play_url': '第1集$' + MOCK + '/video.m3u8',
                }],
            }), 'application/json; charset=utf-8')
        if p == '/drpy-rule.js':
            rule = (
                "var rule={title:'冒烟drpy',host:'" + MOCK + "',homeUrl:'" + MOCK + "',"
                "url:'/drpy-data.json',searchUrl:'/drpy-data.json',class_name:'蜘蛛分类',class_url:'1',"
                "一级:'json:list;vod_name;vod_pic;vod_remarks;vod_id;vod_play_from',"
                "搜索:'json:list;vod_name;vod_pic;vod_remarks;vod_id;vod_play_from',"
                "二级:'js:if(input.indexOf(\"http\")===0){VOD={url:input,parse:0};}else{VOD={vod_id:input,vod_name:\"蜘蛛测试片\",vod_play_from:\"线1\",vod_play_url:\"第1集$" + MOCK + "/video.m3u8\"};}'};"
            )
            return self._send(200, rule, 'application/javascript; charset=utf-8')
        if p == '/seg.ts':
            return self._send(200, b'\x47' * 98304, 'video/mp2t')
        if p == '/rule-ad.ts':
            return self._send(200, b'\x47' * 1024, 'video/mp2t')
        return self._send(404, 'not found', 'text/plain; charset=utf-8')

    def cfg(self):
        return {
            'sites': [
                {'key': 'm1', 'name': '冒烟站', 'type': 1, 'api': MOCK + '/cms', 'searchable': 1},
                {'key': 'm2', 'name': '蜘蛛站', 'type': 3, 'api': 'csp_Spider'},
                {'key': 's1', 'name': 'JS蜘蛛站', 'type': 3, 'api': MOCK + '/drpy2.min.js', 'ext': MOCK + '/drpy-rule.js'},
                {'key': 'm3', 'name': '坏站', 'type': 1, 'api': MOCK + '/bad'},
                {'key': 'p1', 'name': 'JSONP解析站', 'type': 1, 'api': MOCK + '/cms', 'playUrl': 'parse:JSONP解析,坏解析'},
                {'key': 'p2', 'name': '文本解析站', 'type': 1, 'api': MOCK + '/cms', 'playUrl': 'parse:文本解析'},
            ],
            'lives': [
                {'name': '冒烟直播', 'url': MOCK + '/live.m3u'},
                {'name': '空直播', 'url': ''},
            ],
            'ads': ['ads.example.com'],
            'rules': [{
                'name': '冒烟规则',
                'hosts': ['127.0.0.1'],
                'regex': [r'#EXTINF:[^\n]*\nhttp://127\.0\.0\.1:\d+/rule-ad\.ts\n?'],
            }],
            'parses': [
                {'name': '冒烟解析', 'type': 1, 'url': MOCK + '/parse?url='},
                {'name': 'JSONP解析', 'type': 1, 'url': MOCK + '/parse.jsonp?url='},
                {'name': '文本解析', 'type': 1, 'url': MOCK + '/parse.txt?url='},
                {'name': '坏解析', 'type': 1, 'url': MOCK + '/bad?url='},
            ],
        }

    def vod(self, i):
        return {
            'vod_id': i, 'vod_name': '冒烟影片' if i == 1 else '冒烟影片二', 'vod_pic': '',
            'vod_remarks': 'HD', 'vod_year': '2026', 'type_name': '电影',
            'vod_content': '这是简介。',
        }

    def detail(self, i):
        v = self.vod(int(i) if str(i).isdigit() else 1)
        v['vod_play_from'] = '线路一'
        v['vod_play_url'] = '第1集$' + MOCK + '/video.m3u8'
        return v


def start_mock():
    global MOCK
    srv = ThreadingHTTPServer(('127.0.0.1', 0), MockHandler)
    MOCK = f'http://127.0.0.1:{srv.server_address[1]}'
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


# ---------------------------------------------------------------- 断言
import tvbox_token as _tok

S = requests.Session()
_tok.apply_token(S)


def check(name, cond, detail=''):
    ok = bool(cond)
    REPORT.append((name, ok, str(detail)[:90]))
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else '  → ' + str(detail)[:150]), flush=True)


def req(method, path, **kw):
    kw.setdefault('timeout', 25)
    return S.request(method, BASE + path, **kw)


def _anon(session, method, path, **kw):
    """不带全局 token 的独立请求，用于鉴权用例。"""
    kw.setdefault('timeout', 25)
    r = session.request(method, BASE + path, **kw)
    try:
        return r.status_code, r.json()
    except Exception:  # noqa: BLE001
        return r.status_code, {}


def js(method, path, **kw):
    r = req(method, path, **kw)
    try:
        return r.status_code, r.json()
    except Exception:  # noqa: BLE001
        return r.status_code, {}


def clean_all():
    code, st = js('GET', '/api/state')
    for c in st.get('configs', []):
        req('DELETE', '/api/configs/' + urllib.parse.quote(c['id'], safe=''))
    req('DELETE', '/api/library/history')
    req('DELETE', '/api/background')
    req('PUT', '/api/settings', json={'theme': 'night', 'background': '', 'adblock': True})
    _, lib = js('GET', '/api/library')
    for f in lib.get('favorites', []):
        req('DELETE', '/api/library/favorites/' + urllib.parse.quote(f['site'] + ':' + str(f['vod_id']), safe=''))


def main():
    global BASE
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default=os.environ.get('TVBOX_URL', 'http://127.0.0.1:17893'))
    ap.add_argument('--report', default='')
    args = ap.parse_args()
    BASE = args.base.rstrip('/')

    srv = start_mock()
    try:
        code, st = js('GET', '/api/state')
        check('A1 服务可访问 · /api/state 200', code == 200 and 'settings' in st, code)
        clean_all()
        code, st = js('GET', '/api/state')
        check('A2 清空后 state.configs 为空 / current 为 null', st.get('configs') == [] and st.get('current') is None, st.get('configs'))
        version = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'package.json'), encoding='utf-8'))['version']
        check('A3 state.version 与 package.json 一致', st.get('version') == version, st.get('version'))

        # ---------------- 页面与安全 ----------------
        r = req('GET', '/')
        check('B1 GET / 返回首页 HTML', r.status_code == 200 and 'text/html' in r.headers.get('content-type', ''), r.status_code)
        r = req('GET', '/app.js')
        check('B2 GET /app.js 200', r.status_code == 200 and 'javascript' in r.headers.get('content-type', ''), r.status_code)
        r = req('GET', '/styles.css')
        check('B3 GET /styles.css 200', r.status_code == 200 and 'text/css' in r.headers.get('content-type', ''), r.status_code)
        r = req('GET', '/nope.js')
        check('B4 不存在的静态文件 404', r.status_code == 404, r.status_code)
        r = req('GET', '/api/unknown')
        check('B5 未知接口 404 JSON', r.status_code == 404 and 'error' in r.json(), r.status_code)
        r = req('GET', '/api/state', headers={'Host': 'evil.example'})
        check('B6 伪造 Host 被拒 403', r.status_code == 403, r.status_code)
        r = req('GET', '/api/state', headers={'Origin': 'http://evil.example'})
        check('B7 跨站 Origin 被拒 403', r.status_code == 403, r.status_code)
        r = req('GET', '/vendor/mpegts.js')
        check('B12 FLV 播放引擎可加载 200', r.status_code == 200 and 'javascript' in r.headers.get('content-type', ''), r.status_code)
        r = req('GET', '/')
        check('B13 首页下发 CSP 策略', "default-src 'self'" in r.headers.get('content-security-policy', ''), r.headers.get('content-security-policy', ''))
        import http.client
        host_port = BASE.split('://', 1)[1]
        conn = http.client.HTTPConnection(host_port, timeout=10)
        conn.request('GET', '/%E0%A4%A')
        raw_resp = conn.getresponse()
        bad_code = raw_resp.status
        raw_resp.read()
        conn.close()
        check('B14 畸形转义路径 400 且服务仍存活', bad_code == 400 and js('GET', '/api/state')[0] == 200, bad_code)
        r = req('GET', '/../package.json')
        check('B15 越界路径不泄漏文件', r.status_code in (403, 404) and 'version' not in r.text, r.status_code)
        r = req('GET', '/api/settings')
        check('B8 GET /api/settings（只开放 PUT）404', r.status_code == 404, r.status_code)
        r = req('GET', '/api/state/../state')
        check('B9 规范化路径仍可访问', r.status_code == 200, r.status_code)
        r = req('GET', '/api/state', headers={'Origin': BASE})
        check('B10 同源 Origin 放行', r.status_code == 200, r.status_code)

        # ---------------- 无配置时的边界 ----------------
        code, j = js('POST', '/api/health', json={})
        check('C1 无配置时 /api/health 400', code == 400 and j.get('ok') is False, j)
        r = req('GET', '/api/live/0')
        check('C2 无配置时 /api/live/0 404', r.status_code == 404, r.status_code)
        r = req('GET', '/api/site/m1/home')
        check('C3 无配置时 /api/site/m1/home 404', r.status_code == 404, r.status_code)

        # ---------------- 配置导入 ----------------
        code, j = js('POST', '/api/configs', json={})
        check('D1 空请求体 400', code == 400 and j.get('ok') is False, j)
        code, j = js('POST', '/api/configs', json={'text': '这不是一份配置'})
        check('D2 无法解析的文本 400', code == 400 and j.get('ok') is False, j)
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/nope.json'})
        check('D3 远程配置 404 → 400', code == 400 and '404' in str(j.get('error')), j)
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.json', 'name': '远程单仓'})
        cfg1 = j.get('config') or {}
        check('D4 远程单仓配置导入 200', code == 200 and cfg1.get('counts', {}).get('supported') == 6 and cfg1.get('counts', {}).get('spider') == 2, cfg1.get('counts'))
        check('D5 广告 / 规则 / 解析器 / 直播被识别', cfg1.get('network', {}).get('ads') == 1 and cfg1.get('network', {}).get('rules') == 1 and cfg1.get('network', {}).get('parses') == 4 and len(cfg1.get('lives') or []) == 2, cfg1.get('network'))
        check('D6 导入后 current 指向它', (js('GET', '/api/state')[1].get('current') or {}).get('name') == '远程单仓', '')
        code, j = js('POST', '/api/configs', json={'text': base64.b64encode(json.dumps(MockHandler.cfg(None)).encode()).decode(), 'name': 'Base64 配置'})
        check('D7 Base64 配置识别 200', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 6, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.hash.json', 'name': '注释配置'})
        check('D7a # 注释与未加引号键名兼容', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 1, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.array.json', 'name': '顶层数组配置'})
        check('D7b 顶层站点数组兼容', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 1, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.img.jpg', 'name': '图片伪装配置'})
        check('D7c 图片伪装格式（8字符** + base64）', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 6, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.hex.txt', 'name': 'hex加密配置'})
        check('D7d 2423 hex AES-CBC 自解密', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 6, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.loose.json', 'name': '宽松转义配置'})
        check("D7e 宽松 JSON（裸值/裸换行/\\' 转义）", code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 1, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.bare.json', 'name': '裸值配置'})
        check('D7g 数组裸值缺失左引号（Gson 宽松）', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 1, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.store.json', 'name': 'storeHouse多仓'})
        dep2 = (j.get('config') or {}).get('depot') or {}
        check('D7f storeHouse 多仓格式（过滤空项）', code == 200 and dep2.get('total') == 1 and dep2.get('name') == '仓一', dep2)
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.comma.json', 'name': '逗号注释配置'})
        check('D7g 逗号后 // 注释与尾随垃圾字符', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 2, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.pk.txt;pk;smokekey', 'name': '外部密钥配置'})
        check('D7h ;pk;密钥 AES-128-ECB 外部密钥解密', code == 200 and (j.get('config') or {}).get('counts', {}).get('supported') == 6, j.get('error'))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.nested.json', 'name': '嵌套多仓配置'})
        dep3 = (j.get('config') or {}).get('depot') or {}
        check('D7i 多仓里套多仓（递归展开）', code == 200 and dep3.get('nested') is True and dep3.get('name') == '内层多仓 / 子项一' and (j.get('config') or {}).get('counts', {}).get('supported') == 6, dep3)
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.multi.json', 'name': '多仓配置'})
        dep = (j.get('config') or {}).get('depot') or {}
        check('D8 多仓自动取第一个可用子项', code == 200 and dep.get('total') == 2 and dep.get('name') == '子项一', dep)
        cnt_before = len(js('GET', '/api/state')[1].get('configs', []))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.json', 'name': '远程单仓'})
        cnt_after = len(js('GET', '/api/state')[1].get('configs', []))
        check('D9 同地址重复导入不新增条目', code == 200 and cnt_after == cnt_before, f'{cnt_before}->{cnt_after}')

        # 多仓子项作为当前配置，供后续站点测试
        _, st = js('GET', '/api/state')
        remote = [c for c in st['configs'] if c['name'] == '远程单仓'][0]
        code, j = js('POST', '/api/configs/current', json={'id': remote['id']})
        check('D10 切换当前配置 200', code == 200 and js('GET', '/api/state')[1]['current']['id'] == remote['id'], code)
        code, j = js('POST', '/api/configs/current', json={'id': 'cfg_nope'})
        check('D11 切换到不存在的配置 404', code == 404, code)
        code, j = js('POST', '/api/configs/refresh', json={'id': 'cfg_nope'})
        check('D12 刷新不存在的配置 404', code == 404, code)
        code, j = js('POST', '/api/configs/refresh', json={'id': remote['id']})
        check('D13 刷新远程配置 200', code == 200 and j.get('ok') is True, j.get('error'))
        b64cfg = [c for c in js('GET', '/api/state')[1]['configs'] if c['name'] == 'Base64 配置'][0]
        code, j = js('POST', '/api/configs/refresh', json={'id': b64cfg['id']})
        check('D14 刷新无地址（本地文本）配置 400', code == 400 and '没有远程地址' in str(j.get('error')), j)
        code, j = js('DELETE', '/api/configs/cfg_nope')
        check('D15 删除不存在的配置 404', code == 404, code)

        # ---------------- 站点接口 ----------------
        code, j = js('GET', '/api/site/m1/home')
        check('E1 站点首页 200（分类 + 片单）', code == 200 and len(j.get('classes') or []) == 1 and len(j.get('videos') or []) == 2, {'classes': len(j.get('classes') or []), 'videos': len(j.get('videos') or [])})
        code, j = js('GET', '/api/site/m1/category?t=1&pg=1')
        check('E2 分类接口 200', code == 200 and len(j.get('videos') or []) >= 1, code)
        code, j = js('GET', '/api/site/m1/category?t=1&area=' + urllib.parse.quote('大陆') + '&year=2026&order=time')
        check('E3 分类带筛选参数不报错', code == 200 and 'filter' in j, list(j.keys()))
        code, j = js('GET', '/api/site/m1/search?wd=' + urllib.parse.quote('冒烟'))
        check('E4 搜索 200', code == 200 and len(j.get('videos') or []) == 2, len(j.get('videos') or []))
        code, j = js('GET', '/api/site/m1/detail?id=1')
        check('E5 详情 200（含线路与剧集）', code == 200 and len(j.get('sources') or []) == 1 and len(j['sources'][0].get('episodes') or []) == 1, code)
        code, j = js('GET', '/api/site/m1/detail?id=')
        check('E6 详情缺 id → 400 并说明', code == 400 and 'id' in str(j.get('error')), (code, j.get('error')))
        code, j = js('GET', '/api/site/m2/home')
        check('E7 蜘蛛站点进入 JAR 运行时（不再 400 拦截）', code == 502 and 'spider.jar' in str(j.get('error')), (code, j.get('error')))
        code, j = js('GET', '/api/site/nope/home')
        check('E8 不存在的站点 404', code == 404, code)
        code, j = js('GET', '/api/site/m3/home')
        check('E9 故障站点 502', code == 502, code)
        code, j = js('GET', '/api/site/m1/play')
        check('E10 未定义的站点动作 404', code == 404, code)
        code, j = js('GET', '/api/runtime/status')
        check('E11 运行时状态接口 200（JS 引擎可用）', code == 200 and j.get('js') is True, j)
        code, j = js('GET', '/api/site/s1/home')
        check('E12 JS 蜘蛛站首页 200（真实 drpy2 规则解析）', code == 200 and len(j.get('classes') or []) == 1 and len(j.get('videos') or []) >= 1, (code, j.get('error'), len(j.get('classes') or []), len(j.get('videos') or [])))
        code, j = js('GET', '/api/site/s1/category?t=1&pg=1')
        check('E13 JS 蜘蛛站分类 200', code == 200 and len(j.get('videos') or []) >= 1, (code, j.get('error')))
        code, j = js('GET', '/api/site/s1/detail?id=s1')
        check('E14 JS 蜘蛛站详情 200（含播放地址）', code == 200 and len(j.get('sources') or []) >= 1, (code, j.get('error')))
        code, j = js('GET', '/api/site/s1/search?wd=' + urllib.parse.quote('蜘蛛'))
        check('E15 JS 蜘蛛站搜索 200', code == 200 and len(j.get('videos') or []) >= 1, (code, j.get('error')))

        # ---------------- 单集按需解析（v0.9） ----------------
        code, j = js('POST', '/api/site/s1/play', json={'flag': '线1', 'id': MOCK + '/video.m3u8'})
        check('N1 JS 蜘蛛单集实时解析 200', code == 200 and j.get('url') == MOCK + '/video.m3u8', (code, j.get('error')))
        code, j = js('POST', '/api/site/m1/play', json={'flag': '线路一', 'id': 'https://example.invalid/watch?id=1'})
        check('N2 CMS 站点单集解析 200', code == 200 and j.get('url') == MOCK + '/video.m3u8', (code, j.get('error')))
        code, j = js('POST', '/api/site/s1/play', json={'flag': '线1', 'id': ''})
        check('N3 单集解析缺地址 400', code == 400, (code, j.get('error')))
        code, j = js('GET', '/api/runtime/status')
        check('N4 蜘蛛进程池 3 个 worker 就绪', code == 200 and j.get('workers') == 3 and isinstance(j.get('host'), dict), j)

        # ---------------- 运行日志（设置页复制/清除，L 组） ----------------
        code, j = js('POST', '/api/logs', json={'level': 'error', 'msg': '冒烟测试写入的日志条目'})
        check('L1 界面日志上报 200', code == 200 and j.get('ok') is True, (code, j))
        code, j = js('GET', '/api/logs')
        last_id = (j.get('entries') or [{}])[-1].get('id', 0)
        check('L2 日志读取 200 且含上报条目', code == 200 and j.get('ok') is True and any('冒烟测试写入' in e.get('msg', '') for e in j.get('entries', [])), (code, j.get('total')))
        code, j = js('GET', '/api/logs?after=' + str(last_id))
        check('L3 增量拉取（after=最后 id）只返回新条目', code == 200 and all(e.get('id', 0) > last_id for e in j.get('entries', [])), (code, len(j.get('entries', []))))
        check('L4 无 token 读日志 401', requests.get(BASE + '/api/logs', timeout=10).status_code == 401, 401)
        code, j = js('DELETE', '/api/logs')
        code2, j2 = js('GET', '/api/logs')
        cleared = [e for e in j2.get('entries', []) if '清除了运行日志' in e.get('msg', '')]
        check('L5 清除日志后仅剩清除动作的审计条目', code == 200 and j2.get('total') == 1 and len(cleared) == 1, (code, j2.get('total'), len(cleared)))

        # ---------------- 解析 ----------------
        code, j = js('POST', '/api/resolve', json={})
        check('F1 解析缺地址 400', code == 400, j.get('error'))
        code, j = js('POST', '/api/resolve', json={'url': 'ftp://x/y'})
        check('F2 非 http 地址 400', code == 400, j.get('error'))
        code, j = js('POST', '/api/resolve', json={'url': MOCK + '/video.m3u8'})
        check('F3 直链原样返回', code == 200 and j.get('url') == MOCK + '/video.m3u8' and not j.get('parser'), j)
        code, j = js('POST', '/api/resolve', json={'url': 'https://example.invalid/watch?id=1'})
        check('F4 非直链走 JSON 解析器并返回结果', code == 200 and j.get('url') == MOCK + '/video.m3u8' and j.get('parser') == '冒烟解析', j)
        code, j = js('POST', '/api/resolve', json={'url': '', 'siteKey': 'nope'})
        check('F5 空地址 + 未知站点 400', code == 400, code)
        code, j = js('POST', '/api/resolve', json={'siteKey': 'p1', 'url': 'https://example.invalid/watch?id=1'})
        check('F6 JSONP 解析 + 逗号多个解析器降级', code == 200 and j.get('url') == MOCK + '/video.m3u8' and j.get('parser') == 'JSONP解析', j)
        code, j = js('POST', '/api/resolve', json={'siteKey': 'p2', 'url': 'https://example.invalid/watch?id=1'})
        check('F7 纯文本 URL 解析结果兼容', code == 200 and j.get('url') == MOCK + '/video.m3u8' and j.get('parser') == '文本解析', j)
        code, j = js('POST', '/api/configs', json={'text': json.dumps({'sites': [{'key': 'probe', 'name': '探测站', 'type': 1, 'api': MOCK + '/cms'}], 'parses': [{'name': '坏解析', 'type': 1, 'url': MOCK + '/bad'}]}, ensure_ascii=False), 'name': '直链探测临时'})
        probe_cfg = (j.get('config') or {}).get('id')
        code, j = js('POST', '/api/resolve', json={'url': MOCK + '/direct-named'})
        check('F8 无扩展名直链首包探测', code == 200 and j.get('url') == MOCK + '/direct-named' and not j.get('parser'), j)
        if probe_cfg:
            req('DELETE', '/api/configs/' + urllib.parse.quote(probe_cfg, safe=''))
            js('POST', '/api/configs/current', json={'id': [c['id'] for c in js('GET', '/api/state')[1]['configs'] if c['name'] == '远程单仓'][0]})

        # ---------------- 代理与净化 ----------------
        code, j = js('GET', '/api/proxy')
        check('G1 代理缺 url 400', code == 400, j.get('error'))
        r = req('GET', '/api/proxy?url=ftp%3A%2F%2Fx%2Fy')
        check('G2 代理非 http 协议 400', r.status_code == 400, r.status_code)
        r = req('GET', '/api/proxy?url=http%3A%2F%2Fads.example.com%2Fad.js')
        check('G3 广告域名被拦截：204 + 标记头', r.status_code == 204 and r.headers.get('x-tvbox-adblock') == '1', (r.status_code, r.headers.get('x-tvbox-adblock')))
        r = req('GET', '/api/proxy?url=' + urllib.parse.quote(MOCK + '/video.m3u8', safe=''))
        text = r.text
        check('G4 m3u8 经代理 200 且重写分片为本地代理', r.status_code == 200 and '/api/proxy?url=' in text and '#EXTM3U' in text, r.status_code)
        check('G5 rules 规则与 ads 域名各删一段（x-tvbox-ads=2）', r.headers.get('x-tvbox-ads') == '2', r.headers.get('x-tvbox-ads'))
        check('G6 净化后不含广告域名与规则片段', 'ads.example.com' not in text and 'rule-ad.ts' not in text and 'seg.ts' in text, '')
        r = req('GET', '/api/proxy?url=' + urllib.parse.quote(MOCK + '/seg.ts?i=0', safe=''), headers={'Range': 'bytes=0-1023'})
        check('G7 分片代理透传 200（可读 96KB）', r.status_code == 200 and len(r.content) == 98304, (r.status_code, len(r.content)))
        r = req('GET', '/api/proxy?url=' + urllib.parse.quote(MOCK + '/missing', safe=''))
        check('G8 上游 404 原样返回', r.status_code == 404, r.status_code)
        code, j = js('GET', '/api/adblock/stats')
        check('G9 广告统计：拦截与过滤均有记录', code == 200 and j.get('blocked', 0) >= 1 and j.get('filtered', 0) >= 1 and j.get('enabled') is True, {k: j.get(k) for k in ('blocked', 'filtered', 'enabled')})
        req('PUT', '/api/settings', json={'adblock': False})
        code, j = js('GET', '/api/adblock/stats')
        check('G10 关闭广告拦截后 stats.enabled=false', j.get('enabled') is False, j.get('enabled'))
        r = req('GET', '/api/proxy?url=' + urllib.parse.quote(MOCK + '/stream.flv', safe=''))
        check('G11 FLV 流代理透传 200', r.status_code == 200 and r.content[:3] == b'FLV', (r.status_code, r.headers.get('content-type')))
        req('PUT', '/api/settings', json={'adblock': True})

        # ---------------- 设置 ----------------
        code, j = js('PUT', '/api/settings', json={'theme': 'day'})
        check('H1 主题切白天', code == 200 and j.get('settings', {}).get('theme') == 'day', j.get('settings', {}).get('theme'))
        code, j = js('PUT', '/api/settings', json={'theme': 'evil'})
        check('H2 非法主题回落 night', j.get('settings', {}).get('theme') == 'night', j.get('settings', {}).get('theme'))
        code, j = js('PUT', '/api/settings', json={'background': 'javascript:alert(1)'})
        check('H3 非法背景地址被清空', j.get('settings', {}).get('background') == '', j.get('settings', {}).get('background'))
        code, j = js('PUT', '/api/settings', json={'background': '/api/background?v=123'})
        check('H4 合法背景地址被保留（兼容旧设置）', j.get('settings', {}).get('background') == '/api/background?v=123', j.get('settings', {}).get('background'))
        tok_bg = S.headers.get('X-TVBox-Token', '')
        code, j = js('PUT', '/api/settings', json={'background': f'/api/background?v=123&token={tok_bg}'})
        check('H4b 带 token 的背景地址被保留', code == 200 and j.get('settings', {}).get('background') == f'/api/background?v=123&token={tok_bg}', j.get('settings', {}).get('background'))
        code, j = js('PUT', '/api/settings', json={'background': '/api/background?v=123&token=evil'})
        check('H4c 非法 token 背景地址被清空', j.get('settings', {}).get('background') == '', j.get('settings', {}).get('background'))
        req('PUT', '/api/settings', json={'window': {'width': 1320, 'height': 860, 'x': None, 'y': None, 'maximized': False}})
        code, j = js('PUT', '/api/settings', json={'window': {'width': 1400}})
        w = (j.get('settings', {}).get('window') or {})
        check('H5 window 局部更新不丢其他字段', w.get('width') == 1400 and w.get('height') == 860 and w.get('maximized') is False, w)
        code, j = js('PUT', '/api/settings', json={'healthTimeout': 1000})
        check('H6 超时设置写入', j.get('settings', {}).get('healthTimeout') == 1000, '')
        code, j = js('PUT', '/api/settings', json={'healthTimeout': 999999})
        check('H7 超时上限钳制到 20000', j.get('settings', {}).get('healthTimeout') == 20000, j.get('settings', {}).get('healthTimeout'))
        code, j = js('PUT', '/api/settings', json={'healthTimeout': 'abc'})
        check('H8 非数值保持原值', j.get('settings', {}).get('healthTimeout') == 20000, j.get('settings', {}).get('healthTimeout'))
        code, j = js('PUT', '/api/settings', json={'evil': 1, 'unknownFlag': True, 'closeAction': 'hack'})
        stv = j.get('settings', {})
        check('H9 未知键不落盘 · 非法关闭动作不改', 'evil' not in stv and 'unknownFlag' not in stv and stv.get('closeAction') != 'hack', {'evil': stv.get('evil'), 'closeAction': stv.get('closeAction')})
        req('PUT', '/api/settings', json={'healthTimeout': 5000, 'background': '', 'closeAction': 'tray'})

        # ---------------- 背景图 ----------------
        code, j = js('POST', '/api/background', json={'data': 'data:image/png;base64,AAAA'})
        check('I1 非 JPEG 背景图 400', code == 400, j.get('error'))
        code, j = js('POST', '/api/background', json={'data': 'data:image/jpeg;base64,' + 'A' * 8})
        bg_url = str(j.get('url', ''))
        check('I2 合法的 JPEG dataURL 被接收且返回带 token 的 URL', code == 200 and bg_url.startswith('/api/background?v=') and f'&token={tok_bg}' in bg_url, j)
        with requests.Session() as anon_bg:
            anon_bg.trust_env = False
            r_css = anon_bg.get(BASE + bg_url, timeout=10)
            r_anon = anon_bg.get(BASE + bg_url.split('&token=')[0], timeout=10)
        check('I2b 返回的背景图 URL 可直接被 CSS 加载（200）', r_css.status_code == 200 and r_css.headers.get('content-type', '').startswith('image/jpeg'), (r_css.status_code, r_css.headers.get('content-type')))
        check('I2c 不带 token 的背景图 URL 被 401 拦截', r_anon.status_code == 401, r_anon.status_code)
        r = req('GET', '/api/background')
        check('I3 背景图 GET 200 image/jpeg', r.status_code == 200 and r.headers.get('content-type', '').startswith('image/jpeg') and len(r.content) > 0, (r.status_code, len(r.content)))
        big = 'data:image/jpeg;base64,' + base64.b64encode(b'\xff' * (4 * 1024 * 1024 + 16)).decode()
        code, j = js('POST', '/api/background', json={'data': big})
        check('I4 超过 4MB 的背景图 400', code == 400, j.get('error'))
        code, j = js('DELETE', '/api/background')
        check('I5 删除背景图 200', code == 200 and j.get('ok') is True, code)
        r = req('GET', '/api/background')
        check('I6 删除后 GET 404', r.status_code == 404, r.status_code)

        # ---------------- 观看记录 / 收藏 ----------------
        code, j = js('POST', '/api/library/history', json={})
        check('J1 历史缺 item 400', code == 400, code)
        item = {'site': 'm1', 'siteName': '冒烟站', 'vod_id': '1', 'vod_name': '冒烟影片', 'vod_pic': '', 'epIndex': 0, 'epName': '第1集', 'progress': 12, 'duration': 100, 'epTotal': 1}
        code, j = js('POST', '/api/library/history', json={'item': item})
        check('J2 新增观看记录 200', code == 200 and len(j.get('history') or []) == 1, code)
        item2 = dict(item, progress=44)
        code, j = js('POST', '/api/library/history', json={'item': item2})
        check('J3 同一影片更新进度不重复', len(j.get('history') or []) == 1 and j['history'][0].get('progress') == 44, j.get('history'))
        code, j = js('GET', '/api/library')
        check('J4 /api/library 返回历史与收藏', code == 200 and 'history' in j and 'favorites' in j, list(j.keys()))
        code, j = js('DELETE', '/api/library/history/m1:1')
        check('J5 删除单条历史', len(j.get('history') or []) == 0, code)
        js('POST', '/api/library/history', json={'item': item})
        code, j = js('DELETE', '/api/library/history')
        check('J6 清空历史', j.get('history') == [], code)
        code, j = js('POST', '/api/library/favorites', json={})
        check('J7 收藏缺 item 400', code == 400, code)
        fav = {'site': 'm1', 'siteName': '冒烟站', 'vod_id': '1', 'vod_name': '冒烟影片', 'vod_pic': ''}
        code, j = js('POST', '/api/library/favorites', json={'item': fav})
        check('J8 新增收藏', code == 200 and len(j.get('favorites') or []) == 1, code)
        code, j = js('POST', '/api/library/favorites', json={'item': fav})
        check('J9 重复收藏不重复', len(j.get('favorites') or []) == 1, len(j.get('favorites') or []))
        code, j = js('DELETE', '/api/library/favorites/m1:1')
        check('J10 取消收藏', len(j.get('favorites') or []) == 0, code)

        # ---------------- 测速 ----------------
        code, j = js('POST', '/api/health', json={})
        h = j.get('health') or {}
        check('K1 测速全部站点 200', code == 200 and j.get('ok') is True and j.get('checked') == 6, {'checked': j.get('checked')})
        check('K2 正常站点 ok 且有延迟', h.get('m1', {}).get('ok') is True and h.get('m1', {}).get('latency', -1) >= 0, h.get('m1'))
        code, j = js('POST', '/api/health', json={'keys': ['m1']})
        check('K3 指定 keys 测速', code == 200 and j.get('checked') == 1, j.get('checked'))
        code, j = js('POST', '/api/health', json={'keys': ['nope']})
        check('K4 未知 key 不报错且 0 个', code == 200 and j.get('checked') == 0, j.get('checked'))

        # ---------------- 直播 ----------------
        code, j = js('GET', '/api/live/0')
        groups = j.get('groups') or []
        check('L1 直播源 200（2 个频道 / 1 个分组）', code == 200 and j.get('ok') is True and j.get('total') == 2 and len(groups) == 1, {'total': j.get('total'), 'groups': len(groups)})
        code, j = js('GET', '/api/live/0?refresh=1')
        check('L2 强制刷新直播源 200', code == 200 and j.get('total') == 2, code)
        code, j = js('GET', '/api/live/1')
        check('L3 无地址的直播项 400', code == 400, code)
        code, j = js('GET', '/api/live/99')
        check('L4 不存在的直播项 404', code == 404, code)
        # Native 老格式直播（channels 内联在配置里）与 proxy:// 明确归因
        native_cfg = {
            'sites': [],
            'lives': [
                {'group': '原生分组', 'channels': [
                    {'name': '原生台一', 'urls': [MOCK + '/live1.m3u8$线路A', MOCK + '/live2.m3u8$线路B']},
                    {'name': '原生台二', 'url': MOCK + '/live2.m3u8'},
                ]},
                {'name': '代理直播', 'url': 'proxy://do=live&type=txt&ext=abc'},
                {'name': '代理直播二', 'url': 'proxy://do=live&type=txt&ext=' + base64.urlsafe_b64encode((MOCK + '/live.m3u').encode()).decode().rstrip('=')},
            ],
        }
        code, j = js('POST', '/api/configs', json={'text': json.dumps(native_cfg, ensure_ascii=False), 'name': 'Native 直播'})
        check('L5 Native 直播配置导入 200', code == 200 and len((j.get('config') or {}).get('lives') or []) == 3, j.get('error'))
        code, j = js('GET', '/api/live/0')
        chans = ((j.get('groups') or [{}])[0].get('channels') or [])
        check('L5b Native 直播内联频道直接返回且剥离 $ 源名',
              code == 200 and j.get('total') == 2 and chans[0].get('url') == MOCK + '/live1.m3u8'
              and len(chans[0].get('urls') or []) == 2 and chans[1].get('name') == '原生台二',
              (code, j.get('total'), chans[:1]))
        code, j = js('GET', '/api/live/1')
        check('L6 非法 proxy:// 直播地址给出明确解析失败说明',
              code == 400 and '无法解析' in (j.get('error') or ''), (code, j.get('error')))
        code, j = js('GET', '/api/live/2')
        check('L6b proxy://do=live&ext=<Base64> 还原并展开真实频道',
              code == 200 and j.get('total') == 2, (code, j.get('error'), j.get('total')))

        # ---------------- 收尾 ----------------
        clean_all()
        code, st = js('GET', '/api/state')
        check('M1 收尾后实例恢复为空', st.get('configs') == [] and st.get('current') is None, '')
        check('M2 设置已复位（夜间 / 无背景 / 广告拦截开）', st['settings'].get('theme') == 'night' and st['settings'].get('background') == '' and st['settings'].get('adblock') is True, '')

        # ---- 鉴权（token 缺失/错误一律 401；header 与 query 两种途径均须携带） ----
        anon = requests.Session()
        code, j = _anon(anon, 'GET', '/api/state')
        check('N1 无 token 访问 401', code == 401 and bool(j.get('error')), code)
        code, j = _anon(anon, 'GET', '/api/state', headers={'X-TVBox-Token': 'wrong-token'})
        check('N2 错误 token 头 401', code == 401, code)
        code, j = _anon(anon, 'GET', '/api/state?token=wrong-token')
        check('N3 错误 token 参数 401', code == 401, code)
        code, j = _anon(anon, 'GET', '/api/state?token=' + urllib.parse.quote(_tok.api_token()))
        check('N4 query token 放行', code == 200, code)
        code, j = _anon(anon, 'GET', '/api/state', headers={'X-TVBox-Token': _tok.api_token()})
        check('N5 header token 放行', code == 200, code)

        # ---------------- 安全与输入边界（O 组） ----------------
        code, _ = _anon(anon, 'GET', '/token.js', headers={'Sec-Fetch-Site': 'cross-site'})
        check('O1 token.js 跨站请求 403（防任意网页窃取 token）', code == 403, code)
        code, _ = _anon(anon, 'GET', '/token.js', headers={'Sec-Fetch-Site': 'same-origin'})
        check('O2 token.js 同源请求放行', code == 200, code)
        code, _ = _anon(anon, 'GET', '/token.js')
        check('O3 token.js 无头客户端放行（curl/调试）', code == 200, code)
        code, _ = _anon(anon, 'GET', '/app.js%00.js')
        check('O4 路径含 NUL 字节 400', code == 400, code)
        code, _ = _anon(anon, 'GET', '/api/site/%zz/home')
        check('O5 非法 percent 编码不 500', code < 500, code)
        code, st = js('GET', '/api/state')
        if not st.get('configs'):
            code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.json', 'name': 'O组边界'})
            check('O6-0 O 组配置导入 200', code == 200 and j.get('ok') is True, code)
        code, j = js('GET', '/api/site/m1/home?t=&pg=abc')
        check('O6 分类页码 pg=abc 规范化为 1 且 200', code == 200 and len(j.get('videos') or []) >= 1, (code, j.get('error')))
        code, j = js('GET', '/api/site/m1/category?t=%E7%94%B5%E8%A7%86%E5%89%A7&pg=abc')
        check('O6b 分类接口 pg=abc 同样规范化', code == 200, (code, j.get('error')))
        req('PUT', '/api/settings', json={'theme': 'day'})
        _, logs = js('GET', '/api/logs?after=0')
        setting_logs = [e for e in (logs.get('entries') or []) if e.get('tag') == '设置' and 'theme' in e.get('msg', '')]
        check('O7 设置变更写入审计日志', bool(setting_logs), len(setting_logs))
        r = req('PUT', '/api/settings', data='{bad json', headers={'Content-Type': 'application/json'})
        check('O8 非法 JSON 设置请求 400', r.status_code == 400, r.status_code)
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.live.m3u', 'name': 'O组直播订阅'})
        ok_m3u = code == 200 and j.get('ok') is True and len((j.get('config') or {}).get('lives') or []) == 1
        check('O9 m3u 直播订阅 URL 导入成功', ok_m3u, (code, j.get('error')))
        code, j = js('GET', '/api/live/0')
        check('O9b 导入后的直播源可解析出频道组', code == 200 and (j.get('total') or 0) == 2, (code, j.get('error')))
        code, j = js('POST', '/api/configs', json={'url': MOCK + '/cfg.park.html', 'name': 'O组网页'})
        check('O10 域名停放 HTML 页给出准确归因', code == 400 and '网页' in (j.get('error') or ''), (code, j.get('error')))
        local_cfg = '/tmp/tvbox-smoke-local-src.json'
        with open(local_cfg, 'w', encoding='utf-8') as lf:
            json.dump({'sites': [{'key': 'l1', 'name': '本地测试站', 'type': 1, 'api': MOCK + '/cms'}]}, lf)
        code, j = js('POST', '/api/configs', json={'url': local_cfg, 'name': '本地文件配置'})
        check('O11 本地路径订阅文件导入 200', code == 200 and (j.get('config') or {}).get('counts', {}).get('sites') == 1, (code, j.get('error')))
        code, j = js('POST', '/api/configs', json={'url': 'file://' + local_cfg, 'name': 'file协议配置'})
        check('O11b file:// 本地订阅导入 200', code == 200 and (j.get('config') or {}).get('counts', {}).get('sites') == 1, (code, j.get('error')))
        code, j = js('POST', '/api/configs', json={'url': local_cfg.replace('/tmp/', 'clan://localhost/'), 'name': 'clan协议配置'})
        check('O11c 不存在的 clan 路径回退远程拉取并明确失败', code == 400, code)

        code, j = js('GET', '/api/site/l1/category?t=1&class=' + urllib.parse.quote('动作'))
        check('O12 分类响应下发站点原生筛选器声明', code == 200 and any((f or {}).get('key') == 'class' for f in (j.get('filters') or [])), (code, j.get('filters')))
        check('O12b 原生筛选键真实生效（结果按 class 收敛）', code == 200 and len(j.get('videos') or []) == 1 and (j.get('filter') or {}).get('supported') is True, (len(j.get('videos') or []), j.get('filter')))
        code, j = js('GET', '/api/site/l1/category?t=1&ac=detail&wd=x&ids=2')
        check('O12c 协议保留字不能被筛选参数覆盖（ac/wd/ids）', code == 200 and len(j.get('videos') or []) == 2, (code, len(j.get('videos') or [])))
        code, j = js('GET', '/api/site/l1/category?t=1&class=' + 'x' * 60)
        check('O12d 超长筛选值被忽略而不是原样透传', code == 200 and len(j.get('videos') or []) == 2 and 'filter' not in j, (code, len(j.get('videos') or []), 'filter' in j))
        try:
            os.remove(local_cfg)
        except OSError:
            pass

        passed = sum(1 for _, ok, _ in REPORT if ok)
        total = len(REPORT)
        print(f'\n========== 接口冒烟：{passed}/{total} 通过 ==========', flush=True)

        if args.report:
            lines = ['# 接口冒烟报告\n',
                     f'> 生成时间：{time.strftime("%Y-%m-%d %H:%M:%S")} · 实例：`{BASE}` · 通过 **{passed}/{total}**\n',
                     '脚本自带 mock 源，不访问外网；覆盖全部 `/api/*` 的正常、异常与边界输入。\n',
                     '| # | 用例 | 结果 | 说明 |', '| ---: | --- | --- | --- |']
            for i, (name, ok, detail) in enumerate(REPORT, 1):
                lines.append(f'| {i} | {name} | {"通过" if ok else "**未通过**"} | {detail.replace("|", "/")} |')
            os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
            open(args.report, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
            print('报告已写入', args.report, flush=True)
        return 0 if passed == total else 1
    finally:
        srv.shutdown()


if __name__ == '__main__':
    sys.exit(main())
