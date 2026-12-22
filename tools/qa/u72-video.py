# u72-video.py — U72: before / after video of two u72-video.mjs runs, each side following its own player.   python3 tools/qa/u72-video.py dirBefore dirAfter out.mp4
import sys, json, subprocess, numpy as np
from PIL import Image, ImageDraw, ImageFont
A, B, out = sys.argv[1:4]
XY = [json.load(open(d + '/xy.json')) for d in (A, B)]
H = 256; W = len(open(A + '/0000.rgba', 'rb').read()) // 4 // H
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
cw, ch, z = 200, 180, 3
names = ['Cabezazo: boton pulsado antes de que llegue', 'Pase raso con un marcador delante', 'Entrada que toca el balon', 'Barra del pase al hueco (mismo tiempo pulsado)', 'Robo de frente (boton X)', 'Robo de lado (boton X)']
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{cw*z*2+8}x{ch*z+68}', '-r', '60', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
cam = [None, None]
def frame(n, label, first):
    o = Image.new('RGB', (cw*z*2+8, ch*z+68), (15, 15, 15)); d = ImageDraw.Draw(o); d.text((8, 6), label, fill=(255, 255, 255), font=F)
    for k, (dd, t) in enumerate(((A, 'ANTES'), (B, 'AHORA'))):
        tx, ty = max(0, min(W-cw, XY[k][n][1] - cw/2)), max(0, min(H-ch, XY[k][n][2] - ch*0.6))
        cam[k] = (tx, ty) if first else (cam[k][0] + (tx-cam[k][0])*0.12, cam[k][1] + (ty-cam[k][1])*0.12)
        x, y = round(cam[k][0]), round(cam[k][1])
        im = Image.fromarray(np.frombuffer(open(f'{dd}/{n:04d}.rgba', 'rb').read(), np.uint8).reshape(H, W, 4)[:, :, :3])
        o.paste(im.crop((x, y, x+cw, y+ch)).resize((cw*z, ch*z), 0), (k*(cw*z+8), 68)); d.text((k*(cw*z+8)+8, 38), t, fill=(255, 224, 64), font=F)
    return np.asarray(o).tobytes()
for w in range(6):
    ids = [i for i, q in enumerate(XY[0]) if q[0] == w]
    for rep, lab in ((1, 'velocidad real'), (3, 'camara lenta')):
        for i, n in enumerate(ids if rep == 1 else ids[:80]):
            b = frame(n, names[w] + ' - ' + lab, i == 0)
            for _ in range(rep): p.stdin.write(b)
p.stdin.close(); p.wait()
