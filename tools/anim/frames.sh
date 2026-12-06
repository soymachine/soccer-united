#!/usr/bin/env bash
# frames.sh — video → 12 fps PNG frames, cropped to the figure, plus figure masks.
#   tools/anim/frames.sh <video.mp4> <clipdir> [fps=12] [pad=0.12]
# Writes <clipdir>/frames/f%03d.png (cropped, union bbox of the figure over the clip + pad),
#        <clipdir>/masks/f%03d.png   (white = figure; background = flat grey, estimated per frame from the border),
#        <clipdir>/frames/crop.json  (crop box in source px, fps, source video, per-frame figure bbox).
set -euo pipefail
VID="$1"; DIR="$2"; FPS="${3:-12}"; PAD="${4:-0.12}"
RAW="$DIR/raw"; rm -rf "$RAW" "$DIR/frames" "$DIR/masks"; mkdir -p "$RAW" "$DIR/frames" "$DIR/masks"
ffmpeg -loglevel error -y -i "$VID" -vf "fps=$FPS" "$RAW/f%03d.png"
python3 - "$RAW" "$DIR" "$PAD" "$VID" "$FPS" <<'PY'
import sys, os, json, glob
import numpy as np
from PIL import Image, ImageFilter
raw, d, pad, vid, fps = sys.argv[1], sys.argv[2], float(sys.argv[3]), sys.argv[4], float(sys.argv[5])
files = sorted(glob.glob(os.path.join(raw, 'f*.png')))
def mask_of(a):
    h, w, _ = a.shape
    border = np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
    bg = np.median(border, 0)
    diff = np.abs(a.astype(int) - bg).sum(2)
    m = diff > 36
    # drop the soft floor shadow: low-saturation pixels only a little darker than bg
    sat = a.max(2).astype(int) - a.min(2)
    shadow = (sat < 14) & (a.mean(2) > bg.mean() - 70) & (a.mean(2) < bg.mean())
    m &= ~shadow
    im = Image.fromarray((m * 255).astype('uint8')).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.MaxFilter(3))
    m = np.asarray(im) > 0
    # keep the largest blob roughly: rows/cols with enough pixels
    return m
boxes = []; masks = []
for f in files:
    a = np.asarray(Image.open(f).convert('RGB'))
    m = mask_of(a); masks.append(m)
    ys, xs = np.where(m)
    boxes.append([int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())] if len(xs) else None)
H, W = masks[0].shape
ok = [b for b in boxes if b]
x0 = min(b[0] for b in ok); y0 = min(b[1] for b in ok); x1 = max(b[2] for b in ok); y1 = max(b[3] for b in ok)
ph = (y1 - y0) * pad
x0 = max(0, int(x0 - ph)); y0 = max(0, int(y0 - ph)); x1 = min(W - 1, int(x1 + ph)); y1 = min(H - 1, int(y1 + ph))
for i, f in enumerate(files):
    n = os.path.basename(f)
    Image.open(f).convert('RGB').crop((x0, y0, x1 + 1, y1 + 1)).save(os.path.join(d, 'frames', n))
    Image.fromarray((masks[i] * 255).astype('uint8')).crop((x0, y0, x1 + 1, y1 + 1)).save(os.path.join(d, 'masks', n))
touch = [i for i, b in enumerate(boxes) if b and (b[0] <= 2 or b[1] <= 2 or b[2] >= W - 3 or b[3] >= H - 3)]
json.dump({'video': vid, 'fps': fps, 'src_size': [W, H], 'crop': [x0, y0, x1, y1], 'n': len(files),
           'bbox': boxes, 'touches_edge': touch}, open(os.path.join(d, 'frames', 'crop.json'), 'w'))
print(f'{len(files)} frames, crop {x0},{y0}-{x1},{y1} of {W}x{H}; figure touches the frame edge in frames {touch}' if touch else f'{len(files)} frames, crop {x0},{y0}-{x1},{y1} of {W}x{H}')
PY
rm -rf "$RAW"
