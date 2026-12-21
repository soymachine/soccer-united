#!/usr/bin/env python3
# u56-skill-video.py — U56: builds the dribble video from the frames of u56-skill-video.mjs / u56-skill-human.mjs.
# Each move: title card line on top, the window at real speed (60 fps), then the same window at 1/3 speed.
#   python3 tools/qa/u56-skill-video.py [frames_dir] [out.mp4]
import sys, os, subprocess, tempfile, json
from PIL import Image, ImageDraw
src = sys.argv[1] if len(sys.argv) > 1 else 'docs/tracking/rounds/scratch/u56-video/frames'
dst = sys.argv[2] if len(sys.argv) > 2 else 'docs/tracking/rounds/U56/regates-u56.mp4'
TITLE = {'cut': 'RECORTE (cut) - CPU', 'knockon': 'PASE LARGO Y CARRERA (knock-on) - CPU', 'dragback': 'COLA DE VACA (drag-back) - humano, doble SPRINT + stick atras',
         'stepover': 'BICICLETA (stepover) - CPU', 'roulette': 'RULETA (roulette) - CPU'}
ORDER = ['stepover', 'cut', 'knockon', 'roulette', 'dragback']
S = 3
tmp = tempfile.mkdtemp()
n = 0
def emit(img):
    global n
    img.save(os.path.join(tmp, f'{n:05d}.png')); n += 1
for name in ORDER:
    d = next((os.path.join(src, x) for x in sorted(os.listdir(src)) if x.endswith('-' + name)), None)
    if not d: continue
    frames = sorted(f for f in os.listdir(d) if f.endswith('.rgba'))
    imgs = [Image.frombytes('RGBA', (320, 256), open(os.path.join(d, f), 'rb').read()).convert('RGB').resize((320 * S, 256 * S), Image.NEAREST) for f in frames]
    xys = [json.load(open(os.path.join(d, f[:-5] + '.xy'))) if os.path.exists(os.path.join(d, f[:-5] + '.xy')) else None for f in frames]
    for im, xy in zip(imgs, xys):   # marker: a yellow triangle over the mover
        if xy:
            dr = ImageDraw.Draw(im); x, y = xy[0] * S, (xy[1] - 30) * S
            dr.polygon([(x - 12, y - 18), (x + 12, y - 18), (x, y)], fill=(255, 230, 0), outline=(0, 0, 0))
    def card(im, sub):
        im = im.copy(); dr = ImageDraw.Draw(im)
        dr.rectangle((0, 0, im.width, 34), fill=(0, 0, 0)); dr.text((10, 4), TITLE[name], fill=(255, 230, 120)); dr.text((10, 19), sub, fill=(220, 220, 220))
        return im
    for im in imgs: emit(card(im, 'velocidad real'))
    mid = imgs[30:100]
    for im in mid:
        c = card(im, 'camara lenta x1/3')
        for _ in range(3): emit(c)
    for _ in range(20): emit(card(imgs[-1], ''))
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '60', '-i', os.path.join(tmp, '%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', dst], check=True)
print(dst, n, 'frames')
