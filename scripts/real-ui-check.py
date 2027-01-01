"""在界面层面对真实公开源做一次走查（详情 → 播放 → 清晰度菜单）。

用法：
    TVBOX_URL=http://127.0.0.1:17891 python3 scripts/real-ui-check.py --site <key> --id <vod_id> --prefix real

只截图与记录状态，不修改实例里的订阅/历史（会清掉该实例的播放历史与收藏）。
"""
import argparse
import json
import os
import sys

import requests
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tvbox_token

BASE = os.environ.get("TVBOX_URL", "http://127.0.0.1:17891").rstrip("/")
API = requests.Session()
API.trust_env = False
tvbox_token.apply_token(API)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "screenshots")
os.makedirs(OUT, exist_ok=True)

MOCK_DESKTOP = """
window.desktop = {
  platform: 'win32',
  minimize(){}, toggleMaximize(){}, close(){}, onMaximizeChange(){},
  onHidden(){},
  info: async () => ({}),
};
"""


def shot(page, name):
    path = os.path.join(OUT, name)
    page.screenshot(path=path)
    print("saved", name, flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--site", required=True)
    ap.add_argument("--id", required=True)
    ap.add_argument("--prefix", default="real")
    args = ap.parse_args()

    # 用接口先确认详情页有内容，避免在界面里空等
    detail = API.get(
        f"{BASE}/api/site/{args.site}/detail", params={"id": args.id}, timeout=40
    ).json()
    print(
        "detail:",
        detail.get("vod_name"),
        "| sources:",
        len(detail.get("sources") or []),
        "| episodes:",
        [len(r.get("episodes") or []) for r in (detail.get("sources") or [])],
        flush=True,
    )
    if not detail.get("sources"):
        print("NO ROUTES", flush=True)
        return 2

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path="/usr/bin/chromium",
            args=[
                "--no-sandbox",
                "--disable-dev-shm-usage",
                "--autoplay-policy=no-user-gesture-required",
                "--hide-scrollbars",
            ],
        )
        ctx = browser.new_context(
            viewport={"width": 1360, "height": 860}, locale="zh-CN"
        )
        ctx.add_init_script(MOCK_DESKTOP)
        page = ctx.new_page()
        errors = []
        bad = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on(
            "response",
            lambda r: bad.append(f"{r.status} {r.url[:110]}") if r.status >= 400 else None,
        )

        page.goto(
            f"{BASE}/?view=detail&site={args.site}&id={args.id}",
            wait_until="domcontentloaded",
        )
        page.wait_for_selector("#ep-grid .ep, #detail-play", timeout=45000)
        page.wait_for_timeout(1500)
        shot(page, f"26-{args.prefix}-detail.png")

        # 点第一集（更接近用户实际操作），没有分集就点主按钮
        ep = page.query_selector("#ep-grid .ep")
        (ep or page.query_selector("#detail-play")).click()
        print("clicked:", "episode" if ep else "play", flush=True)

        # 等真正起播或出现失败卡片
        started = False
        for _ in range(60):
            page.wait_for_timeout(1000)
            info = page.evaluate(
                """() => {
                  const v = document.querySelector('#video');
                  const fail = document.querySelector('#player-root .fail, .player-fail');
                  return {
                    t: v ? v.currentTime : -1,
                    w: v ? v.videoWidth : 0,
                    h: v ? v.videoHeight : 0,
                    rs: v ? v.readyState : 0,
                    src: v && v.currentSrc ? v.currentSrc.slice(0, 120) : '',
                    fail: fail ? fail.innerText.slice(0, 200) : '',
                    toast: (document.querySelector('.toast') || {}).innerText || '',
                  };
                }"""
            )
            if info["w"] > 0 and info["t"] > 0:
                started = True
                break
            if info["fail"]:
                break
        print("playback:", json.dumps(info, ensure_ascii=False), flush=True)
        page.wait_for_timeout(2500)
        shot(page, f"27-{args.prefix}-player.png")

        # 清晰度按钮/菜单
        q = page.query_selector("#p-quality")
        qinfo = {"visible": bool(q and q.is_visible()), "text": (q.inner_text() if q else "")}
        if q and q.is_visible():
            q.click()
            page.wait_for_timeout(500)
            items = page.eval_on_selector_all(
                "#player-root .pmenu .pmenu-item", "els => els.map(e => e.innerText)"
            )
            qinfo["menu"] = items
            shot(page, f"28-{args.prefix}-quality.png")
            page.keyboard.press("Escape")
        print("quality:", json.dumps(qinfo, ensure_ascii=False), flush=True)

        # 广告过滤统计（针对本次播放以来的增量不可精确切分，读总览即可）
        try:
            st = API.get(BASE + "/api/adblock/stats", timeout=10).json()
            print("adblock:", json.dumps({k: st.get(k) for k in ("enabled", "blocked", "filtered", "ads", "rules")}, ensure_ascii=False), flush=True)
            print("adblock recent:", json.dumps((st.get("recent") or [])[-3:], ensure_ascii=False), flush=True)
        except Exception as e:  # noqa: BLE001
            print("adblock stats error", e, flush=True)

        print("console errors:", errors[:5] if errors else "none", flush=True)
        print("http>=400:", bad[:8] if bad else "none", flush=True)
        browser.close()
    return 0 if started else 1


if __name__ == "__main__":
    sys.exit(main())
