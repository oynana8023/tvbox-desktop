"""测试脚本公共 helper：读取被测实例的 API token。

服务端 /api/* 一律要求鉴权（X-TVBox-Token 头或 ?token= 参数）。
token 由服务启动时写入数据目录 api-token 文件（0600），本 helper 按以下顺序取：
    1. 环境变量 TVBOX_TOKEN
    2. 环境变量 TVBOX_DATA_DIR 指向目录下的 api-token
    3. 默认数据目录 ~/.tvbox-desktop/api-token

用法：
    import tvbox_token
    S = requests.Session()
    tvbox_token.apply_token(S)
"""
import os


def api_token():
    t = os.environ.get('TVBOX_TOKEN')
    if t:
        return t.strip()
    dirs = []
    d = os.environ.get('TVBOX_DATA_DIR')
    if d:
        dirs.append(d)
    dirs.append(os.path.expanduser('~/.tvbox-desktop'))
    for dd in dirs:
        f = os.path.join(dd, 'api-token')
        if os.path.exists(f):
            try:
                return open(f).read().strip()
            except OSError:
                pass
    return ''


def apply_token(session):
    t = api_token()
    if t:
        session.headers['X-TVBox-Token'] = t
    return t
