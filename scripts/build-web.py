"""build-web：把 web/src/ 下的四个前端模块按序装配为单个 web/app.js。

模块共享同一个 IIFE 词法环境，按原分节顺序机械拼接，保证行为与拆分前逐字节一致；
浏览器仍只加载一个 /app.js，CSP、缓存、Electron 加载方式全部不变。

用法：
    python3 scripts/build-web.py            # 生成 web/app.js
    python3 scripts/build-web.py --check    # 校验产物与模块拼接结果一致（不写文件）
"""
import argparse
import hashlib
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODULES = ['api.js', 'ui.js', 'player.js', 'shell.js']


def assembled():
    parts = []
    for name in MODULES:
        with open(os.path.join(ROOT, 'web', 'src', name), encoding='utf-8') as f:
            parts.append(f.read())
    return ''.join(parts)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    args = ap.parse_args()
    out = assembled()
    target = os.path.join(ROOT, 'web', 'app.js')
    digest = hashlib.sha256(out.encode('utf-8')).hexdigest()
    if args.check:
        cur = open(target, encoding='utf-8').read()
        ok = cur == out
        print('OK' if ok else 'OUTDATED', digest, target)
        return 0 if ok else 1
    with open(target, 'w', encoding='utf-8') as f:
        f.write(out)
    print(f'built web/app.js ({len(out.encode("utf-8"))} bytes, sha256 {digest[:16]}…, '
          f'modules: {", ".join(MODULES)})')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
