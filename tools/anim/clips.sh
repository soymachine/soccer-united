#!/usr/bin/env bash
# clips.sh — re-run the free (no fal) part of the pipeline for every produced clip:
# frames are already extracted and posed; this re-lifts, re-validates and re-draws the sheets.
# Add one line per new clip (keep the exact lift options you settled on).
set -euo pipefail
cd "$(dirname "$0")/../.."
R="D/anim-pipeline self-review (contact sheet)"
lift() { local dir=$1 name=$2; shift 2; python3 tools/anim/lift.py "assets/gen/anim/$dir" --name "$name" --reviewer "$R" "$@"; python3 tools/anim/sheet.py "assets/gen/anim/$dir" "data/anim/$name.json" --gif; }
# D/design-fixer: locomotion post-process (symmetric cycle, trunk lean x0.35, grounded stance, bounce <= 0.6 rp,
# footDown = landing key (+1), no overstride below pelvis z 4.5); re-draws the sheet afterwards
loco() { local dir=$1 name=$2; shift 2; python3 tools/anim/locofix.py "data/anim/$name.json" --sym --lean-scale 0.35 --bounce 0.6 --contacts landing --pelvis-min 4.5 "$@" > "assets/gen/anim/$dir/locofix_$name.json"; python3 tools/anim/sheet.py "assets/gen/anim/$dir" "data/anim/$name.json" --gif; }
# V2 run: Hailuo-02 take h1, frames 9-27 (2 cycles of 7.9 frames), side view moving screen-left
lift V2_run/h1 run  --mode cycle --keys 8 --pmin 6 --pmax 12 --cycle-m 4.0 --heading camL --calib 1 --frames 9-27 --depth planar
loco V2_run/h1 run
# V2 jog: Seedance-1-pro-fast take s1, frames 33-56 (10.7-frame cycle), same framing
lift V2_run/s1 jog  --mode cycle --keys 8 --pmin 7 --pmax 14 --cycle-m 3.2 --heading camL --calib 1 --frames 33-56 --depth planar
loco V2_run/s1 jog --cycle-m auto
# V1 idle: Seedance take s2 (front), every 2nd frame, best 28-frame loop, 6 keys, fixed camera
lift V1_idle/s2 idle --mode loop --keys 6 --pmin 24 --pmax 56 --heading body --root fixed --calib 2 --phase0 first --depth planar
# ---- D/clips-outfield (reviewer label below) ----
R="D/clips-outfield self-review (contact sheet)"
seg() { local dir=$1 name=$2; shift 2; python3 tools/anim/lift.py "assets/gen/anim/$dir" --name "$name" --out "assets/gen/anim/$dir/seg_$(echo "$name" | sed s/_seg//).json" --reviewer "$R" "$@"; }
# specs/gen/*.py (D/design-fixer) regenerate hand-keyed specs from their segments (IK / arm solver); run before splice
splice() { python3 tools/anim/splice.py "tools/anim/specs/$1.json"; python3 tools/anim/sheet.py "assets/gen/anim/$2" "data/anim/$1.json" --gif; }
# V3 sprint: Seedance take s2 (profile), frames 17-37, 9.1-frame cycle, cycleSprint_m 4.6
lift V3_sprint/s2 sprint --mode cycle --keys 8 --pmin 8 --pmax 14 --cycle-m 4.6 --heading camL --calib 1 --frames 17-37 --depth planar
loco V3_sprint/s2 sprint
# V4 shot: Seedance s1 frames 31-39 (windup 31-35, contact f36 = key 5, follow-through)
# D/design-fixer: the lift is now only the arms/spine/head segment; legs/pelvis hand-keyed (specs/gen/shot_spec.py)
seg V4_shot/s1 shot_seg --mode oneshot --heading camL --calib 1 --frames 31-39 --depth planar --root fixed --event contact=36:L --event windup=34
python3 tools/anim/specs/gen/shot_spec.py
splice shot V4_shot/s1
# V5 pass: Hailuo h2 frames 25-34 + hand-added hip external rotation (specs/pass.json)
seg V5_pass/h2 pass_seg --mode oneshot --heading camL --calib 1 --frames 25-34 --depth planar --root fixed
splice pass V5_pass/h2
# V6 slide: Kling k2 frames 9-33 (odd frames posed), retimed to 11 keys = slideDuration 0.5 s + downTime 0.45 s; ground from f14 = k3 (first key with the pelvis down; D/design-lead per motion critic)
# U13: the slide is hand-keyed now (one leg stretched out, the tackle frame at key 1), see below; the V6 lift was:
# lift V6_slide/k2 slide --mode oneshot --heading camL --calib 1 --frames 9-33 --depth planar --ground-body --retime 9:0,17:5,25:6,33:10 --event ground=14-29 --event getup=29
# V7 header: Seedance s2 standing jump frames 6-16 + hand-keyed crouch/head snap/landing (specs/header.json)
seg V7_header/s2 header_seg --mode oneshot --heading camL --calib 1 --frames 6-16 --depth planar --root fixed
splice header V7_header/s2
# V12 fall: Seedance s1 impact f12-16 + get-up f46-56 + hand-keyed trip (specs/fall.json)
seg V12_fall/s1 fall_segA --mode oneshot --heading camL --calib 1 --frames 12-16 --depth planar --ground-body --no-body-flip
seg V12_fall/s1 fall_segB --mode oneshot --heading camL --calib 1 --frames 46-56 --depth planar --ground-body --no-body-flip
splice fall V12_fall/s1
# --- D/clips-keeper-setpiece (keeper clips calibrated on f000 = I6 keeper sheet front figure, tools/anim/calibframe.py) ---
R2="D/clips-keeper-setpiece self-review (contact sheet)"
# V8 dive to his LEFT (R = mirror at load): Kling 2.1 k1 frames 8-38 step 2, planar; spliced: retimed 13 keys, arms + flight height hand-keyed
python3 tools/anim/lift.py assets/gen/anim/V8_dive/k1 --name dive_planar --out assets/gen/anim/V8_dive/k1/seg_dive_planar.json --mode oneshot --heading camT --calib 0 --frames 8-38 --depth planar --no-body-flip --reviewer "$R2"
splice dive V8_dive/k1
# V9 catch: Hailuo h1 frames 3-13 step 2, hybrid (legs/pelvis/head) + hand-keyed arms; throw f45-63 hand-keyed (the video turns 90 deg mid-throw)
python3 tools/anim/lift.py assets/gen/anim/V9_catch_throw/h1 --name gk_catch_hybrid --out assets/gen/anim/V9_catch_throw/h1/seg_gk_catch_hybrid.json --mode oneshot --heading camT --calib 0 --frames 3-13 --depth hybrid --event catch=7 --reviewer "$R2"
python3 tools/anim/specs/gen/gk_catch_spec.py
splice gk_catch V9_catch_throw/h1
python3 tools/anim/lift.py assets/gen/anim/V9_catch_throw/h1 --name gk_throw_seg --out assets/gen/anim/V9_catch_throw/h1/seg_gk_throw.json --mode oneshot --heading camR --calib-from assets/gen/anim/V9_catch_throw/h1/lift_gk_catch_hybrid.json --frames 45-63 --depth planar --root fixed --reviewer "$R2"
splice gk_throw V9_catch_throw/h1
# V13 keeper side-shuffle: Seedance s2 (tracked) frames 8-40 step 2, 2 cycles of 14.3 frames, planar
python3 tools/anim/lift.py assets/gen/anim/V13_shuffle/s2 --name gk_shuffle --mode cycle --keys 8 --pmin 12 --pmax 18 --heading camT --calib 0 --frames 8-40 --depth planar --phase0 first --cycle-m 0.9 --reviewer "$R2"
python3 tools/anim/sheet.py assets/gen/anim/V13_shuffle/s2 data/anim/gk_shuffle.json --gif
# V10 throw-in: Hailuo h2 frames 4-52 step 3, planar; spliced (windup deepened, ball-drop frames skipped)
python3 tools/anim/lift.py assets/gen/anim/V10_throwin/h2 --name throwin_seg --out assets/gen/anim/V10_throwin/h2/seg_throwin.json --mode oneshot --heading camL --calib 1 --frames 4-52 --depth planar --root fixed --reviewer "$R2"
python3 tools/anim/specs/gen/throwin_spec.py
splice throwin V10_throwin/h2
# V11 celebrations: arms-up run (Hailuo h2 arms/trunk + run.json legs, phase loop) and knee slide (Hailuo h1, legs hand-keyed after the drop)
python3 tools/anim/lift.py assets/gen/anim/V11_celeb_run/h2 --name celeb_run_planar --out assets/gen/anim/V11_celeb_run/h2/seg_celeb_run_planar.json --mode cycle --keys 8 --pmin 5 --pmax 8 --heading body --calib 1 --frames 20-37 --depth planar --reviewer "$R2"
splice celeb_run V11_celeb_run/h2
python3 tools/anim/lift.py assets/gen/anim/V11_kneeslide/h1 --name kneeslide_hybrid --out assets/gen/anim/V11_kneeslide/h1/seg_kneeslide_hybrid.json --mode oneshot --heading body --calib 1 --frames 2-38 --depth hybrid --ground-body --retime 2:0,38:29 --event ground=14-38 --reviewer "$R2"
python3 tools/anim/specs/gen/kneeslide_spec.py
splice celeb_kneeslide V11_kneeslide/h1
# --- U13 hand-keyed clips: slide (one-leg, replaces the V6 lift), divehead, roll ---
node tools/anim/specs/gen/u13_clips.mjs
# --- U16/U17 dribbling moves, then U58: slide / roll get-up lifted from fal V17_tumble/k1 (SAM-3D-Body, f31-58),
#     animated slide, skills crouch / arms out / stepover dip (fal V16_roulette, V18_stepover as reference) ---
node tools/anim/specs/gen/u16_skills.mjs
python3 tools/anim/lift.py assets/gen/anim/V17_tumble/k1 --name u58_getup_ref --out tools/anim/specs/u58_getup_lift.json --mode oneshot --heading camL --calib 1 --frames 31-58 --depth planar --ground-body --reviewer "U58 self-review"
python3 tools/anim/specs/gen/u58_clips.py
node tools/anim/validate.mjs --all
