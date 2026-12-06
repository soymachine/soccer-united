#!/usr/bin/env python3
"""score.py — compare a rendered 320x256 frame with ref/soccer_ref.png (SYNTHESIS §6.1).

Usage:
  python3 tools/ref/score.py --img <render.png> [--ref ref/soccer_ref.png]
        [--fixture data/refscene.json] [--meta <meta.json from refscene.mjs>]
        [--out docs/tracking/rounds/<round>/refcompare] [--round <round>]
        [--prev <previous score.json>] [--no-images] [--quiet]

Metrics (all on the exact low-res frame, palette = render.json palette.base):
  palette      % of rendered pixels that are one of the 11 reference colours (must be 100%)
  overall      exact pixel match over the whole frame
  regions      exact match per region:
                 grass   ref grass pixels (idx 0/1/2) outside the figure/ball boxes and the goal block
                 lines   ref line pixels (idx 4/8) outside the boxes and the goal block (lines, spots, arcs);
                         recall ('lines'), precision (render line px that are exact ref line px) and F1 ('linesF1', target 100%)
                 dArc    every pixel of the D-arc box (rows 131..151, x 117..219), plus arc-pixel recall
                 spot    the 3x3 penalty spot
                 goal    goal block rows 218..255, x 128..225; goalRows = full rows 218..255
                 shadow  exact over the union of ref/render shadow (idx 7) pixels, plus IoU
  sprites      per figure (and the ball): exact over its bbox, silhouette IoU, shadow IoU
  histogram    L1 distance between the palette-index histograms (0 = identical, 2 = disjoint)

Silhouette = pixels in the box that are not grass, not shadow (idx 7) and not a pitch line;
the keeper's shirt is idx 7 (the shadow colour), so for kind 'keeper' every non-grass pixel
inside the body box is body and only idx-7 pixels outside it are shadow. The same rule is
applied to both images, so the comparison is fair.

Features missing from the render (meta.features from refscene.mjs: characters, props, ball)
turn the dependent metrics into "n/a" (value null + reason) instead of failing.

Outputs in --out: score.json (deterministic: same input -> identical bytes), score.md,
diff_x4.png (match = dimmed ref, mismatch = red, off-palette = cyan), side_by_side_x2.png
(ref | render | diff) and crops/<name>_x8.png (ref | render | diff) per figure and region.
Exit code 0 unless the inputs cannot be read.
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
GRASS = (0, 1, 2)
SHADOW = 7
OFF = -1  # off-palette index

# Acceptance thresholds (SYNTHESIS §8: S1, S2 round 1, S3). Shown in the report; pass = value >= threshold.
THRESH = {
    'palette': 1.0, 'grass': 1.0, 'lines': 1.0, 'linesF1': 1.0, 'dArc': 1.0, 'spot': 1.0,
    'goal': 0.90, 'shadowIoU': 0.75, 'spriteIoU': 0.80, 'spriteExact': 0.70,
}


def load_rgb(path):
    return np.asarray(Image.open(path).convert('RGB'), dtype=np.int32)


def to_index(rgb, palette):
    """RGB (H,W,3) -> palette index (H,W), -1 where the colour is not in the palette."""
    key = (rgb[..., 0] << 16) | (rgb[..., 1] << 8) | rgb[..., 2]
    idx = np.full(key.shape, OFF, dtype=np.int32)
    for i, (r, g, b) in enumerate(palette):
        idx[key == ((r << 16) | (g << 8) | b)] = i
    return idx


def box_mask(shape, box, pad=0):
    """Inclusive screen box [x0, y0, x1, y1] -> bool mask."""
    h, w = shape
    x0, y0, x1, y1 = box
    m = np.zeros(shape, dtype=bool)
    m[max(0, y0 - pad):min(h, y1 + pad + 1), max(0, x0 - pad):min(w, x1 + pad + 1)] = True
    return m


def ratio(num, den):
    return None if den == 0 else round(float(num) / float(den), 6)


def iou(a, b):
    u = np.logical_or(a, b).sum()
    return None if u == 0 else round(float(np.logical_and(a, b).sum()) / float(u), 6)


def exact(ri, ii, mask):
    n = int(mask.sum())
    return {'match': int((ri == ii)[mask].sum()), 'n': n, 'value': ratio((ri == ii)[mask].sum(), n)}


def na(reason):
    return {'value': None, 'na': reason}


def line_mask(shape, sc):
    """Analytic straight pitch lines in the ref frame (fixture score.lineRows/lineCols)."""
    m = np.zeros(shape, dtype=bool)
    for y, (x0, x1) in sc.get('lineRows', {}).items():
        m[int(y), x0:x1 + 1] = True
    for x, (y0, y1) in sc.get('lineCols', {}).items():
        m[y0:y1 + 1, int(x)] = True
    return m


def silhouette(idx, fig, lines):
    """Body and shadow masks for one figure (see module doc)."""
    shape = idx.shape
    box = box_mask(shape, fig['refBBox'])
    nongrass = ~np.isin(idx, GRASS) & ~lines & box
    if fig.get('kind') == 'keeper':
        body_box = box_mask(shape, fig['refBodyBBox'])
        body = nongrass & (body_box | (idx != SHADOW))
        shadow = nongrass & ~body_box & (idx == SHADOW)
    else:
        body = nongrass & (idx != SHADOW)
        shadow = nongrass & (idx == SHADOW)
    return body, shadow


def score(ref_rgb, img_rgb, palette, fixture, meta):
    ri, ii = to_index(ref_rgb, palette), to_index(img_rgb, palette)
    shape = ri.shape
    sc = fixture.get('score', {})
    feats = (meta or {}).get('features') or {}
    have = lambda k: feats.get(k, True)  # no meta -> assume everything is rendered
    fallback = (meta or {}).get('fallback')

    figs = fixture.get('figures', [])
    ball = fixture.get('ball')
    boxes = np.zeros(shape, dtype=bool)
    for f in figs:
        boxes |= box_mask(shape, f['refBBox'], 1)
    if ball:
        boxes |= box_mask(shape, ball['refBBox'], 1)
    goal = box_mask(shape, sc.get('goalBlock', [128, 218, 225, 255]))
    gr = sc.get('goalRows', [218, 255])
    goal_rows = np.zeros(shape, dtype=bool)
    goal_rows[gr[0]:gr[1] + 1, :] = True
    lines = line_mask(shape, sc)

    res = {
        'size': [int(shape[1]), int(shape[0])],
        'palette': {'onPalette': int((ii != OFF).sum()), 'n': int(ii.size), 'value': ratio((ii != OFF).sum(), ii.size)},
        'overall': exact(ri, ii, np.ones(shape, dtype=bool)),
        'regions': {},
        'sprites': [],
        'features': feats or None,
        'fallback': fallback,
    }
    R = res['regions']
    R['grass'] = exact(ri, ii, np.isin(ri, GRASS) & ~boxes & ~goal)
    R['lines'] = exact(ri, ii, np.isin(ri, (4, 8)) & ~boxes & ~goal)
    # 'lines' above is recall only. Precision: of the line pixels (white/grey) the
    # render draws in the unmasked area, how many are exact ref line pixels.
    # Extra lines in the wrong place lower precision (and F1), not just grass.
    free = ~boxes & ~goal
    r_line, i_line = np.isin(ri, (4, 8)) & free, np.isin(ii, (4, 8)) & free
    tp = int((i_line & (ri == ii)).sum())
    R['lines']['renderPx'] = int(i_line.sum())
    R['lines']['extraPx'] = int((i_line & ~r_line).sum())
    R['lines']['precision'] = ratio(tp, int(i_line.sum()))
    rec, prec = R['lines']['value'], R['lines']['precision']
    R['lines']['f1'] = None if rec is None or prec is None else (0.0 if rec + prec == 0 else round(2 * rec * prec / (rec + prec), 6))
    arc = box_mask(shape, sc.get('dArc', [117, 131, 219, 151])) & ~boxes
    R['dArc'] = exact(ri, ii, arc)
    arc_px = arc & (ri == 4)
    R['dArc']['recall'] = ratio(((ii == 4) & arc_px).sum(), arc_px.sum())
    R['spot'] = exact(ri, ii, box_mask(shape, sc.get('spot', [167, 180, 169, 182])))
    if have('props'):
        R['goal'] = exact(ri, ii, goal)
        R['goalRows'] = exact(ri, ii, goal_rows)
    else:
        R['goal'] = dict(exact(ri, ii, goal), **na('props pass missing (goal frame/net not rendered)'))
        R['goalRows'] = dict(exact(ri, ii, goal_rows), **na('props pass missing'))

    # Shadows: whole-frame idx-7 sets. The keeper's shirt is idx 7 too, so drop its body box.
    keeper_body = np.zeros(shape, dtype=bool)
    for f in figs:
        if f.get('kind') == 'keeper':
            keeper_body |= box_mask(shape, f['refBodyBBox'])
    rs, is_ = (ri == SHADOW) & ~keeper_body, (ii == SHADOW) & ~keeper_body
    shadow_union = rs | is_
    R['shadow'] = exact(ri, ii, shadow_union)
    R['shadow']['iou'] = iou(rs, is_)
    R['shadow']['refPx'] = int(rs.sum())
    R['shadow']['renderPx'] = int(is_.sum())
    if not (have('shadow') or have('characters')):
        R['shadow'].update(na('no shadow casters rendered (shadow/characters passes missing)'))

    # Per figure.
    for f in figs:
        name = 'obj%02d_%s' % (f['refObj'], f.get('team', f.get('kind', 'fig')))
        box = box_mask(shape, f['refBBox'])
        rb, rsh = silhouette(ri, f, lines)
        ib, ish = silhouette(ii, f, lines)
        e = exact(ri, ii, box)
        row = {
            'name': name, 'refObj': f['refObj'], 'bbox': f['refBBox'],
            'exact': e['value'], 'n': e['n'],
            'silhouetteIoU': iou(rb, ib), 'shadowIoU': iou(rsh, ish),
            'refBodyPx': int(rb.sum()), 'renderBodyPx': int(ib.sum()),
            'refShadowPx': int(rsh.sum()), 'renderShadowPx': int(ish.sum()),
        }
        if not have('characters'):
            row.update({'exact': None, 'silhouetteIoU': None, 'shadowIoU': None,
                        'na': 'characters pass missing (figure not rendered)'})
        res['sprites'].append(row)
    if ball:
        box = box_mask(shape, ball['refBBox'])
        e = exact(ri, ii, box)
        rb, ib = box & ~np.isin(ri, GRASS), box & ~np.isin(ii, GRASS)
        row = {'name': 'ball', 'refObj': ball.get('refObj', 12), 'bbox': ball['refBBox'], 'exact': e['value'], 'n': e['n'],
               'silhouetteIoU': iou(rb, ib), 'shadowIoU': None, 'refBodyPx': int(rb.sum()), 'renderBodyPx': int(ib.sum())}
        if not have('ball'):
            row.update({'exact': None, 'silhouetteIoU': None, 'na': 'ball not rendered'})
        res['sprites'].append(row)

    # Colour histogram L1 (bins = palette indices + off-palette).
    nb = len(palette) + 1
    hr = np.bincount(np.where(ri == OFF, nb - 1, ri).ravel(), minlength=nb) / ri.size
    hi = np.bincount(np.where(ii == OFF, nb - 1, ii).ravel(), minlength=nb) / ii.size
    res['histogramL1'] = round(float(np.abs(hr - hi).sum()), 6)
    res['histogram'] = {'ref': [int(v) for v in np.round(hr * ri.size)], 'render': [int(v) for v in np.round(hi * ii.size)]}

    # Summary (means over figures that were rendered) and acceptance flags.
    fig_rows = [s for s in res['sprites'] if s['name'] != 'ball']
    vals = lambda k: [s[k] for s in fig_rows if s.get(k) is not None]
    mean = lambda v: round(sum(v) / len(v), 6) if v else None
    summ = {
        'palette': res['palette']['value'], 'overall': res['overall']['value'],
        'grass': R['grass']['value'], 'lines': R['lines']['value'],
        'linesPrecision': R['lines']['precision'], 'linesF1': R['lines']['f1'], 'dArc': R['dArc']['value'],
        'spot': R['spot']['value'], 'goal': R['goal']['value'], 'shadowIoU': R['shadow'].get('iou') if R['shadow'].get('value') is not None else None,
        'spriteExactMean': mean(vals('exact')), 'spriteIoUMean': mean(vals('silhouetteIoU')),
        'spriteShadowIoUMean': mean(vals('shadowIoU')),
        'spritesPassing': sum(1 for s in fig_rows if (s.get('exact') or 0) >= THRESH['spriteExact'] and (s.get('silhouetteIoU') or 0) >= THRESH['spriteIoU']),
        'spritesTotal': len(fig_rows),
        'histogramL1': res['histogramL1'],
    }
    checks = {}
    for k, t in (('palette', 'palette'), ('grass', 'grass'), ('lines', 'lines'), ('linesF1', 'linesF1'), ('dArc', 'dArc'), ('spot', 'spot'), ('goal', 'goal'), ('shadowIoU', 'shadowIoU')):
        v = summ[k]
        checks[k] = None if v is None else bool(v >= THRESH[t] - 1e-12)
    summ['checks'] = checks
    summ['thresholds'] = THRESH
    res['summary'] = summ
    return res, ri, ii


# ---------------------------------------------------------------------------
# Images
# ---------------------------------------------------------------------------

def diff_rgb(ref_rgb, ri, ii):
    """Match -> dimmed grey of the ref; mismatch -> red; off-palette -> cyan."""
    lum = (ref_rgb[..., 0] * 0.3 + ref_rgb[..., 1] * 0.59 + ref_rgb[..., 2] * 0.11) * 0.35
    out = np.stack([lum, lum, lum], axis=-1)
    out[(ri != ii)] = (255, 32, 64)
    out[ii == OFF] = (0, 255, 255)
    return out.clip(0, 255).astype(np.uint8)


def up(a, s):
    return np.repeat(np.repeat(a, s, axis=0), s, axis=1)


def triptych(parts, s, sep=2):
    h = parts[0].shape[0] * s
    bar = np.full((h, sep * s if s < 4 else sep * 4, 3), 255, dtype=np.uint8)
    out = []
    for i, p in enumerate(parts):
        if i:
            out.append(bar)
        out.append(up(p.astype(np.uint8), s))
    return np.concatenate(out, axis=1)


def write_images(out_dir, ref_rgb, img_rgb, ri, ii, fixture):
    os.makedirs(os.path.join(out_dir, 'crops'), exist_ok=True)
    d = diff_rgb(ref_rgb, ri, ii)
    Image.fromarray(up(d, 4)).save(os.path.join(out_dir, 'diff_x4.png'))
    Image.fromarray(triptych([ref_rgb, img_rgb, d], 2)).save(os.path.join(out_dir, 'side_by_side_x2.png'))
    h, w = ri.shape
    crops = []
    for f in fixture.get('figures', []):
        crops.append(('obj%02d_%s' % (f['refObj'], f.get('team', 'fig')), f['refBBox']))
    if fixture.get('ball'):
        crops.append(('ball', fixture['ball']['refBBox']))
    sc = fixture.get('score', {})
    crops += [('goal', sc.get('goalBlock', [128, 218, 225, 255])), ('dArc', sc.get('dArc', [117, 131, 219, 151])),
              ('spot', sc.get('spot', [167, 180, 169, 182]))]
    written = []
    for name, (x0, y0, x1, y1) in crops:
        p = 3
        x0, y0, x1, y1 = max(0, x0 - p), max(0, y0 - p), min(w - 1, x1 + p), min(h - 1, y1 + p)
        sl = (slice(y0, y1 + 1), slice(x0, x1 + 1))
        s = 8 if (x1 - x0) < 40 else 4
        Image.fromarray(triptych([ref_rgb[sl], img_rgb[sl], d[sl]], s)).save(os.path.join(out_dir, 'crops', '%s_x%d.png' % (name, s)))
        written.append('crops/%s_x%d.png' % (name, s))
    return ['diff_x4.png', 'side_by_side_x2.png'] + written


# ---------------------------------------------------------------------------
# Report
# ---------------------------------------------------------------------------

def pct(v):
    if v is None:
        return 'n/a'
    if v < 1 and 100 * v >= 99.995:
        return '99.99+%'  # never print 100.00% for a near miss
    return '%.2f%%' % (100 * v)


def num(v):
    return 'n/a' if v is None else '%.4f' % v


def delta(cur, prev, key, fmt):
    if prev is None:
        return ''
    a, b = cur.get(key), prev.get('summary', {}).get(key)
    if a is None or b is None:
        return ''
    dv = a - b
    if abs(dv) < 1e-9:
        return ' (=)'
    return ' (%+.2f pp)' % (100 * dv) if fmt == 'pct' else ' (%+.3f)' % dv


def markdown(res, args, images, prev):
    s = res['summary']
    ok = lambda k: {True: 'PASS', False: 'FAIL', None: 'n/a'}[s['checks'].get(k)]
    L = ['# Refcompare%s' % ((' — ' + args.round) if args.round else ''), '',
         'Render `%s` vs `%s` (fixture `%s`).' % (args.img_rel, args.ref_rel, args.fixture_rel)]
    if res.get('fallback'):
        L += ['', '**Fallback render (%s only)**: the ref scene is not available yet, so figure/ball/goal metrics are n/a.' % res['fallback']]
    L += ['', '| metric | value | target | status |', '|---|---|---|---|']
    rows = [('palette conformity', 'palette', 'pct', '100%'), ('overall exact', 'overall', 'pct', '—'),
            ('grass exact', 'grass', 'pct', '100%'), ('lines exact (recall)', 'lines', 'pct', '100%'),
            ('lines precision', 'linesPrecision', 'pct', '100%'), ('lines F1', 'linesF1', 'pct', '100%'),
            ('D arc box exact', 'dArc', 'pct', '100%'), ('penalty spot exact', 'spot', 'pct', '100%'),
            ('goal rows 218–255 (block) exact', 'goal', 'pct', '≥ 90% (final 95%)'), ('shadow IoU', 'shadowIoU', 'num', '≥ 0.75'),
            ('sprite exact (mean)', 'spriteExactMean', 'pct', '≥ 70% (final 85%)'), ('sprite silhouette IoU (mean)', 'spriteIoUMean', 'num', '≥ 0.80 (final 0.90)'),
            ('sprite shadow IoU (mean)', 'spriteShadowIoUMean', 'num', '≥ 0.75'), ('histogram L1', 'histogramL1', 'num', '→ 0')]
    for label, k, fmt, tgt in rows:
        v = s.get(k)
        txt = pct(v) if fmt == 'pct' else num(v)
        L.append('| %s | %s%s | %s | %s |' % (label, txt, delta(s, prev, k, fmt), tgt, ok(k) if k in s['checks'] else ''))
    L.append('| sprites passing (exact ≥ 70%% and IoU ≥ 0.80) | %d / %d | 11 / 11 | |' % (s['spritesPassing'], s['spritesTotal']))
    R = res['regions']
    L += ['', 'Details: lines %d/%d (render line px %d, %d where the ref has none), grass %d/%d, D-arc pixel recall %s, goal full rows %s, shadow px ref %d / render %d.' % (
        R['lines']['match'], R['lines']['n'], R['lines']['renderPx'], R['lines']['extraPx'], R['grass']['match'], R['grass']['n'], pct(R['dArc'].get('recall')),
        pct(R['goalRows'].get('value')), R['shadow']['refPx'], R['shadow']['renderPx'])]
    L += ['', '## Sprites', '', '| figure | bbox | exact | silhouette IoU | shadow IoU | body px ref/render | note |', '|---|---|---|---|---|---|---|']
    for sp in res['sprites']:
        L.append('| %s | %s | %s | %s | %s | %d/%d | %s |' % (sp['name'], sp['bbox'], pct(sp['exact']), num(sp['silhouetteIoU']),
                                                             num(sp.get('shadowIoU')), sp['refBodyPx'], sp['renderBodyPx'], sp.get('na', '')))
    if images:
        L += ['', '## Images', '', 'Diff heatmap (match = dimmed ref, red = mismatch, cyan = off-palette): `diff_x4.png`', '',
              '![diff](diff_x4.png)', '', 'Ref | render | diff: ![side](side_by_side_x2.png)', '', 'Crops (ref | render | diff): ' +
              ', '.join('`%s`' % i for i in images if i.startswith('crops/'))]
    return '\n'.join(L) + '\n'


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--img', required=True)
    ap.add_argument('--ref', default=os.path.join(ROOT, 'ref/soccer_ref.png'))
    ap.add_argument('--fixture', default=os.path.join(ROOT, 'data/refscene.json'))
    ap.add_argument('--palette', default=os.path.join(ROOT, 'data/tuning/render.json'))
    ap.add_argument('--meta')
    ap.add_argument('--out')
    ap.add_argument('--round', default='')
    ap.add_argument('--prev')
    ap.add_argument('--no-images', action='store_true')
    ap.add_argument('--quiet', action='store_true')
    args = ap.parse_args(argv)

    palette = [tuple(c) for c in json.load(open(args.palette))['palette']['base']]
    fixture = json.load(open(args.fixture))
    meta = json.load(open(args.meta)) if args.meta and os.path.exists(args.meta) else None
    prev = json.load(open(args.prev)) if args.prev and os.path.exists(args.prev) else None
    ref_rgb, img_rgb = load_rgb(args.ref), load_rgb(args.img)
    if ref_rgb.shape != img_rgb.shape:
        print('score.py: size mismatch ref %s vs img %s' % (ref_rgb.shape, img_rgb.shape), file=sys.stderr)
        return 2
    rel = lambda p: os.path.relpath(os.path.abspath(p), ROOT)
    args.img_rel, args.ref_rel, args.fixture_rel = rel(args.img), rel(args.ref), rel(args.fixture)

    res, ri, ii = score(ref_rgb, img_rgb, palette, fixture, meta)
    res['inputs'] = {'img': args.img_rel, 'ref': args.ref_rel, 'fixture': args.fixture_rel, 'round': args.round}
    if prev:
        res['prev'] = {k: prev.get('summary', {}).get(k) for k in res['summary'] if k not in ('checks', 'thresholds')}
    images = []
    if args.out:
        os.makedirs(args.out, exist_ok=True)
        if not args.no_images:
            images = write_images(args.out, ref_rgb.astype(np.uint8), img_rgb.astype(np.uint8), ri, ii, fixture)
        res['images'] = images
        with open(os.path.join(args.out, 'score.json'), 'w') as fh:
            json.dump(res, fh, indent=1, sort_keys=True)
            fh.write('\n')
        with open(os.path.join(args.out, 'score.md'), 'w') as fh:
            fh.write(markdown(res, args, images, prev))
    s = res['summary']
    if not args.quiet:
        print('score: palette %s | overall %s | grass %s | lines %s (prec %s, F1 %s) | dArc %s | spot %s | goal %s | shadowIoU %s | sprites exact %s IoU %s (%d/%d pass) | histL1 %s' % (
            pct(s['palette']), pct(s['overall']), pct(s['grass']), pct(s['lines']), pct(s['linesPrecision']), pct(s['linesF1']), pct(s['dArc']), pct(s['spot']), pct(s['goal']),
            num(s['shadowIoU']), pct(s['spriteExactMean']), num(s['spriteIoUMean']), s['spritesPassing'], s['spritesTotal'], num(s['histogramL1'])))
        if args.out:
            print('  -> %s/score.json, score.md%s' % (rel(args.out), ', %d images' % len(images) if images else ''))
    else:
        print(json.dumps(s, sort_keys=True))
    return 0


if __name__ == '__main__':
    sys.exit(main())
