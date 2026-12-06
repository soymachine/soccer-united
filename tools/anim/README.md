# tools/anim — video → pose → clip pipeline

This pipeline implements SYNTHESIS §6.5–6.6 and §7.2–7.3. It turns a fal video of the locked character into
`data/anim/<clip>.json`, a file of keyed local joint Euler angles for the 16-joint rig (§4.3/§4.6). Each clip also
gets a contact sheet so a human or critic can judge it.

Generated media are reference data only. Never ship a frame.

```
ref/locked/<first frame>.png
  └─ gen.mjs ──────────► assets/gen/anim/<CLIP>/<CLIP>_<take>.mp4        (fal video, ledgered)
       └─ frames.sh ───► assets/gen/anim/<CLIP>/<take>/frames/f001.png…  (12 fps, cropped) + masks/
            └─ silcycle.py (free) → which frames hold clean cycles
            └─ pose.mjs ► <take>/pose_s3d/*.json → <take>/kp.json        (SAM-3D-Body keypoints, $0.02/frame)
                 └─ lift.py ► data/anim/<name>.json + <take>/lift_<name>.json
                      ├─ validate.mjs  (schema + FK/bone/hinge/ground checks)
                      └─ sheet.py ──► <take>/sheet_<name>.png (+ anim_<name>.gif)
fallbacks: pose.mjs --model dwpose → parse_pose.py ;  annotate.html (manual clicks) → kp.json
```

## The produced clips (D/anim-pipeline)

| clip | source take | keys | notes |
|---|---|---|---|
| `data/anim/run.json` | `V2_run/h1` (Hailuo-02 512p, side, camera tracking), frames 9–27 | 8 | 2 cycles of 7.9 frames, averaged; footDownL k0–2, R k4–6 |
| `data/anim/jog.json` | `V2_run/s1` (Seedance 1 pro fast 480p), frames 33–56 | 8 | 1 cycle of 10.7 frames; footDownL k0–3, R k5–7 |
| `data/anim/idle.json` | `V1_idle/s2` (Seedance, front, static camera), every 2nd frame | 6 | best 28-frame loop; `cycle_s` 2.33; head look-around, small sway |

To re-lift, re-validate and redraw every clip without fal spend, run `tools/anim/clips.sh`. It also records the
exact options used for each clip. Add a line there for every new clip.

## One-shot clips (D/clips-outfield)

| clip | take | how |
|---|---|---|
| `sprint` | `V3_sprint/s2` (Seedance) | cycle, 8 keys, 9.1-frame period |
| `shot` | `V4_shot/s1` (Seedance) f31–39 | oneshot, `--event contact=36:L --event windup=34` |
| `pass` | `V5_pass/h2` (Hailuo) f25–34 | oneshot segment + `splice.py specs/pass.json` (hipR external rotation hand-added) |
| `slide` | `V6_slide/k2` (Kling 2.1) f9–33 odd frames | `--ground-body --retime 9:0,17:5,25:6,33:10` → 11 keys = 0.95 s tuning |
| `header` | `V7_header/s2` f6–16 | segment + `splice.py specs/header.json` (crouch, head snap, landing hand-keyed) → `manual` |
| `fall` | `V12_fall/s1` f12–16 + f46–56 | two segments (`--no-body-flip`) + `splice.py specs/fall.json` (trip hand-keyed) → `manual` |

**New options**

- `lift.py --retime "src:key,..."` maps source frames to output keys piecewise-linearly, so the clip length matches the tuning duration.
- `lift.py --event` takes `contact=F:L|R`, `windup=F`, `apex=F`, `getup=F` or `ground=F0-F1`, all as source frames.
- `lift.py --ground-body` puts the lowest body primitive on the ground (for slides and falls).
- `lift.py --no-body-flip` is for face-down frames.
- Hinges are always clamped to the validator range.
- `splice.py <spec>`:
  - per-key entries are `{seg, key}` (a fractional key is slerped), `{rest}` or `{mix:[i,j], t}`;
  - each entry can also carry `add`/`set` joint Euler offsets and `lift_rp`;
  - `events` overrides the automatic contacts.
  - It writes the clip plus `<take>/lift_<name>.json` for `sheet.py`. For hand keys the sheet's source columns show the nearest real key.

**Lessons**

- Seedance adds a pitch or stadium if the prompt sounds like football, which breaks the masks. Say "plain light-grey studio background throughout".
- Only Kling did a feet-first slide; Seedance does a head-first dive.
- Hailuo's sprint turned to 3/4 at once.
- Video models do not do headers: they catch the ball, or hop.

## Keeper, set-piece and celebration clips (D/clips-keeper-setpiece)

| clip | take | how |
|---|---|---|
| `dive` | `V8_dive/k1` (Kling 2.1, front) f8–38 step 2 | planar segment (`--heading camT --calib 0 --no-body-flip`) + `splice.py specs/dive.json`: retimed to 13 keys, both arms hand-keyed overhead, hand `lift_rp` flight profile, root dx/dy 0 |
| `gk_catch` | `V9_catch_throw/h1` (Hailuo) f3–13 step 2 | hybrid segment (legs/head) + hand-keyed arms → `manual` |
| `gk_throw` | `V9_catch_throw/h1` f45–63 | hand-keyed key by key from the frames → `manual` |
| `gk_shuffle` | `V13_shuffle/s2` (Seedance, tracked) f8–40 step 2 | cycle, 8 keys, 14.3-frame period, planar, `--cycle-m 0.9` |
| `throwin` | `V10_throwin/h2` (Hailuo, profile) f4–52 step 3 | planar segment + `splice.py specs/throwin.json` (windup deepened, f31–40 ball drop skipped) |
| `celeb_run` | `V11_celeb_run/h2` (Hailuo, 3/4, tracked) f20–37 | cycle segment (arms/trunk) + legs/pelvis from `data/anim/run.json`, spliced as a phase loop |
| `celeb_kneeslide` | `V11_kneeslide/h1` (Hailuo, 3/4) f2–38 step 3 | hybrid `--ground-body --retime 2:0,38:29` segment + hand-keyed legs after the drop → `manual` |

**New tools/options**

- `calibframe.py <take> --sheet <locked sheet> --box x0,y0,x1,y1` writes `frames/f000.png` + `masks/f000.png` from a design-sheet
  figure (scaled to the take's figure height). Use it when frame 1 is not the rest pose (keeper clips start in the ready crouch):
  pose it with `pose.mjs --frames 0` and lift with `--calib 0`. The keeper box on `I6_keeper_sheet.png` (front figure) is
  `1020,200,1600,1530`.
- `lift.py --calib-from <take>/lift_<name>.json` reuses another lift's calibration rotations. They live in the character frame,
  so a front-view rest frame can calibrate a clip with another heading.
- `splice.py` spec `"phase": {"cycleLength_m": 4.0 | "cycle_s": s, "footDown": {...}}` writes a phase-driven loop instead of a
  one-shot (used for `celeb_run`).
- `validate.mjs` checks `dive` (keeper.diveTime_s + diveGround_s) and `celeb_kneeslide` (match.goalFreeze_s) lengths.

**Lessons**

- Kling 2.1 is the only model that gave a real lateral dive (horizontal body, arms leading). Hailuo jumped up and fell on its
  back toward the wrong side; it is kept at `V8_dive/h1` only as a mirror-able fallback.
- Even when the body lift is good, SAM loses arms in depth on front views (folded right arm in the dive, the catch cradle):
  hand-key the arms and keep the video's trunk and legs.
- A body that turns 90° during the action (keeper throw) cannot be lifted with one heading. Hand-key it in the action's own
  facing frame.
- Legs of a 3/4 run toward the camera are ambiguous (SAM's own 2D swaps them); reuse a side-view cycle for the legs.
- Neither throw-in take had a clean overhead release (s1 turned to the camera, h2 lowered the ball and pushed it). The windup
  and follow-through are good; splice across the bad frames.
- Seedance hallucinated a stadium for "celebrates a goal"; with "empty plain studio, no stadium, no grass" Hailuo stayed clean.

## Step by step (one new clip, about $0.25–0.6)

Before any paid step, run `node tools/fal/fal.mjs ledger`.

### 1. Video: gen.mjs

```
node tools/anim/gen.mjs --clip V4_shot --take h1 --image ref/locked/I4s_firstframe_side.png \
     --model hailuo02 --dur 6 --camera fixed --prompt "The cartoon footballer ... (motion only)"
```

- Pick the first frame from `ref/locked/`:
  - `I4s_firstframe_side.png`: pure profile facing left, for side clips. It is a crop of the I4 sheet.
  - `I4v_firstframe_34side.png`: 3/4 view.
  - `I4f_firstframe_front.png`: front.
  - `I6v_firstframe_keeper_ready.png`: keeper.
- `--camera track` (default) appends the "camera tracks sideways… plain grey… full body" framing; use it for
  locomotion. `--camera fixed` uses a locked-off camera, for one-shots and idles. Write only the motion yourself.
- Models and prices (checked 2026-12-06 with `fal.mjs info`):

  | `--model` | endpoint | price |
  |---|---|---|
  | `hailuo02` | hailuo-02 512P | $0.104 per 6 s |
  | `seedance-fast` | seedance v1 pro fast 480p | ≈ $0.05 per 5 s |
  | `seedance-fast-720` | seedance v1 pro fast 720p | ≈ $0.11 per 5 s |
  | `hailuo02-768` | hailuo-02 768P | ≈ $0.27 per 6 s |
  | `kling21` | kling v2.1 | $0.28 per 5 s |

- A take label can never be reused: the script refuses it if the label is already in the ledger. Never resubmit
  an ambiguous job.
- What worked:
  - **Seedance fast** stays strictly in profile and is the cheapest; its cadence is slower (jog).
  - **Hailuo** gives a faster run, but the body slowly turns toward the camera after about 3 s. Use the first
    cycles only.
  - The first idle take (Hailuo, 3/4) drifted into a wide stance with the arms reaching forward, so it was rejected.
  - The second idle take (Seedance, front, prompt "both feet stay planted… ends in the same pose") was clean.

### 2. Frames: frames.sh

```
tools/anim/frames.sh assets/gen/anim/V4_shot/V4_shot_h1.mp4 assets/gen/anim/V4_shot/h1
```

- Writes 12 fps PNGs **numbered from f001**, cropped to the union of the figure's bbox plus 12%.
- Writes `masks/` with the figure in white. The background is the flat grey, estimated from the border, and the
  floor shadow is removed.
- `frames/crop.json` warns if the figure touches the frame edge.
- **Look at the frames.** Make a strip with any image tool, or run sheet.py later.

### 3. Choose frames (free): silcycle.py

```
python3 tools/anim/silcycle.py assets/gen/anim/V2_run/h1 --from 8 --pmin 5 --pmax 14
```

For locomotion this prints the silhouette period and start. Pose about 2 cycles plus 2 frames. Pose the standing
frame `1` as well: it is used for `--calib`. For one-shots, pose the action window. For idles, pose every 2nd
frame.

### 4. Pose: pose.mjs

```
node tools/anim/pose.mjs assets/gen/anim/V2_run/h1 --frames 1,9-27 --dry   # prints the cost
node tools/anim/pose.mjs assets/gen/anim/V2_run/h1 --frames 1,9-27
```

- **Default model: `fal-ai/sam-3/3d-body`.** It returns JSON with 70 named 2D and 3D keypoints (COCO body, feet,
  hands, neck) at $0.02 per frame.
- Its person detector does **not** fire on the vinyl-toy character ("No humans detected"). pose.mjs therefore
  always sends our own figure mask as `mask_url`.
- Frames that are already posed are skipped, so ranges can be extended without paying twice.
- Each frame's `*_1.jpg` is SAM's overlay plus mesh. Glance at a few of them.
- The GLB mesh is deleted to save space.
- `--model dwpose` is the old plan. `fal-ai/dwpose` returns only a rendered skeleton image, which
  `parse_pose.py --dir <take>/pose_dw` decodes into `kp_dw.json` (2D only).
  - The colour table was **verified** on the I4 front frame: each keypoint is a full-intensity dot in
    COLORS[i] in COCO-18 order (nose red 255,0,0, neck 255,85,0, R-shoulder 255,170,0 on the image left in a
    front view, …), and limbs are drawn at 0.6 intensity.
  - **On this character DWPose is unusable.** On the front frame it put the hips on the socks and lost both
    knees, and it collapsed the side view (`assets/gen/anim/_probe/dw_*.png`). Keep it only as a last resort,
    with annotate.html to fix the gaps.

### 5. Lift: lift.py

```
python3 tools/anim/lift.py assets/gen/anim/V2_run/h1 --name run --mode cycle --keys 8 --pmin 6 --pmax 12 \
        --cycle-m 4.0 --heading camL --calib 1 --frames 9-27 --depth planar --reviewer "<who looked>"
```

**`--mode`**

| value | what it does |
|---|---|
| `cycle` | finds the period, with sub-frame refinement; averages all posed cycles phase-aligned; resamples to `--keys`. Key 0 is the left-foot landing (`--phase0 footL`) |
| `loop` | one best loop segment, for idles |
| `oneshot` | every posed frame at 12 fps; `mode: time` |

**`--heading`**

| value | use it for |
|---|---|
| `camL` / `camR` | tracked side-view locomotion moving screen-left or screen-right. In profile the hip line lies along the badly estimated depth axis, so do not derive the facing from it |
| `body` | front or 3/4 clips. Facing comes from the hip and shoulder lines; the clip mean is used in cycle/loop mode and a moving average in oneshot |
| `camT` / `camA` | motion toward or away from the camera |

**`--calib F`**

Frame F must show the character standing in its design pose (frame 1 of every clip). Its rotations are removed
(R ← R·R_calibᵀ), so what is calibrated out is the offsets between the toy and a human fit: arm abduction around the
fat belly, the trunk lean of the fit, and toe-out.

**`--depth`**

| value | when |
|---|---|
| `planar` | **Recommended for side and front clips.** Limbs stay in the image plane at their parent's depth; the torso keeps SAM's depth for yaw and roll. SAM's single-view 3D is unreliable on this toy: on the front idle it explains the short legs as a 60° squat, and in profile it splays the legs ±40° in depth |
| `hybrid` | limb depth = sign(SAM) × √(L²−l²) |
| `3d` | raw SAM. Try it only for clips with real out-of-plane motion: dive, slide, turning celebrations. Check the "front" row of the sheet |

**Other steps**

- **Hinges:** knees and elbows are 1-DOF (rx only) unless `--free-hinges` is set. The hinge axis is blended toward
  the parent's x when the limb is straight and clamped to 20° for legs and 60° for arms. Without this, near-straight
  limbs get ±60° twists from noise.
- **L/R:** the whole body is flipped if the hip/shoulder facing disagrees with the face (nose vs ears). Legs and arms
  are then swapped per frame wherever the swapped labelling is ≥ 40% closer to the previous frame. Swaps are listed
  in the output.
- **Contacts:** a foot is planted if it is within `--contact-h` (0.10 leg) of the ground, or it is the lower foot,
  within 0.25 leg, and sliding backwards relative to the pelvis. The ground is measured per foot, because the far
  foot sits higher in the image. One-key blips are dropped. The result becomes `events.footDownL/R`, in key indices.
- **Root:**
  - `dz` puts the lowest boot on the ground in the rig, plus the measured flight height. Clips retarget angles,
    so the toy's short legs do not matter.
  - `dx`/`dy` come only with `--root fixed`, from the 2D pelvis drift.
  - Tracked clips have no translation; it comes from phase × `cycleLength_m`.
- **Output:**
  - `data/anim/<name>.json` (or `--out`).
  - `lift_<name>.json` holds the debug data per key (source frame, 2D keypoints, contacts, camera basis) for sheet.py.
- **2D-only input** (annotate.html or DWPose) works automatically. It uses planar depth, the torso width is
  synthesised in depth, and side views need `--heading camL/camR`. Tested: the h1 run lifted from 2D only differs
  from the SAM-based clip by 1.8° mean.

### 6. Check: validate.mjs and sheet.py

```
node tools/anim/validate.mjs --all            # or a file list; exit 1 on errors
python3 tools/anim/sheet.py assets/gen/anim/V2_run/h1 data/anim/run.json --gif
```

**validate.mjs**

Errors:
- schema per §4.3: exact joint order, 16×3 rot, root, `fps` 12, `mode`/`loop`, events ranges, `source`
  (`method` is `sam3d+lift`, `dwpose+lift` or `manual`). `cycle_s` is an allowed extension, for idles that are
  phase clips stepped by time.
- FK bone lengths equal the rig's (checks the FK itself).
- a foot more than 0.35 rp below the ground.
- knee rx outside [−165, 8] or elbow rx outside [−8, 165].
- a key-to-key jump over 150° (an Euler flip or L/R swap).
- the source keypoint bone-length range over 0.4 (±20%, §7.3.2).

Warnings:
- a planted foot in the air.
- hip abduction or twist over 45°.
- a step larger than `maxJointDeltaPerFrame` (30°). This is normal for 8-key run cycles: the run hip swings 100°
  in one key.
- an unreviewed clip.

**sheet.py**

Writes `<take>/sheet_<name>.png`. There is one column per key. The rows are:
1. the source frame;
2. the source frame with SAM's 2D skeleton (L = blue, R = orange);
3. the **resulting clip's** FK stick figure seen from the source camera;
4. the clip from the left;
5. the clip from the front, with green dots on planted feet;
6. a crude 13-px silhouette, with its row count, through the game's oblique projection. This is not the renderer.

`--gif` writes `anim_<name>.gif` with the source and the clip side by side, at cycle speed. **Accept a clip only if
rows 1–3 agree key by key**: same leg forward, same arm forward, contacts at the landing frames.

### Manual fallback: annotate.html

Open `tools/anim/annotate.html` (it works from `file://`) and select `<take>/frames/f*.png`.
- You can prefill from `kp.json` or `kp_dw.json`.
- Click the 18 joints in order. You can drag them to move, use ←/→ to change frame, K to key a frame and I to
  interpolate the un-keyed frames.
- Export `kp.json`, place it in the take folder and run lift.py. `source.method` becomes `manual`.

## Clip convention (shared with validate.mjs and the engine animator)

- **Character frame:** +x = the character's right, +y = forward, +z = up. The rest pose is
  `data/tuning/anim.json` `rig.rest_rp` with y = 0. Toe = ankle + (0, 1.2, 0) rp.
- **Rotations:** `rot[j]` = [rx, ry, rz] in degrees, local XYZ: R = Rx·Ry·Rz on column vectors.
  G_j = G_parent·R_j, and p_child = p_j + G_j·(rest_child − rest_j). A joint's rotation moves its children.
- **Signs:**

  | rotation | positive means |
  |---|---|
  | hip rx | thigh forward (flexion) |
  | knee rx | **negative** folds the shin back |
  | shoulder rx | arm forward |
  | elbow rx | forearm bends forward |
  | ankle rx | toe up |
  | pelvis rx | trunk back; **negative** = forward lean |
  | pelvis rz | turn left |
  | left hip ry | negative adducts |

- **Root:** `root` = [dx, dy, dz] rp added to the pelvis rest position.
- **Phase clips:** key k sits at phase k/K. Locomotion advances by distance / `cycleLength_m`; idle advances by
  time / `cycle_s`.
- **Reference FK:** `tools/anim/rig.py` `fk()` in Python and `tools/anim/validate.mjs` `fk()` in JS. They agree to
  1e-4 rp.

## Files

- `gen.mjs`, `frames.sh`, `calibframe.py`, `silcycle.py`, `pose.mjs`, `parse_pose.py`, `lift.py`, `rig.py`, `validate.mjs`,
  `sheet.py`, `annotate.html`, `clips.sh`.
- Raw data lives in `assets/gen/anim/<CLIP>/`: `<take>.mp4`, `<take>.json` (the fal record), `takes.jsonl` (every
  prompt) and the `<take>/` work folder.
- `assets/gen/anim/_probe/` holds the DWPose and SAM probe images used to choose the pose model.

## Design-fixer pass (D/design-fixer)

- **Rig:** `data/anim/_rig.json` overrides the rest pose of `data/tuning/anim.json`: D-CD3, head top 12.8. It also
  adds `armReach` (the forearm grows by up to 0.8 rp when it points up) and `figureDepthScale` 0.5, which validate,
  rast13 and sheet use for their row counts. See docs/design/character.md §8.
- **`locofix.py`** runs after the lift of run/jog/sprint (`loco` in clips.sh). It symmetrizes the cycle, scales the
  trunk lean by 0.35 while the legs and head keep their world orientation, re-grounds the stance keys, clamps the
  bounce to 0.6 rp and keeps the pelvis at or above 4.5. It sets footDown to the landing key only (+1). With
  `--cycle-m auto` it uses the stance-consistent cycle length. A report goes to `<take>/locofix_<clip>.json`.
- **`validate.mjs`** adds:
  - a row budget per key in S/N/E: an extent above 13.6 px is an error, and below 11.4 px is an error for
    locomotion clips;
  - armReach-aware bone checks;
  - `--all` skips files whose names start with `_`.
- **`splice.py`** adds:
  - `copy: {clip, key, joints, root}`, which takes joints (and root dz) live from another clip;
  - `root_xy`, which overrides the segment's root dx/dy.
- **`specs/gen/*.py`** generate the hand-keyed specs (`clips.sh` runs them before splice):
  - `shot_spec.py`: windup/contact legs, with the plant leg solved by sagittal IK;
  - `gk_catch_spec.py`: ready stance and gloves on the ball;
  - `throwin_spec.py`: symmetric hands from `armsolve.py`, release at k4;
  - `kneeslide_spec.py`: run.json run-in, transition keys, kneel with shins flat and plantar-flexed feet.
