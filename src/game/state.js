// state.js — the sim data contract (SYNTHESIS §4.3): MatchState, InputFrame,
// Event; createMatch, clone/copyInto, quantize, hashState; InputFrame codec.
//
// MatchState is plain JS data (objects, arrays, numbers, strings, booleans,
// null): serialisable with JSON, cloneable, hashable. The sim
// (src/game/sim.js, stream S6) mutates it in place via
//   step(state, inputs /*[InputFrame, InputFrame]*/, T /*tuning*/) → Event[]
// Render/anim/audio/HUD/camera read it and never write it.
//
// Conventions
//  - Units: metres, seconds, m/s, radians. World axes per pitch.js
//    (x across 0..68, y along 0..110 increasing down-screen, z up; D-ORC-4).
//  - Angles (`face`, `actDir`, InputFrame.ang): 0 = +x (screen right),
//    +π/2 = +y (screen down), i.e. atan2(dy, dx) in world axes.
//  - Player index 0..10 = team 0 (0 = GK), 11..21 = team 1 (11 = GK).
//  - Team 0 defends the bottom goal in half 1 (pitch.defendedEnd).

import { makeZones, hasZones, ZN } from './zones.js';   // U66
import { atan2, sin, cos, PI, TAU } from '../engine/math/dmath.js';
import { createHasher } from '../engine/math/hash.js';
import { seedFrom } from '../engine/math/prng.js';
import { CX, CY, LENGTH, WIDTH, PITCH_SCALE, defendedEnd, setPitchScale } from './pitch.js';
import { condAux } from './conditions.js';
import { traitOf, boostedAttr } from './traits.js';   // U83

// ---------------------------------------------------------------------------
// Enumerations (order is part of the hash/codec contract: append only)
// ---------------------------------------------------------------------------
export const PHASES = Object.freeze(['kickoff', 'play', 'goal', 'throw', 'corner', 'goalkick', 'freekick', 'penalty', 'halftime', 'end',
  'foul', 'sendoff', 'reset',      // U4 (D-U4-game-0): staged foul stoppage, send-off run, walk back to the restart spots
  'shootout',                      // knockout: penalty shootout pause (before / between kicks; rules.js)
  'out']);                         // U57 (owner): the ball went out — it rolls on and play runs on for match.outRun_s, then the restart
export const ACTS = Object.freeze(['idle', 'run', 'dribble', 'windup', 'kick', 'slide', 'down', 'header', 'dive', 'catch', 'hold', 'throwin', 'celebrate',
  'getup',     // U4 (D-U4-game-0): every 'down' ends with 'getup' (foulSeq.getup_s) before 'idle'
  'divehead', 'roll',     // U13 (D-U13-2/3): diving header (then 'down'), tumble after a hard foul (then 'down')
  'skill',                // U16/R1 (D-U16-R1-1): a dribbling move (cut / knock-on / drag-back …; subtype p.skill, src/game/skills.js)
  'trap',                 // U22 (D-U22-B1): a first touch with the thigh / chest (p.actDir = part 0 foot, 1 thigh, 2 chest; + 4 a heavy touch)
  'steal']);              // U72 (D-U72-3): standing steal, a foot at the carrier's ball
export const ROLES = Object.freeze(['GK', 'DF', 'MF', 'FW']);
export const EVENT_KINDS = Object.freeze(['kick', 'bounce', 'post', 'goal', 'out', 'foul', 'card', 'whistle', 'save', 'tackle', 'phase',
  'net', 'deflect',      // B2/S6a: + net (ball hits a net panel), deflect (ball off a player body)
  'offside', 'tactic',   // U5 (D-U5-design-4/9): offside {by, team, x, y}; tactic {team, band, why}
  'sub',                 // U6 (D-U6-game-0): sub {team, type: 'sub'|'swap', out, in} (shirt numbers)
  'shootout',
  'advantage', 'added', 'injury']);          // knockout: shootout {team, taker, result: 'goal'|'saved'|'missed', g0, g1}
/** Restart kinds (MatchState.restart.kind) — the set-piece phases. */
export const RESTART_KINDS = Object.freeze(['kickoff', 'throw', 'corner', 'goalkick', 'freekick', 'penalty']);
/** ball.flags bits. DIP (U73): a free kick struck with top spin, falls faster (ball.dip_mps2) until it touches anything; bit 2 was the unused OUT. */
export const BALL_FLAGS = Object.freeze({ IN_NET: 1, HELD: 2, DIP: 4 });
/** InputFrame button bits in the codec's low nibble. */
export const BUTTONS = Object.freeze({ FIRE: 1, FIRE2: 2, SHOOT: 4, THRU: 8 });
/** U10: InputFrame button bits of the codec's third byte (SPRINT held = bit 0; U11: KEEPER = bit 1; bits 2–7 spare, 0). */
export const BUTTONS2 = Object.freeze({ SPRINT: 1, KEEPER: 2 });   // U11: KEEPER = select / leave the keeper (bit 1)
/** U10: bytes per encoded InputFrame (encodeInput / decodeInput, the net input rings, the replay). */
export const INPUT_FRAME = 3;   // U7: SHOOT = the dedicated shot key (bit 2; bits 4–7 = stick magnitude); U9: THRU = through-pass button (bit 3; FIRE2 + THRU together = the pad's LB/RB switch-only button)
/** Referee acts (U3, D-U3-game-0; state.referee.act). Append only (snapshot 3-bit field). */
export const REF_ACTS = Object.freeze(['idle', 'run', 'whistle', 'point', 'yellow', 'red']);
/** card event `why` values (U3). */
export const CARD_WHY = Object.freeze(['reckless', 'tactical', 'dogso', 'serious', 'second']);

export const TEAM_SIZE = 11;
export const NUM_PLAYERS = 22;
/** "Never" sentinel for the aftertouch window time (s). */
export const AT_NEVER = 1e9;

/** Network/hash quantization grid (SYNTHESIS §5 snapshot codec). */
export const Q = Object.freeze({
  POS: 256,        // x, y: u16 = round((v + 32)·256)  → 1/256 m
  POS_OFFSET: 32,  // m, added before encoding x/y
  Z: 256,          // z: u16 = round(z·256)
  VEL: 64,         // velocities: i16 = round(v·64)    → 1/64 m/s
  ANG: 256,        // angles: u8 = round(a/2π·256) & 255
  SPIN: 127,       // spin: i8 = round(spin·127), spin ∈ [-1, 1]
  TIME: 1024,      // hash-only grid for phaseT/clock/actT (s)
});

const indexOf = (list, v) => { const i = list.indexOf(v); return i < 0 ? 255 : i; };
export const phaseIndex = (p) => indexOf(PHASES, p);
export const actIndex = (a) => indexOf(ACTS, a);
export const roleIndex = (r) => indexOf(ROLES, r);
export const eventKindIndex = (k) => indexOf(EVENT_KINDS, k);
export const teamOf = (playerIndex) => (playerIndex < TEAM_SIZE ? 0 : 1);

// ---------------------------------------------------------------------------
// Default kick-off layout (fallback when no formation layouts are given; the
// sim uses data/formations.json via teams.js kickoffSlots). [x, d] for a team
// defending the BOTTOM goal: x across, d = metres from its own goal line.
// GK first, then the 4-4-2 starters (DF×4, MF×4, FW×2). Mirrored for the top end.
// ---------------------------------------------------------------------------
const KICKOFF_442 = [
  [34, 2.5],
  [10, 17], [26, 15], [42, 15], [58, 17],
  [10, 33], [26, 31], [42, 31], [58, 33],
  [24, 45], [44, 45],
];
const ROLE_442 = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW'];

// ---------------------------------------------------------------------------
// Sim bookkeeping added by S6 (B2/S6a-sim). Plain numbers/booleans so the
// state stays serialisable; hashed in a fixed order (CTL_KEYS, AUX_KEYS).
// ---------------------------------------------------------------------------
/**
 * Per human slot control state (src/game/control.js):
 *  fireT     s the fire button has been held with the ball (−1 = not charging)
 *  prevFire/prevFire2  last tick's buttons (edge detection)
 *  atKicker  player index whose kick this slot may aftertouch (−1 none)
 *  switchT   s since the last control switch (hysteresis, HUD blink)
 *  aim       set-piece aim angle (rad) while this slot's player is the taker
 */
/**
 * Make an object's number fields shape-stable (B3-fix-game). V8 gives a field
 * the representation of the first value stored (small integer, double, …) and
 * marks it "const" until a second store. The first double stored into an
 * integer field, or the first second-store, generalizes the hidden class and
 * deoptimizes EVERY optimized function that touched objects of that class;
 * they run in the interpreter (boxing every double: kilobytes per tick) until
 * re-optimized. A first slide foul minutes into a match did that to the sim
 * context (foulX/foulY/foulSev: 30+ functions). This stores a double and then
 * the original value into each number field, so the class is final from the
 * start. Values are unchanged (exact restore), so hashes/determinism are too.
 * Call once per object at creation; not per tick.
 */
export function stabilizeShape(o) {
  for (const k in o) {
    const v = o[k];
    if (typeof v === 'number') { o[k] = 0.5; o[k] = v; }
  }
  return o;
}

/** A restart record (one shape everywhere: state.js, rules.js). */
export function makeRestartRec(kind, team, x, y, takerId) {
  return stabilizeShape({ kind, team, x, y, takerId });
}

export const CTL_KEYS = Object.freeze(['fireT', 'prevFire', 'prevFire2', 'atKicker', 'switchT', 'aim', 'nbT']);
/** nbT (U4, D-U4-game-0): s FIRE has been held WITHOUT the ball (−1 idle, −2 = this press already acted). */
// U7: prevShoot = SHOOT key held last tick; shootT = SHOOT hold time (−1 idle; the ball carrier's driven kick);
// lockK = the 16-way stick direction held when a pass handed control to its receiver (−1 neutral, −2 none):
// while it is unchanged the receiver runs to the ball instead of following the old stick
// U9 (D-U9-1..3): loftT / thruT charge timers of the lofted (B) and through (Y) pass buttons (−1 idle),
// prevThru, assist = assisted auto-switch for this slot (setup.switchAssist), asOwn = ball owner seen by
// the assist last tick (−2 = never), tx/ty = the spot a through pass was played to for this slot's receiver (−1 none)
// U11 (D-U11-3): gk = 1 while this slot has selected its keeper (KEEPER button), prevGk = that button held last
// tick, gkH = the height of the controlled keeper's current dive (0 none / AI, 1 low, 2 mid)
// U16 J1 (single-player mode, D-U16-J1-1): solo = 1 when this slot controls ONE player for the whole match
// (setup.humans[s].solo; no switching of any kind: common.setControl refuses to move it); call = the human's
// call for the ball (0 none, 1 PIDE to feet, 2 PIDE AL HUECO into space; control.js, ai/carrier.js), callT = s
// since the call (−1 none; U17 J2: 3 = the keeper's CALL for a back pass, ai/backpass.js)
// U17 J2 (D-U17-J2-1): gkAuto = 1 when a single-player keeper walks to his arc spot with the stick neutral and the
// ball far (setup.humans[s].gkAssist, OPTIONS KEEPER ASSIST, default on); 0 otherwise
export function makeCtl() { return stabilizeShape({ fireT: -1, prevFire: false, prevFire2: false, atKicker: -1, switchT: 0, aim: 0, nbT: -1, prevShoot: false, shootT: -1, lockK: -2,
  prevThru: false, loftT: -1, thruT: -1, assist: 0, asOwn: -2, tx: -1, ty: -1, gk: 0, prevGk: false, gkH: 0, solo: 0, call: 0, callT: -1, gkAuto: 0,
  prevSpr: false, sprT: -1, sprA: 0,
  gd: 0, gdT: 0, prevAsk: 0, ask: 0, askT: -1, askId: -1 }); }   // U92 (duel.js): guard state and its time, ask bits held last tick, the order given (kind, s since, player)
//   // U16/R1 (D-U16-R1-2): SPRINT held last tick; s since the first tap of a possible double tap (−1 none); his facing at that tap

/**
 * Match bookkeeping (src/game/rules.js, actions.js, ai/*). All numbers.
 *  started    0 until the sim has run its first tick (formation kick-off placement)
 *  ref        referee strictness index into gameplay.tackle.refereeMul (from the seed)
 *  halfLen    s per half for this match (0 = gameplay.match.halfLength_s)
 *  firstKick  team that kicked off half 1
 *  kickId/kickT    last kicker and s since the kick (kicker ignores the ball briefly)
 *  noOwnId/noOwnT  player who may not take possession until noOwnT ≤ 0 (dribble loss, parry)
 *  passTo     intended receiver of the last pass (−1 none)
 *  noDirect   1 while a throw-in has not been touched by another player (cannot score directly)
 *  takeT      s the AI taker waits before taking the current set piece
 *  holdT      s the keeper has held the ball
 *  react0/1   keeper reaction timers per team (s a threatening shot has been seen)
 *  penDive    AI keeper penalty guess (−1 left, 0 stay, 1 right; 9 = none)
 *  slideBall/slideBody/actHit  per-player bitmasks for the current slide/header (one contact each)
 *  shot       1 while the last kick was a shot that has not yet been saved/scored/missed
 *  shots0/1 onTgt0/1 saves0/1 fouls0/1   match statistics (HUD, acceptance)
 *  stillT     s the ball has not moved in play (stuck watchdog)
 *  dry0/1     s of open play since the team's last shot (CPU shot urgency, B3-fix-game)
 *  atRef      U1: 16-way stick direction (0..15) of the human kicker's slot at / since the last
 *             aftertouch gesture check (−1 neutral); a change of direction is a gesture (control.js)
 *  atG        U1: aftertouch gesture flags of the last human kick (control.js AT_G_*):
 *             1 lob allowed (shot / strong pass), 2 lob done, 4 curl done
 *  yel0/1 red0/1  U3: yellow cards shown / players sent off per team (match statistics)
 *  gkDive0/1  U3: tick of the kick the team's CPU keeper last dived at (one dive per kick; −1 none)
 *  fsBy/fsOn  U4 (D-U4-game-0): offender / victim of the foul being staged (phases foul, sendoff, reset)
 *  fsCard     U4: card decided for it (0 none, 1 yellow, 2 straight red, 3 second yellow); fsWhy CARD_WHY index (−1)
 *  fsShown    U4: 1 once the referee raised the card
 *  fsMask     U4: bitmask of players with a fixed walk-in target in 'reset' (wall / penalty box movers)
 *  lossT0/1   U5: tick of the team's last loss of the ball (−1e6 never; counter-press / counter windows)
 *  adj0/1     U5: in-match band of the team (tactics.js: band | mods << 3); adjT0/1 tick of the last change
 *  offRule    U5: 1 = offside law on (setup.offside, default on)
 *  offMask    U5: offside team-mates frozen at the last kick (bit = index − 11·offTeam); offTeam, offBy (kicker)
 *  offs0/1    U5: offsides committed per team (statistics)
 *  bpSpeed bpGrav bpDrag bpRoll bpBounce bpCurl  U6 (D-U6-game-5): ball physics multipliers of the match
 *             (setup.ball, OPTIONS → BALL PHYSICS; the host's online); the sim rebuilds its ball params from them
 *  subs0/1    U6 (D-U6-game-4): substitutions made per team; subOff0/1 shirt numbers subbed off, packed
 *             base 100 (Σ num·100^k, k = sub index; no re-entry)
 *  spWait     U10 (ai/approach.js): set-piece approach of a throw-in / corner / goal kick / free kick
 *             (not after a staged foul): 0 none / ready; 1 the taker runs to the ball and the fixed
 *             players (aux.fsMask, opponents too close) to their spots, the kick is not allowed yet;
 *             2 = the same with a human tap queued, 3 + p = a human hold of power p queued; −2 / −(3 + p)
 *             = ready with that press queued (it is played approach.queueDelay_s after the arrival)
 *
 * Knockout (KO_AUX_KEYS, after aux.pitch; NOT in AUX_KEYS so normal matches hash / encode as before):
 *  ko         1 = knockout match (setup.knockout): level after 90' → extra time (halves 3, 4 of
 *             halfLength/3) → penalty shootout (state.half 5/6 = team half−5 kicking; rules.js)
 *  soFirst    team that kicks first in the shootout (coin toss from the PRNG)
 *  soN0/1     shootout kicks taken per team; soG0/1 shootout goals (never in state.score)
 *  soBits0/1  kick log, newest kick in bit 0 (1 = scored), the last 30 kicks of the team
 *  soRes      0 none yet / kick in flight, −1 kick in flight touched by the keeper,
 *             1 goal, 2 saved, 3 missed (last resolved kick, shown during the 'shootout' pause)
 * They are hashed (after AUX_KEYS) and carried by copyMatch and the FULL keyframe only
 * when ko = 1.
 *
 * Match conditions (U11, COND_AUX_KEYS, game/conditions.js; NOT in AUX_KEYS: hashed only when
 * any is non-zero, FULL keyframe tail after the knockout block, so normal / clear matches
 * hash and encode as before):
 *  surf       ground type, conditions.SURFACES index (0 normal, 1 wet, 2 snow, 3 hard/dry, 4 muddy)
 *  wthr       weather, conditions.WEATHERS index (0 clear, 1 overcast, 2 rain, 3 storm, 4 snow, 5 wind)
 *  windX/Y    wind acceleration of the airborne ball at the reference height (m/s², 1/64 grid)
 *
 * aux.pitch (U2, D-U2-game-1) is NOT in AUX_KEYS: the pitch scale of this match (pitch.js
 * PITCH_SCALE when it was created). sim.step applies it (setPitchScale) when it differs from
 * the active one; copyMatch and the FULL keyframe carry it. It is not hashed separately (the
 * hash of goldens on the default pitch stays the same): every player position depends on it
 * from tick 0 (kick-off slots scale with the pitch), so a pitch mismatch shows in the hash.
 */
export const AUX_KEYS = Object.freeze(['started', 'ref', 'halfLen', 'firstKick', 'kickId', 'kickT', 'noOwnId', 'noOwnT',
  'passTo', 'noDirect', 'takeT', 'holdT', 'react0', 'react1', 'penDive', 'slideBall', 'slideBody', 'actHit', 'shot',
  'shots0', 'shots1', 'onTgt0', 'onTgt1', 'saves0', 'saves1', 'fouls0', 'fouls1', 'stillT', 'dry0', 'dry1',
  'atRef', 'atG', 'yel0', 'yel1', 'red0', 'red1', 'gkDive0', 'gkDive1',
  'fsBy', 'fsOn', 'fsCard', 'fsWhy', 'fsShown', 'fsMask',
  'lossT0', 'lossT1', 'adj0', 'adj1', 'adjT0', 'adjT1', 'offRule', 'offMask', 'offTeam', 'offBy', 'offs0', 'offs1',
  'bpSpeed', 'bpGrav', 'bpDrag', 'bpRoll', 'bpBounce', 'bpCurl', 'subs0', 'subs1', 'subOff0', 'subOff1',   // U6
  'spWait']);   // U10
/** U6 (D-U6-game-5): setup.ball keys → aux keys (multipliers, 1 = the tuning as is). */
/** Knockout bookkeeping (extra time / penalty shootout); see above. Append only. */
export const KO_AUX_KEYS = Object.freeze(['ko', 'soFirst', 'soN0', 'soN1', 'soG0', 'soG1', 'soBits0', 'soBits1', 'soRes']);
/** U11 match conditions (surface, weather, wind); see above. Append only. */
export const COND_AUX_KEYS = Object.freeze(['surf', 'wthr', 'windX', 'windY']);
/** True when the aux holds non-default conditions (hash / FULL tail). */
export const hasConditions = (a) => !!(a && (a.surf || a.wthr || a.windX || a.windY));
/**
 * U21 (E-ENG, MANAGER-EVENTS.md §4): per-match rules (setup.rules = { maxSubs?, backPass? }); NOT in
 * AUX_KEYS: hashed only when a rule is set (rSubs > 0 or bpRule), so matches without rules hash as before.
 *  rSubs    substitutions allowed per team in this match (0 = gameplay.match.maxSubs)
 *  bpRule   1 = back-pass rule: the keeper may not handle a team-mate's deliberate foot kick
 *  bpBan    team + 1 whose keeper may not handle the current ball (0 none); valid while the ball's last
 *           touch is the kicker (bpBy) or that keeper (actions.bpBanned)
 *  bpBy     the kicker of the back pass (−1 none)
 *  bpT      s the keeper has had a banned ball at his feet (ai/keeper.js feet play)
 *  sim      U26 (D-U26-2): 1 = SIMULATION match (setup.sim): the sim runs on the tuning with
 *           gameplay.simulation.overlay merged in (sim.js retune); hashed only when 1
 * U75 (D-U75-1..3), hashed in a block of their own only when one is set:
 *  advBy/advOn  advantage rule: offender / victim index + 1 (0 none); advX/advY the foul spot; advT s the
 *           advantage has run (−1 = it is over, only the booking is pending); advCard/advWhy the card decided
 *           for it (1 = yellow at the next dead ball)
 *  lostM    game minutes lost in this half (goals, cards, substitutions, injuries, fouls)
 *  addM     added time of this half, game minutes (0 until the regular time is up)
 *  injMask  injured players on the pitch (bit = player index): they limp until they are replaced
 * U78 (D-U78-1): indir  1 = the free kick being awarded / taken is indirect (no goal from the kick itself: actions.kick
 *           sets noDirect to the taker); 0 again once it is taken
 * Append only.
 */
export const RULE_AUX_KEYS = Object.freeze(['rSubs', 'bpRule', 'bpBan', 'bpBy', 'bpT', 'sim',
  'advBy', 'advOn', 'advX', 'advY', 'advT', 'advCard', 'advWhy', 'lostM', 'addM', 'injMask', 'indir',
  'mom']);   // U92 (D-U92-6): who has the wind behind, −1 team 1 .. 1 team 0 (duel.stepPush)
/** U21 rule keys hashed in the rules block (U26 `sim` is hashed on its own, so rule matches hash as before). */
const RULE_HASH_N = 5;
/** True when the aux holds a per-match rule (hash). */
export const hasRules = (a) => !!(a && (a.rSubs || a.bpRule));
/** U75: true when an advantage, lost / added time or an injury is on (hash, FULL tail). */
export const hasLive = (a) => !!(a && (a.advBy || a.lostM || a.addM || a.injMask || a.indir));
const MOM_AT = RULE_AUX_KEYS.indexOf('mom');   // U92: hashed on its own
const LIVE_N0 = 6;   // RULE_AUX_KEYS from here on are the U75 block
/** setup.rules.maxSubs → aux.rSubs (integer 1..11; anything else 0 = the tuning value). */
function rulesSubs(setup) {
  const v = setup.rules?.maxSubs;
  return typeof v === 'number' && v >= 1 && v <= 11 ? v | 0 : 0;
}
export const BALL_OPT_KEYS = Object.freeze(['speed', 'gravity', 'drag', 'friction', 'bounce', 'curl']);
export const BALL_AUX_KEYS = Object.freeze(['bpSpeed', 'bpGrav', 'bpDrag', 'bpRoll', 'bpBounce', 'bpCurl']);
function ballOpt(setup, k) {
  const v = setup.ball?.[BALL_OPT_KEYS[k]];
  return typeof v === 'number' && v > 0 && v < 10 ? Math.round(v * 100) / 100 : 1;
}
export function makeAux(setup = {}, rngState = 0) {
  const cd = condAux(setup.conditions);   // U11: normal / clear / no wind when absent
  // One object literal in AUX_KEYS order (B3/sim-alloc-balance): 28 properties added by
  // keyed stores (a[k] = 0) sent the object to dictionary mode, where every double
  // store allocates a HeapNumber (~1.5 KB/tick across keeper/rules/actions).
  return stabilizeShape({
    started: 0, ref: rngState % 3, halfLen: setup.halfLength_s ?? 0, firstKick: setup.kickoffTeam ?? 0,
    kickId: -1, kickT: 0, noOwnId: -1, noOwnT: 0, passTo: -1, noDirect: 0, takeT: 0, holdT: 0,
    react0: 0, react1: 0, penDive: 9, slideBall: 0, slideBody: 0, actHit: 0, shot: 0,
    shots0: 0, shots1: 0, onTgt0: 0, onTgt1: 0, saves0: 0, saves1: 0, fouls0: 0, fouls1: 0, stillT: 0, dry0: 0, dry1: 0,
    atRef: -1, atG: 0, yel0: 0, yel1: 0, red0: 0, red1: 0, gkDive0: -1, gkDive1: -1,
    fsBy: -1, fsOn: -1, fsCard: 0, fsWhy: -1, fsShown: 0, fsMask: 0,
    lossT0: -1e6, lossT1: -1e6, adj0: 0, adj1: 0, adjT0: -1e6, adjT1: -1e6,
    offRule: setup.offside === false || setup.offside === 0 ? 0 : 1, offMask: 0, offTeam: -1, offBy: -1, offs0: 0, offs1: 0,
    bpSpeed: ballOpt(setup, 0), bpGrav: ballOpt(setup, 1), bpDrag: ballOpt(setup, 2), bpRoll: ballOpt(setup, 3),
    bpBounce: ballOpt(setup, 4), bpCurl: ballOpt(setup, 5), subs0: 0, subs1: 0, subOff0: 0, subOff1: 0,
    spWait: 0,
    pitch: PITCH_SCALE,
    ko: setup.knockout ? 1 : 0, soFirst: 0, soN0: 0, soN1: 0, soG0: 0, soG1: 0, soBits0: 0, soBits1: 0, soRes: 0,
    surf: cd.surf, wthr: cd.wthr, windX: cd.windX, windY: cd.windY,
    rSubs: rulesSubs(setup), bpRule: setup.rules?.backPass ? 1 : 0, bpBan: 0, bpBy: -1, bpT: 0,   // U21
    sim: setup.sim ? 1 : 0,   // U26
    advBy: 0, advOn: 0, advX: 0, advY: 0, advT: 0, advCard: 0, advWhy: 0, lostM: 0, addM: 0, injMask: 0, indir: 0, mom: 0,   // U75, U78, U92
    ...(setup.knockout && setup.firstLeg ? { leg: 1, leg0: setup.firstLeg[0] | 0, leg1: setup.firstLeg[1] | 0 } : {}),   // U65: the second leg of a tie
  });
}
const DEFAULT_ATTR = Object.freeze({ speed: 5, shooting: 5, passing: 5, tackling: 5, keeping: 5,
  endurance: 5, positioning: 5, vision: 5, heading: 5, dribbling: 5 });   // U5 (D-U5-design-5): + 5 attributes
export const ATTRS = Object.freeze(Object.keys(DEFAULT_ATTR));

/**
 * U5 tactics (D-U5-design-1/2): TacRec keys, in the order of data/tactics.json `keys`
 * (append only: FULL keyframe, 'pick' / 'tac' messages, hash). state.tac[t] holds one
 * small integer per key; state.duty[t][k] the duty index (tactics.json dutyOrder) of
 * formation slot k, 255 = the slot's default duty.
 */
export const TAC_KEYS = Object.freeze(['preset', 'auto', 'block', 'line', 'lineMode', 'compact', 'widthOut', 'press', 'pressZone', 'afterLoss',
  'marking', 'shadow', 'cover', 'triggers', 'buildUp', 'directness', 'tempo', 'widthIn', 'rest', 'switches', 'crossing', 'counter', 'fwHold', 'corners']);
/** EQUILIBRADO levels (= data/tactics.json axis defaults; tests/tactics.test.mjs). */
export const DEFAULT_TAC = Object.freeze({ preset: 0, auto: 0, block: 2, line: 2, lineMode: 0, compact: 1, widthOut: 1, press: 2, pressZone: 3,
  afterLoss: 0, marking: 0, shadow: 0, cover: 0, triggers: 0, buildUp: 1, directness: 2, tempo: 2, widthIn: 1, rest: 0, switches: 1,
  crossing: 1, counter: 0, fwHold: 0, corners: 1 });
/** Default duty index per formation tag (= tactics.json defaultDuty through dutyOrder; tests check). */
export const DUTY_DEFAULT = Object.freeze({ GK: 0, CB: 2, RCB: 2, LCB: 2, RB: 4, LB: 4, RWB: 4, LWB: 4, CM: 7, RCM: 7, LCM: 7, DM: 7, AM: 7, RM: 12, LM: 12,
  RW: 15, LW: 15, ST: 15, CF: 15 });
function makeTac(src) {
  const r = {};
  for (let i = 0; i < TAC_KEYS.length; i++) { const k = TAC_KEYS[i]; const v = src?.[k]; r[k] = typeof v === 'number' ? v | 0 : DEFAULT_TAC[k]; }
  return r;
}
/** U6 (D-U6-game-0): per-slot instruction bytes (move | press << 3 | mark << 5; 0 = defaults). */
function makeInst(src) {
  const d = [];
  for (let k = 0; k < TEAM_SIZE; k++) { const v = src?.[k]; d.push(typeof v === 'number' && v >= 0 && v <= 127 ? v | 0 : 0); }
  return d;
}
function makeDuty(src) {
  const d = [];
  for (let k = 0; k < TEAM_SIZE; k++) { const v = src?.[k]; d.push(typeof v === 'number' && v >= 0 && v <= 255 ? v | 0 : 255); }
  return d;
}

/** One player record (all fields of §4.3). */
function makePlayer(id) {
  const p = {
    id, team: teamOf(id), num: (id % TEAM_SIZE) + 1, role: ROLE_442[id % TEAM_SIZE],
    x: 0, y: 0, vx: 0, vy: 0, face: 0,
    act: 'idle', actT: 0, actDir: 0, stamina: 1, card: 0, sentOff: false,
    ctrl: -1,
    spr: 1,          // U10: sprint energy 0..1 (control.js / sim.js sprintEnergy; gameplay.player.sprint)
    skill: 0,        // U16/R1: dribbling-move subtype byte (skills.js: kind = skill & 7, bit 3 = mirrored side); kept until skCd runs out
    skCd: 0,         // U16/R1: s left of the dribbling-move cooldown (0 = ready)
    attr: { ...DEFAULT_ATTR },
  };
  stabilizeShape(p); stabilizeShape(p.attr);
  return p;
}

/** Fresh ball at rest on the centre spot. */
export function makeBall() {
  const b = {
    x: CX, y: CY, z: 0, vx: 0, vy: 0, vz: 0, spin: 0,
    owner: -1, lastTouch: -1, lastTeam: -1,
    at: stabilizeShape({ t: AT_NEVER, dx: 0, dy: 0, kicker: -1, mult: 1 }),
    flags: 0,
  };
  return stabilizeShape(b);
}

/**
 * The referee (U3, D-U3-game-0): sim-owned, not a physics body (ai/referee.js
 * moves him; rules.js sets his acts). act ∈ REF_ACTS, actT s in the act, target =
 * player index the act is about (−1 none). During 'point' face = pointing direction.
 * next = REF_ACTS index of the act that follows the whistle (sim-internal; not in the snapshot).
 */
export function makeReferee() {
  return stabilizeShape({ x: CX - 8, y: CY - 6, vx: 0, vy: 0, face: 0, act: 'idle', actT: 0, target: -1, next: 0 });
}

/**
 * Formation slot of player i (U3, D-U3-game-4): i % 11 unless his team has had
 * outfield players sent off. Each vacant outfield slot (ascending) is taken by
 * the highest-indexed active team-mate whose own slot is higher (the forwards
 * drop in first: a 10-man team keeps its defence and plays one forward short).
 * Pure function of the sentOff flags (no stored mapping): rollback/replay safe.
 */
export function slotOf(state, i) {
  const t = i < TEAM_SIZE ? 0 : 1, base = t * TEAM_SIZE, k = i - base, P = state.players;
  if (k === 0) return 0;
  let any = false;
  for (let j = 1; j < TEAM_SIZE; j++) if (P[base + j].sentOff) { any = true; break; }
  if (!any) return k;
  let used = 0;                                    // bit j: player base + j already moved
  let mine = k;
  for (let s = 1; s < TEAM_SIZE; s++) {
    if (!P[base + s].sentOff) continue;
    for (let j = TEAM_SIZE - 1; j > s; j--) {
      if (P[base + j].sentOff || (used >> j) & 1) continue;
      used |= 1 << j;
      if (j === k) mine = s;
      break;
    }
  }
  return mine;
}

/**
 * Pick 11 starters from a teams.json team: GK first, then DF, MF, FW in file
 * order. Returns null if the team has no usable data.
 */
function startersOf(team) {
  if (!team || !Array.isArray(team.players)) return null;
  const st = team.players.filter((p) => p.starter);
  if (st.length < TEAM_SIZE) return null;
  const by = (pos) => st.filter((p) => p.pos === pos);
  const order = [...by('GK'), ...by('DF'), ...by('MF'), ...by('FW')];
  return order.length >= TEAM_SIZE ? order.slice(0, TEAM_SIZE) : null;
}

/** U5: the 11 players of a line-up (shirt numbers by formation slot), or null if it does not resolve. */
function lineupOf(team, lineup) {
  if (!team || !Array.isArray(team.players) || !Array.isArray(lineup) || lineup.length !== TEAM_SIZE) return null;
  const out = [];
  for (const n of lineup) {
    const p = team.players.find((q) => q.num === n);
    if (!p || out.includes(p)) return null;
    out.push(p);
  }
  return out;
}

/** U16 J1: the 11 players a match puts on the pitch for `team` (by formation slot: the line-up, else the starters); null if unknown. */
export function matchXI(team, lineup = null) { return lineupOf(team, lineup) ?? startersOf(team); }

/**
 * Create a new match in the kick-off phase.
 * @param {object} [setup]
 * @param {number|string} [setup.seed=1]     match seed (→ rngState u32)
 * @param {object[]} [setup.teams]           two teams.json team objects (optional)
 * @param {number} [setup.kickoffTeam=0]     team that kicks off
 * @param {Array<{team:number, solo?:boolean, player?:number}|null>} [setup.humans]  human slots 0/1 → team (U16 J1: solo + player = formation slot 0..10 controlled for the whole match)
 * @param {object[]} [setup.tactics]        U5: [TacRec|null, TacRec|null] (null → EQUILIBRADO)
 * @param {number[][]} [setup.duties]       U5: [number[11]|null ×2] duty indices by slot (null → 255 = slot default)
 * @param {number[][]} [setup.lineups]      U5: [number[11]|null ×2] shirt numbers by slot (null → starters)
 * @param {boolean} [setup.offside=true]    U5: offside law (aux.offRule)
 * @param {number[][]} [setup.zones]       U66: [number[ZN]|null ×2] spots and action zones per slot and phase (zones.js)
 * @param {number[][]} [setup.insts]        U6: [number[11]|null ×2] per-slot instruction bytes (tactics.encodeInst)
 * @param {object} [setup.ball]             U6: ball physics multipliers { speed, gravity, drag, friction, bounce, curl }
 * @param {boolean} [setup.knockout=false] knockout match: extra time + penalty shootout when level (aux.ko)
 * @param {number[]} [setup.firstLeg]     U65: goals of the teams [0, 1] in the first leg (with setup.knockout; aux.leg, leg0, leg1)
 * @param {object} [setup.conditions]     U11: { surface, weather, windDir, windStr } (game/conditions.js; aux.surf/wthr/windX/windY)
 * @param {object} [setup.rules]          U21: per-match rules { maxSubs?: 1..11, backPass?: bool } (aux.rSubs / bpRule;
 *                                          absent = gameplay.match.maxSubs and no back-pass rule)
 * @param {object} [setup.start]          U76: begin at minute 45..89 with a score (startAt below)
 * @param {boolean} [setup.switchAssist=false] U9: assisted auto-switch for the human slots (ctl.assist)
 * @param {number} [setup.pitchScale]       U2: pitch size (pitch.PITCH_PRESETS; clamped). Applied
 *                                          with pitch.setPitchScale first; omitted → the active one.
 * @returns MatchState
 */
export function createMatch(setup = {}) {
  if (setup.pitchScale !== undefined && setup.pitchScale !== null) setPitchScale(setup.pitchScale);   // U2: before anything reads the pitch
  const kickoffTeam = setup.kickoffTeam ?? 0;
  const state = {
    tick: 0,
    phase: 'kickoff',
    phaseT: 0,
    clock: 0, half: 1, score: [0, 0], rngState: seedFrom(setup.seed ?? 1),
    restart: makeRestartRec('kickoff', kickoffTeam, CX, CY, -1),
    ball: makeBall(),
    players: [],
    ctrlOf: [-1, -1],
    form: [setup.formations?.[0] ?? '4-4-2', setup.formations?.[1] ?? '4-4-2'],   // formation names (data/formations.json)
    ctl: [makeCtl(), makeCtl()],
    aux: null,
    referee: makeReferee(),
    tac: [makeTac(setup.tactics?.[0]), makeTac(setup.tactics?.[1])],      // U5 (D-U5-design-2)
    duty: [makeDuty(setup.duties?.[0]), makeDuty(setup.duties?.[1])],
    inst: [makeInst(setup.insts?.[0]), makeInst(setup.insts?.[1])],      // U6 (D-U6-game-0)
    zones: [makeZones(setup.zones?.[0]), makeZones(setup.zones?.[1])],   // U66 (D-U66-5): spots and zones per phase (zones.js)
  };
  state.aux = makeAux(setup, state.rngState);
  stabilizeShape(state);
  for (let i = 0; i < NUM_PLAYERS; i++) state.players.push(makePlayer(i));

  // Team data (numbers, roles, attributes) when provided.
  for (let t = 0; t < 2; t++) {
    const xi = lineupOf(setup.teams?.[t], setup.lineups?.[t]) ?? startersOf(setup.teams?.[t]);
    if (!xi) continue;
    for (let k = 0; k < TEAM_SIZE; k++) {
      const p = state.players[t * TEAM_SIZE + k], src = xi[k];
      p.num = src.num; p.role = ROLES.includes(src.pos) ? src.pos : p.role;
      // U5 / U65: 0..10 with one decimal (the FULL keyframe sends the tenths as u8)
      // U83 (D-U83-1): a star plays above the scale in what he is best at (traits.js)
      const trait = traitOf(src);
      for (const a of ATTRS) if (typeof src[a] === 'number') p.attr[a] = boostedAttr(src, a, trait);
    }
  }

  if (setup.start) startAt(state, setup);   // U76
  placeForKickoff(state, kickoffTeam);

  // Human control: slot s controls a team; start on that team's first forward.
  const humans = setup.humans ?? [{ team: 0 }, null];
  for (let s = 0; s < 2; s++) {
    const h = humans[s];
    if (!h) continue;
    // U8 co-op: a second slot on the same team starts on the other forward (10)
    // U16 J1 (D-U16-J1-1): single-player mode — humans[s] = { team, solo: true, player: k } controls formation
    // slot k (0 = the keeper) for the whole match
    const solo = !!h.solo && Number.isInteger(h.player) && h.player >= 0 && h.player < TEAM_SIZE;
    const idx = h.team * TEAM_SIZE + (solo ? h.player : s === 1 && humans[0] && humans[0].team === h.team ? 10 : 9);
    state.ctrlOf[s] = idx;
    state.players[idx].ctrl = s;
    if (solo) { state.ctl[s].solo = 1; state.ctl[s].gk = h.player === 0 ? 1 : 0; state.ctl[s].gkAuto = h.player === 0 && h.gkAssist !== false ? 1 : 0; }   // U17 J2: keeper assist (default on)
    // U9 (D-U9-3): assisted auto-switch per slot (humans[s].switchAssist, else setup.switchAssist; OPTIONS)
    const as = h.switchAssist ?? setup.switchAssist;
    state.ctl[s].assist = as === true || as === 1 || as === 'assisted' ? 1 : 0;
  }
  return state;
}

/**
 * U76 (manager/dugout.js joinStart): the match begins in the second half with what already happened: setup.start =
 * { minute 45..89, score, subs: [n, n], off: [[shirt numbers], …], sta: [{ num: 0..1 }, …] }. Offline only.
 */
function startAt(state, setup) {
  const S = setup.start, a = state.aux;
  state.half = 2;
  state.clock = (setup.halfLength_s ?? 0) * Math.max(0, Math.min(44, S.minute - 45)) / 45;
  state.score[0] = S.score[0] | 0; state.score[1] = S.score[1] | 0;
  a.subs0 = S.subs[0] | 0; a.subs1 = S.subs[1] | 0;
  const pack = (l) => l.reduce((v, n) => v * 100 + n, 0);
  a.subOff0 = pack(S.off[0]); a.subOff1 = pack(S.off[1]);
  for (const p of state.players) { const v = S.sta?.[p.team]?.[p.num]; if (typeof v === 'number') p.stamina = v; }
}

/**
 * Put both teams in their kick-off positions for the current half and set the
 * ball on the centre spot. The kicking team's first forward (index 9) stands
 * at the ball as taker. Usable by rules.js for every kick-off.
 */
export function placeForKickoff(state, kickoffTeam, layouts = null) {
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i];
    const k = slotOf(state, i);                    // U3: a 10-man team fills the vacant slot
    const bottom = defendedEnd(p.team, state.half) === 1;
    // layouts[team][k] = [x, d] (d = m from own goal line, bottom-goal frame; teams.js kickoffSlots)
    const L = layouts?.[p.team]?.[k];
    const ks = L ? 1 : PITCH_SCALE;                 // layouts are world metres; the fallback is the legacy slot frame (U1)
    const xd = L || KICKOFF_442[k];
    let x = xd[0] * ks, y = LENGTH - xd[1] * ks;
    if (!bottom) { x = WIDTH - x; y = LENGTH - y; }
    if (p.sentOff) { x = p.x > CX ? WIDTH + 4 : -4; y = CY + (p.team ? 3 : -3) + (i % TEAM_SIZE) * 0.2; }  // sent-off players stay off the pitch
    p.x = x; p.y = y; p.vx = 0; p.vy = 0;
    p.face = bottom ? -PI / 2 : PI / 2;            // face the opponent goal
    p.act = 'idle'; p.actT = 0; p.actDir = p.face;
  }
  // taker: the first forward still on the pitch (slot 9, 10, then backwards)
  let tk = kickoffTeam * TEAM_SIZE + 9;
  for (const k of [9, 10, 8, 7, 6, 5, 4, 3, 2, 1]) if (!state.players[kickoffTeam * TEAM_SIZE + k].sentOff) { tk = kickoffTeam * TEAM_SIZE + k; break; }
  const taker = state.players[tk];
  const bottom = defendedEnd(kickoffTeam, state.half) === 1;
  taker.x = CX; taker.y = CY + (bottom ? 0.6 : -0.6);
  const b = state.ball;
  b.x = CX; b.y = CY; b.z = 0; b.vx = b.vy = b.vz = 0; b.spin = 0;
  b.owner = -1; b.flags = 0; b.at.t = AT_NEVER; b.at.kicker = -1;
  state.restart = makeRestartRec('kickoff', kickoffTeam, CX, CY, taker.id);
  return state;
}

// ---------------------------------------------------------------------------
// Clone / copy. MatchState gets a specialised field-by-field copy (B2-fix-game:
// the generic keyed copy boxed every double, ~6.5 KB per call, and the guest
// copies ~15 states per frame). Anything else (or a state with unknown extra
// top-level fields) falls back to the generic plain-data copy.
// Adding a MatchState field: add it to makeX/copyMatch below (state.test
// compares copyInto/clone against a JSON round trip of a played match).
// ---------------------------------------------------------------------------
const MATCH_KEYS = 19;            // tick phase phaseT clock half score rngState restart ball players ctrlOf form ctl aux referee tac duty inst zones
const _spareRestart = new WeakMap();   // dst → restart object kept while dst.restart is null (no realloc)

/** True if v has exactly the MatchState shape copyMatch knows. */
function isMatchState(v) {
  if (!v || typeof v !== 'object' || !Array.isArray(v.players) || !v.ball || !v.aux || !v.ctl || !v.form || !v.referee || !v.tac || !v.duty || !v.inst || !v.zones) return false;
  let n = 0;
  for (const k in v) if (k) n++;   // fast-mode objects: enum cache, no allocation
  return n === MATCH_KEYS;
}

/** Deep clone of plain data (objects, arrays, typed arrays, primitives). MatchStates keep the createMatch shapes. */
export function clone(v) {
  if (isMatchState(v)) return copyMatch(emptyMatch(v), v);
  return cloneGeneric(v);
}
function cloneGeneric(v) {
  if (v === null || typeof v !== 'object') return v;
  if (ArrayBuffer.isView(v)) return v.slice();
  if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = cloneGeneric(v[i]); return a; }
  const o = {};
  for (const k in v) o[k] = cloneGeneric(v[k]);
  return o;
}

/** A MatchState skeleton with the same object shapes (hidden classes) as createMatch. */
function emptyMatch(src) {
  const st = {
    tick: 0, phase: 'kickoff', phaseT: 0, clock: 0, half: 1, score: [0, 0], rngState: 0,
    restart: null, ball: makeBall(), players: [], ctrlOf: [-1, -1], form: ['', ''],
    ctl: [makeCtl(), makeCtl()], aux: makeAux({}, 0), referee: makeReferee(),
    tac: [makeTac(null), makeTac(null)], duty: [makeDuty(null), makeDuty(null)], inst: [makeInst(null), makeInst(null)],
    zones: [makeZones(null), makeZones(null)],
  };
  stabilizeShape(st);
  for (let i = 0; i < src.players.length; i++) st.players.push(makePlayer(i));
  return st;
}
function makeRestart() { return makeRestartRec('kickoff', 0, 0, 0, -1); }

/**
 * Copy src into dst in place, reusing dst's nested objects/arrays. Returns
 * dst. Zero allocations in steady state for MatchStates (a null restart keeps
 * dst's restart object aside for reuse). Use for the loop's prev/cur double
 * buffer and for prediction rewinds.
 */
export function copyInto(dst, src) {
  if (isMatchState(src) && isMatchState(dst) && dst.players.length === src.players.length) return copyMatch(dst, src);
  return copyGeneric(dst, src);
}

function copyMatch(d, s) {
  d.tick = s.tick; d.phase = s.phase; d.phaseT = s.phaseT; d.clock = s.clock; d.half = s.half;
  d.score[0] = s.score[0]; d.score[1] = s.score[1]; d.rngState = s.rngState;
  const sr = s.restart;
  if (sr) {
    let r = d.restart;
    if (!r) { r = _spareRestart.get(d); if (!r) r = makeRestart(); d.restart = r; }
    r.kind = sr.kind; r.team = sr.team; r.x = sr.x; r.y = sr.y; r.takerId = sr.takerId;
  } else if (d.restart) { _spareRestart.set(d, d.restart); d.restart = null; }
  const sb = s.ball, db = d.ball;
  db.x = sb.x; db.y = sb.y; db.z = sb.z; db.vx = sb.vx; db.vy = sb.vy; db.vz = sb.vz; db.spin = sb.spin;
  db.owner = sb.owner; db.lastTouch = sb.lastTouch; db.lastTeam = sb.lastTeam; db.flags = sb.flags;
  const sa = sb.at, da = db.at;
  da.t = sa.t; da.dx = sa.dx; da.dy = sa.dy; da.kicker = sa.kicker; da.mult = sa.mult;
  for (let i = 0; i < s.players.length; i++) {
    const p = s.players[i], q = d.players[i];
    q.id = p.id; q.team = p.team; q.num = p.num; q.role = p.role;
    q.x = p.x; q.y = p.y; q.vx = p.vx; q.vy = p.vy; q.face = p.face;
    q.act = p.act; q.actT = p.actT; q.actDir = p.actDir; q.stamina = p.stamina; q.card = p.card; q.sentOff = p.sentOff;
    q.ctrl = p.ctrl; q.spr = p.spr; q.skill = p.skill ?? 0; q.skCd = p.skCd ?? 0;   // U16/R1
    const pa = p.attr, qa = q.attr;
    qa.speed = pa.speed; qa.shooting = pa.shooting; qa.passing = pa.passing; qa.tackling = pa.tackling; qa.keeping = pa.keeping;
    qa.endurance = pa.endurance; qa.positioning = pa.positioning; qa.vision = pa.vision; qa.heading = pa.heading; qa.dribbling = pa.dribbling;
  }
  d.ctrlOf[0] = s.ctrlOf[0]; d.ctrlOf[1] = s.ctrlOf[1];
  d.form[0] = s.form[0]; d.form[1] = s.form[1];
  for (let k = 0; k < 2; k++) {
    const c = s.ctl[k], e = d.ctl[k];
    e.fireT = c.fireT; e.prevFire = c.prevFire; e.prevFire2 = c.prevFire2; e.atKicker = c.atKicker; e.switchT = c.switchT; e.aim = c.aim; e.nbT = c.nbT;
    e.prevShoot = c.prevShoot ?? false; e.shootT = c.shootT ?? -1; e.lockK = c.lockK ?? -2;
    e.prevThru = c.prevThru ?? false; e.loftT = c.loftT ?? -1; e.thruT = c.thruT ?? -1; e.assist = c.assist ?? 0; e.asOwn = c.asOwn ?? -2; e.tx = c.tx ?? -1; e.ty = c.ty ?? -1;
    e.gk = c.gk ?? 0; e.prevGk = c.prevGk ?? false; e.gkH = c.gkH ?? 0;   // U11
    e.prevSpr = c.prevSpr ?? false; e.sprT = c.sprT ?? -1; e.sprA = c.sprA ?? 0;   // U16/R1
    e.solo = c.solo ?? 0; e.call = c.call ?? 0; e.callT = c.callT ?? -1; e.gkAuto = c.gkAuto ?? 0;   // U16 J1; U17 J2
    e.gd = c.gd ?? 0; e.gdT = c.gdT ?? 0; e.prevAsk = c.prevAsk ?? 0; e.ask = c.ask ?? 0; e.askT = c.askT ?? -1; e.askId = c.askId ?? -1;   // U92
  }
  const x = s.aux, y = d.aux;
  y.started = x.started; y.ref = x.ref; y.halfLen = x.halfLen; y.firstKick = x.firstKick; y.kickId = x.kickId; y.kickT = x.kickT;
  y.noOwnId = x.noOwnId; y.noOwnT = x.noOwnT; y.passTo = x.passTo; y.noDirect = x.noDirect; y.takeT = x.takeT; y.holdT = x.holdT;
  y.react0 = x.react0; y.react1 = x.react1; y.penDive = x.penDive; y.slideBall = x.slideBall; y.slideBody = x.slideBody;
  y.actHit = x.actHit; y.shot = x.shot; y.shots0 = x.shots0; y.shots1 = x.shots1; y.onTgt0 = x.onTgt0; y.onTgt1 = x.onTgt1;
  y.saves0 = x.saves0; y.saves1 = x.saves1; y.fouls0 = x.fouls0; y.fouls1 = x.fouls1; y.stillT = x.stillT;
  y.dry0 = x.dry0; y.dry1 = x.dry1; y.atRef = x.atRef; y.atG = x.atG;
  y.yel0 = x.yel0; y.yel1 = x.yel1; y.red0 = x.red0; y.red1 = x.red1; y.gkDive0 = x.gkDive0; y.gkDive1 = x.gkDive1; y.pitch = x.pitch;
  y.fsBy = x.fsBy; y.fsOn = x.fsOn; y.fsCard = x.fsCard; y.fsWhy = x.fsWhy; y.fsShown = x.fsShown; y.fsMask = x.fsMask;
  y.lossT0 = x.lossT0; y.lossT1 = x.lossT1; y.adj0 = x.adj0; y.adj1 = x.adj1; y.adjT0 = x.adjT0; y.adjT1 = x.adjT1;
  y.offRule = x.offRule; y.offMask = x.offMask; y.offTeam = x.offTeam; y.offBy = x.offBy; y.offs0 = x.offs0; y.offs1 = x.offs1;
  y.bpSpeed = x.bpSpeed; y.bpGrav = x.bpGrav; y.bpDrag = x.bpDrag; y.bpRoll = x.bpRoll; y.bpBounce = x.bpBounce; y.bpCurl = x.bpCurl;
  y.subs0 = x.subs0; y.subs1 = x.subs1; y.subOff0 = x.subOff0; y.subOff1 = x.subOff1; y.spWait = x.spWait ?? 0;
  y.ko = x.ko; y.soFirst = x.soFirst; y.soN0 = x.soN0; y.soN1 = x.soN1; y.soG0 = x.soG0; y.soG1 = x.soG1;
  y.soBits0 = x.soBits0; y.soBits1 = x.soBits1; y.soRes = x.soRes;
  y.surf = x.surf ?? 0; y.wthr = x.wthr ?? 0; y.windX = x.windX ?? 0; y.windY = x.windY ?? 0;   // U11
  y.rSubs = x.rSubs ?? 0; y.bpRule = x.bpRule ?? 0; y.bpBan = x.bpBan ?? 0; y.bpBy = x.bpBy ?? -1; y.bpT = x.bpT ?? 0;   // U21
  y.sim = x.sim ?? 0;   // U26
  y.advBy = x.advBy ?? 0; y.advOn = x.advOn ?? 0; y.advX = x.advX ?? 0; y.advY = x.advY ?? 0; y.advT = x.advT ?? 0;   // U75
  y.advCard = x.advCard ?? 0; y.advWhy = x.advWhy ?? 0; y.lostM = x.lostM ?? 0; y.addM = x.addM ?? 0; y.injMask = x.injMask ?? 0; y.indir = x.indir ?? 0; y.mom = x.mom ?? 0;
  if (x.leg || y.leg) { y.leg = x.leg ?? 0; y.leg0 = x.leg0 ?? 0; y.leg1 = x.leg1 ?? 0; }   // U65
  for (let t = 0; t < 2; t++) {
    const st = s.tac[t], dt = d.tac[t];
    for (let i = 0; i < TAC_KEYS.length; i++) dt[TAC_KEYS[i]] = st[TAC_KEYS[i]];
    const sd = s.duty[t], dd = d.duty[t];
    for (let k = 0; k < TEAM_SIZE; k++) dd[k] = sd[k];
    const si = s.inst[t], di = d.inst[t];
    for (let k = 0; k < TEAM_SIZE; k++) di[k] = si[k];
    const sz = s.zones[t], dz = d.zones[t];
    for (let k = 0; k < ZN; k++) dz[k] = sz[k];
  }
  const sr2 = s.referee, dr = d.referee;
  dr.x = sr2.x; dr.y = sr2.y; dr.vx = sr2.vx; dr.vy = sr2.vy; dr.face = sr2.face; dr.act = sr2.act; dr.actT = sr2.actT; dr.target = sr2.target; dr.next = sr2.next;
  return d;
}

function copyGeneric(dst, src) {
  if (Array.isArray(src)) {
    dst.length = src.length;
    for (let i = 0; i < src.length; i++) dst[i] = copyValue(dst[i], src[i]);
    return dst;
  }
  for (const k in dst) if (!(k in src)) delete dst[k];
  for (const k in src) dst[k] = copyValue(dst[k], src[k]);
  return dst;
}
function copyValue(d, s) {
  if (s === null || typeof s !== 'object') return s;
  if (ArrayBuffer.isView(s)) {
    if (d && d.constructor === s.constructor && d.length === s.length) { d.set(s); return d; }
    return s.slice();
  }
  if (Array.isArray(s)) return copyGeneric(Array.isArray(d) ? d : [], s);
  return copyGeneric(d && typeof d === 'object' && !Array.isArray(d) && !ArrayBuffer.isView(d) ? d : {}, s);
}

// ---------------------------------------------------------------------------
// Quantize (to the snapshot codec grid) and hash
// ---------------------------------------------------------------------------
const qv = (v, s) => Math.round(v * s) / s;
/** Quantize an angle to the u8 grid (multiples of 2π/256), result in (-π, π]. */
export function quantizeAngle(a) {
  let n = Math.round((a / TAU) * Q.ANG) & 255;
  if (n > 128) n -= 256;
  return (n * TAU) / Q.ANG;
}

/**
 * Quantize the continuous fields in place to the network grid (Q) so that the
 * host's state equals what a guest decodes from a snapshot. Idempotent.
 */
export function quantize(state) {
  const b = state.ball;
  b.x = qv(b.x, Q.POS); b.y = qv(b.y, Q.POS); b.z = qv(b.z, Q.Z);
  b.vx = qv(b.vx, Q.VEL); b.vy = qv(b.vy, Q.VEL); b.vz = qv(b.vz, Q.VEL);
  b.spin = qv(b.spin, Q.SPIN);
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    p.x = qv(p.x, Q.POS); p.y = qv(p.y, Q.POS);
    p.vx = qv(p.vx, Q.VEL); p.vy = qv(p.vy, Q.VEL);
    p.face = quantizeAngle(p.face);
  }
  const r = state.referee;
  if (r) { r.x = qv(r.x, Q.POS); r.y = qv(r.y, Q.POS); r.face = quantizeAngle(r.face); }
  return state;
}

/**
 * FNV-1a hash (u32) of the state, over values rounded to a fixed grid
 * (positions 1/256 m, velocities 1/64 m/s, times and angles 1/1024, spin
 * 1/127 — see Q). Fields are fed in a fixed order; enum strings are hashed by
 * index. Does not mutate the state. Two states with the same hash are equal
 * at that resolution; any sim divergence shows up within a few ticks.
 */
export function hashState(state) {
  const h = createHasher();
  h.u32(state.tick).u32(phaseIndex(state.phase)).q(state.phaseT, Q.TIME)
    .q(state.clock, Q.TIME).u32(state.half).u32(state.score[0]).u32(state.score[1])
    .u32(state.rngState);
  const r = state.restart;
  if (r) h.u32(1).u32(indexOf(RESTART_KINDS, r.kind)).i32(r.team).q(r.x, Q.POS).q(r.y, Q.POS).i32(r.takerId);
  else h.u32(0);
  const b = state.ball;
  h.q(b.x, Q.POS).q(b.y, Q.POS).q(b.z, Q.Z).q(b.vx, Q.VEL).q(b.vy, Q.VEL).q(b.vz, Q.VEL)
    .q(b.spin, Q.SPIN).i32(b.owner).i32(b.lastTouch).i32(b.lastTeam)
    .q(b.at.t, Q.TIME).q(b.at.dx, Q.VEL).q(b.at.dy, Q.VEL).i32(b.at.kicker).q(b.at.mult, Q.TIME)
    .u32(b.flags);
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    h.u32(p.id).u32(p.team).u32(p.num).u32(roleIndex(p.role))
      .q(p.x, Q.POS).q(p.y, Q.POS).q(p.vx, Q.VEL).q(p.vy, Q.VEL).q(p.face, Q.TIME)
      .u32(actIndex(p.act)).q(p.actT, Q.TIME).q(p.actDir, Q.TIME).q(p.stamina, Q.TIME)
      .u32(p.card).bool(p.sentOff).i32(p.ctrl).q(p.spr, Q.TIME);   // U10: sprint energy
    if (p.skill || p.skCd) h.u32(16).u32(p.skill & 255).q(p.skCd, Q.TIME);   // U16/R1: only when used (CPU-only goldens unchanged)
    const a = p.attr;
    h.q(a.speed, 16).q(a.shooting, 16).q(a.passing, 16).q(a.tackling, 16).q(a.keeping, 16);
    if (a.endurance !== undefined) h.q(a.endurance, 16).q(a.positioning, 16).q(a.vision, 16).q(a.heading, 16).q(a.dribbling, 16);   // U5
  }
  h.i32(state.ctrlOf[0]).i32(state.ctrlOf[1]);
  // S6 bookkeeping (absent in pre-S6 states: hashed as a 0 marker)
  if (state.form) h.u32(1).str(state.form[0]).str(state.form[1]); else h.u32(0);
  if (state.tac && state.duty) {      // U5 tactics (absent in pre-U5 states: 0 marker)
    h.u32(1);
    for (let t = 0; t < 2; t++) {
      for (let i = 0; i < TAC_KEYS.length; i++) h.u32(state.tac[t][TAC_KEYS[i]] & 0xff);
      for (let k = 0; k < TEAM_SIZE; k++) h.u32(state.duty[t][k] & 0xff);
    }
  } else h.u32(0);
  if (state.inst) {                   // U6 per-slot instructions: hashed only when any is set (pre-U6 goldens unchanged)
    let any = 0;
    for (let t = 0; t < 2; t++) for (let k = 0; k < TEAM_SIZE; k++) any |= state.inst[t][k];
    if (any) { h.u32(2); for (let t = 0; t < 2; t++) for (let k = 0; k < TEAM_SIZE; k++) h.u32(state.inst[t][k] & 0xff); }
  }
  if (state.zones && (hasZones(state.zones[0]) || hasZones(state.zones[1]))) {   // U66: hashed only when something is drawn
    h.u32(3); for (let t = 0; t < 2; t++) for (let k = 0; k < ZN; k++) h.u32(state.zones[t][k] & 0xff);
  }
  if (state.ctl) {
    for (let s = 0; s < 2; s++) {
      const c = state.ctl[s];
      h.q(c.fireT, Q.TIME).bool(c.prevFire).bool(c.prevFire2).i32(c.atKicker).q(c.switchT, Q.TIME).q(c.aim, Q.TIME).q(c.nbT ?? -1, Q.TIME);
      if (c.prevShoot || (c.shootT ?? -1) !== -1 || (c.lockK ?? -2) !== -2) h.u32(3).q(c.shootT ?? -1, Q.TIME).bool(c.prevShoot).i32(c.lockK ?? -2);   // U7: only when used (older goldens unchanged)
      if (c.prevThru || (c.loftT ?? -1) >= 0 || (c.thruT ?? -1) >= 0 || c.assist || (c.asOwn ?? -2) !== -2 || (c.tx ?? -1) >= 0) {   // U9: only when used
        h.u32(4).q(c.loftT ?? -1, Q.TIME).q(c.thruT ?? -1, Q.TIME).bool(!!c.prevThru).i32(c.assist | 0).i32(c.asOwn ?? -2).q(c.tx ?? -1, Q.POS).q(c.ty ?? -1, Q.POS);
      }
      if (c.gk || c.prevGk || c.gkH) h.u32(5).i32(c.gk | 0).bool(!!c.prevGk).i32(c.gkH | 0);   // U11: only when used
      if (c.prevSpr || (c.sprT ?? -1) >= 0) h.u32(6).bool(!!c.prevSpr).q(c.sprT ?? -1, Q.TIME).q(c.sprA ?? 0, Q.TIME);   // U16/R1: only when used
      if (c.solo || c.call || (c.callT ?? -1) >= 0) h.u32(7).i32((c.solo | 0) | ((c.gkAuto | 0) << 1)).i32(c.call | 0).q(c.callT ?? -1, Q.TIME);   // U16 J1: only when used
      if (c.gd || c.gdT || c.prevAsk || c.ask) h.u32(92).i32(c.gd | 0).q(c.gdT ?? 0, Q.TIME).i32(c.prevAsk | 0).i32(c.ask | 0).q(c.askT ?? -1, Q.TIME).i32(c.askId ?? -1);   // U92: only when used
    }
  } else h.u32(0);
  if (state.aux) { const a = state.aux; for (let i = 0; i < AUX_KEYS.length; i++) h.q(a[AUX_KEYS[i]], Q.TIME); } else h.u32(0);
  // knockout bookkeeping: hashed only in knockout matches (normal-match goldens unchanged)
  if (state.aux && state.aux.ko) { const a = state.aux; h.u32(7); for (let i = 0; i < KO_AUX_KEYS.length; i++) h.q(a[KO_AUX_KEYS[i]] ?? 0, Q.TIME); }
  if (state.aux && state.aux.leg) h.u32(65).i32(state.aux.leg0 | 0).i32(state.aux.leg1 | 0);   // U65
  // U11 match conditions: hashed only when not normal / clear / calm (older goldens unchanged)
  if (hasConditions(state.aux)) { const a = state.aux; h.u32(11); for (let i = 0; i < COND_AUX_KEYS.length; i++) h.q(a[COND_AUX_KEYS[i]] ?? 0, Q.TIME); }
  // U21 per-match rules: hashed only when a rule is set (matches without setup.rules unchanged)
  if (hasRules(state.aux)) { const a = state.aux; h.u32(21); for (let i = 0; i < RULE_HASH_N; i++) h.q(a[RULE_AUX_KEYS[i]] ?? 0, Q.TIME); }
  if (state.aux && state.aux.sim) { h.u32(26); h.q(state.aux.sim, Q.TIME); }   // U26 SIMULATION match
  if (hasLive(state.aux)) { const a = state.aux; h.u32(75); for (let i = LIVE_N0; i < MOM_AT; i++) h.q(a[RULE_AUX_KEYS[i]] ?? 0, Q.TIME); }   // U75
  if (state.aux && state.aux.mom) h.u32(92).q(state.aux.mom, Q.TIME);   // U92
  const rf = state.referee;   // U3: the referee is sim state (absent in pre-U3 states: 0 marker)
  if (rf) h.u32(1).q(rf.x, Q.POS).q(rf.y, Q.POS).q(rf.vx, Q.VEL).q(rf.vy, Q.VEL).q(rf.face, Q.TIME).u32(indexOf(REF_ACTS, rf.act)).q(rf.actT, Q.TIME).i32(rf.target).u32(rf.next | 0);
  else h.u32(0);
  return h.value;
}

// ---------------------------------------------------------------------------
// InputFrame — { ang: 0..255, mag: 0..15, fire, fire2, shoot, thru, sprint, keeper }; codec 3-byte form
// [u8 ang, u8 (mag << 4) | buttons, u8 buttons2] (SYNTHESIS §4.3/§5; U10: + the third byte, SPRINT; U11: KEEPER bit 1).
// ang 0 = +x (right), 64 = +y (down-screen), 128 = left, 192 = up.
// ---------------------------------------------------------------------------
export function createInput() { return { ang: 0, mag: 0, fire: false, fire2: false, shoot: false, thru: false, sprint: false, keeper: false, skReq: 0 }; }
// U56 (D-U56-2): skReq = a dribble request from the pad's right stick (engine/input/rstick.js), byte 2 bits 2..7
// (6 bits; older frames carry 0 there = no request). 0 none; FLICK + d (d = 0..15, absolute direction d·TAU/16,
// the InputFrame angle convention) = a flick; ZIG + d = a side-to-side flick starting toward d (stepover feinting
// that way); SPIN + o·2 + w (o = 0..7 the octant the stick ends at, w = 1 when the sweep went the way the angle
// grows) = a half circle (roulette); R3 = the stick pressed (stepover, side automatic).
export const SKREQ = Object.freeze({ NONE: 0, FLICK: 1, ZIG: 17, SPIN: 33, R3: 49, MAX: 49,
  BITS: 56, GUARD: 1, ASK_RUN: 2, ASK_NEAR: 4 });   // U92 (D-U92-1): 56 + bits = the duel buttons (guard held, ask for a run / for support), 57..63
/** A valid skReq code, or 0. */
export const skReqOk = (q) => (q > 0 && (q <= SKREQ.MAX || (q > SKREQ.BITS && q <= SKREQ.BITS + 7)) ? q | 0 : 0);

/** Build an InputFrame from a stick vector (any length; clamped to 1). */
export function inputFromVector(dx, dy, fire = false, fire2 = false, out = createInput(), shoot = false, thru = false, sprint = false, keeper = false, skReq = 0) {
  const l = Math.sqrt(dx * dx + dy * dy);
  out.fire = !!fire; out.fire2 = !!fire2; out.shoot = !!shoot; out.thru = !!thru; out.sprint = !!sprint; out.keeper = !!keeper;
  out.skReq = skReqOk(skReq);   // U56, U92
  if (l < 1e-6) { out.ang = 0; out.mag = 0; return out; }
  out.ang = Math.round((atan2(dy, dx) / TAU) * 256) & 255;
  const m = Math.round((l > 1 ? 1 : l) * 15);
  out.mag = m < 1 ? 1 : m;
  return out;
}
/** Stick direction × magnitude (0..1) as [dx, dy] (deterministic trig). */
export function inputVector(inp, out = [0, 0]) {
  if (inp.mag === 0) { out[0] = 0; out[1] = 0; return out; }
  const a = (inp.ang * TAU) / 256, m = inp.mag / 15;
  out[0] = cos(a) * m; out[1] = sin(a) * m; return out;
}
/** InputFrame → [b0, b1, b2] bytes (INPUT_FRAME, written into out at offset). */
export function encodeInput(inp, out = new Uint8Array(INPUT_FRAME), offset = 0) {
  out[offset] = inp.ang & 255;
  out[offset + 1] = ((inp.mag & 15) << 4) | (inp.fire ? BUTTONS.FIRE : 0) | (inp.fire2 ? BUTTONS.FIRE2 : 0) | (inp.shoot ? BUTTONS.SHOOT : 0) | (inp.thru ? BUTTONS.THRU : 0);
  out[offset + 2] = (inp.sprint ? BUTTONS2.SPRINT : 0) | (inp.keeper ? BUTTONS2.KEEPER : 0) | (((inp.skReq | 0) & 63) << 2);   // U56: skReq bits 2..7
  return out;
}
/** Bytes → InputFrame. */
export function decodeInput(bytes, offset = 0, out = createInput()) {
  out.ang = bytes[offset]; const b = bytes[offset + 1];
  out.mag = b >> 4; out.fire = (b & BUTTONS.FIRE) !== 0; out.fire2 = (b & BUTTONS.FIRE2) !== 0; out.shoot = (b & BUTTONS.SHOOT) !== 0; out.thru = (b & BUTTONS.THRU) !== 0;
  out.sprint = (bytes[offset + 2] & BUTTONS2.SPRINT) !== 0; out.keeper = (bytes[offset + 2] & BUTTONS2.KEEPER) !== 0;
  out.skReq = skReqOk(bytes[offset + 2] >> 2);   // U56, U92 (codes without a meaning: none)
  return out;
}

// ---------------------------------------------------------------------------
// Event — { t: tick, kind, ...data }
// ---------------------------------------------------------------------------
/** Create an event record. `kind` must be one of EVENT_KINDS. */
export function makeEvent(tick, kind, data) {
  const e = { t: tick, kind };
  if (data) for (const k in data) e[k] = data[k];
  return e;
}
