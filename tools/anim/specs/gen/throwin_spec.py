#!/usr/bin/env python3
"""Writes tools/anim/specs/throwin.json (D/design-fixer). Keeps the V10_throwin/h2 SAM segment for the trunk, legs and
head (same seg keys / mix as before, trunk arch adds kept), zeroes the pelvis/spine yaw and roll so the throw is
symmetric, and re-solves BOTH ARMS (armsolve.py) so the hands hold one ball: x = +-0.85 rp (1.7 apart), on the
targets below. Release moves to k4 (hands above and in front of the forehead)."""
import json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', '..')); sys.path.insert(0, HERE)
import rig, armsolve
REST, _ = rig.load_rest(); J = rig.J
seg = 'assets/gen/anim/V10_throwin/h2/seg_throwin.json'
SEGF = json.load(open(os.path.join(rig.ROOT, seg)))['frames']
def segpose(k):
    k0 = int(np.floor(k)); t = k - k0
    a, b = np.array(SEGF[k0]['rot']), np.array(SEGF[min(k0 + 1, len(SEGF) - 1)]['rot'])
    return a * (1 - t) + b * t   # trunk/legs only: small angles, linear is fine for the solve
# (seg key, trunk adds {joint: rx}, hand-L target relative to the HEAD centre (dx, dy, dz) rp)
X = -0.85
K = [
    (1,   {},                         (X, 1.7, -0.4)),   # k0 ball raised in front of the face
    (2,   {'spine': 5},               (X, 0.4, 0.9)),    # k1 lifting over the head
    (4,   {'spine': 6},               (X, -0.7, 1.4)),   # k2 WINDUP hold: ball at the back of the head top, as high as the rig reaches
    (7,   {'spine': 6},               (X, 0.0, 1.1)),    # k3 arms coming over the top
    (7.5, {},                         (X, 1.9, 0.5)),    # k4 RELEASE: hands above / in front of the forehead
    (8,   {},                         (X, 3.0, -1.0)),   # k5 arms following through forward
    ((8, 14), {},                     (X, 2.4, -1.8)),   # k6 halfway (trunk/legs averaged from seg 8 and 14)
    (14,  {},                         (X, 1.6, -2.3)),   # k7-k9 follow-through, arms forward and down, trunk folded
    (15,  {},                         (X, 1.6, -2.4)),
    (16,  {},                         (X, 1.6, -2.4)),
]
keys, rep = [], []
for i, (sk, adds, tg) in enumerate(K):
    rot = segpose(sk) if not isinstance(sk, tuple) else 0.5 * (segpose(sk[0]) + segpose(sk[1]))
    st = {'pelvis': [round(rot[0][0] + adds.get('pelvis', 0), 1), 0, 0], 'spine': [round(rot[1][0] + adds.get('spine', 0), 1), 0, 0]}
    if isinstance(sk, tuple):
        for jn in ('neck', 'head', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR'): st[jn] = [round(float(v), 1) for v in rot[J[jn]]]
    for jn, v in st.items(): rot[J[jn]] = v
    P, _, _ = rig.fk(rot, [0, 0, 0], REST)
    target = P[J['head']] + np.array(tg)
    sh, el, e = armsolve.solve(rot, [0, 0, 0], target, ry_range=(-70, 20))
    st.update({'shL': sh, 'elL': el, 'shR': [sh[0], -sh[1], 0], 'elR': el})
    keys.append({'seg': seg, 'key': sk[0] if isinstance(sk, tuple) else sk, 'set': st}); rep.append((i, sh, el, e))
spec = {'name': 'throwin', 'take': 'assets/gen/anim/V10_throwin/h2', 'method': 'manual',
        'reviewer': 'D/design-fixer self-review (contact sheet + validate)',
        'note': 'V10 throw-in, 10 keys = 0.83 s. Trunk, legs and head from the Hailuo-02 h2 SAM segment (planar, profile; '
                'seg keys 1,2,4,7,7.5,8, 8+14 averaged, 14-16, f31-40 ball drop skipped, both feet planted). D/design-fixer: '
                'pelvis/spine yaw and roll zeroed and BOTH ARMS RE-SOLVED (tools/anim/specs/gen/throwin_spec.py) so the '
                'hands hold one ball, symmetric at x = +-0.85 rp: k0 ball before the face, k1 lifting, k2 WINDUP '
                '(hold key) ball behind the head, k3 over the top, k4 RELEASE above/in front of the forehead, k5-k9 '
                'follow-through. Rig limit: with the head sphere r 2.4 and a 2.7-3.5 rp arm (armReach) the hands reach '
                'z ~11.3, so the windup ball sits behind the upper head, not clear above it (hidden by the head in the '
                'S facing).',
        'keys': keys, 'events': {'windup': 2, 'release': 4, 'footDownL': [[0, 9]], 'footDownR': [[0, 9]]}}
json.dump(spec, open(os.path.join(rig.ROOT, 'tools', 'anim', 'specs', 'throwin.json'), 'w'), indent=1)
for r in rep: print('k%d sh %s el %s residual %.2f' % r)
