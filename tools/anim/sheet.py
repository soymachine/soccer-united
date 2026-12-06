#!/usr/bin/env python3
"""sheet.py — contact sheet for a lifted clip, for humans and the motion critic.
  python3 tools/anim/sheet.py <clipdir> <clip.json> [--out <png>] [--cell 170]
Columns = clip keys (or frames). Rows:
  1 source frame (nearest posed frame of the first cycle)
  2 the same frame with the SAM 2D keypoints drawn (L = blue, R = orange)
  3 stick figure of the RESULTING clip (rig FK of data/anim json) seen from the source camera
  4 the clip from the character's left side (sagittal) and 5 from the front, ground line and
    foot-contact dots (green = events.footDownL/R says planted).
  6 a 3x pixel preview: the rig projected with the game's oblique projection at 13-px scale
    (thick limbs, no lighting) — a quick read of the silhouette at game size, not the renderer.
"""
import sys, os, json, argparse
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rig

ap = argparse.ArgumentParser(); ap.add_argument('clip'); ap.add_argument('json'); ap.add_argument('--out'); ap.add_argument('--cell', type=int, default=170); ap.add_argument('--gif', action='store_true', help='also write <clipdir>/anim_<name>.gif: source key frame | clip stick (source view) looping at cycle speed')
a = ap.parse_args()
C = json.load(open(a.json)); name = C['name']
L = json.load(open(os.path.join(a.clip, f'lift_{name}.json')))
kpn = json.load(open(os.path.join(a.clip, 'kp.json')))['names']; N = {n: i for i, n in enumerate(kpn)}
REST, TUN = rig.load_rest()   # data/anim/_rig.json rest (D-CD3) when present
_ov = os.path.join(rig.ROOT, 'data', 'anim', '_rig.json'); DK = json.load(open(_ov)).get('figureDepthScale', 1.0) if os.path.exists(_ov) else 1.0
cell = a.cell; keys = C['frames']; K = len(keys)
cols = min(K, 12); blocks = (K + cols - 1) // cols
ROWS = 6
W = cols * cell; H = blocks * ROWS * cell + blocks * 16
img = Image.new('RGB', (W, H), (250, 250, 250)); dr = ImageDraw.Draw(img)
Bc = np.array(L['cam_basis'])   # columns: char axes in camera coords
SKEL = [('left-shoulder', 'left-elbow'), ('left-elbow', 'left-wrist'), ('right-shoulder', 'right-elbow'), ('right-elbow', 'right-wrist'),
        ('left-hip', 'left-knee'), ('left-knee', 'left-ankle'), ('right-hip', 'right-knee'), ('right-knee', 'right-ankle'),
        ('left-shoulder', 'right-shoulder'), ('left-hip', 'right-hip'), ('neck', 'nose'), ('left-ankle', 'left-big-toe-tip'), ('right-ankle', 'right-big-toe-tip')]
colL, colR, colC = (40, 90, 230), (240, 120, 20), (60, 60, 60)
def side_col(nm): return colL if nm.startswith('left') else colR if nm.startswith('right') else colC
JC = {j: (colL if j.endswith('L') else colR if j.endswith('R') else colC) for j in rig.JOINTS}
foot_ev = {s: set() for s in 'LR'}
for s in 'LR':
    for r in C['events'].get('footDown' + s, []):
        for k in range(r[0], r[1] + 1): foot_ev[s].add(k)

def draw_stick(ox, oy, P, toes, proj, label, k):
    # proj: 3D rp -> 2D (u right, v up) ; fit 15 rp tall into the cell
    s = cell / 16.0
    def to(p): u, v = proj(p); return (ox + cell / 2 + u * s, oy + cell - 8 - v * s)
    g0 = to(np.array([0, 0, 0.0])); dr.line([(ox + 4, g0[1]), (ox + cell - 4, g0[1])], fill=(170, 170, 170))
    order = sorted(rig.BONES, key=lambda b: 0)
    for (p_, c_) in rig.BONES:
        w = 4 if c_ in (11, 12, 14, 15, 5, 6, 8, 9) else 5
        dr.line([to(P[p_]), to(P[c_])], fill=JC[rig.JOINTS[c_]], width=w)
    for s_ in 'LR':
        an = P[rig.J['an' + s_]]; dr.line([to(an), to(toes[s_])], fill=JC['an' + s_], width=4)
        if k in foot_ev[s_]:
            x, y = to(toes[s_]); dr.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(0, 170, 0))
    hx, hy = to(P[3]); r = 2.4 * s; dr.ellipse([hx - r, hy - r, hx + r, hy + r], outline=colC, width=2)
    # nose tick = head forward
    G = P  # positions only
    dr.text((ox + 3, oy + 2), label, fill=(0, 0, 0))

SX, SY, SZ = 7.0735, 5.2762, 7.2
for k, f in enumerate(keys):
    bi, ci = divmod(k, cols); ox = ci * cell; oy0 = bi * (ROWS * cell + 16)
    dk = L['keys'][k]; src = dk['src_frame']
    fp = os.path.join(a.clip, 'frames', f'f{src:03d}.png')
    im = Image.open(fp).convert('RGB'); sc = min(cell / im.width, cell / im.height)
    imr = im.resize((int(im.width * sc), int(im.height * sc)))
    img.paste(imr, (ox, oy0)); dr.text((ox + 3, oy0 + 2), f'k{k} f{src}', fill=(0, 0, 0))
    img.paste(imr, (ox, oy0 + cell))
    kp = np.array(dk['kp2d'])
    for a_, b_ in SKEL:
        p, q = kp[N[a_]] * sc, kp[N[b_]] * sc
        dr.line([(ox + p[0], oy0 + cell + p[1]), (ox + q[0], oy0 + cell + q[1])], fill=side_col(b_), width=3)
    rot = np.array(f['rot']); P, toes, G = rig.fk(rot, f['root'], REST)
    cam = lambda p: ((Bc @ p)[0], -(Bc @ p)[1])
    draw_stick(ox, oy0 + 2 * cell, P, toes, cam, 'clip, source view', k)
    draw_stick(ox, oy0 + 3 * cell, P, toes, lambda p: (-p[1], p[2]), 'clip, from left', k)
    draw_stick(ox, oy0 + 4 * cell, P, toes, lambda p: (-p[0], p[2]), 'clip, front', k)
    # pixel preview: figure facing screen-left (char +y -> world -x), oblique projection, rp -> m -> px
    m = TUN['rpMetres']
    fwd_cam = Bc[:, 1]
    if abs(fwd_cam[2]) > 0.7:   # source is a front/back view: preview facing screen-down (world +y)
        world = lambda p: np.array([-p[0], p[1], p[2]]) * m
    elif fwd_cam[0] < 0:        # side view, moving screen-left
        world = lambda p: np.array([-p[1], p[0], p[2]]) * m
    else:
        world = lambda p: np.array([p[1], -p[0], p[2]]) * m
    pix = np.zeros((26, 20), bool)
    def px(p): w = world(p); return (10 + SX * w[0], 23 + SY * DK * w[1] - SZ * w[2])   # DK: figureDepthScale (D-DF3)
    def stamp(p0, p1, r):
        a0, a1 = np.array(px(p0)), np.array(px(p1))
        for t in np.linspace(0, 1, 12):
            c = a0 + (a1 - a0) * t
            for yy in range(26):
                for xx in range(20):
                    if (xx + 0.5 - c[0]) ** 2 + (yy + 0.5 - c[1]) ** 2 <= r * r: pix[yy, xx] = True
    R_ = TUN['rig']
    for (p_, c_) in rig.BONES:
        r = 0.9 if c_ in (11, 12, 14, 15) else 0.6 if c_ in (5, 6, 8, 9) else 1.6
        stamp(P[p_], P[c_], r)
    for s_ in 'LR': stamp(P[rig.J['an' + s_]], toes[s_], 0.6)
    stamp(P[3], P[3], 2.4 * SZ * m)
    ys, xs_ = np.where(pix); rows = (ys.max() - ys.min() + 1) if len(ys) else 0
    big = Image.fromarray(np.where(pix, 30, 235).astype('uint8')).resize((20 * 6, 26 * 6), Image.NEAREST)
    img.paste(big.convert('RGB'), (ox + (cell - 120) // 2, oy0 + 5 * cell + 4)); dr.text((ox + 3, oy0 + 5 * cell + 2), f'{rows} rows', fill=(200, 0, 0))
    for r_ in range(1, ROWS): dr.line([(0, oy0 + r_ * cell), (W, oy0 + r_ * cell)], fill=(210, 210, 210))
    dr.line([(ox, oy0), (ox, oy0 + ROWS * cell)], fill=(210, 210, 210))
out = a.out or os.path.join(a.clip, f'sheet_{name}.png')
img.save(out); print(out, img.size)

if a.gif:
    fr_ = []
    cs = C.get('cycle_s') or (len(keys) / 12.0)
    for k, f in enumerate(keys):
        dk = L['keys'][k]; src = dk['src_frame']
        im = Image.open(os.path.join(a.clip, 'frames', f'f{src:03d}.png')).convert('RGB'); sc = min(cell * 1.5 / im.width, cell * 1.5 / im.height)
        im = im.resize((int(im.width * sc), int(im.height * sc)))
        g = Image.new('RGB', (int(cell * 3), int(cell * 1.5)), (250, 250, 250)); g.paste(im, (0, 0))
        rot = np.array(f['rot']); P, toes, G = rig.fk(rot, f['root'], REST)
        save = img, dr
        img = g; dr = ImageDraw.Draw(g); cell0 = cell; cell = int(cell * 1.5)
        draw_stick(int(cell0 * 1.5), 0, P, toes, lambda p: ((Bc @ p)[0], -(Bc @ p)[1]), f'k{k}', k)
        cell = cell0; img, dr = save
        fr_.append(g)
    gp = os.path.join(a.clip, f'anim_{name}.gif')
    fr_[0].save(gp, save_all=True, append_images=fr_[1:], duration=int(1000 * cs / len(keys)), loop=0)
    print(gp)
