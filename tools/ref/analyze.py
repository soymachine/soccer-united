#!/usr/bin/env python3
"""Pixel-exact analysis of the style reference (ref/soccer_ref.png).

Usage:
  python3 tools/ref/analyze.py [--img ref/soccer_ref.png] [--out docs/research/ref-crops]
                               [--json docs/research/ref-crops/analysis.json]

Produces (all nearest-neighbour, no filtering):
  palette.png            swatches of the indexed palette with index labels
  full_x4.png            whole frame x4
  grass_tile_x16.png     canonical 16x16 grass noise tile (both band colourings)
  grass_bands_x4.png     64x64 region showing the 32-px band boundary
  goal_x8.png            goal + net + goal shadow
  arc_spot_x4.png        penalty arc, box line, penalty spot
  ball_x16.png           ball + penalty spot area
  player_NN_x12.png      every detected player (with its shadow)
  players_sheet_x8.png   all players side by side
  analysis.json          machine-readable measurements (palette, tile, lines,
                         objects with bbox / colour counts / shadow metrics)

Only depends on PIL + numpy.  Re-run any time; output is deterministic.
"""
import argparse, json, os
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

ROLES = {
    0: "grass A (base of light band / mid tone)",
    1: "grass dark speck (both bands)",
    2: "grass B (base of dark-yellow band / light tone)",
    3: "black: hair, boots, outline accents, goal post side",
    4: "white: lines, net, white kit, ball, highlights",
    5: "orange: skin (lit)",
    6: "brown: skin shade / brown hair",
    7: "dark green: all shadows (players, ball, goal) + keeper kit",
    8: "grey: net back panel, anti-alias for white (spot), ball shading",
    9: "red: red team shirt/socks",
    10: "dark brown: skin darkest / hair shading",
}
GRASS = (0, 1, 2)
CH = {0: '.', 1: ',', 2: ':', 3: '#', 4: 'W', 5: 's', 6: 'h', 7: 'd', 8: 'g', 9: 'R', 10: 'k'}


def load(path):
    im = Image.open(path)
    assert im.mode == 'P', 'expected indexed PNG'
    pal = im.getpalette()
    a = np.array(im).astype(int)
    n = int(a.max()) + 1
    return im, a, [tuple(pal[3 * i:3 * i + 3]) for i in range(n)]


def save_x(arr_rgb, path, k):
    Image.fromarray(arr_rgb.astype(np.uint8)).resize(
        (arr_rgb.shape[1] * k, arr_rgb.shape[0] * k), Image.NEAREST).save(path)


def to_rgb(a, pal):
    lut = np.array(pal + [(255, 0, 255)] * (256 - len(pal)), dtype=np.uint8)
    return lut[np.clip(a, 0, 255)]


def ascii_dump(a, x0, y0, x1, y1):
    lines = ['    ' + ''.join(str(x % 10) for x in range(x0, x1))]
    for y in range(y0, y1):
        lines.append('%3d ' % y + ''.join(CH.get(int(v), '?') for v in a[y, x0:x1]))
    return '\n'.join(lines)


def grass_tile(a):
    """Majority-vote 16x64 tile over all grass pixels (x period 16, y period 64)."""
    g = np.isin(a, GRASS)
    T = np.full((64, 16), -1)
    conflicts = 0
    for y in range(64):
        for x in range(16):
            v = a[y::64, x::16][g[y::64, x::16]]
            if len(v):
                T[y, x] = np.bincount(v).argmax()
                conflicts += int(len(set(v.tolist())) > 1)
    return T, conflicts


def periodicity(a):
    g = np.isin(a, GRASS)
    res = {'x': {}, 'y': {}}
    for p in (2, 4, 8, 16, 32):
        m = g[:, :-p] & g[:, p:]
        res['x'][p] = float((a[:, :-p][m] == a[:, p:][m]).mean())
    for p in (2, 4, 8, 16, 32, 64):
        m = g[:-p] & g[p:]
        res['y'][p] = float((a[:-p][m] == a[p:][m]).mean())
    return res


def lines(a):
    w = a == 4
    rows = {int(y): int(w[y].sum()) for y in range(a.shape[0]) if w[y].sum() > 60}
    cols = {int(x): int(w[:, x].sum()) for x in range(a.shape[1]) if w[:, x].sum() > 20}
    return rows, cols


def label(mask):
    """8-connected labelling (pure python BFS; image is tiny)."""
    H, W = mask.shape
    lab = np.zeros((H, W), int)
    n = 0
    for y in range(H):
        for x in range(W):
            if mask[y, x] and not lab[y, x]:
                n += 1
                q = deque([(y, x)])
                lab[y, x] = n
                while q:
                    cy, cx = q.popleft()
                    for dy in (-1, 0, 1):
                        for dx in (-1, 0, 1):
                            ny, nx = cy + dy, cx + dx
                            if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not lab[ny, nx]:
                                lab[ny, nx] = n
                                q.append((ny, nx))
    return lab, n


def objects(a, line_rows, line_cols):
    """Find sprite objects (players, ball, spot). Line pixels are removed first."""
    m = ~np.isin(a, GRASS)
    # strip long pitch-line runs (white only) and goal region (handled separately)
    lm = np.zeros_like(m)
    for y in line_rows:
        lm[y] |= a[y] == 4
    for x in line_cols:
        lm[:, x] |= a[:, x] == 4
    m &= ~lm
    m[218:, 120:235] = False  # goal
    lab, n = label(m)
    out = []
    for i in range(1, n + 1):
        ys, xs = np.where(lab == i)
        if len(ys) < 3:
            continue
        x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
        if x1 - x0 > 40 or y1 - y0 > 40:  # remaining line pieces (penalty arc)
            continue
        vals = a[ys, xs]
        cnt = {int(k): int((vals == k).sum()) for k in np.unique(vals)}
        body = vals != 7
        sh = vals == 7
        o = dict(id=len(out), bbox=[x0, y0, x1, y1], w=x1 - x0 + 1, h=y1 - y0 + 1,
                 pixels=int(len(ys)), colours=cnt)
        if body.any():
            bx, by = xs[body], ys[body]
            o['body_bbox'] = [int(bx.min()), int(by.min()), int(bx.max()), int(by.max())]
            o['body_w'] = int(bx.max() - bx.min() + 1)
            o['body_h'] = int(by.max() - by.min() + 1)
        if sh.any():
            sx, sy = xs[sh], ys[sh]
            o['shadow_bbox'] = [int(sx.min()), int(sy.min()), int(sx.max()), int(sy.max())]
            o['shadow_px'] = int(sh.sum())
        # classify
        team = 'red' if cnt.get(9, 0) > 3 else ('keeper' if cnt.get(7, 0) > 0 and o['h'] > 8
                                                 and cnt.get(4, 0) < 6 and cnt.get(9, 0) == 0 and
                                                 cnt.get(5, 0) + cnt.get(6, 0) > 3 and
                                                 _keeper_like(a, o) else
                                                 ('white' if cnt.get(4, 0) > 4 and o['h'] > 8 else 'other'))
        if set(cnt) == {4}:
            team = 'line'
        elif set(cnt) <= {4, 8} and o['w'] <= 3:
            team = 'spot'
        elif o['w'] <= 5 and o['h'] <= 5:
            team = 'ball'
        o['kind'] = team
        out.append(o)
    out.sort(key=lambda o: (o['bbox'][1], o['bbox'][0]))
    for i, o in enumerate(out):
        o['id'] = i
    return out


def _keeper_like(a, o):
    x0, y0, x1, y1 = o['body_bbox'] if 'body_bbox' in o else o['bbox']
    sub = a[y0:y1 + 1, x0:x1 + 1]
    # keeper shirt is dark green inside the body (not just the trailing shadow)
    top = sub[:max(1, (y1 - y0) * 2 // 3)]
    return (top == 7).sum() >= 4


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--img', default='ref/soccer_ref.png')
    ap.add_argument('--out', default='docs/research/ref-crops')
    ap.add_argument('--json', default=None)
    ap.add_argument('--ascii', action='store_true', help='print ascii dumps of key regions')
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    im, a, pal = load(args.img)
    rgb = to_rgb(a, pal)
    H, W = a.shape
    res = {'size': [W, H], 'palette': []}

    # palette
    u, c = np.unique(a, return_counts=True)
    counts = dict(zip(u.tolist(), c.tolist()))
    sw = Image.new('RGB', (len(pal) * 64, 80), (40, 40, 40))
    d = ImageDraw.Draw(sw)
    for i, col in enumerate(pal):
        d.rectangle([i * 64 + 2, 2, i * 64 + 61, 58], fill=col)
        d.text((i * 64 + 4, 62), '%d %02x%02x%02x' % (i, *col), fill=(255, 255, 255))
        res['palette'].append(dict(index=i, rgb=list(col), hex='#%02x%02x%02x' % col,
                                   count=counts.get(i, 0),
                                   pct=round(100 * counts.get(i, 0) / a.size, 3),
                                   role=ROLES.get(i, '?')))
    sw.save(os.path.join(args.out, 'palette.png'))
    save_x(rgb, os.path.join(args.out, 'full_x4.png'), 4)

    # grass
    T, conflicts = grass_tile(a)
    res['grass'] = dict(periodicity=periodicity(a), tile_conflicts=conflicts,
                        tile_16x64=[''.join(CH[v] for v in row) for row in T])
    base = T[:16]
    res['grass']['tile16_counts'] = {CH[k]: int((base == k).sum()) for k in GRASS}
    swap = np.where(T == 0, 2, np.where(T == 2, 0, T))
    res['grass']['bandB_is_swap_of_bandA'] = float((swap[30:62] == np.vstack([T[14:16], T[0:30]])).mean())
    tileA = to_rgb(base, pal)
    tileB = to_rgb(np.where(base == 0, 2, np.where(base == 2, 0, base)), pal)
    pad = np.full((16, 2, 3), 40)
    save_x(np.concatenate([tileA, pad, tileB], 1), os.path.join(args.out, 'grass_tile_x16.png'), 16)
    save_x(rgb[0:64, 0:64], os.path.join(args.out, 'grass_bands_x4.png'), 4)

    # lines
    rows, cols = lines(a)
    res['lines'] = dict(rows=rows, cols=cols)

    # crops
    save_x(rgb[216:256, 120:236], os.path.join(args.out, 'goal_x8.png'), 8)
    save_x(rgb[125:160, 105:232], os.path.join(args.out, 'arc_spot_x4.png'), 4)
    save_x(rgb[174:196, 158:178], os.path.join(args.out, 'ball_x16.png'), 16)

    objs = objects(a, rows, cols)
    res['objects'] = objs
    tiles = []
    for o in objs:
        x0, y0, x1, y1 = o['bbox']
        crop = np.full((24, 20, 3), 40)
        sub = rgb[max(0, y0 - 2):min(H, y1 + 3), max(0, x0 - 2):min(W, x1 + 3)]
        crop[:min(24, sub.shape[0]), :min(20, sub.shape[1])] = sub[:24, :20]
        save_x(sub, os.path.join(args.out, 'obj_%02d_%s_x12.png' % (o['id'], o['kind'])), 12)
        tiles.append(crop)
    if tiles:
        sheet = np.concatenate([np.concatenate([t, np.full((24, 2, 3), 40)], 1) for t in tiles], 1)
        save_x(sheet, os.path.join(args.out, 'objects_sheet_x8.png'), 8)

    # text dumps (legend: . grassA , grassDark : grassB # black W white s skin h skin-shade
    #             d darkgreen g grey R red k dark-brown)
    with open(os.path.join(args.out, 'sprites.txt'), 'w') as f:
        f.write('legend: ' + ' '.join('%s=%d%s' % (CH[i], i, pal[i]) for i in range(len(pal))) + '\n')
        f.write('grass shown as space inside object crops\n')
        for o in objs:
            x0, y0, x1, y1 = o['bbox']
            sub = a[y0:y1 + 1, x0:x1 + 1]
            f.write('\n# object %d %s bbox x%d..%d y%d..%d (%dx%d)\n' % (o['id'], o['kind'], x0, x1, y0, y1, o['w'], o['h']))
            for r in sub:
                f.write(''.join(' ' if v in GRASS else CH[int(v)] for v in r).rstrip() + '\n')
        f.write('\n# goal region x128..224 y218..255 (grass shown)\n')
        f.write(ascii_dump(a, 128, 218, 225, 256) + '\n')
        f.write('\n# grass 16x64 majority tile (x mod 16, y mod 64)\n')
        f.write('\n'.join(res['grass']['tile_16x64']) + '\n')

    if args.ascii:
        print(ascii_dump(a, 128, 218, 225, 256))
        for o in objs:
            x0, y0, x1, y1 = o['bbox']
            print('\nobject', o['id'], o['kind'], o['bbox'])
            print(ascii_dump(a, max(0, x0 - 1), max(0, y0 - 1), min(W, x1 + 2), min(H, y1 + 2)))

    jp = args.json or os.path.join(args.out, 'analysis.json')
    with open(jp, 'w') as f:
        json.dump(res, f, indent=1)
    print('wrote', args.out, 'objects:', len(objs))


if __name__ == '__main__':
    main()
