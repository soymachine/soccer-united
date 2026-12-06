#!/usr/bin/env python3
"""Rebuild docs/design/hud_mock.png (+ _x3) deterministically from ref/soccer_ref.png, docs/design/font5x7.txt
and the shapes in docs/design/hud.md. Written by D/design-lead (the original D/scene-refs generator was never
committed). Usage: python3 docs/design/gen/hud_mock.py [--check]  (--check: compare with the existing mock, write nothing).
Positions are the hud.md §1-2 rules applied to the ref scene:
  holder box  x 4..(8+w), y 4..15, fill 7, text (6,6) white   (owner = white team, '9 VIDOVIC' from data/teams.json CRO)
  clock       "37'" right-aligned so its shadow column is x 315, y 6
  P1 marker   solid U1, figure ground row gy 94, head column hx 177  (ink rows gy-18..gy-15)
  P2 marker   hollow U2, gy 69, hx 211
  P2 arrow    off-screen right edge: digit '2' + 2-px gap + hollow arrow, box (incl. shadow) clamped to x 2..317, top row 116
"""
import sys, os
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
BLACK, WHITE, SHADOW = (0, 0, 0), (240, 240, 240), (0, 48, 0)
U1, U2 = (240, 224, 64), (64, 192, 240)

def load_font():
    g, cur = {}, None
    for l in open(os.path.join(ROOT, 'docs/design/font5x7.txt'), encoding='utf-8').read().split('\n'):
        if l.startswith('== '):
            cur = l[3:]; g[cur] = []
        elif cur is not None and len(l) == 5 and set(l) <= set('#.'):
            g[cur].append(l)
    return g

def ink_text(font, s, x, y):
    pts = []
    for i, ch in enumerate(s):
        for r, row in enumerate(font.get(ch, [])):  # space = no glyph
            pts += [(x + 6 * i + c, y + r) for c, v in enumerate(row) if v == '#']
    return pts

def shape(rows, x, y):
    return [(x + c, y + r) for r, row in enumerate(rows) for c, v in enumerate(row) if v == '#']

def draw(im, pts, col):
    """standard HUD rule: full black shadow pass at (+1,+1), then the ink pass"""
    for (px, py) in pts:
        if 0 <= px + 1 < 320 and 0 <= py + 1 < 256: im.putpixel((px + 1, py + 1), BLACK)
    for (px, py) in pts:
        im.putpixel((px, py), col)

MARK_SOLID = ['#######', '.#####.', '..###..', '...#...']
MARK_HOLLOW = ['#######', '.#...#.', '..#.#..', '...#...']
ARROW_HOLLOW_R = ['#....', '##...', '#.#..', '#..#.', '#.#..', '##...', '#....']

def build():
    font = load_font()
    im = Image.open(os.path.join(ROOT, 'ref/soccer_ref.png')).convert('RGB')
    # holder box
    txt = os.environ.get('HUD_HOLDER', '9 VIDOVIC')
    w = 6 * len(txt) - 1
    for y in range(4, 16):
        for x in range(4, 8 + w + 1):
            im.putpixel((x, y), SHADOW)
    draw(im, ink_text(font, txt, 6, 6), WHITE)
    # clock, shadow column at x 315
    clk = "37'"
    cw = 6 * len(clk) - 1
    draw(im, ink_text(font, clk, 315 - cw, 6), WHITE)
    # markers: ink rows gy-18..gy-15, columns hx-3..hx+3
    for rows, col, gy, hx in ((MARK_SOLID, U1, 94, 177), (MARK_HOLLOW, U2, 69, 211)):
        draw(im, shape(rows, hx - 3, gy - 18), col)
    # off-screen P2 arrow on the right edge: box = digit(5) + gap(2) + arrow ink(4) + shadow(1) = 12 wide,
    # right edge clamped to x 317 -> digit x 306, arrow cell x 313
    top = 116
    box_right = 317
    ax = box_right - 1 - 3          # arrow ink is 4 wide (5th column empty), shadow at +1
    dx = ax - 2 - 5
    draw(im, ink_text(font, '2', dx, top) , U2)
    draw(im, shape(ARROW_HOLLOW_R, ax, top), U2)
    return im

if __name__ == '__main__':
    im = build()
    out = os.path.join(ROOT, 'docs/design/hud_mock.png')
    if '--check' in sys.argv:
        old = Image.open(out).convert('RGB')
        diff = [(x, y) for y in range(256) for x in range(320) if old.getpixel((x, y)) != im.getpixel((x, y))]
        print('pixels differing from the existing mock:', len(diff))
        if diff:
            xs = [p[0] for p in diff]; ys = [p[1] for p in diff]
            print('bbox x %d..%d y %d..%d' % (min(xs), max(xs), min(ys), max(ys)))
        sys.exit(0)
    im.save(out)
    im.resize((960, 768), Image.NEAREST).save(os.path.join(ROOT, 'docs/design/hud_mock_x3.png'))
    print('wrote', out)
