"""rig.py — the 16-joint rig (SYNTHESIS §4.6, data/tuning/anim.json) and the clip FK convention.

CONVENTION (shared with tools/anim/validate.mjs and the engine animator; see tools/anim/README.md §Convention):
  * Character frame: +x = character's right, +y = forward (facing), +z = up. Rest pose = anim.json
    rig.rest_rp (x, z) with y = 0; toe = ankle + (0, TOE_FWD, 0).
  * rot[j] = [rx, ry, rz] degrees, local XYZ: R_j = Rx(rx) @ Ry(ry) @ Rz(rz) (column vectors).
  * G_j = G_parent @ R_j (G_pelvis = R_pelvis); p_child = p_j + G_j @ (rest_child - rest_j).
    So a joint's rotation moves its children: hip rx>0 swings the thigh forward (flexion), knee rx<0
    folds the shin back, shoulder rx>0 swings the arm forward, elbow rx>0 bends the forearm forward,
    ankle rx>0 lifts the toe. pelvis rx>0 leans the trunk BACK (rx<0 = forward lean), rz>0 turns left.
  * root = [dx, dy, dz] rig px added to the pelvis rest position (dz<0 = lower pelvis).
"""
import json, os
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
JOINTS = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR']
PARENT = [-1, 0, 1, 2, 1, 4, 5, 1, 7, 8, 0, 10, 11, 0, 13, 14]
J = {n: i for i, n in enumerate(JOINTS)}
TOE_FWD = 1.2

ARM_EXTRA = 0.0   # set by load_rest from data/anim/_rig.json armReach.extra_rp (D-DF4)

def load_rest(path=None):
    """rest = data/anim/_rig.json rest_rp (the rig the clips are authored against: D-CD3 + armReach, D/design-fixer)
    when present, else data/tuning/anim.json rig.rest_rp. Returns (rest 16x3, anim.json tuning with rig.rest_rp
    replaced so callers see one consistent rig)."""
    global ARM_EXTRA
    t = json.load(open(path or os.path.join(ROOT, 'data', 'tuning', 'anim.json')))
    ov = os.path.join(ROOT, 'data', 'anim', '_rig.json')
    if path is None and os.path.exists(ov):
        o = json.load(open(ov)); t['rig']['rest_rp'] = o['rest_rp']; ARM_EXTRA = float(o.get('armReach', {}).get('extra_rp', 0.0))
    rr = t['rig']['rest_rp']
    rest = np.array([[rr[n][0], 0.0, rr[n][1]] for n in JOINTS], float)
    return rest, t

def rx(a):
    c, s = np.cos(a), np.sin(a); return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
def ry(a):
    c, s = np.cos(a), np.sin(a); return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
def rz(a):
    c, s = np.cos(a), np.sin(a); return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])

def euler_to_mat(e):
    a = np.radians(e); return rx(a[0]) @ ry(a[1]) @ rz(a[2])

def mat_to_euler(R):
    """inverse of Rx@Ry@Rz -> degrees."""
    sy = np.clip(R[0, 2], -1, 1)
    b = np.arcsin(sy)
    if abs(sy) < 0.99999:
        a = np.arctan2(-R[1, 2], R[2, 2]); c = np.arctan2(-R[0, 1], R[0, 0])
    else:
        a = np.arctan2(R[2, 1], R[1, 1]); c = 0.0
    return np.degrees([a, b, c])

def fk(rot, root, rest):
    """rot: 16x3 deg, root: 3 rp -> (positions 16x3, toes {L,R}, global mats)."""
    G = [None] * 16; P = np.zeros((16, 3))
    for j in range(16):
        R = euler_to_mat(rot[j]); p = PARENT[j]
        if p < 0:
            G[j] = R; P[j] = rest[j] + np.asarray(root, float)
        else:
            G[j] = G[p] @ R; P[j] = P[p] + G[p] @ (rest[j] - rest[p])
            if j in (6, 9) and ARM_EXTRA:   # armReach (D-DF4): forearm pointing up grows by up to ARM_EXTRA rp
                v = P[j] - P[p]; L = np.linalg.norm(v); d = v / L
                P[j] = P[p] + d * (L + ARM_EXTRA * max(0.0, d[2]))
    toes = {s: P[J['an' + s]] + G[J['an' + s]] @ np.array([0, TOE_FWD, 0]) for s in 'LR'}
    return P, toes, G

BONES = [(0, 1), (1, 2), (2, 3), (1, 4), (4, 5), (5, 6), (1, 7), (7, 8), (8, 9), (0, 10), (10, 11), (11, 12), (0, 13), (13, 14), (14, 15)]
