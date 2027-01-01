"""Electron 实机冒烟（xvfb 下跑真正的桌面壳）：

1. 空数据目录启动 → 引导页、preload 注入（desktop.info）
2. 关闭按钮（closeAction=tray）→ 窗口隐藏、进程存活、trayHintShown 落盘
3. 切到 closeAction=quit 再关闭 → 进程退出，窗口尺寸落盘
4. 窗口位置恢复：屏幕内的位置精确恢复；屏幕外坐标被拉回可见区域
5. 打开数据目录不抛错

用法：python3 scripts/e2e-electron.py
"""
import json
import os
import shutil
import signal
import subprocess
import time

import requests
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = "/tmp/tvbox-e2e-data"
PORT = 9333
STATE = os.path.join(DATA, "state.json")
SHOT = os.path.join(ROOT, "screenshots", "20-electron-window.png")

ELECTRON = os.path.join(ROOT, "node_modules", ".bin", "electron")


def log(*a):
    print("·", *a, flush=True)


def stop_app(proc):
    """连同 xvfb-run / Xvfb / 所有 Electron 子进程一起收掉。"""
    if proc is None:
        return
    try:
        if proc.poll() is None:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass
    try:
        proc.wait(timeout=5)
    except Exception:
        pass


def start_app():
    env = dict(os.environ)
    env["TVBOX_DATA_DIR"] = DATA
    env["ELECTRON_DISABLE_SECURITY_WARNINGS"] = "1"
    proc = subprocess.Popen(
        [
            "xvfb-run", "-a", "-s", "-screen 0 1440x900x24",
            ELECTRON, "--no-sandbox", f"--remote-debugging-port={PORT}", ".",
        ],
        cwd=ROOT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    deadline = time.time() + 25
    while time.time() < deadline:
        try:
            r = requests.get(f"http://127.0.0.1:{PORT}/json/version", timeout=1)
            if r.ok:
                return proc
        except Exception:
            pass
        if proc.poll() is not None:
            raise RuntimeError("Electron 提前退出（可能上一实例未清理干净）")
        time.sleep(0.25)
    stop_app(proc)
    raise RuntimeError("Electron 启动超时")


def connect(p):
    browser = p.chromium.connect_over_cdp(f"http://127.0.0.1:{PORT}")
    for ctx in browser.contexts:
        for page in ctx.pages:
            if page.url.startswith("http://127.0.0.1:"):
                return browser, page
    raise RuntimeError("没有找到主界面页面")


def close_quit(page):
    """点击关闭（closeAction=quit 时窗口先销毁，CDP 目标随之断开，属预期）。"""
    try:
        page.evaluate("() => window.desktop.close()")
    except Exception:
        pass


def wait_exit(proc, sec=8):
    try:
        return proc.wait(timeout=sec)
    except subprocess.TimeoutExpired:
        stop_app(proc)
        raise RuntimeError("进程没有按预期退出")


def write_state(mut):
    with open(STATE, "r", encoding="utf-8") as f:
        st = json.load(f)
    mut(st)
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=2)


def read_state():
    with open(STATE, "r", encoding="utf-8") as f:
        return json.load(f)


def wait_file(path, sec=4.0):
    end = time.time() + sec
    while time.time() < end:
        if os.path.exists(path):
            return True
        time.sleep(0.1)
    return False


def main():
    if os.path.isdir(DATA):
        shutil.rmtree(DATA)
    os.makedirs(DATA, exist_ok=True)
    os.makedirs(os.path.dirname(SHOT), exist_ok=True)

    proc = proc2 = proc3 = None
    with sync_playwright() as p:
        try:
            # ---------- 第一次启动：空数据 ----------
            proc = start_app()
            _browser, page = connect(p)
            page.on("console", lambda m: log("console:", m.type, m.text[:200]) if m.type == "error" else None)
            page.on("pageerror", lambda e: log("pageerror:", str(e)[:300]))
            page.wait_for_selector(".empty-page .empty-title", timeout=15000)
            info = page.evaluate("() => window.desktop.info()")
            log("info:", info)
            assert info["dataDir"] == DATA, info
            expected_version = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf-8"))["version"]
            assert info["version"] == expected_version, info
            plat = page.evaluate("() => window.desktop.platform")
            assert plat == "linux", plat
            page.wait_for_timeout(600)
            page.screenshot(path=SHOT)
            log("已截图", SHOT)

            # 打开数据目录不抛错（Xvfb 下没有文件管理器，结果不校验）
            page.evaluate("() => window.desktop.openDataDir()")
            page.wait_for_timeout(300)

            # ---------- 关闭到托盘 ----------
            page.click("#win-close")
            assert wait_file(STATE, 4.0), "关闭后应写入状态文件"
            page.wait_for_timeout(500)
            assert proc.poll() is None, "关闭到托盘后进程不应退出"
            st = read_state()
            assert st["settings"].get("trayHintShown") is True, "hideToTray 未执行（trayHintShown 未落盘）"
            w = st["settings"].get("window") or {}
            assert w.get("width", 0) >= 1060 and w.get("height", 0) >= 680, w
            # Xvfb 没有窗口管理器，document.visibilityState 不一定跟着 window.hide() 变，仅记录
            vis = page.evaluate("() => document.visibilityState")
            log("关闭到托盘：进程存活、托盘提示已落盘、尺寸已保存", w, "visibility=", vis)

            # ---------- 切到「彻底退出」再关闭 ----------
            base = f"http://127.0.0.1:{info['serverPort']}"
            hdr = {'X-TVBox-Token': open(os.path.join(DATA, 'api-token')).read().strip()}
            r = requests.put(base + "/api/settings", json={"closeAction": "quit"}, headers=hdr, timeout=5)
            assert r.ok, r.text
            close_quit(page)
            code = wait_exit(proc)
            log("彻底退出：进程退出码", code)
            proc = None
            time.sleep(1.0)

            # ---------- 第二次启动：恢复屏幕内的位置 ----------
            def set_bounds(st):
                st["settings"]["window"] = {"x": 120, "y": 90, "width": 1120, "height": 720, "maximized": False}
                st["settings"]["closeAction"] = "quit"

            write_state(set_bounds)
            proc2 = start_app()
            _browser, page = connect(p)
            page.wait_for_selector(".empty-page .empty-title", timeout=15000)
            page.wait_for_timeout(500)
            geo = page.evaluate("() => ({x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight})")
            log("恢复后的窗口位置：", geo)
            assert abs(geo["x"] - 120) <= 2 and abs(geo["y"] - 90) <= 2, geo
            assert geo["w"] == 1120 and geo["h"] == 720, geo
            close_quit(page)
            wait_exit(proc2)
            proc2 = None
            time.sleep(1.0)

            # ---------- 第三次启动：屏幕外坐标不应让窗口丢失 ----------
            def off_screen(st):
                st["settings"]["window"] = {"x": 99999, "y": 99999, "width": 1120, "height": 720, "maximized": False}
                st["settings"]["closeAction"] = "quit"

            write_state(off_screen)
            proc3 = start_app()
            _browser, page = connect(p)
            page.wait_for_selector(".empty-page .empty-title", timeout=15000)
            page.wait_for_timeout(500)
            geo = page.evaluate("() => ({x: window.screenX, y: window.screenY, w: window.outerWidth, h: window.outerHeight})")
            log("屏幕外坐标启动后的窗口位置：", geo)
            assert 0 <= geo["x"] < 1440 and 0 <= geo["y"] < 900, geo
            close_quit(page)
            wait_exit(proc3)
            proc3 = None
        finally:
            stop_app(proc)
            stop_app(proc2)
            stop_app(proc3)

    print("OK: Electron 实机冒烟全部通过", flush=True)


if __name__ == "__main__":
    main()
