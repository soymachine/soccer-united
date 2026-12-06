#!/usr/bin/env python3
"""parse_pose.py — recover OpenPose-18 keypoints from a DWPose `body-pose` render (fal-ai/dwpose
returns only an image). Fallback pose path; the primary path is SAM-3D-Body JSON (pose.mjs).

Colour table (verified 2026-12-06 on assets/gen/anim/_probe/dw_front.png, see tools/anim/README.md):
each keypoint i is a filled circle (r≈4 at 896 px width) in COLORS[i] at full intensity; limbs are
ellipses in COLORS[limb] * 0.6, so dots are found by exact colour (±TOL) without limb confusion.
Order = COCO-18: 0 nose 1 neck 2 Rsho 3 Relb 4 Rwri 5 Lsho 6 Lelb 7 Lwri 8 Rhip 9 Rknee 10 Rank
11 Lhip 12 Lknee 13 Lank 14 Reye 15 Leye 16 Rear 17 Lear.  A dot hidden under a later-drawn dot is
reported missing (None) and filled by lift.py interpolation.

usage: parse_pose.py <pose.png> [...]  -> prints JSON {file: {name: [x, y] in pose-image px}}
       parse_pose.py --dir <clipdir>/pose_dw  -> writes <clipdir>/kp_dw.json (kp.json format, 2D only, SAM names;
       toes = ankle + 0.35*shin length toward the nose side, heel = ankle; copy to kp.json to lift it)
"""
import sys, os, json, glob
import numpy as np
from PIL import Image

COLORS = [(255,0,0),(255,85,0),(255,170,0),(255,255,0),(170,255,0),(85,255,0),(0,255,0),(0,255,85),(0,255,170),
          (0,255,255),(0,170,255),(0,85,255),(0,0,255),(85,0,255),(170,0,255),(255,0,255),(255,0,170),(255,0,85)]
NAMES = ['nose','neck','shR','elR','haR','shL','elL','haL','hipR','knR','anR','hipL','knL','anL','eyeR','eyeL','earR','earL']
TOL = 12

def parse(path, scale=(1.0, 1.0)):
    a = np.asarray(Image.open(path).convert('RGB')).astype(int)
    out = {}
    for i, c in enumerate(COLORS):
        m = (np.abs(a - np.array(c)).max(2) <= TOL)
        ys, xs = np.where(m)
        if len(xs) < 6:
            out[NAMES[i]] = None; continue
        # largest cluster only (a second person / stray pixels)
        cx, cy = np.median(xs), np.median(ys)
        keep = (np.abs(xs - cx) < 12) & (np.abs(ys - cy) < 12)
        out[NAMES[i]] = [float(xs[keep].mean() * scale[0]), float(ys[keep].mean() * scale[1])]
    return out

SAM = ['nose','left-eye','right-eye','left-ear','right-ear','left-shoulder','right-shoulder','left-elbow','right-elbow',
       'left-hip','right-hip','left-knee','right-knee','left-ankle','right-ankle','left-big-toe-tip','left-small-toe-tip',
       'left-heel','right-big-toe-tip','right-small-toe-tip','right-heel'] + [None] * 20 + ['right-wrist'] + [None] * 20 + \
      ['left-wrist','left-olecranon','right-olecranon','left-cubital-fossa','right-cubital-fossa','left-acromion','right-acromion','neck']
MAP = {'nose':'nose','left-eye':'eyeL','right-eye':'eyeR','left-ear':'earL','right-ear':'earR','left-shoulder':'shL','right-shoulder':'shR',
       'left-elbow':'elL','right-elbow':'elR','left-hip':'hipL','right-hip':'hipR','left-knee':'knL','right-knee':'knR',
       'left-ankle':'anL','right-ankle':'anR','left-wrist':'haL','right-wrist':'haR','neck':'neck'}
def to_sam(o):
    """COCO-18 dict -> 70-entry SAM-ordered 2D list (missing -> nearest sensible proxy)."""
    g = lambda k: np.array(o[k]) if o.get(k) else None
    names = SAM_NAMES
    out = {}
    for n in names:
        if n in MAP and g(MAP[n]) is not None: out[n] = g(MAP[n])
    nose = out.get('nose'); neck = out.get('neck')
    for s, S in (('left-', 'L'), ('right-', 'R')):
        if s + 'ear' not in out and nose is not None: out[s + 'ear'] = nose
        if s + 'eye' not in out and nose is not None: out[s + 'eye'] = nose
        an, kn = out.get(s + 'ankle'), out.get(s + 'knee')
        if an is not None:
            fwd = np.sign((nose[0] - neck[0]) if nose is not None and neck is not None else 1.0) or 1.0
            L = np.linalg.norm(an - kn) if kn is not None else 20.0
            toe = an + np.array([fwd * 0.35 * L, 0.05 * L])
            out[s + 'big-toe-tip'] = out[s + 'small-toe-tip'] = toe; out[s + 'heel'] = an
    return [(out[n].tolist() if (n in out and out[n] is not None) else [float('nan'), float('nan')]) for n in names]
SAM_NAMES = [n if n else f'_unused{i}' for i, n in enumerate(SAM)]

if __name__ == '__main__':
    if sys.argv[1] == '--dir':
        d = sys.argv[2]; clip = os.path.dirname(d.rstrip('/'))
        frames = sorted(glob.glob(os.path.join(clip, 'frames', 'f*.png')))
        W, H = Image.open(frames[0]).size
        res = {'source': 'dwpose+parse_pose', 'names': SAM_NAMES, 'frames': {}}
        for p in sorted(glob.glob(os.path.join(d, '*_f*.png'))):
            fi = int(os.path.basename(p).split('_f')[-1].split('.')[0].split('_')[0])
            w, h = Image.open(p).size
            res['frames'][fi] = {'kp2d': to_sam(parse(p, (W / w, H / h))), 'coco18': parse(p, (W / w, H / h))}
        json.dump(res, open(os.path.join(clip, 'kp_dw.json'), 'w'))
        print(f"{len(res['frames'])} frames -> {clip}/kp_dw.json (missing joints are NaN: fill them in annotate.html)")
    else:
        print(json.dumps({p: parse(p) for p in sys.argv[1:]}, indent=1))
