#!/usr/bin/env python3
# u56-drill-video.py — U56: the DRIBBLE PRACTICE video from tools/qa/u56-rstick-drill.mjs --frames: per rep the
# gesture name, a right-stick widget (the fake pad's axes 2 / 3 that tick, trail of the last ticks), a marker
# over the carrier; real speed, then the gesture + move at 1/3 speed.
#   python3 tools/qa/u56-drill-video.py [frames_dir] [out.mp4]
import sys, os, subprocess, tempfile, json
from PIL import Image, ImageDraw
src = sys.argv[1] if len(sys.argv) > 1 else 'docs/tracking/rounds/scratch/u56-drill/frames'
dst = sys.argv[2] if len(sys.argv) > 2 else 'docs/tracking/rounds/U56/practica-stick-derecho.mp4'
TITLE = {
  'flick_ahead': ('GOLPE ADELANTE (hacia donde corres)', 'PASE LARGO Y CARRERA'),
  'flick_right': ('GOLPE AL LADO', 'RECORTE hacia ese lado'),
  'flick_back': ('GOLPE ATRAS', 'COLA DE VACA'),
  'half_circle': ('MEDIO GIRO (de atras hacia el lado)', 'RULETA'),
  'side-side': ('ZIG-ZAG (un lado y el otro)', 'BICICLETA (amago al primer lado)'),
  'R3': ('PULSAR EL STICK (R3)', 'BICICLETA (lado automatico)'),
}
S = 3
tmp = tempfile.mkdtemp(); n = 0
def emit(img):
    global n
    img.save(os.path.join(tmp, f'{n:05d}.png')); n += 1
for d in sorted(os.listdir(src)):
    key = d.split('-', 1)[1]
    dd = os.path.join(src, d)
    fr = sorted(f[:-5] for f in os.listdir(dd) if f.endswith('.rgba'))
    rs = [json.load(open(os.path.join(dd, f + '.rs'))) for f in fr]
    xy = [json.load(open(os.path.join(dd, f + '.xy'))) for f in fr]
    imgs = []
    for k, f in enumerate(fr):
        im = Image.frombytes('RGBA', (320, 256), open(os.path.join(dd, f + '.rgba'), 'rb').read()).convert('RGB').resize((320 * S, 256 * S), Image.NEAREST)
        dr = ImageDraw.Draw(im)
        x, y = xy[k][0] * S, (xy[k][1] - 30) * S
        dr.polygon([(x - 12, y - 18), (x + 12, y - 18), (x, y)], fill=(255, 230, 0), outline=(0, 0, 0))
        # right-stick widget (bottom right)
        cx, cy, R = 960 - 80, 768 - 80, 55
        dr.ellipse((cx - R, cy - R, cx + R, cy + R), fill=(20, 20, 20), outline=(200, 200, 200), width=3)
        for j in range(max(0, k - 8), k + 1):
            px, py = cx + rs[j][0] * (R - 10), cy + rs[j][1] * (R - 10)
            c = 90 + 20 * (j - k + 8)
            dr.ellipse((px - 5, py - 5, px + 5, py + 5), fill=(c, c, 0))
        px, py = cx + rs[k][0] * (R - 10), cy + rs[k][1] * (R - 10)
        dr.ellipse((px - 11, py - 11, px + 11, py + 11), fill=(255, 230, 0), outline=(0, 0, 0))
        dr.text((cx - 38, cy - R - 16), 'STICK DCHO', fill=(255, 255, 255))
        imgs.append(im)
    t1, t2 = TITLE.get(key, (key, ''))
    def card(im, sub):
        im = im.copy(); dr = ImageDraw.Draw(im)
        dr.rectangle((0, 0, im.width, 36), fill=(0, 0, 0)); dr.text((10, 4), 'GESTO: ' + t1, fill=(255, 230, 120)); dr.text((10, 20), 'REGATE: ' + t2 + '   -   ' + sub, fill=(220, 220, 220))
        return im
    for im in imgs: emit(card(im, 'velocidad real'))
    for im in imgs[8:75]:
        c = card(im, 'camara lenta x1/3')
        for _ in range(3): emit(c)
    for _ in range(15): emit(card(imgs[-1], ''))
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-framerate', '60', '-i', os.path.join(tmp, '%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', dst], check=True)
print(dst, n, 'frames')
