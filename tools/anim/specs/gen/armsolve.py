"""armsolve.py — symmetric two-hand arm solver for hand-keyed specs (D/design-fixer).
solve(rot, root, target_L) -> (shL euler, elL euler, residual): shoulder (rx flexion, ry adduction) + elbow rx so the
LEFT hand reaches target_L (character frame, rp) and the RIGHT hand its mirror (x -> -x). Uses rig.fk, so the
armReach forearm rule (data/anim/_rig.json) is included. Penalises an upper arm passing through the torso box."""
import numpy as np
import rig
REST, _ = rig.load_rest(); J = rig.J
def _pose(rot, v):
    r = rot.copy(); r[J['shL']] = [v[0], v[1], 0]; r[J['elL']] = [v[2], 0, 0]
    r[J['shR']] = [v[0], -v[1], 0]; r[J['elR']] = [v[2], 0, 0]; return r
def solve(rot, root, target, ry_range=(-60, 20)):
    target = np.asarray(target, float); rot = np.asarray(rot, float)
    def err(v):
        P, _, G = rig.fk(_pose(rot, v), root, REST)
        el = np.linalg.inv(G[J['spine']]) @ (P[J['elL']] - P[J['spine']])   # elbow in the chest frame
        inside = max(0.0, 2.6 - abs(el[0])) * max(0.0, 1.7 - el[1]) if -2.5 < el[2] < 1.4 else 0.0
        W = np.array([3.0, 1.0, 1.0])   # the hand gap (x) is held tightly: the hands must hold one ball
        return (np.linalg.norm((P[J['haL']] - target) * W) + np.linalg.norm((P[J['haR']] - target * [-1, 1, 1]) * W)
                + 0.002 * abs(v[2]) + 3 * inside)
    best = None
    for a in range(-60, 221, 10):
        for b in range(ry_range[0], ry_range[1] + 1, 10):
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
                    w = v.copy(); w[i] += s; w[2] = np.clip(w[2], 0, 160); w[1] = np.clip(w[1], *ry_range)
                    if err(w) < err(v) - 1e-6: v = w; moved = True
    return [round(float(v[0]), 1), round(float(v[1]), 1), 0], [round(float(v[2]), 1), 0, 0], round(float(err(v)), 2)
