#!/usr/bin/env python3
"""Writes tools/anim/specs/shot.json (D/design-fixer): hand-keyed legs/pelvis for the instep shot, arms/spine/head
from the SAM lift of V4_shot/s1 (seg_shot.json). The video's kick is a backward hop with no backswing, so the legs
are keyed from the critic's targets: windup k2-k3 (kick thigh back, shin folded up), contact k5 at the bottom of the
swing (kick ankle about 1.1 rp high, beside the plant foot), follow-through hip +70 with trunk pitch <= +10.
The plant (R) leg is solved with a sagittal 2-bone IK so its ankle stays on the ground at the listed y."""
import json, math, os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
import rig
REST, _ = rig.load_rest()
HIPZ0 = REST[rig.J['hipR']][2]; L1 = REST[rig.J['hipR']][2] - REST[rig.J['knR']][2]; L2 = REST[rig.J['knR']][2] - REST[rig.J['anR']][2]
GZ = REST[rig.J['anR']][2]   # ankle height of a flat boot on the ground
def ik(pz, p, ay, az=GZ, pitch=0.0):
    """hip at (0, pz-0.6 rp) (pelvis pitch p deg ~ small); ankle target (ay, az), boot pitch (deg, + = toe up)
    -> (hip rx, knee rx, ankle rx) local."""
    hz = pz - (REST[0][2] - HIPZ0); dy, dz = ay, az - hz; d = min(math.hypot(dy, dz), L1 + L2 - 1e-3)
    a = math.degrees(math.acos((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)))
    phi1 = math.degrees(math.atan2(dy, -dz)) + a
    flex = 180 - math.degrees(math.acos((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)))
    h, k = phi1 - p, -flex
    return [round(h, 1), 0, 0], [round(k, 1), 0, 0], [round(pitch - (phi1 - flex), 1), 0, 0]
seg = 'assets/gen/anim/V4_shot/s1/seg_shot.json'
S = json.load(open(os.path.join(rig.ROOT, seg)))['frames']
# per key: pelvis pitch p, pelvis z guess pz, kick leg (hip, knee, ankle) local rx, plant: ('ik', y) or angles
K = [
    # k0 last stride: L supporting under the body, R swinging forward
    dict(p=-8, pz=4.6, L=('ik', -0.2), R=(40, -85, 40)),
    # k1 long plant stride: R reaching forward in the air, L pushing off behind (backswing starts)
    dict(p=-8, pz=4.7, L=(-25, -60, -10), R=(45, -35, 15), lift=0.3),
    # k2 R plants beside the ball, L back and up
    dict(p=-5, pz=4.5, L=(-28, -100, -25), R=('ik', 1.5)),
    # k3 WINDUP (held while fire is held): kick thigh back, shin folded, toe pointed
    dict(p=-4, pz=4.5, L=(-35, -110, -30), R=('ik', 1.25)),
    # k4 swing: thigh comes through, shin still trailing
    dict(p=-3, pz=4.55, L=(0, -95, -30), R=('ik', 1.1)),
    # k5 CONTACT: bottom of the swing, instep (boot pitched 20 deg toe-down, toe just off the ground), ankle
    # 1.35 rp up (the rig's 0.6-rp boot cannot point down lower), 1.1 rp forward = beside the plant foot
    dict(p=0, pz=4.55, L=('ik', 1.3, 1.35, -20), R=('ik', 1.1)),
    # k6-k7 follow-through: kick hip up to +70, trunk only +6..+8 back
    dict(p=6, pz=4.75, L=(62, -22, -30), R=('ik', 0.5)),
    dict(p=8, pz=4.8, L=(72, -35, -20), R=('ik', 0.15)),
    # k8 recover: kick leg coming down
    dict(p=4, pz=4.7, L=(40, -70, 0), R=('ik', -0.1)),
]
keys = []
for i, d in enumerate(K):
    st = {'pelvis': [d['p'], 0, 0], 'spine': [S[i]['rot'][1][0], S[i]['rot'][1][1], round(S[i]['rot'][1][2] + S[i]['rot'][0][2], 1)]}
    for side, v in (('L', d['L']), ('R', d['R'])):
        if v[0] == 'ik': h, k, a = ik(d['pz'], d['p'], *v[1:])
        else: h, k, a = [v[0], 0, 0], [v[1], 0, 0], [v[2], 0, 0]
        st['hip' + side], st['kn' + side], st['an' + side] = h, k, a
    keys.append({'seg': seg, 'key': i, 'root_xy': [0, 0], 'set': st, **({'lift_rp': d['lift']} if 'lift' in d else {})})
spec = {
    'name': 'shot', 'take': 'assets/gen/anim/V4_shot/s1', 'method': 'manual',
    'reviewer': 'D/design-fixer self-review (contact sheet + validate)',
    'note': 'Instep shot, 9 keys = 0.75 s, kick foot L. Arms, spine, neck and head from the SAM lift of V4_shot/s1 '
            'f31-39 (seg_shot.json; the pelvis yaw is moved onto the spine). LEGS AND PELVIS HAND-KEYED '
            '(tools/anim/specs/gen/shot_spec.py): the video kicks with a backward hop and no backswing, and its '
            'contact foot was 3.1 rp up at shin height past the ball (critic D/motion-critic). k0 last stride, k1 '
            'plant stride, k2 plant, k3 WINDUP (kick hip -35, knee -110: the pose windupHold freezes), k4 swing, '
            'k5 CONTACT at the bottom of the swing, k6-k7 follow-through (hip +62..+72, trunk +6..+8), k8 recover. '
            'Plant leg R by sagittal IK, ankle on the ground. Root dx/dy 0 (the sim moves the player).',
    'keys': keys,
    'events': {'windup': 3, 'contact': {'frame': 5, 'foot': 'L'}, 'footDownL': [[0, 0]], 'footDownR': [[2, 8]]},
}
json.dump(spec, open(os.path.join(rig.ROOT, 'tools', 'anim', 'specs', 'shot.json'), 'w'), indent=1)
print('wrote tools/anim/specs/shot.json')
