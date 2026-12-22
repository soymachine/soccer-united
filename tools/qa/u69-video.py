# u69-video.py — U69: side-by-side video (real speed, then x1/3) of u69-match.mjs --who runs.   python3 tools/qa/u69-video.py dirA dirB out.mp4
import sys, json, subprocess, numpy as np
from PIL import Image, ImageDraw, ImageFont
A, B, out = sys.argv[1:4]
xy = json.load(open(A + '/xy.json')); f0 = open(A + '/0000.rgba', 'rb').read(); H = 256; W = len(f0) // 4 // H
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
cw, ch, z = 100, 90, 6
names = (sys.argv[4] if len(sys.argv) > 4 else 'Revolcon y entradas,Parada del portero,Entrada').split(',')
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{cw*z*2+8}x{ch*z+36}', '-r', '60', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', out], stdin=subprocess.PIPE)
def frame(n, label):
    o = Image.new('RGB', (cw*z*2+8, ch*z+36), (15, 15, 15)); d = ImageDraw.Draw(o)
    x = int(max(0, min(W-cw, round(xy[n][1] - cw/2)))); y = int(max(0, min(H-ch, round(xy[n][2] - ch*0.62))))
    for k, (dd, t) in enumerate(((A, 'AHORA'), (B, 'NUEVO (anatomico)'))):
        im = Image.fromarray(np.frombuffer(open(f'{dd}/{n:04d}.rgba', 'rb').read(), np.uint8).reshape(H, W, 4)[:, :, :3])
        o.paste(im.crop((x, y, x+cw, y+ch)).resize((cw*z, ch*z), 0), (k*(cw*z+8), 36)); d.text((k*(cw*z+8)+8, 6), t + ' - ' + label, fill=(255, 224, 64), font=F)
    return np.asarray(o).tobytes()
for w in range(max(q[0] for q in xy) + 1):
    ids = [i for i, q in enumerate(xy) if q[0] == w]
    for rep, lab in ((1, 'velocidad real'), (3, 'camara lenta')):
        for n in ids:
            b = frame(n, names[w] + ', ' + lab)
            for _ in range(rep): p.stdin.write(b)
p.stdin.close(); p.wait()
