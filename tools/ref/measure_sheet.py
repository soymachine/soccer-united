#!/usr/bin/env python3
"""Measure body-part proportions of a character design sheet on a plain light background.

Usage: python3 tools/ref/measure_sheet.py <sheet.png> [--views N]
Splits the foreground into N figures by empty columns, then per figure reports the
vertical extent of hair/skin-head, shirt, shorts, skin legs, socks, boots by colour class.
Colour classes are rough (tuned for the I4/I6 sheets: dark hair/boots/shorts, tan skin,
grey or coloured shirt, white socks).
"""
import sys
import numpy as np
from PIL import Image

def classify(a):
    r, g, b = [a[..., i].astype(int) for i in range(3)]
    bg = a[0:20, 0:20].reshape(-1, 3).mean(0)
    diff = np.abs(a.astype(int) - bg).sum(-1)
    fg = diff > 40
    mx, mn = np.maximum(np.maximum(r, g), b), np.minimum(np.minimum(r, g), b)
    dark = fg & (mx < 70)
    skin = fg & (r > g + 25) & (g > b + 10)
    white = fg & (mn > 225)
    return fg, dark, skin, white

def runs(mask1d):
    idx = np.where(mask1d)[0]
    if len(idx) == 0: return []
    out, s = [], idx[0]
    for a, b in zip(idx[:-1], idx[1:]):
        if b != a + 1: out.append((s, a)); s = b
    out.append((s, idx[-1])); return out

def main():
    p = sys.argv[1]
    a = np.asarray(Image.open(p).convert('RGB'))
    fg, dark, skin, white = classify(a)
    cols = fg.sum(0) > 3
    figs = [r for r in runs(cols) if r[1] - r[0] > 60]
    for i, (x0, x1) in enumerate(figs):
        f = fg[:, x0:x1 + 1]; rows = np.where(f.sum(1) > 0)[0]
        top, bot = rows[0], rows[-1]; H = bot - top + 1
        def ext(m, lo=0, hi=None):
            rr = np.where(m[:, x0:x1 + 1].sum(1) > 6)[0]
            return rr
        sk = ext(skin)
        # head = top .. bottom of the topmost skin blob (chin)
        head_rows = [r for r in runs(np.isin(np.arange(a.shape[0]), sk)) if r[0] < top + H * 0.6]
        chin = head_rows[0][1] if head_rows else None
        wr = ext(white); wr = wr[wr > top + H * 0.6]
        sock_top = wr.min() if len(wr) else None
        dk = ext(dark); boots = dk[dk > top + H * 0.8]
        boot_top = boots.min() if len(boots) else None
        widths = f.sum(1)
        # shirt width at 50% of height between chin and sock
        print(f"fig{i}: x {x0}-{x1} w={x1-x0+1} H={H} top={top} bot={bot}")
        if chin:
            print(f"  head (top..chin) = {chin-top+1} px = {100*(chin-top+1)/H:.1f}% H")
        if sock_top:
            print(f"  sock top at {100*(bot-sock_top+1)/H:.1f}% H from ground; boot top {100*(bot-boot_top+1)/H:.1f}%")
        # shorts: dark rows in middle band
        mid = dk[(dk > top + H * 0.45) & (dk < top + H * 0.85)]
        if len(mid):
            print(f"  shorts rows {100*(bot-mid.max()+1)/H:.1f}%..{100*(bot-mid.min()+1)/H:.1f}% H from ground")
        if chin:
            band = range(chin + 5, (mid.min() if len(mid) else chin + 50))
            sw = max(int(fg[r, x0:x1 + 1].sum()) for r in band) if len(band) else 0
            print(f"  max width below chin = {sw} px = {100*sw/H:.1f}% H; head width = {int(max(fg[r,x0:x1+1].sum() for r in range(top, chin)))} px")
main()
