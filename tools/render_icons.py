"""Renders the PNG app icons (mirrors assets/icons/icon.svg) with Pillow.

Usage: python tools/render_icons.py assets/icons
"""
import sys
from PIL import Image, ImageDraw

BG = (20, 15, 31, 255)
ACCENT = (242, 196, 109, 255)
SS = 4  # supersampling factor


def draw_icon(size, rounded, content_scale):
    s = 512 * SS
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=112 * SS, fill=BG)
    else:
        d.rectangle([0, 0, s, s], fill=BG)

    def p(v):  # scale design coordinates around the centre
        return (256 + (v - 256) * content_scale) * SS

    w = int(24 * content_scale * SS)
    lo, hi, arm = p(120), p(392), 70 * content_scale * SS
    radius = 30 * content_scale * SS
    # Full rounded outline, then cut the middle of each edge to leave four brackets.
    d.rounded_rectangle([lo - w / 2, lo - w / 2, hi + w / 2, hi + w / 2], radius=radius + w / 2, outline=ACCENT, width=w)
    g0, g1 = lo + arm, hi - arm
    d.rectangle([g0, lo - w, g1, lo + w], fill=BG)
    d.rectangle([g0, hi - w, g1, hi + w], fill=BG)
    d.rectangle([lo - w, g0, lo + w, g1], fill=BG)
    d.rectangle([hi - w, g0, hi + w, g1], fill=BG)
    for ex, ey in [(g0, lo), (g1, lo), (g0, hi), (g1, hi), (lo, g0), (lo, g1), (hi, g0), (hi, g1)]:
        d.ellipse([ex - w / 2, ey - w / 2, ex + w / 2, ey + w / 2], fill=ACCENT)

    cr = 88 * content_scale * SS
    c = 256 * SS
    d.ellipse([c - cr, c - cr, c + cr, c + cr], fill=ACCENT)
    d.polygon([(p(232), p(208)), (p(232), p(304)), (p(310), p(256))], fill=BG)
    return img.resize((size, size), Image.LANCZOS)


out = sys.argv[1]
draw_icon(192, True, 1.0).save(f"{out}/icon-192.png", optimize=True)
draw_icon(512, True, 1.0).save(f"{out}/icon-512.png", optimize=True)
# Maskable: full bleed, artwork shrunk into the 80 % safe zone.
draw_icon(512, False, 0.8).save(f"{out}/icon-maskable-512.png", optimize=True)
print("ok")
