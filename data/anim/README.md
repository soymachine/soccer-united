# data/anim — animation clips

Keyed local joint Euler angles for the 16-joint rig. The format is SYNTHESIS §4.3. The convention is
`tools/anim/README.md` §"Clip convention", and the reference FK is `tools/anim/rig.py` / `tools/anim/validate.mjs`.
The rig they are authored against is `data/anim/_rig.json` (D-CD3 rest + armReach + figureDepthScale; files starting with `_` are not clips). Clips are produced by `tools/anim/` and checked with `node tools/anim/validate.mjs --all`. To regenerate them
without fal spend, run `tools/anim/clips.sh`.

| clip | mode | keys | cycle | source |
|---|---|---|---|---|
| run.json | phase, loop | 8 | cycleLength_m 4.0 (tuning; plant-consistent 2.0 → IK off) | V2_run/h1 (Hailuo-02), sam3d+lift + locofix (symmetric, lean ×0.35, footDown L k0–1 / R k4–5) |
| jog.json | phase, loop | 8 | cycleLength_m 1.1 (stance-consistent; foot-plant IK ≤ ~2.4 m/s) | V2_run/s1 (Seedance fast), sam3d+lift + locofix |
| idle.json | phase, loop | 6 | cycle_s 2.33 (extension: time-driven phase) | V1_idle/s2 (Seedance fast), sam3d+lift |
| sprint.json | phase, loop | 8 | cycleLength_m 4.6 (cycleSprint_m; IK off) | V3_sprint/s2 (Seedance fast), sam3d+lift + locofix (footDown L k7/k0, R k3–4) |
| shot.json | time | 9 (0.75 s) | windup k3 (kick leg cocked back), contact k5 foot L | V4_shot/s1 arms/head + hand-keyed legs (specs/gen/shot_spec.py): **manual** |
| pass.json | time | 7 (0.58 s) | windup k0, contact k2 (0.17 s) foot R (side-foot hip rotation hand-added) | V5_pass/h2 (Hailuo-02), sam3d+lift + splice |
| slide.json | time | 13 (1.083 s ≈ slideDuration 0.65 + downTime 0.45) | U13: k1 = the tackle frame (LEFT leg straight along the ground, right leg folded under); ground k1–8, getup k9; **slide_R = mirror at load** (right leg leads); fadeIn_s 0.03 | hand-keyed `tools/anim/specs/gen/u13_clips.mjs`: **manual** (was V6_slide/k2 Kling lift, both legs forward) |
| header.json | time | 9 (airborne k1–5 ≈ jumpTime 0.35) | apex/headContact k3 | V7_header/s2 jump body + hand keys: **manual** |
| fall.json | time | 11 (0.917 s ≈ fallAfterFoul 0.9) | ground k2–6, getup k6 | V12_fall/s1 impact + get-up + hand-keyed trip: **manual** |
| dive.json | time | 13 (1.083 s ≈ keeper.diveTime 0.5 + diveGround 0.6) | takeoff k1, airborne k1–6, apex k4, ground k6–12; dive to HIS LEFT, **R = mirror at load** | V8_dive/k1 (Kling 2.1), sam3d+lift + splice (arms, flight height hand-keyed; root dx/dy 0) |
| gk_catch.json | time | 6 (0.5 s, proposed `keeper.catchTime_s`) | catch k2; last key = hold pose | V9_catch_throw/h1 head + hand-keyed ready-stance legs and solved arms (gloves ±0.85 rp): **manual** |
| gk_throw.json | time | 10 (0.83 s; release k5 = 0.42 s, proposed `keeper.throwRelease_s`) | windup k3, release k5 | V9_catch_throw/h1 f45–63 hand-keyed: **manual** |
| gk_shuffle.json | phase, loop | 8 | cycleLength_m 0.9 (proposed), cycle_s 1.19; lateral (keeper faces +y, travels toward his LEFT = −x; mirror for right) | V13_shuffle/s2 (Seedance fast), sam3d+lift |
| throwin.json | time | 10 (0.83 s; release k4) | windup k2 (hold while fire held), release k4; both feet planted; symmetric hands ±1.0–1.25 rp | V10_throwin/h2 trunk/legs + solved arms: **manual** |
| celeb_run.json | phase, loop | 8 | cycleLength_m 4.0 (run), contacts = run.json | V11_celeb_run/h2 arms/spine + run.json pelvis/legs/root (splice `copy`) |
| celeb_kneeslide.json | time | 30 (2.5 s = match.goalFreeze_s) | run-in k0–8 (= run.json), transition k9–10, drop k11, ground k11–29 | V11_kneeslide/h1 arms/head + run.json + hand-keyed kneel: **manual** |
| divehead.json | time | 16 (1.333 s = header.dive.flight_s 0.35 + down_s 1.0) | U13 diving header: takeoff k0, airborne k1–3, headContact k2, ground k4–9 (held on 'down'), getup k10 | hand-keyed `tools/anim/specs/gen/u13_clips.mjs`: **manual** |
| roll.json | time | 13 (k0–5 = foulRoll.time_s 0.5) | U13 tumble after a hard foul: trip k0, forward roll k1–5 (pelvis pitch wraps ±180), on the back k6–7 (ground, held on 'down'), getup k8 | hand-keyed `tools/anim/specs/gen/u13_clips.mjs`: **manual** |

Extra events (optional, D-CO2): `windup`, `apex`, `headContact` (key index), `ground`, `airborne` ([k0,k1]), `getup` (key).
`validate.mjs` checks slide/fall/header/dive/celeb_kneeslide (U13: + divehead, roll) lengths against `data/tuning/gameplay.json` (D-CO1).

The contact sheets are at `assets/gen/anim/<CLIP>/<take>/sheet_<name>.png` and `anim_<name>.gif`.

Keeper-clip extra events (D-KS2): `takeoff`, `catch`, `release`, `drop` (key index). Celebration choice is random from the seed (§4.7): `celeb_run` or `celeb_kneeslide`.

`validate.mjs` also checks the 13-px row budget of every key in facings S/N/E (D/design-fixer, docs/design/character.md §8).
