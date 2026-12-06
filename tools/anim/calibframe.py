#!/usr/bin/env python3
"""calibframe.py — inject a design-rest calibration frame f000 into a take (D/clips-keeper-setpiece).

  python3 tools/anim/calibframe.py <clipdir> --sheet ref/locked/I6_keeper_sheet.png --box x0,y0,x1,y1 [--height 0]

lift.py --calib F removes the toy-vs-human offsets of a frame where the character stands in the design
rest pose. Clips whose first frame is NOT the rest pose (keeper clips start in the ready crouch from
I6v) have no such frame, so this crops one figure of a locked design sheet (same character, same view
as the video: front for the keeper clips), scales it to the take's figure height, pads it on flat grey
and writes <clipdir>/frames/f000.png + masks/f000.png (same mask rule as frames.sh). Then:
  node tools/anim/pose.mjs <clipdir> --frames 0     ($0.02)
  python3 tools/anim/lift.py <clipdir> ... --calib 0
Calibration uses rotations only, so scale/camera distance differences do not matter; the view should
match (front sheet figure for front clips).
"""
import sys, os, json, argparse
import numpy as np
from PIL import Image, ImageFilter

ap = argparse.ArgumentParser()
ap.add_argument('clip'); ap.add_argument('--sheet', required=True); ap.add_argument('--box', required=True)
a = ap.parse_args()
x0, y0, x1, y1 = map(int, a.box.split(','))
src = Image.open(a.sheet).convert('RGB').crop((x0, y0, x1, y1))
f1 = Image.open(os.path.join(a.clip, 'frames', 'f001.png')).convert('RGB')
m1 = np.asarray(Image.open(os.path.join(a.clip, 'masks', 'f001.png')).convert('L')) > 0
ys = np.where(m1.any(1))[0]; fh = ys.max() - ys.min() + 1           # figure height in the take's frames


def mask_of(arr):
    border = np.concatenate([arr[:8].reshape(-1, 3), arr[-8:].reshape(-1, 3), arr[:, :8].reshape(-1, 3), arr[:, -8:].reshape(-1, 3)])
    bg = np.median(border, 0)
    m = np.abs(arr.astype(int) - bg).sum(2) > 36
    sat = arr.max(2).astype(int) - arr.min(2)
    m &= ~((sat < 14) & (arr.mean(2) > bg.mean() - 70) & (arr.mean(2) < bg.mean()))
    im = Image.fromarray((m * 255).astype('uint8')).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(3))
    return np.asarray(im) > 0


sm = mask_of(np.asarray(src))
yy, xx = np.where(sm)
src = src.crop((xx.min(), yy.min(), xx.max() + 1, yy.max() + 1))
s = fh / src.height
src = src.resize((max(1, round(src.width * s)), max(1, round(src.height * s))), Image.LANCZOS)
W, H = f1.size
W = max(W, src.width + 40); H = max(H, src.height + 40)
bgcol = tuple(int(v) for v in np.median(np.asarray(f1)[:6].reshape(-1, 3), 0))
out = Image.new('RGB', (W, H), bgcol)
out.paste(src, ((W - src.width) // 2, (H - src.height) // 2))
out.save(os.path.join(a.clip, 'frames', 'f000.png'))
Image.fromarray((mask_of(np.asarray(out)) * 255).astype('uint8')).save(os.path.join(a.clip, 'masks', 'f000.png'))
print(json.dumps({'f000': os.path.join(a.clip, 'frames', 'f000.png'), 'size': [W, H], 'figure_h': int(fh), 'sheet': a.sheet, 'box': [x0, y0, x1, y1]}))
