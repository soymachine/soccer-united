#!/usr/bin/env python3
"""Writes tools/anim/specs/celeb_kneeslide.json (D/design-fixer). 30 keys = 2.5 s (match.goalFreeze_s).
k0-k8  run-in: pelvis, legs and root copied from data/anim/run.json keys 0-7,0 (one run cycle + the next left
       landing; alternating contacts L k0-1, R k4-5, L k8), spine/neck/head/arms from the V11_kneeslide/h1 segment.
k9-k10 two transition keys (hips extend under the body, knees drop) instead of the old cut at k8->k9; the arms
       slerp through the segment (seg 8.4, 8.7) instead of jumping 129 deg.
k11    DROP: knees hit the ground.
k12-22 slide leaning back (pelvis +35 = thighs 35 deg forward, knees -125: shins flat on the ground).
k23-26 rise to an upright kneel, k27-29 hold (thighs vertical, knees -90).
Kneeling feet are plantar-flexed, laces down, pointing back along the shin (ankle -75: shin-foot angle 165 deg), so
the shins and knees rest on the ground instead of being propped on the toe tips. Arms/head are the video's."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..', '..'))
import rig
seg = 'assets/gen/anim/V11_kneeslide/h1/seg_kneeslide_hybrid.json'
SEG = json.load(open(os.path.join(rig.ROOT, seg)))['frames']
LEGS = ['pelvis', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR']
AN = -75
def kneel(p, sp, h, k, w=12, a=AN):
    return {'pelvis': [p, None, None], 'spine': [sp, None, None], 'hipL': [h, w, 0], 'hipR': [h, -w, 0], 'knL': [k, 0, 0], 'knR': [k, 0, 0], 'anL': [a, 0, 0], 'anR': [a, 0, 0]}
def fill(st, sk):   # None = keep the segment's ry/rz (trunk roll/yaw of the video)
    k0 = min(int(round(sk)), len(SEG) - 1)
    for jn, v in st.items():
        st[jn] = [round(float(x if x is not None else SEG[k0]['rot'][rig.J[jn]][i]), 1) for i, x in enumerate(v)]
    return st
keys = []
for i in range(9):   # run-in
    keys.append({'seg': seg, 'key': i, 'copy': {'clip': 'data/anim/run.json', 'key': i % 8, 'joints': LEGS, 'root': True}})
keys.append({'seg': seg, 'key': 8.4, 'set': fill({'pelvis': [5, None, None], 'hipL': [10, 8, 0], 'knL': [-55, 0, 0], 'anL': [0, 0, 0],
                                                 'hipR': [-5, -8, 0], 'knR': [-85, 0, 0], 'anR': [-20, 0, 0]}, 8)})
keys.append({'seg': seg, 'key': 8.7, 'set': fill({'pelvis': [10, None, None], 'hipL': [12, 10, 0], 'knL': [-95, 0, 0], 'anL': [-45, 0, 0],
                                                 'hipR': [12, -10, 0], 'knR': [-95, 0, 0], 'anR': [-45, 0, 0]}, 9)})
keys.append({'seg': seg, 'key': 9, 'set': fill(kneel(15, 3, 15, -110, a=-70), 9)})   # k11 DROP
for i in range(12, 23):   # slide: seg 9.5..22 compressed into 11 keys
    sk = round(9.5 + (i - 12) * 12.5 / 10, 2)   # starts at seg 9.5: the video swings the arms back at the impact
    keys.append({'seg': seg, 'key': sk, 'set': fill(kneel(35, 10, 0, -125), sk)})
for i, t in zip(range(23, 27), (0.75, 0.5, 0.25, 0.0)):   # rise: shins stay flat (pelvis + knee = -90)
    p = round(35 * t, 1)
    keys.append({'seg': seg, 'key': i, 'set': fill(kneel(p, round(10 * t, 1), 0, round(-90 - p, 1)), i)})
for i in range(27, 30):
    keys.append({'seg': seg, 'key': i, 'set': fill(kneel(0, 0, 0, -90), i)})
S = json.load(open(os.path.join(rig.ROOT, 'tools', 'anim', 'specs', 'celeb_kneeslide.json')))
run = json.load(open(os.path.join(rig.ROOT, 'data', 'anim', 'run.json')))['events']
fdL = [r for r in run['footDownL']] + [[8, 8]]; fdR = [r for r in run['footDownR']]
S.update({'keys': keys, 'reviewer': 'D/design-fixer self-review (contact sheet + validate)', 'method': 'manual',
          'events': {'drop': 11, 'ground': [11, 29], 'footDownL': fdL, 'footDownR': fdR}})
S['note'] = ('V11 celebration B (knee slide), 30 keys = goalFreeze_s 2.5. Hailuo-02 take h1 (3/4 front, fixed camera) '
             'f2-38 lifted hybrid (seg_kneeslide_hybrid.json): ARMS, HEAD and trunk roll/yaw only. D/design-fixer '
             '(tools/anim/specs/gen/kneeslide_spec.py): the old run-in was a seated crouch-walk on one planted foot '
             '(SAM 3/4 depth artefact), so k0-k8 copy pelvis/legs/root from data/anim/run.json (one cycle + the next '
             'left landing, alternating contacts); k9-k10 transition (hips extend, knees drop; arms slerped through '
             'the segment) replace the k8->k9 cut; k11 DROP on the knees; k12-k22 slide leaning back (pelvis +35, '
             'knees -125, shins flat); k23-k26 rise; k27-k29 upright kneel. Kneeling ankles -75 (feet plantar-flexed, '
             'laces down, toes back) so knees and shins rest on the ground. The video itself never knee-slides (it '
             'sits down); legs after the run-in are hand-keyed. Root dx/dy 0: slide travel is presentation-layer.')
json.dump(S, open(os.path.join(rig.ROOT, 'tools', 'anim', 'specs', 'celeb_kneeslide.json'), 'w'), indent=1)
print('wrote', len(keys), 'keys')
