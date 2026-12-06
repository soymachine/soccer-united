#!/usr/bin/env python3
"""Snap an AI-generated full-frame "pixel art" reference back onto a low-res pixel grid
and the ref palette, and report palette conformity. (D/scene-refs)

(Written as tools/ref/quantize.py first; another agent's figure quantizer took that
name concurrently, so this scene/UI tool lives here.)

Usage:
  python3 tools/ref/quantize_grid.py IN.png --out OUT_DIR [--grid auto|320x256|WxH]
         [--extra '#F0E040,#4080F0'] [--extra-teams ARG,CRO,...] [--name NAME]

Steps (deterministic, numpy + PIL only):
 1. Palette: every source pixel -> nearest colour (OKLab) of the 11 ref colours read
    from ref/soccer_ref.png, plus optional extra colours (UI accents, kit q12 colours
    from data/teams.json).
 2. Grid: generators return ~1152x896 images that show a ~320x256 frame upscaled by a
    NON-integer factor (~3.5-3.6) with soft seams. `auto` estimates the pixel pitch per
    axis from the periodicity of palette-index edges (Fourier comb over pitch 2..8 px,
    preferring the largest of equally strong harmonics) and the grid phase. A forced
    `WxH` divides the image evenly (use it for exact integer upscales or readbacks).
 3. Downscale: each low-res cell takes the MAJORITY index of its inner 60 % (seams are
    blurred in AI upscales, so borders are skipped) - nearest-neighbour in spirit.
 4. Report: pitch/cells, source conformity (share within dE 0.03 / 0.06 OKLab of a
    palette colour, share on the 12-bit grid), cell purity, top off-palette clusters,
    output index histogram and its L1 distance to the ref histogram.
Outputs: OUT_DIR/NAME_q.png (indexed low-res), NAME_q_x4.png (preview), NAME_q.json.
Self-test: ref upscaled x4 round-trips to the ref exactly (pitch 4.000, 320x256).
"""
import argparse, json, os
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
REF = os.path.join(ROOT, 'ref', 'soccer_ref.png')
NAMES = ['grassA', 'grassDark', 'grassB', 'black', 'white', 'skinLit', 'skinShade',
         'shadow', 'grey', 'red', 'skinDark']


def ref_palette():
    im = Image.open(REF)
    a = np.array(im)
    n = int(a.max()) + 1
    cols = np.array(im.getpalette()[:3 * n], dtype=np.int32).reshape(-1, 3)
    hist = np.bincount(a.ravel(), minlength=n) / a.size
    return cols, hist


def hexcol(h):
    h = h.strip().lstrip('#')
    return [int(h[i:i + 2], 16) for i in (0, 2, 4)]


def srgb_to_oklab(rgb):
    c = np.asarray(rgb, dtype=np.float64) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M1 = np.array([[0.4122214708, 0.5363325363, 0.0514459929],
                   [0.2119034982, 0.6806995451, 0.1073969566],
                   [0.0883024619, 0.2817188376, 0.6299787005]])
    lms = np.cbrt(c @ M1.T)
    M2 = np.array([[0.2104542553, 0.7936177850, -0.0040720468],
                   [1.9779984951, -2.4285922050, 0.4505937099],
                   [0.0259040371, 0.7827717662, -0.8086757660]])
    return lms @ M2.T


def pitch_1d(edge):
    """Best low-res pixel pitch (float px) and edge phase for a 1-D edge profile."""
    e = edge - edge.mean()
    x = np.arange(len(e))
    ps = np.arange(2.0, 8.0, 0.005)
    resp = np.empty(len(ps))
    for k, p in enumerate(ps):
        ph = 2 * np.pi * x / p
        resp[k] = np.hypot((e * np.cos(ph)).sum(), (e * np.sin(ph)).sum())
    p = ps[resp.argmax()]
    # an integer-upscaled image has equally strong harmonics at p/2, p/3: prefer the
    # largest pitch whose response is within 80 % of the best
    for m in (4, 3, 2):
        q = p * m
        if q < ps[-1] and resp[np.abs(ps - q).argmin()] >= 0.8 * resp.max():
            p = q
            break
    ph = 2 * np.pi * x / p
    phase = (np.arctan2((e * np.sin(ph)).sum(), (e * np.cos(ph)).sum()) / (2 * np.pi)) * p
    return p, phase % p


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src')
    ap.add_argument('--out', required=True)
    ap.add_argument('--grid', default='auto')
    ap.add_argument('--extra', default='')
    ap.add_argument('--extra-teams', default='')
    ap.add_argument('--name', default=None)
    a = ap.parse_args()

    pal, ref_hist = ref_palette()
    extra, extra_names = [], []
    for h in a.extra.split(','):
        if h.strip():
            extra.append(hexcol(h)); extra_names.append('x' + h.strip().lstrip('#').upper())
    if a.extra_teams:
        teams = {t['code']: t for t in json.load(open(os.path.join(ROOT, 'data', 'teams.json')))['teams']}
        for code in a.extra_teams.split(','):
            q = teams[code]['kits']['home']['q12']
            for slot in ('shirt', 'shirt2', 'shorts', 'socks'):
                c = hexcol(q[slot])
                if not any((np.array(c) == p).all() for p in list(pal) + extra):
                    extra.append(c); extra_names.append(f'{code}.{slot}')
    full = np.vstack([pal] + ([np.array(extra)] if extra else []))
    fnames = NAMES[:len(pal)] + extra_names
    lab_pal = srgb_to_oklab(full)
    K = len(full)

    img = np.array(Image.open(a.src).convert('RGB')).astype(np.int32)
    H, W, _ = img.shape
    lab = srgb_to_oklab(img.reshape(-1, 3))
    d = ((lab[:, None, :] - lab_pal[None, :, :]) ** 2).sum(-1)
    idx_img = d.argmin(1).reshape(H, W)
    dmin = np.sqrt(d.min(1))

    ex = (idx_img[:, 1:] != idx_img[:, :-1]).sum(0).astype(np.float64)
    ey = (idx_img[1:, :] != idx_img[:-1, :]).sum(1).astype(np.float64)
    px, phx = pitch_1d(ex)
    py, phy = pitch_1d(ey)
    if a.grid == 'auto':
        # cell boundaries sit 1 px after the edge phase; begin with a partial cell when
        # the first boundary is more than half a cell in
        sx, sy = px, py
        ox, oy = (phx + 1) % sx, (phy + 1) % sy
        ox = ox - sx if ox > 0.5 * sx else ox
        oy = oy - sy if oy > 0.5 * sy else oy
        gw = int(np.ceil((W - ox) / sx - 0.25))
        gh = int(np.ceil((H - oy) / sy - 0.25))
        mode = 'auto'
    else:
        gw, gh = map(int, a.grid.lower().split('x'))
        sx, sy, ox, oy = W / gw, H / gh, 0.0, 0.0
        mode = 'forced'

    out = np.zeros((gh, gw), dtype=np.uint8)
    purity = np.zeros((gh, gw))
    for j in range(gh):
        y0, y1 = oy + j * sy, oy + (j + 1) * sy
        ya, yb = int(np.floor(y0 + 0.2 * sy)), int(np.ceil(y1 - 0.2 * sy))
        ya, yb = min(max(ya, 0), H - 1), min(yb, H)
        yb = max(yb, ya + 1)
        for i in range(gw):
            x0, x1 = ox + i * sx, ox + (i + 1) * sx
            xa, xb = int(np.floor(x0 + 0.2 * sx)), int(np.ceil(x1 - 0.2 * sx))
            xa, xb = min(max(xa, 0), W - 1), min(xb, W)
            xb = max(xb, xa + 1)
            c = np.bincount(idx_img[ya:yb, xa:xb].ravel(), minlength=K)
            out[j, i] = c.argmax()
            purity[j, i] = c.max() / max(1, c.sum())

    os.makedirs(a.out, exist_ok=True)
    name = a.name or os.path.splitext(os.path.basename(a.src))[0]
    q = Image.fromarray(out, 'P')
    q.putpalette(full.astype(np.uint8).ravel().tolist())
    q.save(os.path.join(a.out, f'{name}_q.png'))
    q.resize((gw * 4, gh * 4), Image.NEAREST).save(os.path.join(a.out, f'{name}_q_x4.png'))

    far = dmin > 0.06
    clusters = []
    if far.any():
        snapped = np.clip((img.reshape(-1, 3)[far] + 8) // 16, 0, 15) * 16
        keys, counts = np.unique(snapped, axis=0, return_counts=True)
        for k in np.argsort(-counts)[:10]:
            nn = int(((lab_pal - srgb_to_oklab(keys[k][None])[0]) ** 2).sum(1).argmin())
            clusters.append({'rgb': keys[k].tolist(), 'share': round(float(counts[k] / dmin.size), 4),
                             'nearest': fnames[nn]})
    grid12 = float(((img % 16 == 0) | (img % 16 == 15)).all(-1).mean())
    hist = np.bincount(out.ravel(), minlength=K) / out.size
    rep = {
        'src': os.path.relpath(os.path.abspath(a.src), ROOT), 'src_size': [W, H],
        'grid': {'mode': mode, 'detected_pitch_px': [round(px, 3), round(py, 3)],
                 'used_cells': [gw, gh], 'cell_px': [round(sx, 3), round(sy, 3)],
                 'origin_px': [round(ox, 2), round(oy, 2)]},
        'palette': fnames,
        'src_conformity': {'within_dE_0.03': round(float((dmin <= 0.03).mean()), 4),
                           'within_dE_0.06': round(float((dmin <= 0.06).mean()), 4),
                           'mean_dE': round(float(dmin.mean()), 4),
                           'on_12bit_grid': round(grid12, 4)},
        'cell_purity': {'mean': round(float(purity.mean()), 3),
                        'share_below_0.5': round(float((purity < 0.5).mean()), 4)},
        'off_palette_clusters': clusters,
        'out_hist': {fnames[i]: round(float(hist[i]), 4) for i in range(K) if hist[i] > 0},
        'ref_hist_L1_on_base11': round(float(np.abs(hist[:len(ref_hist)] - ref_hist).sum()), 3),
        'extra_colours_used': round(float(hist[len(pal):].sum()), 4),
    }
    json.dump(rep, open(os.path.join(a.out, f'{name}_q.json'), 'w'), indent=1)
    print(json.dumps({k: rep[k] for k in ('grid', 'src_conformity', 'cell_purity', 'ref_hist_L1_on_base11')}))
    if clusters:
        print('off-palette:', ', '.join(f"{c['rgb']}~{c['share']}->{c['nearest']}" for c in clusters[:5]))


if __name__ == '__main__':
    main()
