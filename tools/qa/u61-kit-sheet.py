#!/usr/bin/env python3
"""Contact sheet of every manager club's home and away kit (schematic), to check colours by eye.
usage: python3 tools/qa/u61-kit-sheet.py out.png [league ...]"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
D = os.path.join(ROOT, 'data', 'manager', '1990')
clubs = {c['id']: c for c in json.load(open(os.path.join(D, 'clubs.json')))['clubs']}
leagues = json.load(open(os.path.join(D, 'leagues.json')))['leagues']
out, want = sys.argv[1], sys.argv[2:]
leagues = [l for l in leagues if not want or l['id'] in want]
font = lambda n: ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', n)
F, H = font(13), font(18)

def kit(d, x, y, k):
    a, b = k['shirt'], k.get('shirt2') or k['shirt']
    p, (w, h) = k['pattern'], (36, 32)
    sl = b if p == 'sleeves' else a
    d.rectangle([x - 9, y, x, y + 14], fill=sl, outline='#555'); d.rectangle([x + w, y, x + w + 9, y + 14], fill=sl, outline='#555')
    for i in range(w):
        for j in range(h):
            c = a
            if p == 'vstripes': c = b if (i // 6) % 2 else a
            elif p == 'hoops': c = b if (j // 6) % 2 else a
            elif p == 'halves': c = b if i >= w // 2 else a
            elif p == 'checks': c = b if (i // 9 + j // 8) % 2 else a
            elif p == 'sash': c = b if abs(i - j * w / h) < 5 else a
            d.point((x + i, y + j), c)
    d.rectangle([x, y, x + w, y + h], outline='#555')
    d.rectangle([x + 2, y + h + 1, x + w - 2, y + h + 14], fill=k['shorts'], outline='#555')
    for q in (5, 23): d.rectangle([x + q, y + h + 17, x + q + 8, y + h + 32], fill=k['socks'], outline='#555')

W, HH, COLS = 150, 100, 10
rows = sum(1 + -(-len(l['clubs']) // COLS) for l in leagues)
im = Image.new('RGB', (W * COLS, sum(26 + HH * -(-len(l['clubs']) // COLS) for l in leagues)), '#3a6a2a')
d, y = ImageDraw.Draw(im), 0
for l in leagues:
    d.text((6, y + 3), l['id'] + ' ' + l['name'], font=H, fill='white'); y += 26
    for i, cid in enumerate(l['clubs']):
        c, x, yy = clubs[cid], (i % COLS) * W, y + (i // COLS) * HH
        kit(d, x + 18, yy + 4, c['kits']['home']); kit(d, x + 92, yy + 4, c['kits']['away'])
        d.text((x + 8, yy + 78), c['name'][:18], font=F, fill='white')
    y += HH * -(-len(l['clubs']) // COLS)
im.save(out)
