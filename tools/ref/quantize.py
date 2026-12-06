#!/usr/bin/env python3
"""Quantize images to the ref palette (ref/soccer_ref.png, 11 colours).

Modes
  nearest  <in> <out> [--scale N]
      Plain nearest-colour mapping of every pixel to the 11 ref colours (optionally
      first box-downsampled by N). Good for images that are already pixel art.
  figures  <in> <outprefix> [--rows 13] [--order 0,1,2..] [--mirror i,j] [--shirt W]
      For hi-res character renders on a plain light background (e.g. the I5 run sheet):
      split into figures by empty columns, then downsample each figure so its height is
      exactly --rows pixels using a *class-majority* rule (hair/shorts/boots -> black,
      socks -> white, shirt -> --shirt slot, skin -> 3-tone ramp by luminance tercile),
      not colour averaging, so no off-palette or muddy pixels appear.
      Writes <outprefix>.png (1x on flat grassA), <outprefix>_x8.png and <outprefix>.txt
      (sprites.txt legend). --order reorders figures; --mirror lists output slots that
      are horizontally mirrored copies (format dst:src, e.g. 1:7).
"""
import sys, argparse
import numpy as np
from PIL import Image

PAL = [(112,144,0),(96,144,0),(144,144,0),(0,0,0),(240,240,240),(240,112,16),
       (160,64,0),(0,48,0),(144,144,144),(240,0,0),(112,32,16)]
LEG = '.,:#WshdgRk'
GRASS_A = 0

def nearest(a):
    p = np.array(PAL, float)
    d = ((a[..., None, :].astype(float) - p) ** 2).sum(-1)
    return d.argmin(-1)

def to_img(idx):
    p = np.array(PAL, np.uint8); return Image.fromarray(p[idx])

def runs(m):
    idx = np.where(m)[0]; out = []
    if len(idx) == 0: return out
    s = idx[0]
    for a, b in zip(idx[:-1], idx[1:]):
        if b != a + 1: out.append((s, a)); s = b
    out.append((s, idx[-1])); return out

# class ids: 0 none, 1 dark(black), 2 white(socks), 3 shirt, 4 skin
def classify(a):
    f = a.astype(int); r, g, b = f[..., 0], f[..., 1], f[..., 2]
    bg = np.median(np.concatenate([f[:8].reshape(-1, 3), f[-8:].reshape(-1, 3)]), 0)
    diff = np.abs(f - bg).sum(-1)
    mx = f.max(-1); mn = f.min(-1); sat = mx - mn
    cls = np.zeros(a.shape[:2], np.uint8)
    fg = diff > 45
    skin = fg & (r > g + 25) & (g > b + 8)
    dark = fg & (mx < 80)
    white = fg & ~skin & (mn > bg.min() + 12) & (sat < 30)
    shirt = fg & ~skin & ~dark & ~white & (sat < 40)
    other = fg & ~skin & ~dark & ~white & ~shirt
    cls[shirt] = 3; cls[white] = 2; cls[dark] = 1; cls[skin] = 4; cls[other] = 3
    lum = 0.3 * r + 0.59 * g + 0.11 * b
    return cls, lum

def figure_sprite(cls, lum, x0, x1, rows, shirt_idx, cov=0.45):
    sub = cls[:, x0:x1 + 1]; L = lum[:, x0:x1 + 1]
    ys = np.where((sub > 0).sum(1) > 0)[0]; top, bot = ys[0], ys[-1]
    H = bot - top + 1; s = H / rows
    xs = np.where((sub > 0).sum(0) > 0)[0]; left, right = xs[0], xs[-1]
    cx = (left + right) / 2; W = int(np.ceil((right - left + 1) / s)) + 2
    ox = cx - W * s / 2
    skin_l = L[sub == 4]; t1, t2 = np.percentile(skin_l, [12, 45]) if len(skin_l) else (0, 0)
    out = np.full((rows, W), GRASS_A, np.uint8)
    for j in range(rows):
        ya, yb = int(top + j * s), int(top + (j + 1) * s)
        for i in range(W):
            xa, xb = int(ox + i * s), int(ox + (i + 1) * s)
            xa, xb = max(xa, 0), min(xb, sub.shape[1])
            if xb <= xa: continue
            c = sub[ya:yb, xa:xb]
            if (c > 0).mean() < cov: continue
            counts = np.bincount(c[c > 0].ravel(), minlength=5)
            k = counts.argmax()
            if k == 1: out[j, i] = 3
            elif k == 2: out[j, i] = 4
            elif k == 3: out[j, i] = shirt_idx
            else:
                m = L[ya:yb, xa:xb][c == 4].mean()
                out[j, i] = 5 if m >= t2 else (6 if m >= t1 else 10)
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('mode'); ap.add_argument('inp'); ap.add_argument('out')
    ap.add_argument('--scale', type=int, default=1); ap.add_argument('--rows', type=int, default=13)
    ap.add_argument('--order', default=''); ap.add_argument('--mirror', default='')
    ap.add_argument('--shirt', default='4'); ap.add_argument('--cov', type=float, default=0.45)
    o = ap.parse_args()
    im = Image.open(o.inp).convert('RGB')
    if o.mode == 'nearest':
        if o.scale > 1: im = im.resize((im.width // o.scale, im.height // o.scale), Image.BOX)
        to_img(nearest(np.asarray(im))).save(o.out); return
    a = np.asarray(im); cls, lum = classify(a)
    figs = [r for r in runs((cls > 0).sum(0) > 4) if r[1] - r[0] > 40]
    sprites = [figure_sprite(cls, lum, x0, x1, o.rows, int(o.shirt), o.cov) for x0, x1 in figs]
    order = [int(v) for v in o.order.split(',')] if o.order else list(range(len(sprites)))
    res = []
    mir = dict(tuple(int(t) for t in m.split(':')) for m in o.mirror.split(',') if m)
    for slot, src in enumerate(order):
        sp = sprites[src]
        if slot in mir:  # mirror, then swap lit/shade so the sun stays upper-left
            sp = sp[:, ::-1].copy(); m5, m6 = sp == 5, sp == 6; sp[m5] = 6; sp[m6] = 5
        res.append(sp)
    cell = max(sp.shape[1] for sp in res) + 4; Hc = o.rows + 4
    canvas = np.full((Hc, cell * len(res)), GRASS_A, np.uint8)
    txt = []
    for k, sp in enumerate(res):
        x = k * cell + (cell - sp.shape[1]) // 2; canvas[2:2 + o.rows, x:x + sp.shape[1]] = sp
        txt.append(f'# facing slot {k} (src fig {order[k]}{", mirrored" if k in mir else ""})')
        txt += [''.join(' ' if v == GRASS_A else LEG[v] for v in row).rstrip() for row in sp]
    img = to_img(canvas); img.save(o.out + '.png')
    img.resize((img.width * 8, img.height * 8), Image.NEAREST).save(o.out + '_x8.png')
    open(o.out + '.txt', 'w').write('\n'.join(txt) + '\n')
    print(f'{len(figs)} figures found; wrote {o.out}.png/_x8.png/.txt')

main()
