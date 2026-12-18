// debug-tune.js — DEBUG SETTINGS model (owner request, `?debug=true`): slider definitions over
// the REAL tuning paths in T, live overrides of T, localStorage persistence and the JSON
// export / import patch. Pure (no DOM): the screen is view/debug-menu.js, the developer tool
// that writes an exported patch into data/tuning/*.json is tools/data/apply-tune.mjs.
//
//   const dt = createDebugTune(T, { storage });   // captures the base (shipped) values of T, loads 'su.debugTune'
//   dt.set(path, v) / dt.reset(path) / dt.resetAll()      // T changes in place at once
//   dt.suspend(on)                                        // online: T back to the shipped values (determinism)
//   dt.buildPatch()  → export object (below);  dt.importPatch(obj) → { applied, skipped }
//   retuneSim(ctx)                                        // refresh a sim context's cached params after a change
//
// Patch format (same nesting as tools/qa SU_TUNE_PATCH: tuning file → path; arrays are written
// whole, so tuning.deepMerge(raw, patch) applies it too):
//   { "format": "soccer-united-tune", "version": 1, "date": ISO, "changes": n,
//     "_changes": ["gameplay.player.topSpeed_mps: 11.05 -> 12.5", …],     // readable summary
//     "gameplay": { "player": { "topSpeed_mps": 12.5 } }, "ai": { … },
//     "ballOpts": { "speed": 1.1, … } }                                     // only when BALL PHYSICS ≠ 1
//
// Policy (documented in the report / D-DEBUG): overrides exist only with ?debug (this module is
// not loaded otherwise, so a saved 'su.debugTune' does nothing without the flag), and they are
// suspended in online rooms (both peers must run identical T; the guest's tuning hash would differ).

import { get, set, TUNING_FILES } from './tuning.js';
import { makeBallParams } from '../engine/physics/ball.js';
import { makeSeparationParams } from '../engine/physics/kinematic.js';

export const DEBUG_KEY = 'su.debugTune';
export const PATCH_FORMAT = 'soccer-united-tune';
export const PATCH_VERSION = 1;
/** Top-level keys of an export that are not tuning files. */
export const META_KEYS = new Set(['format', 'version', 'date', 'changes', 'note', 'ballOpts']);

/** ?debug=true / ?debug=1 / ?debug (main.js parseParams flag: anything but 0 / false). */
export function debugEnabled(params) {
  if (!params) return false;
  if (typeof params.debug === 'boolean') return params.debug;
  const v = params.raw?.debug;
  return v != null && v !== '0' && v !== 'false';
}

// ---------------------------------------------------------------------------
// Derived values (shown as info lines; SLIDE DISTANCE is also a slider)
// ---------------------------------------------------------------------------
/**
 * Slide tackle ground covered (m), stepped like actions.stepActs: v0 = max(v, slideMinV) + boost,
 * −decel·dt per 60 Hz tick for slideDuration_s, then the knock-down drift (× 0.85 per tick).
 */
export function slideDistance(T, v = 0) {
  const Tk = T.gameplay.tackle, dt = 1 / (T.gameplay.sim?.rate_hz ?? 60);
  let s = (v > Tk.slideMinV_mps ? v : Tk.slideMinV_mps) + Tk.slideBoost_mps, x = 0, t = 0;
  for (let i = 0; i < 600; i++) {
    t += dt; s = Math.max(0, s - Tk.slideDecel_mps2 * dt); x += s * dt;
    if (t >= Tk.slideDuration_s) break;
  }
  for (let i = 0; i < 120; i++) { s *= 0.85; x += s * dt; }
  return x;
}
/** Top speed (m/s) of a player with speed attribute a (kinematic.makeMoverParams, normal pitch). */
export function topSpeed(T, a = 5) {
  const pl = T.gameplay.player;
  return pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * a);
}

// ---------------------------------------------------------------------------
// Pages and sliders. path: dotted path in T ('$LV' = the current difficulty level);
// unit: shown after the value; help: one line (≤ 50 chars). Derived rows have get/set.
// ---------------------------------------------------------------------------
const S = (path, label, min, max, step, unit = '', help = '') => ({ path, label, min, max, step, unit, help });

export const DEBUG_PAGES = [
  { id: 'players', title: 'PLAYERS', rows: [
    S('gameplay.player.topSpeed_mps', 'RUN SPEED BASE', 6, 16, 0.05, 'M/S', 'TOP SPEED BEFORE THE SPEED ATTRIBUTE'),
    S('gameplay.player.speedAttrBase', 'SPEED ATTR BASE', 0.5, 1.2, 0.01, 'X', 'TOP = BASE X (ATTR BASE + PER PT X ATTR)'),
    S('gameplay.player.speedAttrPerPoint', 'SPEED PER ATTR PT', 0, 0.08, 0.005, 'X', 'HOW MUCH FAST PLAYERS BEAT SLOW ONES'),
    S('gameplay.player.withBallMul', 'SPEED WITH BALL', 0.6, 1.1, 0.01, 'X', 'TOP SPEED WHILE DRIBBLING'),
    S('gameplay.player.accel_mps2', 'ACCELERATION', 10, 80, 0.1, 'M/S2', 'HOW FAST PLAYERS REACH TOP SPEED'),
    S('gameplay.player.decel_mps2', 'BRAKING', 10, 100, 0.1, 'M/S2', 'HOW FAST PLAYERS STOP'),
    S('gameplay.player.turnRateNoBall_degps', 'TURN RATE', 180, 1800, 20, 'DEG/S', 'TURNING WITHOUT THE BALL'),
    S('gameplay.player.turnRateBall_degps', 'TURN WITH BALL', 120, 1440, 20, 'DEG/S', 'TURNING WHILE DRIBBLING'),
    S('gameplay.player.reverseSpeedMul', 'U-TURN SPEED', 0.2, 1, 0.05, 'X', 'SPEED KEPT ON A SHARP REVERSE'),
    S('gameplay.player.stamina.drainSprint_perMin', 'STAMINA DRAIN', 0, 0.06, 0.001, '/MIN', 'STAMINA LOST PER GAME MINUTE SPRINTING'),
    S('gameplay.player.stamina.minSpeedMul', 'TIRED SPEED', 0.6, 1, 0.01, 'X', 'TOP SPEED WITH NO STAMINA LEFT'),
    S('gameplay.dribble.leadTop_m', 'DRIBBLE TOUCH', 0.4, 2, 0.05, 'M', 'BALL AHEAD OF THE FEET AT FULL RUN'),
    S('gameplay.dribble.stiffness_hz', 'BALL CONTROL', 4, 30, 0.5, 'HZ', 'HOW TIGHTLY THE BALL FOLLOWS THE FEET'),
    S('gameplay.dribble.trapRelSpeed_mps', 'FIRST TOUCH', 5, 30, 0.5, 'M/S', 'FASTEST BALL A PLAYER CAN TRAP'),
  ], info: (T) => `TOP SPEED: ATTR 1 ${topSpeed(T, 1).toFixed(2)}  ATTR 5 ${topSpeed(T, 5).toFixed(2)}  ATTR 10 ${topSpeed(T, 10).toFixed(2)} M/S` },

  { id: 'shoot', title: 'SHOOTING / PASSING', rows: [
    S('gameplay.kicks.shot.vxy_mps.0', 'SHOT POWER MIN', 12, 45, 0.5, 'M/S', 'SHOT SPEED AT THE SHORTEST HOLD'),
    S('gameplay.kicks.shot.vxy_mps.1', 'SHOT POWER MAX', 15, 55, 0.5, 'M/S', 'SHOT SPEED AT FULL POWER'),
    S('gameplay.kicks.shot.vz_mps.1', 'SHOT LIFT MAX', 0, 10, 0.1, 'M/S', 'UPWARD SPEED OF A FULL-POWER SHOT'),
    S('gameplay.kicks.shot.attrPerPoint', 'SHOOTING ATTR', 0, 0.1, 0.005, 'X', 'SHOT SPEED GAINED PER SHOOTING POINT'),
    S('gameplay.kicks.shot.humanSpread_deg.0', 'SHOT ERROR LOW PWR', 0, 8, 0.1, 'DEG', 'AIM SPREAD OF A SOFT HUMAN SHOT'),
    S('gameplay.kicks.shot.humanSpread_deg.1', 'SHOT ERROR FULL', 0, 10, 0.1, 'DEG', 'AIM SPREAD OF A FULL-POWER HUMAN SHOT'),
    S('gameplay.controls.holdMax_s', 'POWER HOLD TIME', 0.2, 1.5, 0.05, 'S', 'HOLD FIRE THIS LONG FOR FULL POWER'),
    S('gameplay.kicks.pass.human.v0Base_mps', 'PASS SPEED BASE', 6, 25, 0.5, 'M/S', 'TAP PASS SPEED = BASE + PER M X DISTANCE'),
    S('gameplay.kicks.pass.human.v0PerM', 'PASS SPEED PER M', 0, 1.2, 0.05, '/M', 'EXTRA PASS SPEED PER METRE OF DISTANCE'),
    S('gameplay.kicks.pass.human.v0Max_mps', 'PASS SPEED MAX', 15, 45, 0.5, 'M/S', 'FASTEST TAP PASS'),
    S('gameplay.kicks.strongPass.vxy_mps.1', 'STRONG PASS MAX', 20, 50, 0.5, 'M/S', 'HELD PASS AWAY FROM GOAL, FULL POWER'),
    S('gameplay.aftertouch.gestureLobVz_mps.1', 'LOB LOFT', 3, 15, 0.5, 'M/S', 'UPWARD SPEED OF A BACK-GESTURE LOB'),
    S('gameplay.aftertouch.gestureSpin', 'CURL GESTURE', 0, 1, 0.05, 'X', 'SPIN FROM A SIDE GESTURE AFTER THE KICK'),
    S('gameplay.aftertouch.curlRate_hz', 'AFTERTOUCH CURL', 0, 15, 0.5, 'HZ', 'SPIN ADDED WHILE HOLDING A SIDE'),
  ], info: (T) => {
    const h = T.gameplay.kicks.pass.human, p20 = Math.min(h.v0Max_mps, Math.max(h.v0Min_mps, h.v0Base_mps + h.v0PerM * 20));
    const sh = T.gameplay.kicks.shot, full = sh.vxy_mps[1] * (sh.attrBase + sh.attrPerPoint * 5);
    return `20 M PASS ${p20.toFixed(1)} M/S   FULL SHOT (ATTR 5) ${full.toFixed(1)} M/S`;
  } },

  { id: 'tackles', title: 'TACKLES', rows: [
    { id: 'slideDist', label: 'SLIDE DISTANCE', min: 2, max: 16, step: 0.1, unit: 'M', help: 'FROM STANDING (SETS SLIDE BOOST)',
      get: (T) => slideDistance(T, 0),
      set: (T, v) => [['gameplay.tackle.slideBoost_mps', solveBoost(T, v)]] },
    S('gameplay.tackle.slideBoost_mps', 'SLIDE BOOST', 0, 15, 0.25, 'M/S', 'SLIDE START SPEED = MAX(RUN, MIN) + BOOST'),
    S('gameplay.tackle.slideMinV_mps', 'SLIDE MIN SPEED', 0, 12, 0.25, 'M/S', 'RUN SPEED ASSUMED FROM A STANDSTILL'),
    S('gameplay.tackle.slideDecel_mps2', 'SLIDE BRAKING', 0, 30, 0.5, 'M/S2', 'HOW FAST THE SLIDE LOSES SPEED'),
    S('gameplay.tackle.slideDuration_s', 'SLIDE DURATION', 0.2, 1.5, 0.05, 'S', 'TIME ON THE GROUND SLIDING'),
    S('gameplay.tackle.downTime_s', 'GET-UP TIME', 0.1, 1.5, 0.05, 'S', 'TIME DOWN AFTER THE SLIDE'),
    S('gameplay.tackle.autoStealRange_m', 'STAND TACKLE REACH', 0.2, 2, 0.05, 'M', 'RANGE OF THE AUTOMATIC STANDING STEAL'),
    S('gameplay.tackle.autoStealBase', 'STAND STEAL CHANCE', 0, 0.5, 0.01, '', 'STEAL CHANCE PER TRY (+ PER TACKLING PT)'),
    S('gameplay.tackle.foulBase', 'SLIDE FOUL CHANCE', 0, 1, 0.01, '', 'BASE FOUL CHANCE OF A SLIDE THAT HITS'),
    S('gameplay.tackle.chBase', 'CHARGE FOUL CHANCE', 0, 1, 0.01, '', 'BASE FOUL CHANCE OF A RUNNING CHARGE'),
    { id: 'referee', label: 'REFEREE STRICTNESS', min: 0.3, max: 2.5, step: 0.05, unit: 'X', help: 'ALL 3 REFEREES (LENIENT / NORMAL / STRICT)',
      get: (T) => T.gameplay.tackle.refereeMul[1],
      set: (T, v, base) => {
        const b = get(base, 'gameplay.tackle.refereeMul');
        return b.map((x, i) => [`gameplay.tackle.refereeMul.${i}`, Math.round(x * v / b[1] * 1000) / 1000]);
      } },
    S('gameplay.tackle.yellowSeverity', 'YELLOW THRESHOLD', 0.3, 3, 0.05, '', 'FOUL SEVERITY FOR A YELLOW (MORE = FEWER)'),
    S('gameplay.tackle.redSeverity', 'RED THRESHOLD', 0.5, 4, 0.05, '', 'FOUL SEVERITY FOR A RED (MORE = FEWER)'),
    S('gameplay.cards.spaP', 'TACTICAL YELLOW', 0, 1, 0.05, '', 'CHANCE OF A YELLOW FOR STOPPING AN ATTACK'),
  ], info: (T) => `SLIDE: STANDING ${slideDistance(T, 0).toFixed(1)} M   AT TOP SPEED ${slideDistance(T, topSpeed(T, 7)).toFixed(1)} M` },

  { id: 'keepers', title: 'KEEPERS', rows: [
    S('gameplay.keeper.diveReach_m', 'DIVE REACH', 1, 5, 0.1, 'M', 'HOW FAR TO THE SIDE A DIVE REACHES'),
    S('gameplay.keeper.diveSpeed_mps', 'DIVE SPEED', 3, 16, 0.25, 'M/S', ''),
    S('gameplay.keeper.diveTime_s', 'DIVE TIME', 0.2, 1.2, 0.05, 'S', 'TIME IN THE AIR'),
    S('gameplay.keeper.bodyReach_m', 'BODY REACH', 0.4, 2, 0.05, 'M', 'SAVES WITHOUT DIVING'),
    S('gameplay.keeper.jumpCatchZ_m', 'JUMP HEIGHT', 2, 3.6, 0.05, 'M', 'HIGHEST BALL A KEEPER CAN CATCH'),
    S('gameplay.keeper.reactionMul', 'REACTION X', 0.2, 2, 0.05, 'X', 'ALL KEEPERS (LESS = FASTER)'),
    S('ai.levels.$LV.keeperReaction_s', 'REACTION (LEVEL)', 0.02, 0.6, 0.01, 'S', 'REACTION TIME AT THIS DIFFICULTY'),
    S('gameplay.keeper.catchBase', 'CATCH SKILL', 0.3, 1.5, 0.05, '', 'CATCH INSTEAD OF PARRY (MORE = SAFER)'),
    S('gameplay.keeper.reflexSaveP', 'REFLEX SAVE', 0, 1, 0.05, '', 'CHANCE TO STOP A SHOT INSIDE THE REFLEX WINDOW'),
    S('ai.keeper.diveErr_m', 'DIVE ERROR', 0, 4, 0.1, 'M', 'HOW WRONG A DIVE CAN BE AIMED'),
    S('ai.keeper.readErr_m', 'SHOT MISREAD', 0, 4, 0.1, 'M', 'HOW WRONG HE READS WHERE A SHOT CROSSES'),
    S('ai.keeper.diveParallelPen_m', 'DIVE PARALLEL', 0, 2, 0.05, 'M', 'HIGHER: DIVES MORE ALONG THE GOAL LINE'),
    S('gameplay.keeper.moveSpeed_mps', 'KEEPER RUN SPEED', 3, 12, 0.25, 'M/S', 'POSITIONING SPEED ON THE LINE'),
    S('gameplay.keeper.rushDist_m', 'RUSH OUT DISTANCE', 0, 30, 0.5, 'M', 'CARRIER THIS CLOSE: THE KEEPER COMES OUT'),
  ], info: (T) => `KEEPER REACH: BODY ${T.gameplay.keeper.bodyReach_m.toFixed(2)} + DIVE ${T.gameplay.keeper.diveReach_m.toFixed(2)} M` },
  { id: 'cpu', title: 'CPU / AI', rows: [
    S('ai.levels.$LV.cpuSpeedMul', 'CPU SPEED', 0.8, 1.2, 0.01, 'X', 'CPU PLAYERS TOP SPEED'),
    S('ai.levels.$LV.decisionInterval_s', 'DECISION INTERVAL', 0.05, 0.6, 0.01, 'S', 'HOW OFTEN THE CPU RETHINKS (LESS = SHARPER)'),
    S('ai.levels.$LV.decisionNoise', 'DECISION NOISE', 0, 0.1, 0.005, '', 'RANDOMNESS IN CPU CHOICES'),
    S('ai.levels.$LV.aimSigma_deg', 'CPU SHOT ERROR', 0, 8, 0.1, 'DEG', ''),
    S('ai.levels.$LV.passSigma_deg', 'CPU PASS ERROR', 0, 8, 0.1, 'DEG', ''),
    S('ai.levels.$LV.stealMul', 'CPU TACKLING', 0, 3, 0.05, 'X', 'CPU STANDING STEAL STRENGTH'),
    S('ai.levels.$LV.slideRate_perS', 'CPU SLIDE RATE', 0, 10, 0.1, '/S', 'HOW EAGERLY THE CPU SLIDES IN'),
    S('ai.levels.$LV.jockey_m', 'CPU JOCKEY DIST', 0, 4, 0.1, 'M', 'HOW CLOSE THE CPU STANDS OFF THE CARRIER'),
    S('ai.levels.$LV.challengeCommit', 'CPU COMMIT', 0, 1, 0.05, '', 'HOW OFTEN THE CPU GOES FOR THE BALL'),
    S('ai.roles.pressRange_m', 'PRESS RANGE', 2, 20, 0.5, 'M', 'CPU PRESSES A CARRIER THIS CLOSE (ALL LEVELS)'),
    S('ai.carrier.shootRange_m', 'SHOOT RANGE', 15, 60, 1, 'M', 'CPU CONSIDERS SHOOTING FROM HERE'),
    S('ai.carrier.alwaysShoot_m', 'ALWAYS SHOOT INSIDE', 0, 25, 0.5, 'M', 'CPU SHOOTS ANYWAY THIS CLOSE TO GOAL'),
    S('ai.utility.shootMul', 'SHOT WILLINGNESS', 0.5, 1.5, 0.002, 'X', 'SHOOT VS PASS PREFERENCE'),
  ], info: (T) => `LEVEL ROWS EDIT ${String(T.options?.difficulty || 'normal').toUpperCase()} (OPTIONS > DIFFICULTY)` },

  { id: 'ball', title: 'BALL PHYSICS', link: { label: 'BALL MULTIPLIERS', to: 'ball', help: 'OPTIONS > BALL PHYSICS (X1 SLIDERS, PREVIEW)' }, rows: [
    S('gameplay.ball.gravity_mps2', 'GRAVITY', 6, 20, 0.1, 'M/S2', 'HIGH BALLS COME DOWN SOONER'),
    S('gameplay.ball.airDrag', 'AIR DRAG', 0, 0.03, 0.0005, '', 'LONG BALLS SLOW DOWN IN FLIGHT'),
    S('gameplay.ball.rollLinear_hz', 'ROLL FRICTION', 0, 1, 0.01, 'HZ', 'ROLLING SLOWDOWN PROPORTIONAL TO SPEED'),
    S('gameplay.ball.rollConst_mps2', 'GRASS DRAG', 0, 3, 0.05, 'M/S2', 'CONSTANT ROLLING SLOWDOWN'),
    S('gameplay.ball.bounceZ', 'BOUNCE', 0.1, 0.9, 0.01, '', 'HEIGHT KEPT ON A BOUNCE'),
    S('gameplay.ball.bounceXY', 'BOUNCE GRIP', 0.3, 1, 0.01, '', 'GROUND SPEED KEPT ON A BOUNCE'),
    S('gameplay.ball.curlAccel_mps2', 'CURL STRENGTH', 0, 40, 0.5, 'M/S2', 'SIDEWAYS BEND OF A SPINNING BALL'),
    S('gameplay.ball.spinDecayAir_s', 'SPIN LIFE', 0.2, 4, 0.1, 'S', 'HOW LONG SPIN LASTS IN THE AIR'),
    S('gameplay.ball.playerRestitution', 'BOUNCE OFF BODY', 0, 1, 0.05, '', 'BALL BOUNCING OFF PLAYERS'),
    S('gameplay.dribble.trapRcvBonus_mps', 'RECEIVER TRAP BONUS', 0, 20, 0.5, 'M/S', 'INTENDED RECEIVER TRAPS FASTER BALLS'),
    // U11 (D-U11-recv-1): reception reach of the last toucher's team-mates (opponents keep dribble.trapDist_m)
    S('gameplay.dribble.trapMateDist_m', 'MATE TRAP REACH', 0.5, 2, 0.05, 'M', 'TEAM-MATES TAKE A LOOSE BALL THIS CLOSE'),
    S('gameplay.dribble.trapRcvDist_m', 'RECEIVER REACH', 0.5, 2.5, 0.05, 'M', 'THE INTENDED RECEIVER TAKES IT THIS CLOSE'),
    S('gameplay.dribble.trapMateMaxZ_m', 'MATE TRAP HEIGHT', 0.3, 1.5, 0.05, 'M', 'TEAM-MATES CONTROL A BALL UP TO THIS HIGH'),
  ], info: null },   // the screen draws the ball preview numbers (view/ball-physics.js ballPreview)

  // U11 (game/conditions.js): per-surface multipliers (gameplay.json pitchTypes) and the wind model
  { id: 'surfaces', title: 'PITCH + WEATHER', rows: [
    S('gameplay.pitchTypes.wet.rollMul', 'WET ROLL FRICTION', 0.3, 1.5, 0.05, 'X', 'BELOW 1: THE BALL SKIDS ON'),
    S('gameplay.pitchTypes.wet.bounceMul', 'WET BOUNCE', 0.3, 1.5, 0.05, 'X', 'BOUNCE HEIGHT ON A WET PITCH'),
    S('gameplay.pitchTypes.wet.accelMul', 'WET GRIP', 0.5, 1, 0.05, 'X', 'PLAYER ACCELERATION / BRAKING'),
    S('gameplay.pitchTypes.snow.rollMul', 'SNOW ROLL FRICTION', 0.5, 3, 0.05, 'X', 'ABOVE 1: THE BALL STOPS SOONER'),
    S('gameplay.pitchTypes.snow.bounceMul', 'SNOW BOUNCE', 0.2, 1.2, 0.05, 'X', ''),
    S('gameplay.pitchTypes.snow.accelMul', 'SNOW GRIP', 0.5, 1, 0.05, 'X', 'PLAYER ACCELERATION / BRAKING'),
    S('gameplay.pitchTypes.snow.speedMul', 'SNOW RUN SPEED', 0.7, 1, 0.01, 'X', 'PLAYER TOP SPEED'),
    S('gameplay.pitchTypes.hard.rollMul', 'DRY ROLL FRICTION', 0.3, 1.5, 0.05, 'X', ''),
    S('gameplay.pitchTypes.hard.bounceMul', 'DRY BOUNCE', 0.8, 1.8, 0.05, 'X', 'HARD GROUND: HIGHER BOUNCES'),
    S('gameplay.pitchTypes.muddy.rollMul', 'MUD ROLL FRICTION', 0.5, 3, 0.05, 'X', 'WHOLE MUDDY PITCH'),
    S('gameplay.pitchTypes.muddy.mud.rollMul', 'MUD PATCH FRICTION', 1, 5, 0.1, 'X', 'CENTRE + GOALMOUTH PATCHES (ON TOP)'),
    S('gameplay.conditions.wind.lowMul', 'WIND AT GROUND', 0, 1, 0.05, 'X', 'WIND ON A LOW BALL VS A HIGH ONE'),
    S('gameplay.conditions.wind.refHeight_m', 'WIND FULL HEIGHT', 0.5, 10, 0.25, 'M', 'FULL WIND FROM THIS HEIGHT UP'),
  ], info: null },

  // U9 (D-U9-1..3): charge bars, the new passes and the switch score
  { id: 'controls', title: 'BARS + SWITCH', rows: [   // U9 (D-U9-1/2); the rest of controls / shotBar / loftPass / thruPass in gameplay.json
    S('gameplay.controls.barTime_s', 'BAR FILL TIME', 0.3, 2, 0.05, 'S', 'LOFT / THROUGH BAR: EMPTY TO FULL'),
    S('gameplay.controls.shotBarTime_s', 'SHOT BAR FILL', 0.2, 2, 0.05, 'S', 'SHOOT BAR: EMPTY TO FULL (U22)'),
    S('gameplay.controls.barHoldFull_s', 'BAR AUTO KICK', 0, 1, 0.05, 'S', 'KICKS BY ITSELF THIS LONG AFTER FULL'),
    S('gameplay.kicks.shotBar.vz_mps.1', 'SHOT HEIGHT FULL', 3, 16, 0.25, 'M/S', 'LAUNCH VZ OF A FULL-BAR SHOT'),
    S('gameplay.kicks.shotBar.vzExp', 'SHOT HEIGHT CURVE', 0.5, 3, 0.1, '', 'HIGHER = LOW SHOTS LONGER ON THE BAR'),
    S('gameplay.kicks.shotBar.vxy_mps.1', 'SHOT SPEED FULL', 12, 45, 0.5, 'M/S', ''),
    S('gameplay.kicks.pass.human.arrive_mps', 'SHORT PASS ARRIVE', 4, 25, 0.5, 'M/S', 'SPEED AT THE MATE\'S FEET'),
    S('gameplay.controls.passCone_deg', 'SHORT PASS CONE', 15, 90, 1, 'DEG', 'TARGET MATES WITHIN THIS OF THE STICK'),
    S('gameplay.kicks.loftPass.dist_m.0', 'LOFT DIST EMPTY', 5, 40, 0.5, 'M', 'LOFTED PASS LANDING, BAR EMPTY'),
    S('gameplay.kicks.loftPass.dist_m.1', 'LOFT DIST FULL', 20, 80, 0.5, 'M', 'LOFTED PASS LANDING, BAR FULL'),
    S('gameplay.kicks.thruPass.ahead_m.1', 'THROUGH LEAD FULL', 4, 40, 0.5, 'M', 'HOW FAR AHEAD OF THE RUNNER, BAR FULL'),
    S('ai.switching.goalSide_s', 'SWITCH GOAL-SIDE', 0, 2, 0.05, 'S', 'PREFER MATES BETWEEN BALL AND OUR GOAL'),
    S('ai.switching.behind_sPerM', 'SWITCH BEHIND PLAY', 0, 0.3, 0.005, 'S/M', 'PER METRE BEHIND THE PLAY'),
    S('ai.switching.stickBonus_s', 'SWITCH STICK BONUS', 0, 3, 0.05, 'S', 'PREFER MATES IN THE STICK DIRECTION'),
  ], info: null },

  // U10 (D-U10-2): SPRINT (gameplay.player.sprint, dribble.sprintLead_m)
  { id: 'sprint', title: 'SPRINT', rows: [
    S('ai.switching.assistCooldown_s', 'ASSIST COOLDOWN', 0, 3, 0.05, 'S', 'ASSISTED SWITCH: MIN TIME BETWEEN SWITCHES'),   // U22: moved from BARS + SWITCH (shot bar row added there)
    S('gameplay.player.sprint.speedMul', 'SPRINT SPEED', 1, 1.6, 0.01, 'X', 'TOP SPEED FACTOR AT PACE 5'),
    S('gameplay.player.sprint.speedMulPerPoint', 'SPRINT PER PACE', 0, 0.06, 0.005, 'X', 'EXTRA FACTOR PER PACE POINT ABOVE 5'),
    S('gameplay.player.sprint.drain_s', 'SPRINT LASTS', 1, 10, 0.25, 'S', 'FULL ENERGY TO EMPTY WHILE SPRINTING'),
    S('gameplay.player.sprint.recharge_s', 'SPRINT RECHARGE', 1, 15, 0.25, 'S', 'EMPTY TO FULL WHEN NOT SPRINTING (FRESH LEGS)'),
    S('gameplay.player.sprint.rechargeMinMul', 'RECHARGE TIRED', 0.2, 1, 0.05, 'X', 'RECHARGE RATE FACTOR AT ZERO STAMINA'),
    S('gameplay.player.sprint.staminaDrainMul', 'SPRINT STAMINA COST', 1, 5, 0.1, 'X', 'LONG-TERM STAMINA DRAIN WHILE SPRINTING'),
    S('gameplay.dribble.sprintLead_m', 'SPRINT BALL LEAD', -0.3, 0.1, 0.01, 'M', 'DRIBBLE LEAD CHANGE WHILE SPRINTING'),
  ], info: null },

  { id: 'match', title: 'MATCH', rows: [
    S('gameplay.match.halfLength_s', 'HALF LENGTH', 30, 900, 15, 'S', 'REAL SECONDS, OVERRIDES OPTIONS MATCH LENGTH'),
    S('gameplay.match.goalFreeze_s', 'GOAL CELEBRATION', 0.5, 6, 0.1, 'S', 'PAUSE AFTER A GOAL'),
    S('gameplay.foulSeq.freezeMin_s', 'FOUL FREEZE', 0, 5, 0.1, 'S', 'MINIMUM STOP AFTER A FOUL'),
    S('gameplay.foulSeq.victimDown_s', 'VICTIM DOWN TIME', 0.2, 4, 0.1, 'S', 'FOULED PLAYER ON THE GROUND'),
    S('gameplay.referee.whistleHold_s', 'WHISTLE HOLD', 0, 2, 0.05, 'S', ''),
    S('gameplay.referee.cardShow_s', 'CARD SHOW TIME', 0.3, 4, 0.1, 'S', 'REFEREE HOLDS THE CARD UP'),
    S('gameplay.referee.approach_mps', 'REFEREE FOUL SPRINT', 5, 12, 0.1, 'M/S', 'REFEREE RUNS TO THE OFFENDER / THE SPOT'),
    S('gameplay.referee.sprint_mps', 'REFEREE SPRINT', 5, 12, 0.1, 'M/S', 'REFEREE KEEPING UP WITH PLAY'),
    S('gameplay.setPiece.waitMax_s', 'SET PIECE WAIT MAX', 0.5, 8, 0.25, 'S', 'TAKEN THEN EVEN IF PLAYERS ARE NOT IN PLACE'),
    S('gameplay.controls.autoTakeAfter_s', 'AUTO RESTART AFTER', 1, 10, 0.5, 'S', 'A HUMAN SET PIECE IS TAKEN FOR YOU'),
    S('gameplay.keeper.holdAutoRelease_s', 'KEEPER HOLD MAX', 1, 6, 0.1, 'S', 'HUMAN KEEPER RELEASES THE BALL'),
    S('ai.keeper.hold_s', 'CPU KEEPER HOLD', 0.2, 4, 0.1, 'S', ''),
  ], info: null },
  // U11 (D-U11-1..3; last so the older pages keep their indices): keeper in the box (claims, rush, smother), shots at his body, the human keeper
  { id: 'keeperbox', title: 'KEEPER BOX', rows: [
    S('ai.keeper.claimMargin_s', 'CLAIM MARGIN', 0, 0.8, 0.01, 'S', 'COMES FOR A LOOSE BALL HE BEATS THEM TO BY'),
    S('ai.keeper.claimMateYield_s', 'LEAVE TO DEFENDER', 0, 1, 0.05, 'S', 'A MATE THIS MUCH QUICKER TAKES IT INSTEAD'),
    S('ai.keeper.claimMaxT_s', 'CLAIM TIME MAX', 0, 3, 0.1, 'S', 'NO CLAIM FOR A BALL FURTHER AWAY THAN'),
    S('ai.keeper.rushBox_m', 'RUSH IN THE BOX', 0, 20, 0.5, 'M', 'CARRIER IN THE BOX THIS CLOSE: HE RUSHES'),
    S('ai.keeper.smotherDist_m', 'SMOTHER DISTANCE', 0, 5, 0.1, 'M', 'DIVES AT THE FEET FROM THIS CLOSE'),
    S('gameplay.keeper.smotherBase', 'SMOTHER WIN', 0, 1, 0.05, '', 'SMOTHER WINS THE BALL (EQUAL RATINGS)'),
    S('gameplay.keeper.smotherFoulP', 'SMOTHER FOUL', 0, 0.3, 0.01, '', 'SMOTHER GIVES A PENALTY'),
    S('gameplay.keeper.rushFoulP', 'RUSH TACKLE FOUL', 0, 1, 0.05, '', 'STANDING STEAL BY HIM IN THE BOX: FOUL'),
    S('gameplay.keeper.offLookMax_m', 'BODY SAVE RANGE', 0, 1.2, 0.05, 'M', 'BALLS THIS CLOSE TO HIS BODY: SURE HANDS'),
    S('gameplay.keeper.bodyCatchBonus', 'BODY CATCH BONUS', 0, 1, 0.05, '', 'MORE CATCHES OF LOW BALLS AT HIS BODY'),
    S('gameplay.keeper.edgeMiss', 'FINGERTIP MISS', 0, 2, 0.05, '', 'BALLS AT THE EDGE OF HIS REACH SLIP PAST'),
    S('gameplay.keeper.lowDiveZ_m', 'LOW DIVE HEIGHT', 0.3, 1.5, 0.05, 'M', 'HUMAN A DIVE CATCHES BALLS UP TO'),
    S('gameplay.keeper.humanDiveSpeedMul', 'HUMAN DIVE SPEED', 0.5, 1.5, 0.05, 'X', 'DIVE SPEED OF A HUMAN KEEPER'),
    S('gameplay.keeper.humanMoveMul', 'HUMAN KEEPER RUN', 0.5, 1.2, 0.05, 'X', 'RUN SPEED OF A HUMAN KEEPER (X TOP SPEED)'),
  ], info: null },
  // U13 (D-U13-2/3; last so the older pages keep their indices): diving header, the roll after a hard foul
  { id: 'dives', title: 'DIVE HEADER - ROLL', rows: [
    S('gameplay.header.dive.speed_mps', 'DIVE HEADER SPEED', 3, 12, 0.25, 'M/S', 'FLIGHT SPEED TOWARD THE BALL'),
    S('gameplay.header.dive.maxDist_m', 'DIVE HEADER RANGE', 1, 6, 0.1, 'M', 'BALL THIS FAR AWAY (MAX) IS WORTH A DIVE'),
    S('gameplay.header.dive.reach_m', 'DIVE HEAD REACH', 0.2, 1.5, 0.05, 'M', 'BALL WITHIN THIS OF HIS HEAD IS HEADED'),
    S('gameplay.header.dive.flight_s', 'DIVE FLIGHT TIME', 0.15, 0.8, 0.05, 'S', 'IN THE AIR (BALL MUST ARRIVE BY THEN)'),
    S('gameplay.header.dive.down_s', 'DIVE RECOVERY', 0.3, 3, 0.1, 'S', 'ON THE GROUND AFTER A DIVE (INCL. GET-UP)'),
    S('gameplay.header.dive.z_m.1', 'DIVE MAX HEIGHT', 0.6, 2, 0.05, 'M', 'BALL CENTRE HEIGHT FOR A DIVE (MAX)'),
    S('gameplay.foulRoll.minSpeed_mps', 'ROLL MIN SPEED', 2, 12, 0.25, 'M/S', 'FOULED CARRIER THIS FAST MAY ROLL'),
    S('gameplay.foulRoll.base', 'ROLL CHANCE', 0, 1, 0.05, '', 'BASE CHANCE OF A ROLL (HARD FOUL)'),
    S('gameplay.foulRoll.perSpeed', 'ROLL PER M/S', 0, 0.3, 0.01, '', 'EXTRA CHANCE PER M/S ABOVE THE MINIMUM'),
    S('gameplay.foulRoll.perSev', 'ROLL PER SEVERITY', 0, 1, 0.05, '', 'EXTRA CHANCE PER FOUL SEVERITY POINT'),
    S('gameplay.foulRoll.decel_mps2', 'ROLL BRAKING', 2, 30, 0.5, 'M/S2', 'HOW FAST THE ROLLING BODY STOPS'),
    S('gameplay.foulRoll.time_s', 'ROLL TIME', 0.2, 1.2, 0.05, 'S', 'ROLLING BEFORE HE LIES STILL'),
  ], info: (T) => {
    const R = T.gameplay.foulRoll, v = Math.min(R.maxSpeed_mps, 9 * R.speedMul);
    const t = Math.min(R.time_s, v / R.decel_mps2), d = v * t - 0.5 * R.decel_mps2 * t * t;
    return `ROLL FROM 9 M/S ${d.toFixed(1)} M   DIVE REACH ${(T.gameplay.header.dive.headFwd_m + T.gameplay.header.dive.reach_m + T.gameplay.header.dive.speed_mps * T.gameplay.header.dive.flight_s).toFixed(1)} M`;
  } },
];

/** Bisection: the slideBoost_mps that gives a standing slide of d metres (other slide keys as in T). */
function solveBoost(T, d) {
  const Tk = T.gameplay.tackle, keep = Tk.slideBoost_mps;
  let lo = 0, hi = 40;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; Tk.slideBoost_mps = mid; if (slideDistance(T, 0) < d) lo = mid; else hi = mid; }
  Tk.slideBoost_mps = keep;
  return Math.round(((lo + hi) / 2) * 100) / 100;
}

/** Decimals for a step (0.05 → 2, 0.0005 → 4, 15 → 0). */
export function stepDecimals(step) {
  const s = String(step);
  return s.includes('.') ? s.split('.')[1].length : 0;
}
/** Value snapped to the slider grid and clamped. */
export function snap(d, v) {
  const n = Math.round((Math.min(d.max, Math.max(d.min, v)) - d.min) / d.step) * d.step + d.min;
  return Number(Math.min(d.max, Math.max(d.min, n)).toFixed(stepDecimals(d.step)));
}
/** Shown text of a value: fixed decimals + unit ('X' prefixes like the ball screen: X1.00). */
export function fmtValue(d, v) {
  const t = Number.isFinite(v) ? v.toFixed(stepDecimals(d.step)) : '-';
  return d.unit === 'X' ? `X${t}` : d.unit ? `${t} ${d.unit}` : t;
}

/** Resolve '$LV' (the difficulty level in use). */
export function rowPath(d, T) {
  return d.path ? d.path.replace('$LV', T.options?.difficulty || T.ai?.difficulty || 'normal') : null;
}
/** Every concrete tuning path a slider can touch (all three levels for '$LV' rows). */
export function allSliderPaths(T) {
  const out = [];
  const lvls = Object.keys(T.ai?.levels || { normal: 1 }).filter((k) => !k.startsWith('_'));
  for (const pg of DEBUG_PAGES) for (const d of pg.rows) {
    if (!d.path) continue;
    if (d.path.includes('$LV')) for (const l of lvls) out.push(d.path.replace('$LV', l));
    else out.push(d.path);
  }
  return out;
}

/** Copy of the tunable part of T (the five files; shared refs such as ai.level stay shared). */
export function cloneTuning(T) {
  const src = {};
  for (const n of TUNING_FILES) src[n] = T[n];
  src.options = T.options;
  try { return structuredClone(src); } catch { return JSON.parse(JSON.stringify(src)); }
}

/** Numeric leaves of a nested patch object: [[path, value]] (arrays by index; '_' keys skipped). */
export function flattenPatch(obj, prefix = '', out = []) {
  if (Array.isArray(obj)) { obj.forEach((v, i) => { const p = `${prefix}.${i}`; if (v && typeof v === 'object') flattenPatch(v, p, out); else out.push([p, v]); }); return out; }
  for (const k of Object.keys(obj || {})) {
    if (k.startsWith('_')) continue;
    if (!prefix && META_KEYS.has(k)) continue;
    const v = obj[k], p = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') flattenPatch(v, p, out); else out.push([p, v]);
  }
  return out;
}

/**
 * Check a patch against a tuning object: every leaf must be an existing number of T (array
 * elements included) and a finite number. Returns { ok, errors[], leaves[[path, v]] }.
 */
export function validatePatch(patch, T) {
  const errors = [];
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { ok: false, errors: ['patch must be a JSON object'], leaves: [] };
  if (patch.format !== undefined && patch.format !== PATCH_FORMAT) errors.push(`format '${patch.format}' is not '${PATCH_FORMAT}'`);
  if (patch.version !== undefined && patch.version > PATCH_VERSION) errors.push(`version ${patch.version} is newer than this tool (${PATCH_VERSION})`);
  for (const k of Object.keys(patch)) {
    if (k.startsWith('_') || META_KEYS.has(k)) continue;
    if (!TUNING_FILES.includes(k)) errors.push(`unknown tuning file '${k}' (expected ${TUNING_FILES.join(', ')})`);
  }
  const leaves = flattenPatch(patch).filter(([p]) => TUNING_FILES.includes(p.split('.')[0]));
  for (const [p, v] of leaves) {
    const cur = get(T, p);
    if (typeof cur !== 'number') errors.push(`${p}: not a numeric tuning value (${cur === undefined ? 'missing' : typeof cur})`);
    else if (typeof v !== 'number' || !Number.isFinite(v)) errors.push(`${p}: value must be a finite number`);
  }
  if (patch.ballOpts !== undefined && (typeof patch.ballOpts !== 'object' || Array.isArray(patch.ballOpts))) errors.push('ballOpts must be an object');
  return { ok: errors.length === 0, errors, leaves };
}

/**
 * Nested patch from flat [path, value] pairs. A path into an array writes the whole array
 * (values from `src`, which already holds the new values), so deepMerge semantics hold.
 */
export function nestPatch(pairs, src) {
  const out = {};
  for (const [path] of pairs) {
    const ks = path.split('.');
    // the first array on the path is copied whole from src
    let cut = ks.length;
    let v = src;
    for (let i = 0; i < ks.length; i++) { v = v?.[ks[i]]; if (Array.isArray(v) && i < ks.length - 1) { cut = i + 1; break; } }
    const head = ks.slice(0, cut), val = get(src, head.join('.'));
    let o = out;
    for (let i = 0; i < head.length - 1; i++) o = o[head[i]] ??= {};
    o[head[head.length - 1]] = Array.isArray(val) ? JSON.parse(JSON.stringify(val)) : val;
  }
  return out;
}

// ---------------------------------------------------------------------------
// The live model
// ---------------------------------------------------------------------------
export function createDebugTune(T, { storage = globalThis.localStorage, now = null } = {}) {   // now: () => Date (the screen passes it; no wall clock in src/game)
  const base = cloneTuning(T);                 // the shipped values (T before any override)
  const over = new Map();                      // path → value (active overrides)
  let suspended = false, version = 1;
  const dt = {
    T, base, over,
    get version() { return version; },
    get suspended() { return suspended; },
    /** Number of overridden paths. */
    get count() { return over.size; },
  };
  const exists = (p) => typeof get(base, p) === 'number';
  function write(p, v) { if (!suspended) set(T, p, v); }
  function save() {
    try { storage?.setItem(DEBUG_KEY, JSON.stringify({ v: 1, values: Object.fromEntries(over) })); } catch { /* private mode */ }
  }
  function bump() { version++; save(); }
  /** Override one tuning path (no clamp: import may carry any value; sliders snap first). */
  dt.setPath = (p, v, { persist = true } = {}) => {
    if (!exists(p) || typeof v !== 'number' || !Number.isFinite(v)) return false;
    if (v === get(base, p)) over.delete(p); else over.set(p, v);
    write(p, v);
    if (persist) bump();
    return true;
  };
  dt.resetPath = (p) => { if (!over.has(p)) return; over.delete(p); write(p, get(base, p)); bump(); };
  /** Current value / default value of a slider row (derived rows computed). */
  dt.value = (d) => (d.get ? d.get(suspended ? base : T) : get(suspended ? base : T, rowPath(d, T)));
  dt.def = (d) => (d.get ? d.get(base) : get(base, rowPath(d, T)));
  dt.changed = (d) => (d.get ? Math.abs(dt.value(d) - dt.def(d)) > d.step / 2 : over.has(rowPath(d, T)));
  dt.set = (d, v) => {
    if (suspended) return false;
    const nv = snap(d, v);
    if (d.set) { for (const [p, x] of d.set(T, nv, base)) dt.setPath(p, x, { persist: false }); bump(); return true; }
    return dt.setPath(rowPath(d, T), nv);
  };
  dt.reset = (d) => {
    if (suspended) return;
    if (d.set) { for (const [p] of d.set(T, dt.def(d), base)) { if (over.has(p)) { over.delete(p); write(p, get(base, p)); } } bump(); return; }
    dt.resetPath(rowPath(d, T));
  };
  dt.resetPage = (pg) => { if (suspended) return; for (const d of pg.rows) dt.reset(d); };
  dt.resetAll = () => {
    for (const p of [...over.keys()]) { over.delete(p); set(T, p, get(base, p)); }
    bump();
  };
  /** Online: put T back to the shipped values (on = true) / re-apply the overrides. */
  dt.suspend = (on) => {
    on = !!on;
    if (on === suspended) return;
    suspended = on;
    for (const [p, v] of over) set(T, p, on ? get(base, p) : v);
    version++;
  };
  /** The export object (see the header). ballOpts: BALL PHYSICS multipliers (only non-default ones are written). */
  dt.buildPatch = (ballOpts = null) => {
    const pairs = [...over.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const cur = cloneTuning(base);
    for (const [p, v] of pairs) set(cur, p, v);
    const out = {
      format: PATCH_FORMAT, version: PATCH_VERSION, date: now ? now().toISOString() : null, changes: pairs.length,
      _changes: pairs.map(([p, v]) => `${p}: ${get(base, p)} -> ${v}`),
      ...nestPatch(pairs, cur),
    };
    if (ballOpts) {
      const b = {};
      for (const [k, v] of Object.entries(ballOpts)) if (typeof v === 'number' && v !== 1) b[k] = v;
      if (Object.keys(b).length) out.ballOpts = b;
    }
    return out;
  };
  /** Apply a pasted patch (export format or a bare nested patch). Unknown / non-numeric paths are skipped. */
  dt.importPatch = (obj, { replace = true } = {}) => {
    if (typeof obj === 'string') obj = JSON.parse(obj);
    const { leaves } = validatePatch(obj, base);
    if (replace) for (const p of [...over.keys()]) { over.delete(p); if (!suspended) set(T, p, get(base, p)); }
    const applied = [], skipped = [];
    for (const [p, v] of leaves) (dt.setPath(p, v, { persist: false }) ? applied : skipped).push(p);
    for (const [p] of flattenPatch(obj)) if (!leaves.some(([q]) => q === p) && TUNING_FILES.includes(p.split('.')[0])) skipped.push(p);
    bump();
    return { applied, skipped, ballOpts: obj && typeof obj.ballOpts === 'object' ? obj.ballOpts : null };
  };
  // ---- load the saved overrides ----
  try {
    const s = JSON.parse(storage?.getItem(DEBUG_KEY) || '{}');
    for (const [p, v] of Object.entries(s.values || {})) if (exists(p) && typeof v === 'number' && Number.isFinite(v) && v !== get(base, p)) { over.set(p, v); set(T, p, v); }
  } catch { /* corrupt storage: no overrides */ }
  return dt;
}

/**
 * Refresh the params a sim context (game/sim.js createSim) caches from T: ball params (with the
 * match's ball options), separation, mover params (rebuilt next tick), stamina bucket and the
 * AI / tactics views (rebuilt next tick).
 */
export function retuneSim(ctx) {
  if (!ctx?.T) return;
  makeBallParams(ctx.T, ctx.BP, ctx.bpOpts);
  makeSeparationParams(ctx.T, ctx.SP);
  ctx.mpKey?.fill(-1);
  if (ctx.cdKey) ctx.cdKey[0] = -1;   // U11: rebuild the surface / wind params next tick
  const st = ctx.T.gameplay.player?.stamina;
  ctx.stamBucket = st?.enabled ? (st.bucket ?? 32) : 0;
  ctx.aiSrc = null; ctx.tacDirty = 1;
}
