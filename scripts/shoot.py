"""用 Playwright + 系统 Chromium 走一遍 v0.6.0 的关键场景并截图。

用法：
    TVBOX_URL=http://127.0.0.1:17890 python3 scripts/shoot.py

脚本会先把这个实例清空（删除全部订阅、历史、收藏），从「全新用户」开始走：
引导页 → 载入演示源 → 首页 → 搜索 → 详情 → 播放 → 下一集卡片 → 收藏 →
继续观看 → 历史 → 收藏页 → 自动换源 → 长片名/无海报 → 测速 → 设置 → 订阅管理 →
故障信源 → 窄窗口首页/播放器 →
v0.4：发现页筛选条 → 筛选菜单 → 地区筛选 → 地区+年份+排序组合 → 清除条件 →
XML 站不支持筛选的降级提示 → 分类总览 → 瓦片进入分类 → 直播页 → GBK TXT 直播源 →
直播播放 → 直播失败卡片与返回 → 窄窗口发现页/分类/直播 →
v0.5：标题栏切白天 → 白天直播 / 发现 / 设置（含外观：主题分段与背景图） / 详情 / 窄窗口 → 切回夜间。

v0.6：结尾做一次「无小字」回归，确认界面里不再出现说明性小字。

注意：会清空该实例的数据，请对测试实例使用；演示源需已启动在 18080。
"""
import base64
import os
import sys
import urllib.parse

import requests
from playwright.sync_api import sync_playwright

BASE = os.environ.get("TVBOX_URL", "http://127.0.0.1:17890").rstrip("/")
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "screenshots")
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


def wait(page, ms=600):
    page.wait_for_timeout(ms)


def reset_instance():
    """清空订阅、历史、收藏，让实例回到全新状态（含主题复位，避免被其他脚本留下的白天主题污染）。"""
    import tvbox_token
    s = requests.Session()
    tvbox_token.apply_token(s)
    st = s.get(BASE + "/api/state", timeout=10).json()
    for c in st.get("configs", []):
        s.delete(BASE + "/api/configs/" + urllib.parse.quote(c["id"], safe=""), timeout=10)
    s.delete(BASE + "/api/library/history", timeout=10)
    lib = s.get(BASE + "/api/library", timeout=10).json()
    for f in lib.get("favorites", []):
        key = f["site"] + ":" + str(f["vod_id"])
        s.delete(BASE + "/api/library/favorites/" + urllib.parse.quote(key, safe=""), timeout=10)
    s.put(BASE + "/api/settings", json={"theme": "night"}, timeout=10)
    print("reset ok", flush=True)


def main():
    reset_instance()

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
            viewport={"width": 1360, "height": 860},
            device_scale_factor=1,
            locale="zh-CN",
        )
        ctx.add_init_script(MOCK_DESKTOP)
        page = ctx.new_page()
        errors = []
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append("pageerror: " + str(e)))

        # 0. 全新用户：引导页
        page.goto(BASE + "/?demo=0", wait_until="networkidle")
        page.wait_for_selector(".empty-page .empty-title", timeout=10000)
        page.evaluate("document.fonts.ready")
        wait(page, 700)
        shot(page, "00-onboarding.png")

        # 1. 载入演示源 → 首页
        page.click("#ob-demo")
        page.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        wait(page, 1200)
        shot(page, "01-home.png")

        # 2. 搜索（流式结束后）
        page.goto(BASE + "/?view=search&wd=" + urllib.parse.quote("夜"), wait_until="domcontentloaded")
        page.wait_for_function(
            "() => { const s = document.querySelector('.search-summary'); return s && /条结果/.test(s.textContent); }",
            timeout=20000,
        )
        wait(page, 900)
        shot(page, "02-search.png")

        # 2b. 搜索页底部：查询失败的信源与单独重试
        if page.locator(".search-failed").count():
            page.evaluate("() => { const m = document.querySelector('#main'); if (m) m.scrollTop = m.scrollHeight; }")
            wait(page, 400)
            shot(page, "02b-search-failed.png")

        # 3. 详情
        page.goto(BASE + "/?view=detail&site=mockA&id=1001", wait_until="domcontentloaded")
        page.wait_for_selector(".detail-title", timeout=15000)
        wait(page, 900)
        shot(page, "03-detail.png")

        # 3b. 真实功能链路：解析 → 多清晰度 → 广告过滤 → 外挂字幕 → 跳过片头
        page.goto(BASE + "/?view=detail&site=mockA&id=1004", wait_until="domcontentloaded")
        page.wait_for_selector(".detail-title", timeout=15000)
        wait(page, 600)
        shot(page, "20-detail-cleaned.png")
        page.click("#ep-grid .ep >> nth=0")
        page.wait_for_selector("#player-el #video", timeout=10000)
        page.wait_for_selector(".toast:has-text('已过滤')", timeout=10000)
        wait(page, 350)
        shot(page, "21-adblock-toast.png")
        page.wait_for_function("() => { const v = document.querySelector('#video'); return v && v.currentTime > 0.4; }", timeout=10000)
        page.click("#p-quality")
        wait(page, 380)
        shot(page, "22-quality-menu.png")
        page.click("#pmenu .pmenu-item:has-text('240P')")
        page.wait_for_function("() => { const v = document.querySelector('#video'); return v && v.videoWidth === 426; }", timeout=12000)
        wait(page, 200)
        page.click("#p-sub")
        page.wait_for_selector("#pdialog", timeout=5000)
        page.fill("#sub-url", "http://127.0.0.1:18080/subs/ep1.srt")
        page.click("#sub-fetch")
        page.wait_for_function(
            "() => { const v = document.querySelector('#video'); return v && v.textTracks.length && v.textTracks[0].cues && v.textTracks[0].cues.length === 3; }",
            timeout=8000,
        )
        page.click("#pd-close")
        page.wait_for_function("() => { const v = document.querySelector('#video'); return v && v.currentTime > 2.6; }", timeout=10000)
        page.mouse.move(680, 430)
        wait(page, 500)
        shot(page, "23-subtitle.png")
        page.click("#p-more")
        wait(page, 320)
        shot(page, "24-more-menu.png")
        page.click("#pmenu .pmenu-item:has-text('片头片尾')")
        page.wait_for_selector("#pdialog", timeout=5000)
        page.fill("#skip-intro", "3")
        page.click("#skip-save")
        wait(page, 400)
        page.evaluate("() => { const v = document.querySelector('#video'); v.currentTime = 0.1; v.play(); }")
        page.wait_for_selector(".toast:has-text('已跳过片头 3 秒')", timeout=8000)
        wait(page, 300)
        shot(page, "25-skip-intro.png")
        page.keyboard.press("Escape")
        wait(page, 500)
        page.keyboard.press("Escape")
        wait(page, 400)

        # 4. 播放第 1 集（回到 1001 详情）
        page.goto(BASE + "/?view=detail&site=mockA&id=1001", wait_until="domcontentloaded")
        page.wait_for_selector(".detail-title", timeout=15000)
        wait(page, 500)
        page.click("#detail-play")
        page.wait_for_selector("#player-el #video", timeout=10000)
        page.wait_for_function("() => { const v = document.querySelector('#video'); return v && v.currentTime > 1.2; }", timeout=15000)
        page.mouse.move(680, 430)
        wait(page, 400)
        shot(page, "04-player.png")

        # 4b. 展开片单（线路 + 选集）
        page.click("#p-side-top")
        wait(page, 500)
        shot(page, "05-player-lineup.png")
        page.click("#ps-close")
        wait(page, 300)
        page.mouse.move(680, 430)

        # 5. 自动下一集卡片（6 秒演示片结束）
        page.wait_for_selector("#next-card.show", timeout=15000)
        wait(page, 700)
        page.mouse.move(680, 430)
        wait(page, 200)
        shot(page, "06-next-card.png")

        # 点「立即播放」进第 2 集，播放 2 秒后关闭（留下进度）
        page.click("#next-go")
        page.wait_for_function(
            "() => { const v = document.querySelector('#video'); return v && v.currentTime > 1.5 && !document.querySelector('#next-card.show'); }",
            timeout=15000,
        )
        wait(page, 300)
        page.keyboard.press("Escape")
        page.wait_for_selector(".detail-title", timeout=8000)
        wait(page, 500)

        # 6. 收藏 + 续播详情
        page.click("#detail-fav")
        wait(page, 700)
        shot(page, "07-detail-resume.png")

        # 7. 首页（带继续观看）
        page.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page.wait_for_selector(".rail .cw", timeout=15000)
        page.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        wait(page, 1200)
        shot(page, "08-home-continue.png")

        # 8. 观看历史
        page.goto(BASE + "/?view=history", wait_until="domcontentloaded")
        page.wait_for_selector(".hitem", timeout=10000)
        wait(page, 800)
        shot(page, "09-history.png")

        # 9. 收藏页
        page.goto(BASE + "/?view=favorites", wait_until="domcontentloaded")
        page.wait_for_selector(".card:not(.skeleton)", timeout=10000)
        wait(page, 1000)
        shot(page, "10-favorites.png")

        # 10. 自动换源：mockB 线路全部失效
        page.goto(BASE + "/?view=detail&site=mockB&id=2001", wait_until="domcontentloaded")
        page.wait_for_selector(".detail-title", timeout=15000)
        wait(page, 500)
        page.click("#detail-play")
        page.wait_for_selector("#player-el #video", timeout=10000)
        page.wait_for_function(
            "() => { const s = document.querySelector('.player-sub'); const v = document.querySelector('#video');"
            " return s && !s.textContent.includes('演示站 B') && v && v.currentTime > 1.2; }",
            timeout=30000,
        )
        page.mouse.move(680, 430)
        wait(page, 500)
        shot(page, "11-autoswitch.png")
        page.keyboard.press("Escape")
        wait(page, 400)
        page.keyboard.press("Escape")
        wait(page, 300)

        # 11. 长片名 + 24 集
        page.goto(BASE + "/?view=detail&site=mockA&id=1008", wait_until="domcontentloaded")
        page.wait_for_selector(".detail-title", timeout=15000)
        wait(page, 900)
        shot(page, "12-detail-long.png")

        # 12. 无海报
        page.goto(BASE + "/?view=detail&site=mockA&id=1012", wait_until="domcontentloaded")
        page.wait_for_selector(".detail-title", timeout=15000)
        wait(page, 900)
        shot(page, "13-detail-noposter.png")

        # 13. 信源测速（等跑完）
        page.goto(BASE + "/?view=health&run=1", wait_until="domcontentloaded")
        page.wait_for_selector("#health-run", timeout=10000)
        page.wait_for_function(
            "() => { const b = document.querySelector('#health-run'); return b && !b.disabled && /开始测速/.test(b.textContent); }",
            timeout=30000,
        )
        wait(page, 600)
        shot(page, "14-health.png")

        # 14. 设置抽屉
        page.goto(BASE + "/?view=settings", wait_until="domcontentloaded")
        page.wait_for_selector(".drawer", timeout=10000)
        wait(page, 700)
        shot(page, "15-settings.png")
        page.evaluate("() => { const b = document.querySelector('.drawer-body'); if (b) b.scrollTop = 386; }")
        wait(page, 350)
        shot(page, "15b-settings-play.png")
        page.evaluate("() => { const b = document.querySelector('.drawer-body'); if (b) b.scrollTop = 0; }")

        # 15. 订阅管理
        page.goto(BASE + "/?view=config", wait_until="domcontentloaded")
        page.wait_for_selector(".modal", timeout=10000)
        wait(page, 700)
        shot(page, "16-config.png")

        # 16. 故障信源的空态
        page.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page.wait_for_selector(".site-item[data-key='mockD']", timeout=15000)
        page.click(".site-item[data-key='mockD']")
        page.wait_for_function(
            "() => { const t = document.querySelector('.empty-title'); return t && /没有响应/.test(t.textContent); }",
            timeout=15000,
        )
        wait(page, 600)
        shot(page, "17-source-error.png")

        # 17. 窄窗口（1060×680）
        ctx2 = browser.new_context(
            viewport={"width": 1060, "height": 680},
            device_scale_factor=1,
            locale="zh-CN",
        )
        ctx2.add_init_script(MOCK_DESKTOP)
        page2 = ctx2.new_page()
        page2.on("console", lambda m: errors.append("[narrow] " + m.text) if m.type == "error" else None)
        page2.on("pageerror", lambda e: errors.append("[narrow] pageerror: " + str(e)))

        page2.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page2.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        wait(page2, 1200)
        shot(page2, "18-narrow-home.png")

        page2.goto(BASE + "/?view=detail&site=mockA&id=1001", wait_until="domcontentloaded")
        page2.wait_for_selector(".detail-title", timeout=15000)
        wait(page2, 700)
        page2.click("#detail-play")
        page2.wait_for_selector("#player-el #video", timeout=10000)
        page2.wait_for_function("() => { const v = document.querySelector('#video'); return v && v.currentTime > 1.2; }", timeout=15000)
        page2.mouse.move(530, 340)
        wait(page2, 400)
        shot(page2, "19-narrow-player.png")
        page2.keyboard.press("Escape")

        # 17b. 窄窗口：发现页筛选 / 分类 / 直播
        page2.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page2.wait_for_selector(".site-item[data-key='mockA']", timeout=15000)
        page2.click(".site-item[data-key='mockA']")
        page2.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        page2.wait_for_selector("#filter-bar", timeout=10000)
        wait(page2, 900)
        shot(page2, "36-narrow-discovery.png")

        page2.click(".nav-item[data-nav='catalog']")
        page2.wait_for_selector(".cat-tile", timeout=15000)
        wait(page2, 700)
        shot(page2, "37-narrow-catalog.png")

        page2.click(".nav-item[data-nav='live']")
        page2.wait_for_selector(".ch-card", timeout=15000)
        wait(page2, 700)
        shot(page2, "38-narrow-live.png")

        # 18. v0.4 发现页：筛选条
        page.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page.wait_for_selector(".site-item[data-key='mockA']", timeout=15000)
        page.click(".site-item[data-key='mockA']")
        page.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        page.wait_for_selector("#filter-bar", timeout=10000)
        wait(page, 900)
        shot(page, "26-v4-discovery-filters.png")

        # 18b. 打开「地区」筛选菜单
        page.click(".fchip[data-f='area']")
        page.wait_for_selector("#fmenu", timeout=5000)
        wait(page, 350)
        shot(page, "27-v4-filter-menu.png")

        # 18c. 选「美国」→ 只剩 2 部，筛选条出现已选值与「清除条件」
        page.click("#fmenu .fmenu-item[data-v='美国']")
        page.wait_for_function(
            "() => { const c = document.querySelectorAll('.card:not(.skeleton)').length;"
            " return c === 2 && document.querySelector('.fchip[data-f=\"area\"].on') && document.querySelector('#filter-clear'); }",
            timeout=15000,
        )
        wait(page, 700)
        shot(page, "28-v4-filter-us.png")

        # 18d. 地区 + 年份 + 排序 组合
        page.click(".fchip[data-f='year']")
        page.wait_for_selector("#fmenu", timeout=5000)
        page.click("#fmenu .fmenu-item[data-v='2024']")
        page.wait_for_function(
            "() => { const c = document.querySelectorAll('.card:not(.skeleton)').length;"
            " return c === 2 && document.querySelector('.fchip[data-f=\"year\"].on'); }",
            timeout=15000,
        )
        wait(page, 500)
        page.click(".fchip[data-f='order']")
        page.wait_for_selector("#fmenu", timeout=5000)
        wait(page, 300)
        shot(page, "29-v4-filter-order-menu.png")
        page.click("#fmenu .fmenu-item[data-v='score']")
        page.wait_for_function(
            "() => { return document.querySelector('.fchip[data-f=\"order\"].on') && document.querySelectorAll('.card:not(.skeleton)').length === 2; }",
            timeout=15000,
        )
        wait(page, 700)
        shot(page, "30-v4-filter-combo.png")
        page.click("#filter-clear")
        page.wait_for_function(
            "() => document.querySelectorAll('.card:not(.skeleton)').length >= 6 && !document.querySelector('.fchip.on')",
            timeout=15000,
        )
        wait(page, 500)

        # 19. XML 站不支持筛选：清空条件 + toast + 说明条
        page.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page.wait_for_selector(".site-item[data-key='mockC']", timeout=15000)
        page.click(".site-item[data-key='mockC']")
        page.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        page.wait_for_selector("#filter-bar", timeout=10000)
        wait(page, 500)
        page.click(".fchip[data-f='area']")
        page.wait_for_selector("#fmenu", timeout=5000)
        page.click("#fmenu .fmenu-item[data-v='美国']")
        page.wait_for_selector(".filter-note", timeout=15000)
        page.wait_for_selector(".toast", timeout=5000)
        wait(page, 400)
        shot(page, "31-v4-filter-unsupported.png")

        # 20. 分类总览
        page.click(".nav-item[data-nav='catalog']")
        page.wait_for_selector(".cat-tile", timeout=15000)
        wait(page, 800)
        shot(page, "32-v4-catalog.png")

        # 20b. 点瓦片进入分类
        page.locator(".cat-tile").nth(1).click()
        page.wait_for_function(
            "() => document.querySelectorAll('.card:not(.skeleton)').length > 0 && document.querySelector('.tab.active') && !document.querySelector('.tab[data-t=\"\"].active')",
            timeout=15000,
        )
        wait(page, 800)
        shot(page, "33-v4-catalog-category.png")

        # 21. 直播页（M3U）
        page.click(".nav-item[data-nav='live']")
        page.wait_for_selector(".ch-card", timeout=15000)
        wait(page, 700)
        shot(page, "34-v4-live.png")

        # 21b. 切到 GBK TXT 源（分组与频道仍正常解析）
        page.locator(".live-src").nth(1).click()
        page.wait_for_function(
            "() => document.querySelectorAll('.ch-card').length === 3 && document.querySelector('.live-src.active')?.dataset.i === '1'",
            timeout=15000,
        )
        wait(page, 600)
        shot(page, "35-v4-live-txt-gbk.png")

        # 21c. 播一个频道（直播模式）
        page.locator(".ch-card").first.click()
        page.wait_for_selector("#player-el #video", timeout=10000)
        page.wait_for_function(
            "() => { const v = document.querySelector('#video'); return v && v.videoWidth > 0; }",
            timeout=20000,
        )
        wait(page, 800)
        page.mouse.move(680, 430)
        wait(page, 400)
        shot(page, "36-v4-live-player.png")
        hist = page.evaluate("() => JSON.parse(localStorage.getItem('tvbox.history.v1') || '[]').length")
        print("live history entries:", hist, flush=True)
        page.keyboard.press("Escape")
        wait(page, 500)
        page.wait_for_selector(".ch-card", timeout=8000)

        # 21d. 直播失败卡片：拦掉代理请求模拟直播中断 → 返回直播列表
        page.route("**/api/proxy**", lambda route: route.abort())
        page.locator(".ch-card").first.click()
        page.wait_for_selector("#player-el #video", timeout=10000)
        page.mouse.move(680, 430)
        page.wait_for_selector("#player-fail:not([hidden])", timeout=20000)
        wait(page, 400)
        shot(page, "37-v4-live-fail.png")
        page.click("#fail-close")
        page.wait_for_selector(".ch-card", timeout=8000)
        page.unroute("**/api/proxy**")
        wait(page, 300)

        # 22. v0.5 双主题：标题栏按钮切到白天 → 直播 / 发现 / 设置 / 详情 / 窄窗口，最后切回夜间
        page.click("#btn-theme")
        page.wait_for_selector("html[data-theme='day']", timeout=5000)
        wait(page, 900)
        shot(page, "39-v5-day-live.png")

        page.click(".nav-item[data-nav='home']")
        page.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        wait(page, 800)
        shot(page, "40-v5-day-home.png")

        page.goto(BASE + "/?view=settings", wait_until="domcontentloaded")
        page.wait_for_selector("#seg-theme", timeout=10000)
        page.wait_for_selector("#seg-theme button.active[data-v='day']", timeout=5000)
        wait(page, 700)
        shot(page, "41-v5-day-settings.png")
        # 设置里的分段也能切：夜间 → 白天
        page.click("#seg-theme button[data-v='night']")
        page.wait_for_selector("html[data-theme='night']", timeout=5000)
        page.click("#seg-theme button[data-v='day']")
        page.wait_for_selector("html[data-theme='day']", timeout=5000)
        page.click("#set-close")
        wait(page, 400)

        page.goto(BASE + "/?view=detail&site=mockA&id=1001", wait_until="domcontentloaded")
        page.wait_for_selector(".detail-title", timeout=15000)
        wait(page, 800)
        shot(page, "42-v5-day-detail.png")

        page2.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page2.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        wait(page2, 1000)
        shot(page2, "43-v5-day-narrow.png")

        # 22b. 自定义背景图：上传 demo/wall.jpg → 白天 / 夜间各看一眼 → 清除并复位
        with open(os.path.join(os.path.dirname(OUT), "demo", "wall.jpg"), "rb") as f:
            data = "data:image/jpeg;base64," + base64.b64encode(f.read()).decode()
        import tvbox_token
        s = requests.Session()
        tvbox_token.apply_token(s)
        up = s.post(BASE + "/api/background", json={"data": data}, timeout=20).json()
        s.put(BASE + "/api/settings", json={"background": up["url"]}, timeout=10)
        page.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        page.wait_for_selector("html[data-wall='on']", timeout=5000)
        wait(page, 1000)
        shot(page, "44-v5-day-wall.png")
        page.click("#btn-theme")
        page.wait_for_selector("html[data-theme='night']", timeout=5000)
        wait(page, 800)
        shot(page, "45-v5-night-wall.png")
        s.delete(BASE + "/api/background", timeout=10)
        s.put(BASE + "/api/settings", json={"background": "", "theme": "night"}, timeout=10)

        # 切回夜间，测试实例复位
        page2.goto(BASE + "/?demo=0", wait_until="domcontentloaded")
        page2.wait_for_selector(".card:not(.skeleton)", timeout=15000)
        wait(page2, 500)

        # 23. v0.6 无小字回归：界面里不应再出现说明性小字
        def small_text_count():
            return page.evaluate(
                "() => document.querySelectorAll('.hint, .set-desc, .pd-hint, .empty-text, .empty-note, .steps, .side-foot, .live-more-note').length"
            )

        small_bad = []
        for name, url, sel, timeout in [
            ("settings", "/?view=settings", ".drawer", 10000),
            ("config", "/?view=config", ".modal", 10000),
            ("health", "/?view=health", "#health-run", 10000),
            ("search-empty", "/?view=search&wd=zzzzzz", ".empty-inline", 20000),
        ]:
            page.goto(BASE + url, wait_until="domcontentloaded")
            page.wait_for_selector(sel, timeout=timeout)
            wait(page, 400)
            if small_text_count():
                small_bad.append(name)
        print("small-text check:", "ok" if not small_bad else small_bad, flush=True)
        if small_bad:
            sys.exit(1)

        browser.close()

        real = [e for e in errors if "Failed to load resource" not in e]
        print("console errors:", real if real else "none", flush=True)
        if real:
            sys.exit(1)


if __name__ == "__main__":
    main()
