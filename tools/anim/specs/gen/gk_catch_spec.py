#!/usr/bin/env python3
"""Writes tools/anim/specs/gk_catch.json (D/design-fixer). Keeper catch, 6 keys = 0.5 s.
Legs/pelvis re-keyed as an upright ready stance (critic: the SAM front-view lift sat the keeper down, hips 64-84 deg
with knees only -38..-52); arms solved numerically (shoulder flexion/adduction + elbow) so both gloves meet the ball:
hands at x = +-0.85 rp (1.7 rp apart = one ball) in front of the chest. Head/neck stay the video's."""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
import rig
REST, _ = rig.load_rest(); J = rig.J
seg = 'assets/gen/anim/V9_catch_throw/h1/seg_gk_catch_hybrid.json'
SEG = json.load(open(os.path.join(rig.ROOT, seg)))['frames']
def legs(p, h, k, w=4):
    a = -(p + h + k)   # boot flat on the ground
    return {'pelvis': [p, 0, 0], 'hipL': [h, w, 0], 'knL': [k, 0, 0], 'anL': [a, 0, 0], 'hipR': [h, -w, 0], 'knR': [k, 0, 0], 'anR': [a, 0, 0]}
def solve_arms(rot, root, target):
    """target hand L (x<0, y, z) in the character frame; R mirrored. Grid + refine over (sh rx, sh ry, el rx)."""
    best = None
    def err(v):
        r = rot.copy(); r[J['shL']] = [v[0], v[1], 0]; r[J['elL']] = [v[2], 0, 0]
        r[J['shR']] = [v[0], -v[1], 0]; r[J['elR']] = [v[2], 0, 0]
        P, _, _ = rig.fk(r, root, REST)
        el = P[J['elL']] - P[J['spine']]   # the upper arm must not pass through the torso (box 6 x 3 rp)
        inside = max(0.0, 2.6 - abs(el[0])) * max(0.0, 1.7 - el[1]) if el[2] > 5.5 else 0.0
        return np.linalg.norm(P[J['haL']] - target) + np.linalg.norm(P[J['haR']] - target * [-1, 1, 1]) + 0.002 * abs(v[2]) + 3 * inside
    for a in range(0, 181, 10):
        for b in range(-60, 1, 10):
            for c in range(0, 151, 15):
                e = err((a, b, c))
                if best is None or e < best[0]: best = (e, [a, b, c])
    v = np.array(best[1], float)
    for step in (5, 2, 1, 0.5):
        moved = True
        while moved:
            moved = False
            for i in range(3):
                for s in (-step, step):
                    w = v.copy(); w[i] += s; w[2] = np.clip(w[2], 0, 160); w[1] = np.clip(w[1], -60, 0)
                    if err(w) < err(v) - 1e-6: v = w; moved = True
    return [round(v[0], 1), round(v[1], 1), 0], [round(v[2], 1), 0, 0], round(err(v), 2)
# key: pelvis pitch, hip, knee, spine pitch, hand L target (x, y, z) rp in the character frame
K = [
    (-10, 25, -35, -4, (-1.2, 1.9, 7.0)),   # k0 ready, gloves up in front of the chest
    (-12, 30, -40, -10, (-0.85, 2.3, 6.4)),  # k1 reach to the ball
    (-12, 30, -42, -8, (-0.85, 2.2, 6.4)),   # k2 CATCH: gloves either side of the ball (1.7 rp apart)
    (-10, 27, -38, -4, (-0.85, 1.8, 6.7)),   # k3 pull in
    (-10, 25, -35, -2, (-0.85, 1.6, 6.8)),   # k4 ball hugged to the chest
    (-10, 25, -35, 0, (-0.85, 1.6, 6.8)),    # k5 hold pose (kept until the throw)
]
keys, rep = [], []
for i, (p, h, k, sp, tg) in enumerate(K):
    st = legs(p, h, k); st['spine'] = [sp, 0, 0]
    rot = np.array(SEG[i]['rot'], float)
    for jn, v in st.items(): rot[J[jn]] = v
    shL, el, e = solve_arms(rot, [0, 0, 0], np.array(tg, float))
    st.update({'shL': shL, 'elL': el, 'shR': [shL[0], -shL[1], 0], 'elR': el})
    keys.append({'seg': seg, 'key': i, 'root_xy': [0, 0], 'set': st}); rep.append((i, shL, el, e))
spec = {'name': 'gk_catch', 'take': 'assets/gen/anim/V9_catch_throw/h1', 'method': 'manual',
        'reviewer': 'D/design-fixer self-review (contact sheet + validate)',
        'note': 'V9 keeper catch, 6 keys = 0.5 s (Hailuo-02 take h1 f3-13: head/neck only). LEGS, PELVIS, SPINE AND ARMS '
                'HAND-KEYED (tools/anim/specs/gen/gk_catch_spec.py). The SAM front-view lift sat the keeper down (hips '
                '64-84, knees -38..-52, pelvis -19, a yaw of 14 deg) while the video stands almost upright; legs are now '
                'a ready stance (pelvis -10..-12, hips 25-30, knees -35..-42, boots flat). Arms are solved so both '
                'gloves sit at x = +-0.85 rp (1.7 rp apart = one ball) in front of the chest: k0 ready, k1 reach, k2 '
                'CATCH, k3 pull in, k4-k5 ball hugged (hold pose until the throw; keeper hand IK refines at runtime).',
        'keys': keys, 'events': {'catch': 2, 'footDownL': [[0, 5]], 'footDownR': [[0, 5]]}}
json.dump(spec, open(os.path.join(rig.ROOT, 'tools', 'anim', 'specs', 'gk_catch.json'), 'w'), indent=1)
for r in rep: print('k%d shL %s el %s residual %.2f rp' % r)
