#!/usr/bin/env python3
"""locofix.py — post-process a lifted locomotion cycle (D/design-fixer; critic D-MC1/D-MC2 + run asymmetry).

  python3 tools/anim/locofix.py data/anim/run.json [--sym] [--lean-scale 0.35] [--bounce 0.6]
                                [--contacts landing|keep] [--cycle-m auto|<m>|keep] [--dry]

Steps (each optional, in this order):
  --sym          symmetrize the 2-step cycle: key k (k < K/2) = slerp-mean of key k and the MIRROR of key k+K/2
                 (L<->R joints swapped, ry/rz and root dx negated); keys k+K/2 = mirror(key k). The left-foot
                 landing key L0 (first key of the lifted footDownL run) stays; L0+K/2 becomes the right-foot landing. Removes the limp of a lopsided lift.
  --lean-scale s pelvis and spine pitch (rx) are multiplied by s. The legs keep their world orientation (hip local
                 rotations are re-solved) and the head keeps its world orientation (neck re-solved), so only the
                 trunk straightens. D-MC1: front/back (S/N) 13-px silhouettes need an upright trunk; the runtime adds
                 the procedural acceleration lean (anim.json procedural.leanMax_deg) on top.
  --bounce b     root dz: stance keys are grounded exactly (lowest point of the planted boot on the ground), flight
                 keys are lifted only as far as needed to clear the ground and then clamped so the whole pelvis
                 height range is <= b rp.
  --contacts landing   footDownL = [[L0, L0 (+1)]], footDownR = [[L0+K/2, (+1)]]: only the landing key, plus the
                 next key when that boot is still within 0.35 rp of the ground (D-MC2: a longer flagged stance
                 cannot be IK-locked at run/sprint speed).
  --cycle-m auto reports the stance-consistent cycle length (planted-ankle travel per key relative to the pelvis
                 x K x rpMetres) and writes it to cycleLength_m; keep (default) leaves cycleLength_m alone.
Prints a JSON report: lean before/after, pelvis heights, contacts, ankle travel, consistent cycle length.
"""
import sys, os, json, argparse
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rig

ap = argparse.ArgumentParser()
ap.add_argument('clip'); ap.add_argument('--sym', action='store_true'); ap.add_argument('--lean-scale', type=float)
ap.add_argument('--bounce', type=float); ap.add_argument('--contacts', default='keep'); ap.add_argument('--cycle-m', default='keep')
ap.add_argument('--dry', action='store_true')
ap.add_argument('--pelvis-min', type=float, help='lowest pelvis z (rp) of a stance key; a landing leg reaching further forward is swung back at the hip (no overstride)')
a = ap.parse_args()
C = json.load(open(a.clip)); REST, TUN = rig.load_rest(); J = rig.J
K = len(C['frames']); H = K // 2
rot = np.array([f['rot'] for f in C['frames']], float); root = np.array([f['root'] for f in C['frames']], float)
E2M, M2E = rig.euler_to_mat, rig.mat_to_euler
SWAP = [J[n.replace('L', '#').replace('R', 'L').replace('#', 'R')] if n[-1] in 'LR' else J[n] for n in rig.JOINTS]
rep = {'clip': C['name'], 'lean_before': round(float(rot[:, 0, 0].mean()), 1)}

def quat(R):
    w = np.sqrt(max(0.0, 1 + np.trace(R))) / 2
    if w > 1e-4: return np.array([w, (R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w)])
    # 180 deg: fall back to an axis from the largest diagonal
    i = int(np.argmax(np.diag(R))); v = np.zeros(3); v[i] = 1; return np.array([0, *v])
def qmat(q):
    w, x, y, z = q / np.linalg.norm(q)
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
def emean(e0, e1):
    q0, q1 = quat(E2M(e0)), quat(E2M(e1))
    if np.dot(q0, q1) < 0: q1 = -q1
    return M2E(qmat(q0 + q1))
def mirror(r, t):
    r2 = r[SWAP].copy(); r2[:, 1:] *= -1; t2 = t.copy(); t2[0] *= -1; return r2, t2

if a.sym:
    nr, nt = rot.copy(), root.copy()
    for k in range(H):
        mr, mt = mirror(rot[(k + H) % K], root[(k + H) % K])
        nr[k] = [emean(rot[k][j], mr[j]) for j in range(16)]; nt[k] = (root[k] + mt) / 2
    for k in range(H):
        nr[k + H], nt[k + H] = mirror(nr[k], nt[k])
    rot, root = nr, nt

if a.lean_scale is not None:
    s = a.lean_scale
    for k in range(K):
        Rp, Rs = E2M(rot[k][0]), E2M(rot[k][1])
        p2, s2 = rot[k][0].copy(), rot[k][1].copy(); p2[0] *= s; s2[0] *= s
        Rp2, Rs2 = E2M(p2), E2M(s2)
        for hj in ('hipL', 'hipR'):   # legs keep their world orientation
            rot[k][J[hj]] = M2E(Rp2.T @ Rp @ E2M(rot[k][J[hj]]))
        rot[k][J['neck']] = M2E((Rp2 @ Rs2).T @ (Rp @ Rs) @ E2M(rot[k][J['neck']]))   # head keeps its world orientation
        rot[k][0], rot[k][1] = p2, s2
    rep['lean_after'] = round(float(rot[:, 0, 0].mean()), 1)

bootR = TUN['rig']['bootRadius_rp']; rest_low = min(REST[12][2], REST[15][2]) - bootR
def feet(k, dz=0.0):
    P, toes, _ = rig.fk(rot[k], [root[k][0], root[k][1], dz], REST)
    return {s: min(P[J['an' + s]][2], toes[s][2]) - bootR - rest_low for s in 'LR'}, P

def landing(ranges):   # first key of the (cyclic) stance run in the lifted contacts
    ks = {k for r0, r1 in ranges for k in range(r0, r1 + 1)}
    return min((k for k in ks if (k - 1) % K not in ks), default=0)
L0 = landing(C['events']['footDownL'])
if a.contacts == 'landing':
    ev = {'footDownL': [[L0, L0]], 'footDownR': [[(L0 + H) % K, (L0 + H) % K]]}
else:
    ev = {'footDownL': C['events']['footDownL'], 'footDownR': C['events']['footDownR']}
planted = {k: [] for k in range(K)}
for s in 'LR':
    for r0, r1 in ev['footDown' + s]:
        for k in range(r0, r1 + 1): planted[k].append(s)

if a.bounce is not None:
    dz = np.zeros(K); g = np.zeros(K)
    for k in range(K):
        h, _ = feet(k); g[k] = -min(h.values())                       # dz that puts the lowest boot on the ground
        dz[k] = -min(h[s] for s in planted[k]) if planted[k] else max(g[k], root[k][2])
    swung = []
    if a.pelvis_min is not None:
        floor = a.pelvis_min - REST[0][2]
        for k in range(K):
            if dz[k] >= floor - 1e-6: continue
            h, _ = feet(k); sd = min(planted[k], key=lambda s_: h[s_]) if planted[k] else min(h, key=h.get)
            if -h[sd] < floor - 1e-6:   # that boot pins the pelvis low: planted -> swing the leg back at the hip
                hj, t = J['hip' + sd], 0  # (no overstride); swinging leg -> fold the knee (foot clears the ground)
                for t in np.arange(1, 46, 1.0):
                    if planted[k]: rot[k][hj][0] -= 1.0; rot[k][J['an' + sd]][0] += 1.0   # keep the boot's pitch
                    else: rot[k][J['kn' + sd]][0] = max(-165.0, rot[k][J['kn' + sd]][0] - 1.0)
                    if -feet(k)[0][sd] >= floor - 1e-6: break
                swung.append({'k': k, 'leg': sd, ('hip_back_deg' if planted[k] else 'knee_fold_deg'): float(t)})
            h, _ = feet(k); g[k] = -min(h.values())
            dz[k] = max(floor, g[k]) if not planted[k] else -min(h[s_] for s_ in planted[k])
        if swung: rep['leg_swung_back_for_pelvis_min'] = swung
    base = min(dz[k] for k in range(K) if planted[k])
    top = base + a.bounce; bent = []
    for k in range(K):
        if not planted[k]: dz[k] = min(max(dz[k], g[k]), top)
        if g[k] > top + 1e-6:   # a straight support leg would lift the pelvis past the bounce limit: flex that knee
            h, _ = feet(k); sd = min(h, key=h.get); hj, kj, aj = J['hip' + sd], J['kn' + sd], J['an' + sd]
            for t in np.arange(1, 61, 1.0):
                r0 = rot[k].copy(); rot[k][hj][0] += 0.5 * t; rot[k][kj][0] -= t; rot[k][aj][0] += 0.5 * t
                if feet(k, top)[0][sd] >= -0.02: bent.append({'k': k, 'leg': sd, 'knee_flex_added': float(t)}); break
                rot[k] = r0
            dz[k] = top
    if bent: rep['support_knee_flexed'] = bent
    if max(dz) - min(dz) > a.bounce + 1e-6: rep['bounce_warning'] = f'grounding needs {max(dz) - min(dz):.2f} rp of pelvis range'
    root[:, 2] = dz
    if a.contacts == 'landing':   # extend a landing by one key while that boot is still on the ground
        for s, k0 in (('L', L0), ('R', (L0 + H) % K)):
            h, _ = feet((k0 + 1) % K, root[(k0 + 1) % K][2])
            if h[s] < 0.35: ev['footDown' + s] = [[k0, k0 + 1]] if k0 + 1 < K else [[0, 0], [k0, k0]]

# report: per-key boot heights, pelvis heights, planted-ankle travel relative to the pelvis
rows, travel = [], []
for k in range(K):
    h, P = feet(k, root[k][2]); rows.append({'k': k, 'pelvis_z': round(float(REST[0][2] + root[k][2]), 2), 'bootL': round(h['L'], 2), 'bootR': round(h['R'], 2)})
for s in 'LR':   # over every pair of consecutive keys with that boot on the ground (< 0.1 rp), not only the flagged ones
    for k0 in range(K):
        k1 = (k0 + 1) % K; h0, P0 = feet(k0, root[k0][2]); h1, P1 = feet(k1, root[k1][2])
        if h0[s] < 0.1 and h1[s] < 0.1: travel.append(round(float(P0[J['an' + s]][1] + root[k0][1] - P1[J['an' + s]][1] - root[k1][1]), 2))
rep.update({'keys': rows, 'events': ev, 'ankle_travel_rp_per_key': travel})
if travel:
    cm = float(np.mean(travel)) * K * TUN['rpMetres']; rep['consistent_cycle_m'] = round(cm, 2)
    rep['ground_per_key_rp_at_cycleLength'] = round(C.get('cycleLength_m', 0) / K / TUN['rpMetres'], 2)
    if a.cycle_m == 'auto': C['cycleLength_m'] = round(cm, 1)
    elif a.cycle_m != 'keep': C['cycleLength_m'] = float(a.cycle_m)
# unwrap and write
for j in range(16):
    for c in range(3): rot[:, j, c] = np.degrees(np.unwrap(np.radians(rot[:, j, c])))
C['frames'] = [{'root': [round(float(v), 3) for v in root[k]], 'rot': [[round(float(v), 1) for v in r] for r in rot[k]]} for k in range(K)]
C['events'].update(ev)
C['source'].setdefault('post', []).append({'tool': 'tools/anim/locofix.py', 'args': sys.argv[2:]})
if not a.dry: json.dump(C, open(a.clip, 'w'), separators=(',', ':'))
print(json.dumps(rep))
