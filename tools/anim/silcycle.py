#!/usr/bin/env python3
"""silcycle.py — free (no fal) cycle finder on figure masks, used to choose which frames to pose.
Signal per frame: leg-spread = width of the mask in its lower 30 % rows, plus the lower-body mask
itself (downsampled) for a frame-to-frame distance matrix. Prints the best period P (frames) and the
start frame s >= --from where frames s..s+P best match s+P..s+2P (two consecutive cycles).
usage: silcycle.py <clipdir> [--from 12] [--pmin 5] [--pmax 14]"""
import sys, glob, os, json, argparse
import numpy as np
from PIL import Image
ap = argparse.ArgumentParser(); ap.add_argument('clip'); ap.add_argument('--from', dest='frm', type=int, default=0)
ap.add_argument('--pmin', type=int, default=5); ap.add_argument('--pmax', type=int, default=14)
a = ap.parse_args()
ms = []
for f in sorted(glob.glob(os.path.join(a.clip, 'masks', 'f*.png'))):
    m = np.asarray(Image.open(f)) > 0
    ys, xs = np.where(m)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    # normalise: crop to bbox height, fixed 32x32 grid anchored at the bbox, centre x on the mask centroid
    cx = xs.mean(); h = y1 - y0 + 1
    box = (int(cx - h / 2), y0, int(cx + h / 2), y1 + 1)
    g = np.asarray(Image.fromarray(m.astype('uint8') * 255).crop(box).resize((32, 32), Image.BILINEAR)) / 255.0
    ms.append(g)
ms = np.array(ms); n = len(ms)
D = np.array([[np.abs(ms[i] - ms[j]).mean() for j in range(n)] for i in range(n)])
best = None
for P in range(a.pmin, a.pmax + 1):
    for s in range(a.frm, n - 2 * P + 1):
        e = np.mean([D[s + k, s + P + k] for k in range(P)])
        # penalise half-period matches (left/right step look alike in profile): require mid-cycle to differ
        if best is None or e < best[0]: best = (e, P, s)
e, P, s = best
per = {P2: min(np.mean([D[s2 + k, s2 + P2 + k] for k in range(P2)]) for s2 in range(a.frm, n - 2 * P2 + 1)) for P2 in range(a.pmin, a.pmax + 1) if n - 2 * P2 + 1 > a.frm}
print(json.dumps({'period': P, 'start': s, 'err': round(float(e), 4), 'err_by_period': {k: round(float(v), 4) for k, v in per.items()}}))
