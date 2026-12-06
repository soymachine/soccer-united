#!/usr/bin/env python3
"""lift.py — keypoints -> rig clip JSON (SYNTHESIS §6.5 / §7.3 steps 3–6).

  python3 tools/anim/lift.py <clipdir> --name run --mode cycle --keys 8 [--pmin 6 --pmax 14]
         [--root track|fixed] [--phase0 footL|first] [--cycle-m 4.0] [--frames a-b] [--out data/anim/run.json]
  modes: cycle  = find the period, average all posed cycles phase-aligned, resample to --keys keys
         loop   = like cycle but no averaging (one best-matching loop segment; use for idle)
         oneshot= keep every posed frame (must be consecutive 12-fps frames), loop false

Input: <clipdir>/kp.json from pose.mjs (SAM-3D-Body: 70 named 2D + 3D keypoints/frame), or
       <clipdir>/kp2d_dw.json from parse_pose.py (2D only; then --planar side|front lifts with
       depth = ±sqrt(L²-l²), L = max observed bone length; sign from --depth-sign, default: limbs
       toward the camera = 0 i.e. purely planar).
Pipeline: L/R swap fix (heading/face check + per-limb temporal continuity) -> character frame
(x right, y heading, z up; camera assumed level, heading = clip-mean for cycle/loop, moving average
for oneshot) -> [1,2,1] temporal smoothing -> period / loop detection -> phase-averaged resampling
-> per-joint rotations from two-vector frame fits (bone direction + hinge axis) -> local XYZ Euler
(rig.py convention) -> root: dz puts the lowest boot on the ground in the rig plus the measured
flight height; dx/dy from the 2D pelvis drift (fixed camera only) -> contacts (foot low & slow)
-> clip JSON + <clipdir>/lift_debug.json (per-key 2D keypoints/source frames for sheet.py).
"""
import sys, os, json, argparse
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import rig

ap = argparse.ArgumentParser()
ap.add_argument('clip'); ap.add_argument('--name', required=True)
ap.add_argument('--mode', default='cycle', choices=['cycle', 'loop', 'oneshot'])
ap.add_argument('--keys', type=int, default=8)
ap.add_argument('--pmin', type=float, default=5); ap.add_argument('--pmax', type=float, default=16)
ap.add_argument('--root', default='track', choices=['track', 'fixed'])
ap.add_argument('--phase0', default='footL', choices=['footL', 'first'])
ap.add_argument('--cycle-m', type=float, default=None)
ap.add_argument('--frames', default=None)
ap.add_argument('--smooth', type=int, default=None, help='passes of [1,2,1]/4 on keypoints (default 0 for cycle — phase averaging smooths — else 1)')
ap.add_argument('--contact-h', type=float, default=0.10, help='foot height (leg lengths) counted as contact')
ap.add_argument('--heading', default='body', help="body (hip+shoulder lines; mean for cycle/loop) | camL | camR | camT | camA (motion along the camera's -x/+x, toward/away from it; use camL/camR for tracked side-view locomotion: in profile the hip line is the badly-estimated depth axis)")
ap.add_argument('--calib', type=int, default=None, help='posed frame where the character stands in the design rest pose (e.g. 1): its rotations are removed (R = R_frame @ R_calib^T) so source-vs-rig proportion offsets (fat-toy arm abduction, trunk lean of the fit) do not leak into the clip')
ap.add_argument('--calib-from', default=None, help='reuse the calibration rotations of another lift (its <take>/lift_<name>.json log): calib rotations live in the character frame, so a front-view rest frame can calibrate a clip whose heading differs (e.g. the keeper throw turns to profile) (D/clips-keeper-setpiece)')
ap.add_argument('--depth', default='hybrid', choices=['hybrid', 'planar', '3d'], help="planar: limb joints keep their parent's depth (pure image-plane limbs; for front-view clips with little sagittal limb motion such as idle, where SAM's 2D hips sink with its fake squat). hybrid (default): image-plane x/y from the 2D keypoints, limb depth = sign(SAM depth step) * sqrt(L^2 - l^2) down each chain (L = calib/98th-pct 2D bone length): stops the single-view 3D fit from explaining short toy legs as a squat (seen on front views). 3d: SAM 3D keypoints as is")
ap.add_argument('--free-hinges', action='store_true', help='keep ry/rz on knees and elbows (default: 1-DOF hinges, rx only)')
ap.add_argument('--method', default=None, help='source.method; default from kp.json: sam3d+lift | dwpose+lift | manual')
ap.add_argument('--retime', default=None, help="oneshot only: piecewise-linear time map 'src:key,src:key,...' (source frame numbers -> output key indices at 12 fps), so a clip's length matches the tuning action duration (SYNTHESIS §4.7); keys are resampled from the posed frames")
ap.add_argument('--event', action='append', default=[], help="oneshot event at a SOURCE frame (mapped through --retime): contact=F:L|R, release=F, apex=F, ground=F0-F1, getup=F")
ap.add_argument('--ground-body', action='store_true', help='root dz: put the lowest body point (not just the boots) on the ground, and ignore the 2D foot flight height; for falls/slides where the body lies on the ground')
ap.add_argument('--no-body-flip', action='store_true', help='skip the whole-body L/R flip from the face check (it misfires when the face points at the ground: prone falls)')
ap.add_argument('--out', default=None); ap.add_argument('--reviewer', default='unreviewed')
a = ap.parse_args()

REST, TUN = rig.load_rest()
kpf = os.path.join(a.clip, 'kp.json')
D = json.load(open(kpf))
names = D['names']; N = {n: i for i, n in enumerate(names)}
fr = sorted(int(k) for k in D['frames'] if int(k) != a.calib)
if a.frames:
    lo, hi = map(int, a.frames.split('-')); fr = [f for f in fr if lo <= f <= hi]
steps = np.diff(fr)
if len(set(steps)) > 1: sys.exit(f'non-uniform frame step {sorted(set(steps))}: pose a uniform range')
STEP = int(steps[0]) if len(steps) else 1
K2 = np.array([D['frames'][str(f)]['kp2d'] for f in fr], float)
HAS3D = all(D['frames'][str(f)].get('kp3d') for f in fr)
if HAS3D:
    K3 = np.array([D['frames'][str(f)]['kp3d'] for f in fr], float)   # camera: x right, y down, z away
else:   # 2D-only source (annotate.html / parse_pose.py): planar lift, depth 0
    K3 = np.concatenate([K2, np.zeros((len(fr), K2.shape[1], 1))], 2)
    if a.depth != 'planar': print('2D-only keypoints: using --depth planar', file=sys.stderr); a.depth = 'planar'
    if a.heading == 'body': print('warning: 2D-only side views need --heading camL/camR', file=sys.stderr)
n = len(fr)
log = {'frames': fr, 'step': STEP, 'swaps': []}

SIDE = {'L': 'left-', 'R': 'right-'}
LEG = ['hip', 'knee', 'ankle', 'big-toe-tip', 'small-toe-tip', 'heel']
ARM = ['shoulder', 'elbow', 'wrist']
FACE = ['eye', 'ear']
def idx(side, part): return N[SIDE[side] + part]
def swap_group(arr, parts):
    for p in parts:
        i, j = idx('L', p), idx('R', p)
        arr[[i, j]] = arr[[j, i]]

UP = np.array([0, -1.0, 0])
def horiz(v): v = v - np.dot(v, UP) * UP; return v / (np.linalg.norm(v) + 1e-9)
def body_x(k):
    return horiz((k[idx('R', 'hip')] - k[idx('L', 'hip')]) + (k[idx('R', 'shoulder')] - k[idx('L', 'shoulder')]))
def face_fwd(k):
    return horiz(k[N['nose']] - 0.5 * (k[idx('L', 'ear')] + k[idx('R', 'ear')]))

# --- 1. whole-body flip: body forward (from hip/shoulder lines) must agree with the face direction
for f in range(n):
    fwd = np.cross(UP, body_x(K3[f]))     # y = z × x
    if not a.no_body_flip and np.dot(fwd, face_fwd(K3[f])) < -0.2:
        for arr in (K3, K2): swap_group(arr[f], LEG + ARM + FACE)
        log['swaps'].append([fr[f], 'body'])

# --- bone length QA (raw SAM 3D, metres; before hybrid depth — the ±20 % check of SYNTHESIS §7.3.2)
def blen(q, a_, b_): return np.linalg.norm(q[:, N[a_]] - q[:, N[b_]], axis=1)
bones = {}
for s in ('left-', 'right-'):
    for nm, (p, c) in {'thigh': ('hip', 'knee'), 'shin': ('knee', 'ankle'), 'upperarm': ('shoulder', 'elbow'), 'forearm': ('elbow', 'wrist')}.items():
        L = blen(K3, s + p, s + c); bones[s + nm] = {'mean': round(float(L.mean()), 4), 'cv': round(float(L.std() / L.mean()), 4), 'range': round(float((L.max() - L.min()) / L.mean()), 4)}
log['bones'] = bones

# --- 1a. 2D-only: give the torso its width in depth (left side toward -x_char), else the pelvis/chest frames
#         are degenerate in side views. Limbs then inherit their parent's depth (planar).
if not HAS3D:
    CAMH0 = {'camL': np.array([-1.0, 0, 0]), 'camR': np.array([1.0, 0, 0]), 'camT': np.array([0, 0, -1.0]), 'camA': np.array([0, 0, 1.0])}
    if a.heading in CAMH0:
        xc = np.cross(CAMH0[a.heading], UP)
        trunk = np.median(np.linalg.norm(K2[:, N['neck']] - 0.5 * (K2[:, idx('L', 'hip')] + K2[:, idx('R', 'hip')]), axis=1))
        d = 0.25 * trunk
        for nm in names:
            sgn = -1 if nm.startswith('left-') else 1 if nm.startswith('right-') else 0
            if sgn: K3[:, N[nm], 2] += sgn * d * xc[2]
        CALOFF = (d, xc)

# --- 1b. hybrid depth: rebuild camera-space joints in px units from 2D + foreshortening
CHAINS = [('shoulder', 'elbow'), ('elbow', 'wrist'), ('hip', 'knee'), ('knee', 'ankle'), ('ankle', 'big-toe-tip'), ('ankle', 'small-toe-tip'), ('ankle', 'heel')]
def hybridize(k3, k2, scale, Lref):
    out = np.concatenate([k2, (k3[:, 2:3] - k3[0:1, 2:3] * 0) * scale], 1).copy()   # x,y px ; depth px (SAM, scaled)
    for sd in 'LR':
        for pa, ch in CHAINS:
            i, j = idx(sd, pa), idx(sd, ch)
            l = np.linalg.norm(k2[j] - k2[i]); Lr = Lref[(sd, pa, ch)]
            dz = 0.0 if a.depth == 'planar' else np.sign(k3[j, 2] - k3[i, 2]) * np.sqrt(max(0.0, Lr * Lr - l * l))
            out[j, 2] = out[i, 2] + dz
    return out
if a.depth in ('hybrid', 'planar'):
    m2 = lambda k: 0.5 * (k[idx('L', 'hip')] + k[idx('R', 'hip')])
    SCALE = float(np.median([np.linalg.norm(K2[f][N['neck']] - m2(K2[f])) / np.linalg.norm(K3[f][N['neck']] - m2(K3[f])) for f in range(n)]))
    Lref = {}
    for sd in 'LR':
        for pa, ch in CHAINS:
            ls = np.linalg.norm(K2[:, idx(sd, ch)] - K2[:, idx(sd, pa)], axis=1)
            Lr = np.percentile(ls, 98)
            if a.calib is not None:
                kc2 = np.array(D['frames'][str(a.calib)]['kp2d'], float)
                Lr = max(Lr, np.linalg.norm(kc2[idx(sd, ch)] - kc2[idx(sd, pa)]))
            Lref[(sd, pa, ch)] = Lr
    # symmetric reference lengths (the far limb is foreshortened by perspective, not shorter)
    for pa, ch in CHAINS:
        mx = max(Lref[('L', pa, ch)], Lref[('R', pa, ch)]); Lref[('L', pa, ch)] = Lref[('R', pa, ch)] = mx
    K3 = np.array([hybridize(K3[f], K2[f], SCALE, Lref) for f in range(n)])
    log['hybrid'] = {'scale_px_per_m': SCALE}

# --- 2. character basis per frame
xs = np.array([body_x(K3[f]) for f in range(n)])
fw = np.array([np.cross(UP, x) for x in xs])
CAMH = {'camL': np.array([-1.0, 0, 0]), 'camR': np.array([1.0, 0, 0]), 'camT': np.array([0, 0, -1.0]), 'camA': np.array([0, 0, 1.0])}
if a.heading in CAMH:
    fw = np.repeat(CAMH[a.heading][None], n, 0)
elif a.mode in ('cycle', 'loop'):
    h = horiz(fw.mean(0)); fw = np.repeat(h[None], n, 0)
else:
    w = 4; sm = np.array([fw[max(0, i - w):i + w + 1].mean(0) for i in range(n)]); fw = np.array([horiz(v) for v in sm])
B = []
for f in range(n):
    y = fw[f]; z = UP; x = np.cross(y, z); B.append(np.stack([x, y, z], 1))   # columns = char axes in camera coords
B = np.array(B)
mid = lambda k, p: 0.5 * (k[idx('L', p)] + k[idx('R', p)])
Q = np.array([(K3[f] - mid(K3[f], 'hip')) @ B[f] for f in range(n)])      # char coords, pelvis-relative

# --- 3. per-limb L/R continuity (legs, arms) in char coords
def limb_cost(q0, q1, parts, swap):
    c = 0
    for p in parts:
        for s in 'LR':
            t = ('R' if s == 'L' else 'L') if swap else s
            c += np.linalg.norm(q1[idx(t, p)] - q0[idx(s, p)])
    return c
for f in range(1, n):
    for grp, parts in (('legs', ['knee', 'ankle', 'heel', 'big-toe-tip']), ('arms', ['elbow', 'wrist'])):
        keep = limb_cost(Q[f - 1], Q[f], parts, False); sw = limb_cost(Q[f - 1], Q[f], parts, True)
        if sw < 0.6 * keep:
            full = (LEG[1:] if grp == 'legs' else ARM[1:]) + (['hand'] if False else [])
            for arr in (Q, K2, K3): swap_group(arr[f], full)
            log['swaps'].append([fr[f], grp])

# --- 4. smoothing [1,2,1]/4 (cyclic wrap not assumed; ends clamped)
for _ in range(a.smooth if a.smooth is not None else (0 if a.mode == 'cycle' else 1)):
    Qp = np.concatenate([Q[:1], Q, Q[-1:]]); Q = 0.25 * Qp[:-2] + 0.5 * Qp[1:-1] + 0.25 * Qp[2:]

# --- 2D ground / contacts (camera level; for tracked clips the vertical framing is fixed)
foot2d = {s: np.max(K2[:, [idx(s, 'ankle'), idx(s, 'heel'), idx(s, 'big-toe-tip'), idx(s, 'small-toe-tip')], 1], axis=1) for s in 'LR'}
legpx = np.median(np.linalg.norm(K2[:, idx('L', 'hip')] - K2[:, idx('L', 'knee')], axis=1) + np.linalg.norm(K2[:, idx('L', 'knee')] - K2[:, idx('L', 'ankle')], axis=1))
ground = {s: float(np.percentile(foot2d[s], 95)) for s in 'LR'}   # per foot: the far foot sits higher in the image
hgt = {s: (ground[s] - foot2d[s]) / legpx for s in 'LR'}                       # leg lengths above ground
vel = {s: np.r_[0, np.linalg.norm(np.diff(Q[:, idx(s, 'ankle')] , axis=0), axis=1)] for s in 'LR'}
lowest = {'L': hgt['L'] <= hgt['R'] + 0.02, 'R': hgt['R'] <= hgt['L'] + 0.02}
# stance = low and sliding backward relative to the pelvis (locomotion), or simply very low (standing)
toeY = {s: Q[:, idx(s, 'big-toe-tip'), 1] for s in 'LR'}
vrel = {s: np.gradient(toeY[s]) for s in 'LR'}
vscale = max(1e-6, np.percentile(np.abs(np.concatenate([vrel['L'], vrel['R']])), 90))
contact = {s: ((hgt[s] < a.contact_h) & (lowest[s] | (hgt[s] < a.contact_h / 2))) |
              ((hgt[s] < 2.5 * a.contact_h) & lowest[s] & (vrel[s] < -0.25 * vscale)) for s in 'LR'}
pel2d = 0.5 * (K2[:, idx('L', 'hip')] + K2[:, idx('R', 'hip')])

# --- 5. period / loop
def pose_dist(i, j):
    sel = [N[x] for x in names[:21]] + [N['left-wrist'], N['right-wrist'], N['neck']]
    return np.linalg.norm(Q[i, sel] - Q[j, sel], axis=1).mean()
def interp(arr, t):
    t = np.clip(t, 0, len(arr) - 1); i = int(np.floor(t)); j = min(i + 1, len(arr) - 1); u = t - i
    return (1 - u) * arr[i] + u * arr[j]
keyspec = None
if a.mode in ('cycle', 'loop'):
    pmin, pmax = int(np.floor(a.pmin / STEP)), int(np.ceil(a.pmax / STEP))
    errs = {}
    for P in range(max(2, pmin), min(pmax, n - 1) + 1):
        if a.mode == 'cycle':
            errs[P] = (np.mean([pose_dist(i, i + P) for i in range(n - P)]), 0)
        else:
            errs[P] = min((pose_dist(s, s + P), s) for s in range(n - P))
    P = min(errs, key=lambda p: errs[p][0]); s0 = errs[P][1]
    Pf = float(P)
    if a.mode == 'cycle' and P - 1 in errs and P + 1 in errs:     # parabolic sub-sample refinement
        e0, e1, e2 = errs[P - 1][0], errs[P][0], errs[P + 1][0]; den = e0 - 2 * e1 + e2
        if den > 1e-9: Pf = P + 0.5 * (e0 - e2) / den
    log['period_samples'] = Pf; log['period_frames'] = Pf * STEP; log['period_err'] = {int(k): round(float(v[0]), 4) for k, v in errs.items()}
    # phase origin: first frame where the left foot lands (contact rises), within the first period
    if a.mode == 'cycle':
        start = 0.0
        if a.phase0 == 'footL':
            cl = contact['L']; ons = [i for i in range(1, n) if cl[i] and not cl[i - 1] and i + Pf <= n - 1]
            if ons: start = float(ons[0])
            else: log['warn'] = 'no left-foot landing found; phase0 = first frame'
        ncyc = int(np.floor((n - 1 - start) / Pf)) or 1
        # allow starting before the landing so that more cycles fit
        while start - Pf >= 0: start -= Pf; ncyc = int(np.floor((n - 1 - start) / Pf))
    else:
        start, ncyc = float(s0), 1
    K = a.keys
    keyspec = []
    for k in range(K):
        ts = [start + (c + k / K) * Pf for c in range(ncyc)]
        keyspec.append(ts)
    log['cycles_averaged'] = ncyc; log['start_sample'] = start
else:
    keyspec = [[float(i)] for i in range(n)]
    if a.retime:
        anc = sorted((float(x.split(':')[0]), float(x.split(':')[1])) for x in a.retime.split(','))
        srcs = np.array([(sf - fr[0]) / STEP for sf, _ in anc]); kks = np.array([k for _, k in anc])
        if kks[0] != 0: sys.exit('--retime: first anchor must map to key 0')
        keyspec = [[float(np.interp(k, kks, srcs))] for k in range(int(kks[-1]) + 1)]
        log['retime'] = anc
def src_to_key(sf):
    if a.retime:
        anc = log['retime']; return int(round(float(np.interp(sf, [x for x, _ in anc], [k for _, k in anc]))))
    return int(round((sf - fr[0]) / STEP))

# --- 6. solve rotations for each key
rest = REST
def frame(p, s):
    e1 = p / np.linalg.norm(p); e2 = s - np.dot(s, e1) * e1; e2 /= np.linalg.norm(e2) + 1e-12; return np.stack([e1, e2, np.cross(e1, e2)], 1)
def fit(p_t, s_t, p_r, s_r): return frame(p_t, s_t) @ frame(p_r, s_r).T
def hinge(b, c, parent_x, legs):
    """hinge (flexion) axis of a 2-bone limb, close to the parent's +x. When the limb is nearly straight the
    cross product is noise, so blend toward parent x (w: sin(bend) 0.15 -> 0.5) and clamp the deviation
    (legs 20 deg, arms 60 deg): knees/elbows cannot bend sideways."""
    bn = b / (np.linalg.norm(b) + 1e-12)
    px = parent_x - np.dot(parent_x, bn) * bn; px /= np.linalg.norm(px) + 1e-12
    hc = np.cross(c, b) if legs else np.cross(b, c)
    sb = np.linalg.norm(hc) / (np.linalg.norm(b) * np.linalg.norm(c) + 1e-12)
    if np.dot(hc, px) < 0: hc = -hc
    hn = hc / (np.linalg.norm(hc) + 1e-12)
    w = 0.0 if a.depth == 'planar' else np.clip((sb - 0.15) / 0.35, 0, 1)
    h = w * hn + (1 - w) * px; h /= np.linalg.norm(h) + 1e-12
    lim = np.radians(20 if legs else 60); ang = np.arccos(np.clip(np.dot(h, px), -1, 1))
    if ang > lim:
        perp = h - np.dot(h, px) * px; perp /= np.linalg.norm(perp) + 1e-12
        h = np.cos(lim) * px + np.sin(lim) * perp
    return h
X = np.array([1.0, 0, 0])
def solve(q):
    g = lambda nm: q[N[nm]]
    hipL, hipR = g('left-hip'), g('right-hip'); shL, shR = g('left-shoulder'), g('right-shoulder')
    neck = g('neck'); H = 0.5 * (g('left-ear') + g('right-ear')); nose = g('nose')
    up = neck - 0.5 * (hipL + hipR)
    G = [None] * 16
    G[0] = fit(up, hipR - hipL, np.array([0, 0, 1.0]), X)
    G[1] = fit(up, shR - shL, np.array([0, 0, 1.0]), X)
    G[2] = fit(H - neck, G[1] @ X, rest[3] - rest[2], X)
    hx = g('right-ear') - g('left-ear'); hy = nose - H; hy = hy - np.dot(hy, hx) / np.dot(hx, hx) * hx
    G[3] = frame(np.cross(hx, hy), hx) @ frame(np.array([0, 0, 1.0]), X).T
    for s, sh, el, ha in (('L', 4, 5, 6), ('R', 7, 8, 9)):
        S, E, W = g(SIDE[s] + 'shoulder'), g(SIDE[s] + 'elbow'), g(SIDE[s] + 'wrist')
        hh = hinge(E - S, W - E, G[1] @ X, False)
        G[sh] = fit(E - S, hh, rest[el] - rest[sh], X)
        G[el] = fit(W - E, hh, rest[ha] - rest[el], X)
        G[ha] = G[el]
    for s, hp, kn, an in (('L', 10, 11, 12), ('R', 13, 14, 15)):
        Hh, Kk, A = g(SIDE[s] + 'hip'), g(SIDE[s] + 'knee'), g(SIDE[s] + 'ankle')
        T = 0.5 * (g(SIDE[s] + 'big-toe-tip') + g(SIDE[s] + 'small-toe-tip'))
        hh = hinge(Kk - Hh, A - Kk, G[0] @ X, True)
        G[hp] = fit(Kk - Hh, hh, rest[kn] - rest[hp], X)
        G[kn] = fit(A - Kk, hh, rest[an] - rest[kn], X)
        G[an] = fit(T - A, hh, np.array([0, 1.0, 0]), X)
    return [G[j] if rig.PARENT[j] < 0 else G[rig.PARENT[j]].T @ G[j] for j in range(16)]

CAL = None
if a.calib is not None:
    kc = np.array(D['frames'][str(a.calib)].get('kp3d') or [list(p) + [0.0] for p in D['frames'][str(a.calib)]['kp2d']], float)
    if not HAS3D and a.heading in ('camL', 'camR', 'camT', 'camA'):
        for nm in names:
            sgn = -1 if nm.startswith('left-') else 1 if nm.startswith('right-') else 0
            if sgn: kc[N[nm], 2] += sgn * CALOFF[0] * CALOFF[1][2]
    if a.depth != '3d': kc = hybridize(kc, np.array(D['frames'][str(a.calib)]['kp2d'], float), SCALE, Lref)
    fwc = np.cross(UP, body_x(kc))
    if np.dot(fwc, face_fwd(kc)) < -0.2: swap_group(kc, LEG + ARM + FACE); fwc = -fwc
    yc = CAMH[a.heading] if a.heading in CAMH else horiz(fwc)
    Bc = np.stack([np.cross(yc, UP), yc, UP], 1)
    CAL = solve((kc - mid(kc, 'hip')) @ Bc)
    log['calib'] = {'frame': a.calib, 'rot': [rig.mat_to_euler(R).round(1).tolist() for R in CAL]}
if a.calib_from:
    _cl = json.load(open(a.calib_from))['calib']
    CAL = [rig.euler_to_mat(np.array(e)) for e in _cl['rot']]; log['calib'] = {'from': a.calib_from, **_cl}
def solve_rot(q):
    Rs = solve(q)
    if CAL is not None: Rs = [R @ C.T for R, C in zip(Rs, CAL)]
    e = np.array([rig.mat_to_euler(R) for R in Rs])
    if not a.free_hinges:
        for j in (rig.J['elL'], rig.J['elR'], rig.J['knL'], rig.J['knR']): e[j, 1:] = 0.0
        # hinge range (validate.mjs): a straight limb's tiny hyper-extension is fit noise (D/clips-outfield)
        for j in (rig.J['elL'], rig.J['elR']): e[j, 0] = np.clip(e[j, 0], 0.0, 165.0)
        for j in (rig.J['knL'], rig.J['knR']): e[j, 0] = np.clip(e[j, 0], -165.0, 0.0)
    return e

frames_out, dbg = [], []
rest_low = min(rest[12][2], rest[15][2]) - TUN['rig']['bootRadius_rp']
rigleg = rest[10][2] - rest[12][2]
for k, ts in enumerate(keyspec):
    qs = [interp(Q, t) for t in ts]; q = np.mean(qs, 0)
    rot = solve_rot(q)
    flight = np.mean([min(interp(hgt['L'], t), interp(hgt['R'], t)) for t in ts]) * rigleg
    P_, toes, _ = rig.fk(rot, [0, 0, 0], rest)
    low = min(P_[12][2], P_[15][2], toes['L'][2], toes['R'][2]) - TUN['rig']['bootRadius_rp']
    if a.ground_body:   # lowest body primitive (head sphere, torso/limb capsules, hands) may touch the ground first
        rg = TUN['rig']; flight = 0.0
        rad = {3: rg['headRadius_rp'], 1: rg['torso_rp'][1] / 2, 0: rg['shorts_rp'][1] / 2, 6: 0.4, 9: 0.4, 5: 0.5, 8: 0.5, 4: 0.6, 7: 0.6,
               11: rg['shinRadius_rp'], 14: rg['shinRadius_rp'], 10: rg['thighRadius_rp'], 13: rg['thighRadius_rp']}
        low = min([low] + [P_[j][2] - r for j, r in rad.items()])
    dz = rest_low - low + max(0.0, flight)
    dx = dy = 0.0
    if a.root == 'fixed':
        t = ts[0]; disp = (interp(pel2d, t) - pel2d.mean(0))[0] / legpx * rigleg
        cx = B[int(round(min(t, n - 1)))].T @ np.array([1.0, 0, 0])
        dx, dy = disp * cx[0], disp * cx[1]
    frames_out.append({'root': [round(dx, 3), round(dy, 3), round(dz, 3)], 'rot': [[round(float(v), 1) for v in r] for r in rot]})
    src = int(round(ts[0])); dbg.append({'key': k, 't_samples': [round(t, 2) for t in ts], 'src_frame': fr[min(src, n - 1)],
        'kp2d': interp(K2, ts[0]).tolist(), 'contact': {s: bool(np.mean([interp(contact[s].astype(float), t) for t in ts]) >= 0.5) for s in 'LR'}})

# unwrap Euler per joint across keys
R = np.array([f['rot'] for f in frames_out])
for j in range(16):
    for c in range(3):
        R[:, j, c] = np.degrees(np.unwrap(np.radians(R[:, j, c])))
for i, f in enumerate(frames_out): f['rot'] = [[round(float(v), 1) for v in r] for r in R[i]]

def ranges(flags, cyc):
    out, i, m = [], 0, len(flags)
    while i < m:
        if flags[i]:
            j = i
            while j + 1 < m and flags[j + 1]: j += 1
            out.append([i, j]); i = j + 1
        else: i += 1
    return out
loop = a.mode != 'oneshot'
# drop 1-key contact blips of one foot while the other foot is planted on the neighbouring keys
for k in range(len(dbg)):
    for s_, o_ in (('L', 'R'), ('R', 'L')):
        c = lambda kk, ss: dbg[kk % len(dbg)]['contact'][ss] if (loop or 0 <= kk < len(dbg)) else False
        if c(k, s_) and not c(k - 1, s_) and not c(k + 1, s_) and c(k, o_) and (c(k - 1, o_) or c(k + 1, o_)):
            dbg[k]['contact'][s_] = False
ev = {'footDownL': ranges([d['contact']['L'] for d in dbg], loop), 'footDownR': ranges([d['contact']['R'] for d in dbg], loop)}
for e_ in a.event:
    k_, v_ = e_.split('=', 1)
    if k_ == 'contact': f_, ft = v_.split(':'); ev['contact'] = {'frame': src_to_key(float(f_)), 'foot': ft}
    elif k_ == 'ground': f0, f1 = map(float, v_.split('-')); ev['ground'] = [src_to_key(f0), src_to_key(f1)]
    else: ev[k_] = src_to_key(float(v_))
    for d_ in ([ev[k_]] if isinstance(ev[k_], int) else ev[k_] if isinstance(ev[k_], list) else [ev[k_]['frame']]):
        if not 0 <= d_ < len(dbg): sys.exit(f'event {e_} maps to key {d_} outside the clip')
take = os.path.relpath(a.clip, rig.ROOT)
meta = json.load(open(os.path.join(a.clip, 'frames', 'crop.json')))
clip = {'name': a.name, 'version': 1, 'fps': 12, 'loop': loop, 'mode': 'phase' if loop else 'time'}
if a.cycle_m: clip['cycleLength_m'] = a.cycle_m
if loop: clip['cycle_s'] = round(log['period_frames'] / 12.0, 3)
clip.update({'joints': rig.JOINTS, 'frames': frames_out, 'events': ev,
    'source': {'video': os.path.relpath(meta['video'], rig.ROOT) if os.path.isabs(meta['video']) else meta['video'],
               'take': take, 'frameRange': [fr[0], fr[-1]], 'step': STEP, **({'retime': a.retime} if a.retime else {}), 'method': a.method or ('manual' if str(D.get('source', '')).startswith('manual') else 'dwpose+lift' if 'dwpose' in str(D.get('source', '')) else 'sam3d+lift'), 'reviewer': a.reviewer,
               'qa': {'period_frames': round(log.get('period_frames', 0), 2), 'cycles_averaged': log.get('cycles_averaged', 1),
                      'swaps': len(log['swaps']), ('boneRangeMax' if HAS3D else 'boneRangeMax2D'): max(b['range'] for b in bones.values())}}})
out = a.out or os.path.join(rig.ROOT, 'data', 'anim', a.name + '.json')
os.makedirs(os.path.dirname(out), exist_ok=True)
# compact one-line-per-frame JSON
txt = json.dumps(clip, indent=1)
json.dump(clip, open(out, 'w'), separators=(',', ':'))
log['keys'] = dbg; log['ground_px'] = ground; log['cam_basis'] = B[0].tolist(); log['leg_px'] = float(legpx)
json.dump(log, open(os.path.join(a.clip, f'lift_{a.name}.json'), 'w'))
print(json.dumps({'out': os.path.relpath(out, rig.ROOT), 'keys': len(frames_out), 'period_frames': log.get('period_frames'), 'cycles': log.get('cycles_averaged'),
                  'swaps': log['swaps'], 'events': ev, 'boneRange': max(b['range'] for b in bones.values())}))
