// ref-poses.js — static test poses for the 11 ref figures (data/refscene.json),
// used by ?scene=ref (S2, SYNTHESIS §8 acceptance). Each entry picks a key of an
// existing clip (data/anim/*.json) and may add small per-joint Euler offsets
// (degrees, local XYZ, added to the clip key) and a root offset (rp), fitted
// so the engine render matches the ref sprite (the fixture's clip/phase fields
// are [interp] starting points; this file is the fitted result).
//
//   REF_POSES[refObj] = { clip, key, add?: { joint: [rx, ry, rz] }, root?: [dx, dy, dz],
//                         yawStep? (0..7, overrides the fixture's [interp] facing), face? (rad, continuous) }
//
// Fitted by the S2 fitter (tools/qa/charfit.mjs: clip/key/yaw search, then
// coordinate descent on joint offsets, objective = silhouette IoU + exact
// pixels, B2/S2-characters). Notes:
//  - obj 5 (slide tackle) uses slide.json key 5 (inside its ground range 3–8).
//  - obj 13 (keeper): there is no gk_ready clip; gk_catch key 0 (the ready
//    crouch) fits the ref worse (IoU 0.77) than a run key (the ref keeper is
//    13 rows, upright, arms out), so the test pose is run key 5.
//  - obj 4 / 6: the fixture facings are [interp]; the ref shows obj 4 facing
//    screen-left (profile W, yawStep 4) and obj 6 a turned-away 3/4 figure.
//  - obj 8 = obj 3's frame (94% identical sprites), obj 10 = obj 9's.

export const REF_POSES = {
  0: {clip: "run", key: 4, root: [0, -1, -0.4], add: {"pelvis": [0, 0, -6], "spine": [0, 0, 16], "shL": [-15, 0, 0], "shR": [-15, -18.75, 15], "elL": [15, 0, 0], "hipL": [-10, -4, 0], "hipR": [-5, 0, 8], "knR": [-22.5, 0, 0], "anL": [15, 0, 0]}},
  1: {clip: "run", key: 4, root: [0, 0.25, -0.05], add: {"spine": [0, 0, 2], "shL": [-15, 0, 0], "shR": [0, 15, 0], "hipL": [30, 4, 0], "hipR": [2.5, 0, 0], "knL": [30, 0, 0], "knR": [-7.5, 0, 0]}},
  2: {clip: "run", key: 0, root: [0.25, -0.5, 0.2], add: {"pelvis": [8, -4, 0], "spine": [0, 0, 16], "head": [0, 0, -7.5], "shL": [15, -15, 0], "shR": [-15, 30, 0], "elL": [-15, 0, 0], "hipL": [-15, 4, -4], "hipR": [15, 14, 8], "anL": [-15, 0, 0], "anR": [15, 0, 0]}},
  3: {clip: "run", key: 5, root: [-0.5, -0.5, -0.2], add: {"pelvis": [8, -8, 0], "spine": [0, 0, -12], "head": [0, 0, 22.5], "shL": [-15, 0, 0], "shR": [-30, 0, -30], "elL": [-37.5, 0, 0], "elR": [-30, 0, 0], "hipL": [10, -16, 8], "hipR": [-30, 8, 0], "knL": [15, 0, 0], "knR": [15, 0, 0]}},
  4: {clip: "run", key: 0, yawStep: 4, root: [-0.25, -0.5, 0.2], add: {"pelvis": [8, 8, -8], "shL": [0, 15, 0], "elL": [15, 0, 0], "hipL": [-20, -12, 0], "hipR": [12.5, -8, 0], "knL": [-15, 0, 0]}},
  5: {clip: "slide", key: 5, root: [-0.125, -0.25, -0.2], add: {"pelvis": [0, 0, -4], "spine": [0, 0, -8], "shL": [0, -15, 0], "hipR": [-25, -8, 0], "knL": [-15, 0, 0], "knR": [-15, 0, 0], "anR": [15, 0, 0]}},
  6: {clip: "run", key: 5, yawStep: 3, root: [0, 0.5, 0], add: {"pelvis": [0, 0, 8], "spine": [0, 0, -8], "head": [0, 0, -45], "hipL": [0, 0, -8], "hipR": [0, -8, 0], "knL": [15, 0, 0]}},
  8: {clip: "run", key: 5, root: [-0.5, -0.5, -0.2], add: {"pelvis": [8, -8, 0], "spine": [0, 0, -12], "head": [0, 0, 22.5], "shL": [-15, 0, 0], "shR": [-30, 0, -30], "elL": [-37.5, 0, 0], "elR": [-30, 0, 0], "hipL": [10, -16, 8], "hipR": [-30, 8, 0], "knL": [15, 0, 0], "knR": [15, 0, 0]}},
  9: {clip: "run", key: 1, root: [0.25, 0, 0], add: {"pelvis": [0, 8, 0], "spine": [0, 0, 8], "shL": [-15, -15, 15], "shR": [-15, 0, 15], "elR": [-22.5, 0, 0], "hipL": [10, -20, -8], "hipR": [0, 16, 0], "knL": [15, 0, 0], "knR": [15, 0, 0], "anL": [-15, 0, 0]}},
  10: {clip: "run", key: 1, root: [0.25, 0, 0], add: {"pelvis": [0, 8, 0], "spine": [0, 0, 8], "shL": [-15, -15, 15], "shR": [-15, 0, 15], "elR": [-22.5, 0, 0], "hipL": [10, -20, -8], "hipR": [0, 16, 0], "knL": [15, 0, 0], "knR": [15, 0, 0], "anL": [-15, 0, 0]}},
  13: {clip: "run", key: 5, yawStep: 6, root: [0.125, -0.5, 0], add: {"pelvis": [-16, 0, -8], "spine": [0, 0, 16], "shR": [-15, 22.5, 0], "hipL": [0, -24, 8], "hipR": [10, 8, 0], "knR": [-30, 0, 0], "anR": [15, 0, 0]}},
};

/** Clip names the ref poses need (loaded by the scene). */
export const REF_CLIPS = [...new Set(Object.values(REF_POSES).map((p) => p.clip))];
