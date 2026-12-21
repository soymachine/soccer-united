#!/usr/bin/env python3
# u60-elastico-video.py — U60: the elastico video from tools/qa/u60-elastico-video.mjs frames.
# Per match clip: the whole screen at real speed (3x pixels), then a 6x close-up around the player at 1/3 speed.
# Then the animation editor: the move with its match motion (anatomical 3D + pixel inset), 1/2 speed.
#   python3 tools/qa/u60-elastico-video.py [frames_dir] [out.mp4]
import sys, os, subprocess, tempfile, json
from PIL import Image, ImageDraw, ImageFont
src = sys.argv[1] if len(sys.argv) > 1 else 'docs/tracking/rounds/scratch/u60-video'
dst = sys.argv[2] if len(sys.argv) > 2 else 'docs/tracking/rounds/U60/elastica-u60.mp4'
W, H = 960, 768
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 22)
F2 = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 18)
tmp = tempfile.mkdtemp(); n = 0
def emit(img, times=1):
    global n
    for _ in range(times): img.save(os.path.join(tmp, f'{n:05d}.png')); n += 1
def card(im, title, sub):
    im = im.copy(); dr = ImageDraw.Draw(im)
    dr.rectangle((0, 0, im.width, 56), fill=(0, 0, 0)); dr.text((14, 4), title, fill=(255, 224, 64), font=F); dr.text((14, 31), sub, fill=(225, 225, 225), font=F2)
    return im
dirs = sorted(os.listdir(os.path.join(src, 'match')), key=int) if os.path.isdir(os.path.join(src, 'match')) else []
for c, d0 in enumerate(dirs):
    d = os.path.join(src, 'match', d0)
    fr = sorted(f for f in os.listdir(d) if f.endswith('.rgba'))
    raw = [Image.frombytes('RGBA', (320, 256), open(os.path.join(d, f), 'rb').read()).convert('RGB') for f in fr]
    xys = [json.load(open(os.path.join(d, f[:-5] + '.xy'))) for f in fr]
    t = f'ELASTICA en partido ({c + 1}/{len(dirs)}) - CPU contra CPU'
    for im, xy in zip(raw, xys):
        big = im.resize((W, H), Image.NEAREST); dr = ImageDraw.Draw(big); x, y = xy[0] * 3, (xy[1] - 30) * 3
        dr.polygon([(x - 12, y - 18), (x + 12, y - 18), (x, y)], fill=(255, 230, 0), outline=(0, 0, 0))
        emit(card(big, t, 'velocidad real'))
    # close-up: 160x128 box centred on the mover (smoothed), x6, 1/3 speed
    cx = [xy[0] for xy in xys]; cy = [xy[1] - 12 for xy in xys]
    for i, im in enumerate(raw[30:]):
        j = i + 30; a = max(0, j - 6); b = min(len(raw), j + 7)
        mx = sum(cx[a:b]) / (b - a); my = sum(cy[a:b]) / (b - a)
        x0 = int(min(max(mx - 80, 0), 320 - 160)); y0 = int(min(max(my - 64, 0), 256 - 128))
        emit(card(im.crop((x0, y0, x0 + 160, y0 + 128)).resize((W, H), Image.NEAREST), t, 'de cerca, camara lenta x1/3'), 3)
ed = os.path.join(src, 'editor')
if os.path.isdir(ed):
    fr = sorted(f for f in os.listdir(ed) if f.endswith('.png'))
    for f in fr:
        im = Image.open(os.path.join(ed, f)).convert('RGB'); im = im.resize((W, int(im.height * W / im.width)))
        can = Image.new('RGB', (W, H), (40, 60, 20)); can.paste(im, (0, max(56, (H - im.height) // 2)))
        emit(card(can, 'ELASTICA en el editor de animaciones (?scene=poses)', 'cuerpo 3D anatomico + pixel, con el movimiento del partido - camara lenta x1/2'), 2)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '60', '-i', os.path.join(tmp, '%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', dst], check=True)
print(dst, n, 'frames', round(n / 60, 1), 's')
