#!/usr/bin/env python3
"""生成应用图标与托盘图标：朱红方章 + 米白胶片齿孔、片门与播放三角。"""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "build")
os.makedirs(OUT, exist_ok=True)

RED = (224, 69, 44, 255)
PAPER = (242, 233, 216, 255)


def render(size):
    s = size * 4
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    # 底板：小圆角方章
    d.rounded_rectangle([0, 0, s - 1, s - 1], radius=s * 0.10, fill=RED)

    # 左侧齿孔
    hole = s * 0.062
    for i in range(4):
        y = s * 0.17 + i * s * 0.185
        d.rounded_rectangle(
            [s * 0.13, y, s * 0.13 + hole, y + hole],
            radius=hole * 0.25,
            fill=PAPER,
        )

    # 片门框
    d.rounded_rectangle(
        [s * 0.30, s * 0.24, s * 0.85, s * 0.76],
        radius=s * 0.02,
        outline=PAPER,
        width=int(s * 0.05),
    )

    # 播放三角
    cx, cy = s * 0.595, s * 0.5
    d.polygon(
        [(cx - s * 0.09, cy - s * 0.13), (cx - s * 0.09, cy + s * 0.13), (cx + s * 0.12, cy)],
        fill=PAPER,
    )

    return img.resize((size, size), Image.LANCZOS)


def save_ico(path, img):
    """Windows 图标：同一份 256 画布打包含 16~256 多档尺寸。"""
    img.save(path, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


if __name__ == "__main__":
    render(512).save(os.path.join(OUT, "icon.png"))
    save_ico(os.path.join(OUT, "icon.ico"), render(256))
    render(32).save(os.path.join(OUT, "tray.png"))
    print("icons written to", os.path.abspath(OUT))
