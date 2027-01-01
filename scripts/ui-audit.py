"""UI 综合审核：配色对比度、按钮可点尺寸、弹窗键盘行为、设置分组。

用法：python3 scripts/ui-audit.py --base http://127.0.0.1:17890 --report docs/v0.7-ui-audit.md
"""
import argparse
import os
import sys
import time

from playwright.sync_api import sync_playwright

CHROMIUM = '/usr/bin/chromium'

CONTRAST_JS = """() => {
  const s = getComputedStyle(document.documentElement);
  const get = k => s.getPropertyValue(k).trim();
  const rgb = h => {
    h = h.replace('#', '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  };
  const lum = c => {
    const v = c.map(x => x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4));
    return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  };
  const cr = (a, b) => {
    const x = lum(rgb(a)), y = lum(rgb(b));
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  };
  const bg = get('--bg'), panel = get('--panel');
  const out = {};
  for (const k of ['--text', '--text-2', '--text-3', '--accent-text', '--amber', '--green', '--red']) {
    out[k] = { bg: +cr(get(k), bg).toFixed(2), panel: +cr(get(k), panel).toFixed(2) };
  }
  out['--primary-btn'] = +cr('#ffffff', get('--accent')).toFixed(2);
  return out;
}"""

SMALL_TEXT = '.hint, .set-desc, .pd-hint, .empty-text, .empty-note, .steps, .side-foot, .live-more-note'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--base', default='http://127.0.0.1:17890')
    ap.add_argument('--report', default='')
    args = ap.parse_args()

    results = []
    def check(name, cond, detail=''):
        results.append((name, bool(cond), str(detail)))
        print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else ' → ' + str(detail)[:140]), flush=True)

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROMIUM, headless=True, args=['--no-sandbox'])
        page = browser.new_page(viewport={'width': 1360, 'height': 860})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(args.base + '/?demo=1', wait_until='domcontentloaded')
        page.wait_for_selector('#site-list .site-item', timeout=15000)

        for theme in ('night', 'day'):
            cur = page.evaluate("() => document.documentElement.dataset.theme || 'night'")
            if cur != theme:
                page.click('#btn-theme')
                page.wait_for_timeout(120)
            cr = page.evaluate(CONTRAST_JS)
            bad = [f'{k}/{s}={v}' for k, d in cr.items() if isinstance(d, dict) for s, v in d.items() if v < 4.5]
            if cr['--primary-btn'] < 4.5:
                bad.append(f'--primary-btn={cr["--primary-btn"]}')
            check(f'{theme} 主题文字与强调色对比度均 ≥4.5', not bad, bad)
            check(f'{theme} 主题无说明小字', page.locator(SMALL_TEXT).count() == 0, '')

        # 设置抽屉结构
        page.click('#btn-settings')
        page.wait_for_selector('.drawer')
        groups = page.locator('.drawer .set-group h3').all_text_contents()
        check('设置抽屉整合为 6 组（含运行日志）', len(groups) == 6, groups)
        check('设置分组顺序符合使用路径', groups[:3] == ['外观与窗口', '播放与净化', '订阅与测速'], groups)
        check('设置抽屉无说明小字', page.locator('.drawer ' + SMALL_TEXT).count() == 0, '')

        sizes = page.evaluate("""() => {
          const nodes = Array.from(document.querySelectorAll('.drawer button, .drawer input'));
          return nodes.filter(n => n.offsetParent !== null && !n.hidden)
            .map(n => { const r = n.getBoundingClientRect(); return { t: n.textContent.trim().slice(0, 12) || n.id, w: Math.round(r.width), h: Math.round(r.height) }; })
            .filter(x => x.w < 28 || x.h < 28);
        }""")
        check('设置抽屉可点击控件尺寸 ≥28px', not sizes, sizes)

        # 焦点陷阱：Tab 从最后一个控件回到第一个
        page.evaluate("""() => {
          const nodes = Array.from(document.querySelectorAll('.drawer button, .drawer input'))
            .filter(n => n.offsetParent !== null && !n.hidden);
          nodes[nodes.length - 1].focus();
        }""")
        page.keyboard.press('Tab')
        trapped = page.evaluate("() => !!document.activeElement.closest('.drawer')")
        check('设置抽屉 Tab 焦点不逃逸', trapped, '')

        # Esc 关闭抽屉
        page.keyboard.press('Escape')
        page.wait_for_timeout(120)
        check('Esc 关闭设置抽屉', page.locator('.drawer').count() == 0, '')

        # 订阅管理弹窗
        page.click('#sb-config')
        page.wait_for_selector('.modal')
        check('订阅管理弹窗可打开', page.locator('.modal').count() == 1, '')
        page.keyboard.press('Escape')
        page.wait_for_timeout(120)
        check('Esc 关闭订阅管理弹窗', page.locator('.modal').count() == 0, '')

        check('控制台无 JS 异常', not errors, errors)
        browser.close()

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f'\n========== UI 审核：{passed}/{total} 通过 ==========', flush=True)
    if args.report:
        lines = ['# UI 综合审核\n',
                 f'> 生成时间：{time.strftime("%Y-%m-%d %H:%M:%S")} · 通过 **{passed}/{total}**\n',
                 '| # | 检查项 | 结果 | 明细 |', '| ---: | --- | --- | --- |']
        for i, (name, ok, detail) in enumerate(results, 1):
            lines.append(f'| {i} | {name} | {"通过" if ok else "**未通过**"} | {detail.replace("|", "/")} |')
        os.makedirs(os.path.dirname(os.path.abspath(args.report)), exist_ok=True)
        open(args.report, 'w', encoding='utf-8').write('\n'.join(lines) + '\n')
    return 0 if passed == total else 1


if __name__ == '__main__':
    sys.exit(main())
