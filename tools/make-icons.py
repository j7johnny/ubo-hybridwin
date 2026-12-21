#!/usr/bin/env python3
"""Generate the Hybrid Blocker icons (original artwork, not derived from uBO's).

Run manually when the artwork changes; the PNG/SVG outputs are committed.
Needs Pillow. Usage: python3 tools/make-icons.py hybrid/img
"""
import sys
from PIL import Image, ImageDraw

def draw(size, colour):
    s = 8  # supersample
    n = size * s
    im = Image.new('RGBA', (n, n), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    pad = n * 0.06
    d.rounded_rectangle([pad, pad, n - pad, n - pad], radius=n * 0.22, fill=colour)
    w = (255, 255, 255, 255)
    # A plain "H": two posts and a crossbar.
    d.rounded_rectangle([n * 0.27, n * 0.24, n * 0.40, n * 0.76], radius=n * 0.03, fill=w)
    d.rounded_rectangle([n * 0.60, n * 0.24, n * 0.73, n * 0.76], radius=n * 0.03, fill=w)
    d.rectangle([n * 0.38, n * 0.44, n * 0.62, n * 0.56], fill=w)
    return im.resize((size, size), Image.LANCZOS)

ON = (15, 118, 110, 255)    # teal
OFF = (120, 124, 130, 255)  # grey

out = sys.argv[1]
for size in (16, 32, 64, 128, 512):
    draw(size, ON).save(f'{out}/icon_{size}.png', optimize=True)
for size in (16, 32, 64, 128):
    draw(size, OFF).save(f'{out}/icon_{size}_off.png', optimize=True)
open(f'{out}/ublock.svg', 'w').write(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">'
    '<rect x="8" y="8" width="112" height="112" rx="28" fill="#0f766e"/>'
    '<rect x="35" y="31" width="16" height="66" rx="4" fill="#fff"/>'
    '<rect x="77" y="31" width="16" height="66" rx="4" fill="#fff"/>'
    '<rect x="49" y="56" width="30" height="16" fill="#fff"/></svg>\n')
