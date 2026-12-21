#!/usr/bin/env python3
"""u60_elastico.py — U60 (owner: "in place of the stepover put the elastico, it is very visual").

skill_elastico (flip-flap), 7 keys at 12 fps (0.5 s = skill.stepover.dur_s, the move kind 4 now plays this clip).
Authored right-footed (feint to HIS RIGHT with the outside of the right foot, the inside of the same foot drags
the ball back across, away to HIS LEFT) and saved MIRRORED, so the unmirrored clip = feint to HIS LEFT (the
sim's bit 3, view/match.js) and skill_elastico_R (mirror at load) = feint to his right.

Reference: fal Kling 2.5 takes V19_elastico/kf2 (front), ks2 (side), kv2 (3/4; the clearest: outside of the boot
takes the ball out, the knee comes up and the foot wraps OVER the ball, the inside drags it back across).
(kf / ks / kv, the first takes, are not an elastico: "football" gave an American football.) Keyed by hand:
  k0 crouched over the ball, weight on the left foot
  k1 right foot lifts, toes turned in (the outside of the foot faces the ball)
  k2 OUTSIDE touch: right leg swung out to the right, the whole body leans right (the feint)
  k3 the snap: the ankle whips round, the right foot sweeps back in front of the body (inside of the foot)
  k4 the right foot crosses over to the left carrying the ball, hips / shoulders thrown to the left
  k5 the left leg steps out to the left (push-off)
  k6 away on the new line (run k0)
Channels (data/anim clips): x flexion, y = sideways (pelvis / spine roll + = to his RIGHT (checked in the editor); hip y + = left leg out
/ right leg in), z = twist (hip z − on the right = toes out).
  python3 tools/anim/specs/gen/u60_elastico.py
"""
import json, os, copy
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
A = os.path.join(ROOT, 'data', 'anim')
J = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR']
JI = {n: i for i, n in enumerate(J)}
TWIN = [J.index(n[:-1] + ('R' if n.endswith('L') else 'L')) if n[-1] in 'LR' else i for i, n in enumerate(J)]
load = lambda n: json.load(open(os.path.join(A, n + '.json')))
IDLE, RUN = load('idle'), load('run')

def base(f):
    return {'root': [0, 0, f['root'][2]], 'rot': [[round(v, 1) for v in r] for r in f['rot']]}

def add(f, root=0.0, **d):
    g = copy.deepcopy(f)
    g['root'][2] = round(g['root'][2] + root, 3)
    for n, v in d.items():
        g['rot'][JI[n]] = [round(g['rot'][JI[n]][k] + v[k], 1) for k in range(3)]
    return g

def crouch(f, k):   # knees and hips bent, pelvis lowered, trunk over the ball (u58 skills)
    return add(f, root=-0.45 * k, hipL=[14 * k, 0, 0], knL=[-26 * k, 0, 0], anL=[10 * k, 0, 0],
               hipR=[14 * k, 0, 0], knR=[-26 * k, 0, 0], anR=[10 * k, 0, 0], spine=[8 * k, 0, 0])

def arms(f, a, el=20):
    return add(f, shL=[0, a, 0], shR=[0, -a, 0], elL=[el, 0, 0], elR=[el, 0, 0])

def mirror(f):
    return {'root': [-f['root'][0], f['root'][1], f['root'][2]],
            'rot': [[f['rot'][TWIN[j]][0], -f['rot'][TWIN[j]][1], -f['rot'][TWIN[j]][2]] for j in range(16)]}

S = arms(crouch(base(IDLE['frames'][0]), 1.0), 35)
k0 = add(S, hipL=[4, 0, 0], knL=[-6, 0, 0])
k1 = add(S, pelvis=[0, -6, 0], hipR=[30, 4, 22], knR=[-40, 0, 0], anR=[-10, 0, 0], hipL=[4, 0, 0], knL=[-8, 0, 0],
         spine=[0, -4, 0], shR=[0, -8, 0])
k2 = add(S, pelvis=[0, 11, -8], spine=[4, 9, -10], head=[0, -12, 6], hipR=[34, -30, 30], knR=[-34, 0, 0], anR=[-8, 0, 0],
         hipL=[8, 14, 0], knL=[-14, 0, 0], shR=[-10, -30, 0], shL=[20, 10, 0], elR=[10, 0, 0])
k3 = add(S, pelvis=[0, 4, 4], spine=[6, 2, 6], head=[0, -4, 0], hipR=[58, 0, -10], knR=[-74, 0, 0], anR=[-6, 0, 0],
         hipL=[8, 6, 0], knL=[-12, 0, 0], shR=[0, -14, 0], shL=[6, 6, 0])
k4 = add(S, pelvis=[0, -18, 10], spine=[6, -14, 14], head=[0, 14, -8], hipR=[36, 26, -38], knR=[-40, 0, 0], anR=[-4, 0, 0],
         hipL=[6, 2, 0], knL=[-18, 0, 0], shL=[-14, 30, 0], shR=[16, -6, 0], elL=[12, 0, 0])
k5 = add(S, root=0.1, pelvis=[0, -14, 16], spine=[10, -10, 18], head=[0, 10, -10], hipR=[16, 16, -24], knR=[-30, 0, 0],
         hipL=[30, 26, 10], knL=[-54, 0, 0], shL=[-20, 24, 0], shR=[24, -10, 0])
k6 = base(RUN['frames'][0])
frames = [mirror(f) for f in (k0, k1, k2, k3, k4, k5, k6)]
out = {
    'name': 'skill_elastico', 'version': 1, 'fps': 12, 'loop': False, 'mode': 'time', 'joints': J, 'frames': frames,
    'events': {'footDownR': [[0, 4], [6, 6]], 'footDownL': [[0, 0], [5, 6]], 'contact': {'frame': 2, 'foot': 'L'}},
    'source': {'video': 'assets/gen/anim/V19_elastico (kf2, ks2, kv2; Kling 2.5) as pose reference', 'frameRange': [0, 6], 'method': 'manual',
               'reviewer': 'U60 self-review (pose editor ?scene=poses)', 'spec': 'tools/anim/specs/gen/u60_elastico.py',
               'note': 'U60 elastico (flip-flap; feint to HIS LEFT with the outside of the left foot, the inside drags it back to his right; skill_elastico_R = mirror). Replaces the stepover as kind 4.'},
    'fadeOut_s': 0.1,
}
p = os.path.join(A, 'skill_elastico.json')
json.dump(out, open(p, 'w'), indent=None, separators=(',', ':'))
print(p, len(frames), 'keys')
