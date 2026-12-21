#!/usr/bin/env python3
"""u58_clips.py — U58 (owner: "the tackles, the keeper throws, the player who rolls after a foul still look weak;
use fal videos to generate the movements"). Run AFTER tools/anim/specs/gen/u13_clips.mjs (it rewrites slide / roll).

Source: fal Kling 2.5 take V17_tumble/k1 (side view), frames f31-f58 posed with SAM-3D-Body and lifted
(tools/anim/lift.py --mode oneshot --heading camL --calib 1 --depth planar --ground-body) into
tools/anim/specs/u58_getup_lift.json: lying on the back -> sit up -> one knee -> rise -> stand (28 keys).

slide.json: the U13 tackle frame k0-k1 is kept; the slide no longer freezes: k2-k12 the trunk leans back further,
  the raised arm swings and the body settles as the slide slows, then sits up toward the lifted sitting pose
  (ground [1, 12], hold key 12 on 'down'); get-up = the lifted keys 10, 11, 13, 18, 23, 25, 27 (getup 13).
roll.json: the U13 tumble k0-k6 is kept; k7 = the lifted lying key; get-up = lifted keys 9, 10, 11, 13, 18, 23,
  25, 27 (getup 8) instead of the 5 hand keys that popped him up in ~2 frames.
  python3 tools/anim/specs/gen/u58_clips.py
"""
import json, os, copy
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..', '..'))
A = os.path.join(ROOT, 'data', 'anim')
LIFT = json.load(open(os.path.join(ROOT, 'tools', 'anim', 'specs', 'u58_getup_lift.json')))['frames']
J = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR']
JI = {n: i for i, n in enumerate(J)}

def mix(a, b, t):
    return {'root': [round(a['root'][k] + (b['root'][k] - a['root'][k]) * t, 3) for k in range(3)],
            'rot': [[round(a['rot'][j][k] + (b['rot'][j][k] - a['rot'][j][k]) * t, 1) for k in range(3)] for j in range(16)]}

def add(f, **d):
    g = copy.deepcopy(f)
    for n, v in d.items():
        g['rot'][JI[n]] = [round(g['rot'][JI[n]][k] + v[k], 1) for k in range(3)]
    return g

def lift(i):
    f = LIFT[i]
    return {'root': [0, 0, round(f['root'][2], 3)], 'rot': [[round(x, 1) for x in r] for r in f['rot']]}

def save(c):
    p = os.path.join(A, c['name'] + '.json')
    json.dump(c, open(p, 'w'), indent=None, separators=(',', ':'))
    print(p, len(c['frames']), 'keys')

def slide():
    c = json.load(open(os.path.join(A, 'slide.json')))
    F = c['frames']
    k0, k1, hold = F[0], F[1], F[8]
    sit = lift(10)
    fr = [k0, k1]
    # k2-k8: the slide, alive: trunk further back, raised (left) arm swinging up and back, head steady on the ball
    sw = [(6, 18), (8, 26), (7, 30), (5, 26), (3, 18), (2, 10), (1, 4)]
    for n, (lean, arm) in enumerate(sw):
        base = F[2 + n] if 2 + n < 9 else hold
        fr.append(add(base, pelvis=[lean, 0, 0], spine=[-lean * 0.5, 0, 0], shL=[-arm, 0, 0], shR=[arm * 0.3, 0, 0], head=[-lean * 0.4, 0, 0]))
    # k9-k12: slowing down, he sits up a little toward the lifted sitting pose (held on 'down' at k12)
    for t in (0.1, 0.2, 0.3, 0.35):
        fr.append(mix(hold, sit, t))
    fr += [lift(i) for i in (10, 11, 13, 18, 23, 25, 27)]
    c['frames'] = fr
    n = len(fr)
    c['events'] = {'footDownL': [[n - 2, n - 1]], 'footDownR': [[n - 3, n - 1]], 'ground': [1, 12], 'getup': 13}
    c['source'] = {'video': 'assets/gen/anim/V17_tumble/V17_tumble_k1.mp4', 'frameRange': [31, 58], 'method': 'manual',
                   'reviewer': 'U58 self-review (motion-sheet + lift sheet)', 'spec': 'tools/anim/specs/gen/u58_clips.py',
                   'note': 'U58: U13 tackle frame k0-k1 + an animated slide k2-k12 (trunk / arm / settle, ground [1,12]) + get-up lifted from V17_tumble/k1 (SAM-3D-Body, getup 13). slide_R = mirror at load.'}
    save(c)

def roll():
    c = json.load(open(os.path.join(A, 'roll.json')))
    F = c['frames']
    fr = F[:7] + [lift(8)] + [lift(i) for i in (9, 10, 11, 13, 18, 23, 25, 27)]
    c['frames'] = fr
    n = len(fr)
    c['events'] = {'footDownL': [[0, 0], [n - 3, n - 1]], 'footDownR': [[n - 3, n - 1]], 'ground': [6, 7], 'getup': 8}
    c['source'] = {'video': 'assets/gen/anim/V17_tumble/V17_tumble_k1.mp4', 'frameRange': [31, 58], 'method': 'manual',
                   'reviewer': 'U58 self-review (motion-sheet + lift sheet)', 'spec': 'tools/anim/specs/gen/u58_clips.py',
                   'note': 'U58: U13 tumble k0-k6, then lying (k7) and the get-up lifted from V17_tumble/k1 (SAM-3D-Body): sit up, one knee, rise (getup 8).'}
    save(c)

def skills():
    """Dribbling moves (U16/U17 keys from run / pass / shot / idle read as a jog at 13 px): run AFTER u16_skills.mjs.
    From the fal references V16_roulette/k1 and V18_stepover/k1 (Kling 2.5): a lower crouch over the ball, the arms
    held out wide for balance, and on the stepover a hard hip / shoulder dip to the feint side."""
    def crouch(f, k):        # k 0..1: knees and hips bent, pelvis lowered, trunk over the ball
        return add(dict(f, root=[f['root'][0], f['root'][1], round(f['root'][2] - 0.45 * k, 3)]),
                   hipL=[14 * k, 0, 0], knL=[-26 * k, 0, 0], anL=[10 * k, 0, 0], hipR=[14 * k, 0, 0], knR=[-26 * k, 0, 0], anR=[10 * k, 0, 0],
                   spine=[8 * k, 0, 0])
    def arms(f, a):          # a deg: both arms abducted (out to the sides)
        return add(f, shL=[0, a, 0], shR=[0, -a, 0], elL=[20, 0, 0], elR=[20, 0, 0])
    plan = {
        'skill_roulette': [(0.3, 15), (1, 50), (1, 60), (1, 55), (1, 60), (1, 50), (0.4, 20)],
        'skill_stepover': [(0.4, 20), (1, 45), (1, 55), (0.6, 45), (0.8, 35), (0.3, 15)],
        'skill_dragback': [(0.3, 10), (0.9, 40), (1, 45), (0.8, 35), (0.4, 20), (0.2, 10)],
        'skill_cut': [(0.4, 15), (0.8, 35), (1, 40), (0.6, 25), (0.2, 10)],
    }
    dip = {2: 18, 3: 10, 4: -8}        # stepover: pelvis roll (y) to his left as the right leg goes over, then back
    for name, ks in plan.items():
        c = json.load(open(os.path.join(A, name + '.json')))
        fr = []
        for i, f in enumerate(c['frames']):
            k, a = ks[i]
            g = arms(crouch(f, k), a)
            if name == 'skill_stepover' and i in dip:
                g = add(g, pelvis=[0, dip[i], 0], spine=[0, dip[i] * 0.6, 0], head=[0, -dip[i] * 0.8, 0])
            fr.append(g)
        c['frames'] = fr
        c['source']['note'] += ' U58: crouch over the ball, arms out wide' + (', hip / shoulder dip' if name == 'skill_stepover' else '') + ' (fal V16_roulette/k1, V18_stepover/k1 as reference; tools/anim/specs/gen/u58_clips.py).'
        c['source']['spec'] += ' + tools/anim/specs/gen/u58_clips.py'
        save(c)

slide(); roll(); skills()
