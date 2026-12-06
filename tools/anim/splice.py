#!/usr/bin/env python3
"""splice.py — assemble a one-shot clip from lifted segments plus hand-keyed edits (the §6.6 manual fallback
for motions the videos could not deliver in one piece: fall + get-up, header head-snap, ...).

  python3 tools/anim/splice.py <spec.json>

spec = {
  "name": "fall", "take": "assets/gen/anim/V12_fall/s1",     # take dir: kp.json/frames used by sheet.py
  "out": "data/anim/fall.json",                                # default data/anim/<name>.json
  "method": "manual" | "sam3d+lift",                          # source.method (manual when keys are hand-keyed)
  "reviewer": "...", "note": "...",
  "keys": [                                                    # one entry per output key (12 fps)
     {"seg": "<lifted segment json>", "key": 2.5},             # key of a lifted segment (fractional = slerp)
     {"rest": true},                                           # the rig rest pose
     {"mix": [i, j], "t": 0.4},                                # slerp between OUTPUT keys i and j (resolved after)
     ... any entry may carry "copy": {"clip": "data/anim/run.json", "key": 3, "joints": ["pelvis", "hipL", ...],
                                       "root": true}           # joints (and root, kept as is: no re-grounding) copied
                                                               # from another clip key, applied before add/set
                              "add": {"joint": [rx, ry, rz]}    # hand-keyed local Euler offsets (deg, added)
                              "set": {"joint": [rx, ry, rz]}   # hand-keyed absolute local Euler
                              "lift_rp": 1.5                   # extra root height (flight), rp
                              "root_xy": [0, 0]                 # override the segment's root dx/dy (rp)
  ],
  "events": {"contact": {"frame": 3, "foot": "R"}, "apex": 3, "ground": [3, 6], ...},
  "footDown": "auto"                                           # boots within 0.35 rp of the ground count as planted
}
Root: dx/dy come from the segment keys (0 for hand keys); dz is recomputed for every key so the lowest body
primitive (boots, head sphere, torso/limb capsules; same rule as lift.py --ground-body) touches the ground,
plus lift_rp. Writes the clip and <take>/lift_<name>.json (source frame + 2D keypoints of the nearest source key)
so tools/anim/sheet.py can draw the contact sheet.
"""
import sys, os, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rig

S = json.load(open(sys.argv[1]))
REST, TUN = rig.load_rest()
J = rig.J

def quat(R):
    t = np.trace(R)
    if t > 0:
        s = np.sqrt(t + 1) * 2; return np.array([0.25 * s, (R[2, 1] - R[1, 2]) / s, (R[0, 2] - R[2, 0]) / s, (R[1, 0] - R[0, 1]) / s])
    i = int(np.argmax(np.diag(R)))
    if i == 0:
        s = np.sqrt(1 + R[0, 0] - R[1, 1] - R[2, 2]) * 2; return np.array([(R[2, 1] - R[1, 2]) / s, 0.25 * s, (R[0, 1] + R[1, 0]) / s, (R[0, 2] + R[2, 0]) / s])
    if i == 1:
        s = np.sqrt(1 + R[1, 1] - R[0, 0] - R[2, 2]) * 2; return np.array([(R[0, 2] - R[2, 0]) / s, (R[0, 1] + R[1, 0]) / s, 0.25 * s, (R[1, 2] + R[2, 1]) / s])
    s = np.sqrt(1 + R[2, 2] - R[0, 0] - R[1, 1]) * 2; return np.array([(R[1, 0] - R[0, 1]) / s, (R[0, 2] + R[2, 0]) / s, (R[1, 2] + R[2, 1]) / s, 0.25 * s])
def qmat(q):
    w, x, y, z = q / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
def slerp_e(e0, e1, t):
    q0, q1 = quat(rig.euler_to_mat(e0)), quat(rig.euler_to_mat(e1))
    if np.dot(q0, q1) < 0: q1 = -q1
    d = np.clip(np.dot(q0, q1), -1, 1); th = np.arccos(d)
    q = q0 if th < 1e-6 else (np.sin((1 - t) * th) * q0 + np.sin(t * th) * q1) / np.sin(th)
    return rig.mat_to_euler(qmat(q))
def pose_mix(A, B, t):
    rot = np.array([slerp_e(A['rot'][j], B['rot'][j], t) for j in range(16)])
    return {'rot': rot, 'root': (1 - t) * np.array(A['root']) + t * np.array(B['root']), 'dbg': A['dbg'] if t < 0.5 else B['dbg']}

segs, dbgs = {}, {}
def seg_pose(path, k):
    if path not in segs:
        segs[path] = json.load(open(path))
        lj = os.path.join(S['take'], f"lift_{segs[path]['name']}.json")
        dbgs[path] = json.load(open(lj))['keys'] if os.path.exists(lj) else None
    c = segs[path]; k0 = int(np.floor(k)); k1 = min(k0 + 1, len(c['frames']) - 1); t = k - k0
    mk = lambda i: {'rot': np.array(c['frames'][i]['rot'], float), 'root': np.array(c['frames'][i]['root'], float),
                    'dbg': dbgs[path][i] if dbgs[path] else None}
    return pose_mix(mk(k0), mk(k1), t) if t > 1e-6 else mk(k0)

out = [None] * len(S['keys'])
for i, e in enumerate(S['keys']):
    if 'seg' in e: out[i] = seg_pose(e['seg'], float(e['key']))
    elif e.get('rest'): out[i] = {'rot': np.zeros((16, 3)), 'root': np.zeros(3), 'dbg': None}
for i, e in enumerate(S['keys']):
    if 'mix' in e: out[i] = pose_mix(out[e['mix'][0]], out[e['mix'][1]], float(e['t']))
rg = TUN['rig']
RAD = {3: rg['headRadius_rp'], 1: rg['torso_rp'][1] / 2, 0: rg['shorts_rp'][1] / 2, 6: 0.4, 9: 0.4, 5: 0.5, 8: 0.5, 4: 0.6, 7: 0.6,
       11: rg['shinRadius_rp'], 14: rg['shinRadius_rp'], 10: rg['thighRadius_rp'], 13: rg['thighRadius_rp']}
rest_low = min(REST[12][2], REST[15][2]) - rg['bootRadius_rp']
frames, fdown, dbg = [], {'L': [], 'R': []}, []
for i, e in enumerate(S['keys']):
    p = out[i]; rot = np.array(p['rot'], float)
    cp = e.get('copy')
    if cp:
        src = json.load(open(os.path.join(rig.ROOT, cp['clip'])))['frames'][int(cp['key'])]
        for jn in cp.get('joints', rig.JOINTS): rot[J[jn]] = np.array(src['rot'][J[jn]], float)
    for jn, v in e.get('add', {}).items(): rot[J[jn]] += np.array(v, float)
    for jn, v in e.get('set', {}).items(): rot[J[jn]] = np.array(v, float)
    P, toes, _ = rig.fk(rot, [0, 0, 0], REST)
    boots = {s: min(P[J['an' + s]][2], toes[s][2]) - rg['bootRadius_rp'] for s in 'LR'}
    low = min([boots['L'], boots['R']] + [P[j][2] - r for j, r in RAD.items()])
    dz = rest_low - low + float(e.get('lift_rp', 0))
    if cp and cp.get('root'): dz = float(src['root'][2])
    for s in 'LR': fdown[s].append(boots[s] + dz - rest_low < 0.35)
    rxy = e.get('root_xy', p['root'][:2])
    root = [round(float(rxy[0]), 3), round(float(rxy[1]), 3), round(dz, 3)]
    frames.append({'root': root, 'rot': [[round(float(v), 1) for v in r] for r in rot]})
    dbg.append(p['dbg'])
# unwrap Euler per joint
R = np.array([f['rot'] for f in frames])
for j in range(16):
    for c in range(3): R[:, j, c] = np.degrees(np.unwrap(np.radians(R[:, j, c])))
for i, f in enumerate(frames): f['rot'] = [[round(float(v), 1) for v in r] for r in R[i]]
def ranges(fl):
    o, i = [], 0
    while i < len(fl):
        if fl[i]:
            j = i
            while j + 1 < len(fl) and fl[j + 1]: j += 1
            o.append([i, j]); i = j + 1
        else: i += 1
    return o
ev = {'footDownL': ranges(fdown['L']), 'footDownR': ranges(fdown['R'])}
ev.update(S.get('events', {}))
# fill missing debug entries (hand keys) from the nearest key that has one
have = [i for i, d in enumerate(dbg) if d]
for i in range(len(dbg)):
    if not dbg[i]: dbg[i] = dict(dbg[min(have, key=lambda h: abs(h - i))])
for i, d in enumerate(dbg): d['key'] = i
srcs = [s for s in segs.values()]
fr = [min(s['source']['frameRange'][0] for s in srcs), max(s['source']['frameRange'][1] for s in srcs)] if srcs else [0, 0]
clip = {'name': S['name'], 'version': 1, 'fps': 12, 'loop': False, 'mode': 'time', 'joints': rig.JOINTS, 'frames': frames, 'events': ev,
        'source': {'video': srcs[0]['source']['video'] if srcs else '', 'take': S['take'], 'frameRange': fr,
                   'method': S.get('method', 'manual'), 'reviewer': S.get('reviewer', 'unreviewed'),
                   'spliced_from': sorted(segs), 'spec': os.path.relpath(os.path.abspath(sys.argv[1]), rig.ROOT), 'note': S.get('note', '')}}
if S.get('phase'):   # phase-driven loop (e.g. a locomotion variant built on run.json legs): {"cycleLength_m": 4.0} or {"cycle_s": 1.2} (D/clips-keeper-setpiece)
    clip['loop'] = True; clip['mode'] = 'phase'; clip.update({k: v for k, v in S['phase'].items() if k in ('cycleLength_m', 'cycle_s')})
    if 'footDown' in S['phase']: clip['events'].update(S['phase']['footDown'])
op = os.path.join(rig.ROOT, S.get('out', f"data/anim/{S['name']}.json"))
json.dump(clip, open(op, 'w'), separators=(',', ':'))
lifts = [json.load(open(os.path.join(S['take'], f"lift_{s['name']}.json"))) for s in srcs if os.path.exists(os.path.join(S['take'], f"lift_{s['name']}.json"))]
json.dump({'keys': dbg, 'cam_basis': lifts[0]['cam_basis'] if lifts else np.eye(3).tolist()}, open(os.path.join(S['take'], f"lift_{S['name']}.json"), 'w'))
print(json.dumps({'out': os.path.relpath(op, rig.ROOT), 'keys': len(frames), 'events': ev}))
