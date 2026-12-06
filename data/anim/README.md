# data/anim — animation clips

Keyed local joint Euler angles for the 16-joint rig. The format is SYNTHESIS §4.3. The convention is
`tools/anim/README.md` §"Clip convention", and the reference FK is `tools/anim/rig.py` / `tools/anim/validate.mjs`.
Clips are produced by `tools/anim/` and checked with `node tools/anim/validate.mjs --all`. To regenerate them
without fal spend, run `tools/anim/clips.sh`.

| clip | mode | keys | cycle | source |
|---|---|---|---|---|
| run.json | phase, loop | 8 | cycleLength_m 4.0 (tuning) | V2_run/h1 (Hailuo-02), sam3d+lift |
| jog.json | phase, loop | 8 | cycleLength_m 3.2 (proposed) | V2_run/s1 (Seedance fast), sam3d+lift |
| idle.json | phase, loop | 6 | cycle_s 2.33 (extension: time-driven phase) | V1_idle/s2 (Seedance fast), sam3d+lift |
| sprint.json | phase, loop | 8 | cycleLength_m 4.6 (cycleSprint_m) | V3_sprint/s2 (Seedance fast), sam3d+lift |
| shot.json | time | 9 (0.75 s) | windup k3, contact k5 foot L | V4_shot/s1 (Seedance fast), sam3d+lift |
| pass.json | time | 10 (0.83 s) | windup k3, contact k5 foot R (side-foot hip rotation hand-added) | V5_pass/h2 (Hailuo-02), sam3d+lift + splice |
| slide.json | time | 11 (0.917 s ≈ slideDuration 0.5 + downTime 0.45) | ground k2–8, getup k8 | V6_slide/k2 (Kling 2.1), sam3d+lift, retimed |
| header.json | time | 9 (airborne k1–5 ≈ jumpTime 0.35) | apex/headContact k3 | V7_header/s2 jump body + hand keys: **manual** |
| fall.json | time | 11 (0.917 s ≈ fallAfterFoul 0.9) | ground k3–6, getup k6 | V12_fall/s1 impact + get-up + hand-keyed trip: **manual** |
| dive.json | time | 13 (1.083 s ≈ keeper.diveTime 0.5 + diveGround 0.6) | takeoff k1, airborne k1–6, apex k4, ground k6–12; dive to HIS LEFT, **R = mirror at load** | V8_dive/k1 (Kling 2.1), sam3d+lift + splice (arms, flight height hand-keyed; root dx/dy 0) |
| gk_catch.json | time | 6 (0.5 s, proposed `keeper.catchTime_s`) | catch k2; last key = hold pose | V9_catch_throw/h1 (Hailuo-02) legs/head + hand-keyed arms: **manual** |
| gk_throw.json | time | 10 (0.83 s; release k5 = 0.42 s, proposed `keeper.throwRelease_s`) | windup k3, release k5 | V9_catch_throw/h1 f45–63 hand-keyed: **manual** |
| gk_shuffle.json | phase, loop | 8 | cycleLength_m 0.9 (proposed), cycle_s 1.19; lateral (keeper faces +y, travels toward his LEFT = −x; mirror for right) | V13_shuffle/s2 (Seedance fast), sam3d+lift |
| throwin.json | time | 10 (0.83 s; release k5) | windup k2 (hold while fire held), release k5; both feet planted | V10_throwin/h2 (Hailuo-02), sam3d+lift + splice |
| celeb_run.json | phase, loop | 8 | cycleLength_m 4.0 (run), contacts = run.json | V11_celeb_run/h2 arms/trunk + run.json legs, sam3d+lift + splice |
| celeb_kneeslide.json | time | 30 (2.5 s = match.goalFreeze_s) | drop k9, ground k9–29 | V11_kneeslide/h1 run-in/arms + hand-keyed legs: **manual** |

Extra events (optional, D-CO2): `windup`, `apex`, `headContact` (key index), `ground`, `airborne` ([k0,k1]), `getup` (key).
`validate.mjs` checks slide/fall/header/dive/celeb_kneeslide lengths against `data/tuning/gameplay.json` (D-CO1).

The contact sheets are at `assets/gen/anim/<CLIP>/<take>/sheet_<name>.png` and `anim_<name>.gif`.

Keeper-clip extra events (D-KS2): `takeoff`, `catch`, `release`, `drop` (key index). Celebration choice is random from the seed (§4.7): `celeb_run` or `celeb_kneeslide`.
