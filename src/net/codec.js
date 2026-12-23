// codec.js — binary game packets (SYNTHESIS §5, docs/research/netcode.md §7.2).
// Little-endian DataView everywhere; encoders write into caller-owned buffers
// (no allocation per tick).
//
//   SNAPSHOT 0x01  host → guest, unreliable, every host tick ........ 215 B
//                  (231 B in a knockout match: + the half / shootout tail, see below)
//   INPUT    0x02  guest → host, unreliable, every guest tick ........ 33 B (U10: 3-byte frames)
//   PING 0x03 / PONG 0x04  RTT / clock offset (idle, pre-match) ...... 9 / 17 B
//   FULL     0x05  host → guest, reliable: an exact keyframe of the whole
//                  MatchState (rejoin, phase changes, 2 Hz hidden-state
//                  refresh: stamina, timers, form/ctl/aux, rng) ...... ~2.7 KB
//
// Quantization (state.Q): pos u16 = round((v+32)·256), z u16 = round(z·256),
// vel i16 = round(v·64), angle u8 = round(a/2π·256) & 255, spin i8 = round(s·127).
//
// SNAPSHOT layout (offsets in bytes):
//    0 u8  type 0x01
//    1 u32 tick              state.tick after the host's step (the next input tick it will consume)
//    5 u32 ackInput          newest guest input tick the host applied from real (received) data
//    9 u16 echoMs            low 16 bits of the newest guest INPUT sendMs (RTT)
//   11 u8  phase             bits 0-3 PHASES index, bits 4-5 half−1, bit 6 restart.team,
//                            bit 7 restart present. The half fixes the attack direction
//                            (pitch.attackDirY(team, half)) — the STATUS carry-over field.
//   12 u16 clock             match clock, 1/10 s
//   14 u8×2 score
//   16 u8  ballOwner         0..21, 0xFF none
//   17 u8×2 ctrlOf[0], ctrlOf[1]   0xFF none
//   19 u8  eventSeq          low 8 bits of the last reliable event id
//   20 u16×3 ball x, y, z
//   26 i16×3 ball vx, vy, vz
//   32 i8  ball spin
//   33 u8  ball aftertouch age (ticks since the kick, 0..254; 255 = window never opened).
//          This is the SYNTHESIS "lift" byte: v1 keeps no separate lift state, the host
//          applies aftertouch lift itself; the guest only needs to know the window.
//   34 u8  ball flags        bits 0-2 BALL_FLAGS (IN_NET, HELD, DIP), bit 3 aftertouch
//                            active (derived), bits 4-5 lastTeam+1, bit 6 (U4) restart.kind is
//                            'penalty' (the kind is not the phase during 'foul'/'sendoff'/'reset')
//   35 22 × 8 B players      u16 x, u16 y, u8 face, u8 anim (bits 0-5 ACTS index, 6-7
//                            variant, 0 in v1), u8 animPhase (actT in ticks, saturates
//                            at 255), u8 flags (bits 0-1 card, bit 2 sentOff,
//                            bits 3-4 ctrl+1, bit 5 has ball, bits 6-7: see below; U57: player 21 bits 6-7 = out kind)
//                            Bits 6-7 of players 0..6 carry the HOST's InputFrame of the
//                            tick just simulated (14 bits: ang 8, mag 4, fire, fire2), so
//                            the guest's prediction can move the host's player too.
//  211 i16×2 vx, vy of the guest-controlled player (ctrlOf[guestSlot])
//
// Knockout tail (cup co-op online; only when state.aux.ko = 1, flagged by bit 7 of byte 34, so
// normal matches keep their 215-byte packets bit for bit): SNAPSHOT_KO_BYTES = 231.
//  215 u8  half (full value: 3/4 extra time, 5/6 shootout kick by team half−5; the 2 bits at 11 wrap)
//  216 u8  bit 0 aux.ko, bit 1 aux.soFirst
//  217 u8×4 soN0, soN1, soG0, soG1 (saturate at 255)
//  221 u32×2 soBits0, soBits1 (≤ 2^30)
//  229 i8  soRes (−1..3)
//  230 u8  0 (reserved)
//
// Referee (U3, D-U3-game-0/5): 56 bits in previously spare bits, so the packet stays 215 B.
// Bit stream k = 0..55 (44 + 12 bits): k < 44 → bit 6 + (k & 1) of the anim byte of player k >> 1;
// k ≥ 44 → bit 6 + ((k − 44) & 1) of the flags byte of player 7 + ((k − 44) >> 1).
// Fields in order: x u16, y u16 (Q.POS grid), face u8, act 3 bits (REF_ACTS index),
// actT u8 (ticks, saturating at 255), target 5 bits (player index, 31 = none). vx/vy are
// not carried (the guest interpolates positions).
//
// INPUT layout: u8 0x02, u32 newestTick G, u16 sendMs, u8 ackSnap (newest snapshot
// tick & 255), u8 N = 8, then N × [u8 ang, u8 mag<<4 | buttons, u8 buttons2 (U10: bit 0 SPRINT; U11: bit 1 KEEPER)]
// for ticks G−N+1..G (state.encodeInput form, INPUT_FRAME = 3 bytes; 8× redundancy).
// U10: frames grew from 2 to 3 bytes (25 → 33 B packets; room PROTO 4).
//
// "Exact round trip": snapshotQuantize(state) snaps every carried field to the
// grid above; encode → decode then reproduces those fields exactly (tests).

import { ZN, hasZones, emptyZones } from '../game/zones.js';   // U66
import {
  PHASES, ACTS, ROLES, RESTART_KINDS, AT_NEVER, NUM_PLAYERS, AUX_KEYS, KO_AUX_KEYS, COND_AUX_KEYS, hasConditions, hasLive, RULE_AUX_KEYS, BALL_FLAGS, REF_ACTS, ATTRS, TAC_KEYS, DEFAULT_TAC,
  quantize, quantizeAngle, makeCtl, makeAux, makeReferee, INPUT_FRAME,
} from '../game/state.js';
import { TAU } from '../engine/math/dmath.js';

export const MSG = Object.freeze({ SNAPSHOT: 1, INPUT: 2, PING: 3, PONG: 4, FULL: 5 });
/** U16/R1: SNAPSHOT anim code of act 'skill' with subtype 0 (codes SKILL_CODE..63 = 'skill' + p.skill & 15). */
export const SKILL_CODE = 48;
/** U22 (D-U22-B1): SNAPSHOT anim codes 40..47 = act 'trap' + p.actDir (first-touch part; acts stay < 40). */
export const TRAP_CODE = 40;
export const SNAPSHOT_BYTES = 215;
/** Knockout snapshot: the 215 bytes + a 16-byte tail (half, shootout aux); see the layout. */
export const SNAPSHOT_KO_BYTES = 231;
const KO_BIT = 128;          // byte 34 bit 7: the knockout tail follows
export const INPUT_REDUNDANCY = 8;
export const INPUT_BYTES = 9 + INPUT_FRAME * INPUT_REDUNDANCY;   // 33 (U10; was 25 with 2-byte frames)
export const PING_BYTES = 9, PONG_BYTES = 17;
export const NONE8 = 0xff;
const P_OFF = 35, P_SIZE = 8, GV_OFF = 211;
const TICK_HZ = 60;
const AT_AGE_MAX = 254, ACT_T_MAX = 255;
const AT_BIT = 8;

// ---------------------------------------------------------------------------
// Scalar quantizers (shared by encode and snapshotQuantize so both agree)
// ---------------------------------------------------------------------------
const clampI = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
// U15: HUGE grew 3/2 → 1.95 (215 × 133 m): positions −48..464 m at 1/128 m (was −32..224 at 1/256)
export const qPos = (v) => clampI(Math.round((v + 48) * 128), 0, 65535);
export const dPos = (q) => q / 128 - 48;
export const qZ = (v) => clampI(Math.round(v * 256), 0, 65535);
export const dZ = (q) => q / 256;
export const qVel = (v) => clampI(Math.round(v * 64), -32768, 32767) | 0;   // | 0: no -0
export const dVel = (q) => q / 64;
export const qAng = (a) => Math.round((a / TAU) * 256) & 255;
export const dAng = (q) => ((q > 128 ? q - 256 : q) * TAU) / 256;
export const qSpin = (s) => clampI(Math.round(s * 127), -127, 127) | 0;
export const dSpin = (q) => q / 127;
const qTicks = (t, max) => clampI(Math.round(t * TICK_HZ), 0, max);
const idx8 = (i) => (i < 0 || i > 254 ? NONE8 : i);
const unIdx8 = (b) => (b === NONE8 ? -1 : b);

/**
 * Snap every field the SNAPSHOT carries to the codec grid, in place (superset
 * of state.quantize: also the clock, actT/aftertouch age in ticks, spin range).
 * Idempotent. The host does NOT need to call this; it defines the grid on which
 * the round trip is exact.
 */
export function snapshotQuantize(state) {
  quantize(state);
  state.clock = Math.round(state.clock * 10) / 10;
  const b = state.ball;
  b.x = dPos(qPos(b.x)); b.y = dPos(qPos(b.y)); b.z = dZ(qZ(b.z));
  b.vx = dVel(qVel(b.vx)); b.vy = dVel(qVel(b.vy)); b.vz = dVel(qVel(b.vz));
  b.spin = dSpin(qSpin(b.spin));
  if (b.at.t < AT_NEVER / 2 && b.at.t < AT_AGE_MAX / TICK_HZ) b.at.t = qTicks(b.at.t, AT_AGE_MAX) / TICK_HZ;
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    p.x = dPos(qPos(p.x)); p.y = dPos(qPos(p.y)); p.face = dAng(qAng(p.face));
    p.vx = dVel(qVel(p.vx)); p.vy = dVel(qVel(p.vy));
    if (p.actT < ACT_T_MAX / TICK_HZ) p.actT = qTicks(p.actT, ACT_T_MAX) / TICK_HZ;
  }
  const rf = state.referee;
  if (rf) {
    rf.x = dPos(qPos(rf.x)); rf.y = dPos(qPos(rf.y)); rf.face = dAng(qAng(rf.face));
    if (rf.actT < ACT_T_MAX / TICK_HZ) rf.actT = qTicks(rf.actT, ACT_T_MAX) / TICK_HZ;
    if (rf.target < 0 || rf.target > 30) rf.target = -1;
  }
  return state;
}

// Referee bit stream in the spare snapshot bits (see the layout above).
const REF_BITS = 56;
function refBitAddr(k) {      // → byte offset * 8 + bit
  if (k < 44) return (P_OFF + (k >> 1) * P_SIZE + 5) * 8 + 6 + (k & 1);
  const j = k - 44;
  return (P_OFF + (7 + (j >> 1)) * P_SIZE + 7) * 8 + 6 + (j & 1);
}
const REF_ADDR = new Int32Array(REF_BITS);
for (let k = 0; k < REF_BITS; k++) REF_ADDR[k] = refBitAddr(k);
const _rk = [0];
function putBits(out, val, n) {
  for (let i = 0; i < n; i++) {
    const a = REF_ADDR[_rk[0]++], o = a >> 3, bit = 1 << (a & 7);
    if ((val >>> i) & 1) out[o] |= bit; else out[o] &= ~bit;
  }
}
function getBits(bytes, n) {
  let v = 0;
  for (let i = 0; i < n; i++) { const a = REF_ADDR[_rk[0]++]; if (bytes[a >> 3] & (1 << (a & 7))) v |= 1 << i; }
  return v >>> 0;
}
function writeReferee(out, rf) {
  _rk[0] = 0;
  if (!rf) { putBits(out, 0, 16); putBits(out, 0, 16); putBits(out, 0, 8); putBits(out, 0, 3); putBits(out, 0, 8); putBits(out, 31, 5); return; }
  putBits(out, qPos(rf.x), 16); putBits(out, qPos(rf.y), 16); putBits(out, qAng(rf.face), 8);
  const a = REF_ACTS.indexOf(rf.act);
  putBits(out, a < 0 ? 0 : a, 3); putBits(out, qTicks(rf.actT, ACT_T_MAX), 8);
  putBits(out, rf.target >= 0 && rf.target <= 30 ? rf.target : 31, 5);
}
function readReferee(bytes, state) {
  if (!state.referee) state.referee = makeReferee();
  const rf = state.referee;
  _rk[0] = 0;
  rf.x = dPos(getBits(bytes, 16)); rf.y = dPos(getBits(bytes, 16)); rf.face = dAng(getBits(bytes, 8));
  const act = REF_ACTS[getBits(bytes, 3)] ?? 'idle';
  const at = getBits(bytes, 8);
  if (rf.act !== act) rf.act = act;
  if (!(at === ACT_T_MAX && rf.actT >= ACT_T_MAX / TICK_HZ)) rf.actT = at / TICK_HZ;
  const tg = getBits(bytes, 5);
  rf.target = tg === 31 ? -1 : tg;
}

// ---------------------------------------------------------------------------
// SNAPSHOT
// ---------------------------------------------------------------------------
/** Header fields of a snapshot that are not MatchState fields. */
export function createSnapMeta() { return { tick: 0, ackInput: 0, echoMs: 0, eventSeq: 0, hostInput: { ang: 0, mag: 0, fire: false, fire2: false } }; }

const views = new WeakMap();
function dv(bytes) {
  let v = views.get(bytes.buffer);
  if (!v || v.byteOffset !== bytes.byteOffset || v.byteLength < bytes.byteLength) { v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); views.set(bytes.buffer, v); }
  return v;
}

/**
 * Encode a SNAPSHOT of `state` into `out` (Uint8Array ≥ 215 B).
 * @param meta { ackInput, echoMs, eventSeq, hostInput?, atWindow? } (tick comes from state.tick;
 *             atWindow = gameplay aftertouch window_s for the derived flag bit 3)
 * @param guestSlot human slot whose controlled player's velocity goes at offset 211
 */
// U57: during phase 'out' (the ball rolling out before the restart) the pending kind rides in
// bits 6-7 of player 21's flags byte (the referee stream ends at player 12).
const OUT_P = 21, OUT_KINDS = ['throw', 'goalkick', 'corner'];
function outBits(state) { const k = state.phase === 'out' ? OUT_KINDS.indexOf(state.restart?.kind) : -1; return k < 0 ? 0 : k; }

export function encodeSnapshot(state, meta, guestSlot = 1, out = null) {
  const ko = !!state.aux?.ko;
  if (!out) out = new Uint8Array(ko ? SNAPSHOT_KO_BYTES : SNAPSHOT_BYTES);
  const tail = ko && out.byteLength >= SNAPSHOT_KO_BYTES;
  const v = dv(out), b = state.ball, r = state.restart;
  v.setUint8(0, MSG.SNAPSHOT);
  v.setUint32(1, state.tick >>> 0, true);
  v.setUint32(5, (meta?.ackInput ?? 0) >>> 0, true);
  v.setUint16(9, (meta?.echoMs ?? 0) & 0xffff, true);
  const ph = PHASES.indexOf(state.phase) & 15;
  v.setUint8(11, ph | (((state.half - 1) & 3) << 4) | ((r && r.team ? 1 : 0) << 6) | ((r ? 1 : 0) << 7));
  v.setUint16(12, clampI(Math.round(state.clock * 10), 0, 65535), true);
  v.setUint8(14, clampI(state.score[0], 0, 255));
  v.setUint8(15, clampI(state.score[1], 0, 255));
  v.setUint8(16, idx8(b.owner));
  v.setUint8(17, idx8(state.ctrlOf[0]));
  v.setUint8(18, idx8(state.ctrlOf[1]));
  v.setUint8(19, (meta?.eventSeq ?? 0) & 255);
  v.setUint16(20, qPos(b.x), true); v.setUint16(22, qPos(b.y), true); v.setUint16(24, qZ(b.z), true);
  v.setInt16(26, qVel(b.vx), true); v.setInt16(28, qVel(b.vy), true); v.setInt16(30, qVel(b.vz), true);
  v.setInt8(32, qSpin(b.spin));
  const atNever = !(b.at.t < AT_NEVER / 2);
  v.setUint8(33, atNever ? NONE8 : qTicks(b.at.t, AT_AGE_MAX));
  v.setUint8(34, (b.flags & 7) | (!atNever && b.at.t < (meta?.atWindow ?? 0.3) ? AT_BIT : 0) | (((b.lastTeam + 1) & 3) << 4)
    | (r && r.kind === 'penalty' ? 64 : 0) | (tail ? KO_BIT : 0));
  const hi = meta?.hostInput;
  const hbits = hi ? (hi.ang & 255) | ((hi.mag & 15) << 8) | (hi.fire ? 1 << 12 : 0) | (hi.fire2 ? 1 << 13 : 0) : 0;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i], o = P_OFF + i * P_SIZE;
    v.setUint16(o, qPos(p.x), true);
    v.setUint16(o + 2, qPos(p.y), true);
    v.setUint8(o + 4, qAng(p.face));
    // U16/R1 (D-U16-R1-4): a dribbling move rides as anim code SKILL_CODE + subtype (48..63; acts stay < 48)
    v.setUint8(o + 5, p.act === 'skill' ? SKILL_CODE + ((p.skill ?? 0) & 15) : p.act === 'trap' ? TRAP_CODE + ((p.actDir | 0) & 7) : ACTS.indexOf(p.act) & 63);
    v.setUint8(o + 6, qTicks(p.actT, ACT_T_MAX));
    v.setUint8(o + 7, (p.card & 3) | (p.sentOff ? 4 : 0) | (((p.ctrl + 1) & 3) << 3) | (b.owner === i ? 32 : 0)
      | (i < 7 ? ((hbits >> (2 * i)) & 3) << 6 : i === OUT_P ? outBits(state) << 6 : 0));
  }
  const g = state.ctrlOf[guestSlot];
  const gp = g >= 0 ? state.players[g] : null;
  v.setInt16(GV_OFF, gp ? qVel(gp.vx) : 0, true);
  v.setInt16(GV_OFF + 2, gp ? qVel(gp.vy) : 0, true);
  writeReferee(out, state.referee);
  if (tail) writeKoTail(v, state);
  return out;
}

/** Bytes of the snapshot encodeSnapshot writes for this state (231 for a knockout match). */
export function snapshotBytes(state) { return state.aux?.ko ? SNAPSHOT_KO_BYTES : SNAPSHOT_BYTES; }

const sat8 = (x) => clampI(x | 0, 0, 255);
function writeKoTail(v, state) {
  const a = state.aux;
  v.setUint8(215, sat8(state.half));
  v.setUint8(216, (a.ko ? 1 : 0) | (a.soFirst ? 2 : 0));
  v.setUint8(217, sat8(a.soN0)); v.setUint8(218, sat8(a.soN1));
  v.setUint8(219, sat8(a.soG0)); v.setUint8(220, sat8(a.soG1));
  v.setUint32(221, a.soBits0 >>> 0, true); v.setUint32(225, a.soBits1 >>> 0, true);
  v.setInt8(229, clampI(a.soRes | 0, -128, 127));
  v.setUint8(230, 0);
}
function readKoTail(v, state) {
  if (!state.aux) state.aux = makeAux({}, state.rngState);
  const a = state.aux;
  state.half = v.getUint8(215);
  const f = v.getUint8(216);
  a.ko = f & 1; a.soFirst = (f >> 1) & 1;
  a.soN0 = v.getUint8(217); a.soN1 = v.getUint8(218); a.soG0 = v.getUint8(219); a.soG1 = v.getUint8(220);
  a.soBits0 = v.getUint32(221, true); a.soBits1 = v.getUint32(225, true);
  a.soRes = v.getInt8(229);
}
/** Copy the knockout snapshot fields (half + KO_AUX_KEYS) from one state to another (guest view). */
export function copyKoFields(dst, src) {
  if (!src.aux?.ko) return;
  dst.half = src.half;
  for (let k = 0; k < KO_AUX_KEYS.length; k++) dst.aux[KO_AUX_KEYS[k]] = src.aux[KO_AUX_KEYS[k]];
}

/** Tick of a snapshot without decoding it. */
export function snapshotTick(bytes) { return dv(bytes).getUint32(1, true); }
export function msgType(bytes) { return bytes[0]; }

/**
 * Decode a SNAPSHOT into an existing MatchState (writes only the carried
 * fields; hidden fields — stamina, attr, aux, ctl, rng, restart x/y/taker, the
 * velocities of players other than the guest's — are left as they are).
 * Saturated timers (actT ≥ 255 ticks, aftertouch age ≥ 254 ticks) keep the
 * destination value when it is already past the saturation point.
 * Returns meta (tick, ackInput, echoMs, eventSeq).
 */
export function decodeSnapshot(bytes, state, guestSlot = 1, meta = createSnapMeta()) {
  const v = dv(bytes), b = state.ball;
  if (v.getUint8(0) !== MSG.SNAPSHOT || bytes.byteLength < SNAPSHOT_BYTES) throw new Error('decodeSnapshot: not a snapshot');
  meta.tick = v.getUint32(1, true); meta.ackInput = v.getUint32(5, true);
  meta.echoMs = v.getUint16(9, true); meta.eventSeq = v.getUint8(19);
  state.tick = meta.tick;
  const pb = v.getUint8(11);
  const phase = PHASES[pb & 15] ?? 'play';
  if (state.phase !== phase) { state.phase = phase; state.phaseT = 0; }
  state.half = ((pb >> 4) & 3) + 1;
  if (pb & 128) {
    const team = (pb >> 6) & 1;
    // U4: during the staged foul the awarded kind rides in ball-flags bit 6 (penalty) — else free kick
    const kind = RESTART_KINDS.includes(phase) ? phase
      : phase === 'foul' || phase === 'sendoff' || phase === 'reset' ? (v.getUint8(34) & 64 ? 'penalty' : 'freekick')
        : phase === 'out' ? OUT_KINDS[(v.getUint8(P_OFF + OUT_P * P_SIZE + 7) >> 6) & 3] ?? 'throw'   // U57: rides in player 21's spare bits
        : (state.restart?.kind ?? 'kickoff');
    if (!state.restart) state.restart = { kind, team, x: b.x, y: b.y, takerId: -1 };
    else { state.restart.kind = kind; state.restart.team = team; }
  } else state.restart = null;
  state.clock = v.getUint16(12, true) / 10;
  state.score[0] = v.getUint8(14); state.score[1] = v.getUint8(15);
  b.owner = unIdx8(v.getUint8(16));
  state.ctrlOf[0] = unIdx8(v.getUint8(17)); state.ctrlOf[1] = unIdx8(v.getUint8(18));
  b.x = dPos(v.getUint16(20, true)); b.y = dPos(v.getUint16(22, true)); b.z = dZ(v.getUint16(24, true));
  b.vx = dVel(v.getInt16(26, true)); b.vy = dVel(v.getInt16(28, true)); b.vz = dVel(v.getInt16(30, true));
  b.spin = dSpin(v.getInt8(32));
  const age = v.getUint8(33);
  if (age === NONE8) { b.at.t = AT_NEVER; }
  else if (!(age === AT_AGE_MAX && b.at.t >= AT_AGE_MAX / TICK_HZ && b.at.t < AT_NEVER / 2)) b.at.t = age / TICK_HZ;
  const bf = v.getUint8(34);
  b.flags = bf & 7;
  b.lastTeam = ((bf >> 4) & 3) - 1;
  let hbits = 0;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i], o = P_OFF + i * P_SIZE;
    p.x = dPos(v.getUint16(o, true));
    p.y = dPos(v.getUint16(o + 2, true));
    p.face = dAng(v.getUint8(o + 4));
    const ac = v.getUint8(o + 5) & 63;
    if (ac >= SKILL_CODE) { p.act = 'skill'; p.skill = ac - SKILL_CODE; }   // U16/R1: the move's subtype for the guest's animation
    else if (ac >= TRAP_CODE) { p.act = 'trap'; p.actDir = ac - TRAP_CODE; }   // U22 (D-U22-B1): the first-touch body part
    else p.act = ACTS[ac] ?? 'idle';
    const at = v.getUint8(o + 6);
    if (!(at === ACT_T_MAX && p.actT >= ACT_T_MAX / TICK_HZ)) p.actT = at / TICK_HZ;
    const f = v.getUint8(o + 7);
    p.card = f & 3; p.sentOff = (f & 4) !== 0; p.ctrl = ((f >> 3) & 3) - 1;
    if (i < 7) hbits |= (f >> 6) << (2 * i);
  }
  const hi = meta.hostInput;
  if (hi) { hi.ang = hbits & 255; hi.mag = (hbits >> 8) & 15; hi.fire = (hbits & 4096) !== 0; hi.fire2 = (hbits & 8192) !== 0; }
  const g = state.ctrlOf[guestSlot];
  if (g >= 0) { state.players[g].vx = dVel(v.getInt16(GV_OFF, true)); state.players[g].vy = dVel(v.getInt16(GV_OFF + 2, true)); }
  readReferee(bytes, state);
  if ((bf & KO_BIT) && bytes.byteLength >= SNAPSHOT_KO_BYTES) readKoTail(v, state);
  return meta;
}

// ---------------------------------------------------------------------------
// INPUT (guest → host)
// ---------------------------------------------------------------------------
/**
 * Encode an INPUT packet. `ring` holds INPUT_FRAME-byte InputFrames (state.encodeInput
 * form) at ((tick & mask) * INPUT_FRAME); the packet repeats ticks newestTick−7..newestTick.
 * Ticks before 0 are sent as neutral input.
 */
export function encodeInputPacket(newestTick, sendMs, ackSnap, ring, mask, out = new Uint8Array(INPUT_BYTES)) {
  const v = dv(out);
  v.setUint8(0, MSG.INPUT);
  v.setUint32(1, newestTick >>> 0, true);
  v.setUint16(5, sendMs & 0xffff, true);
  v.setUint8(7, ackSnap & 255);
  v.setUint8(8, INPUT_REDUNDANCY);
  for (let k = 0; k < INPUT_REDUNDANCY; k++) {
    const t = newestTick - (INPUT_REDUNDANCY - 1) + k, o = 9 + k * INPUT_FRAME;
    if (t < 0) { out[o] = 0; out[o + 1] = 0; out[o + 2] = 0; continue; }
    const r = (t & mask) * INPUT_FRAME;
    out[o] = ring[r]; out[o + 1] = ring[r + 1]; out[o + 2] = ring[r + 2];
  }
  return out;
}

export function createInputPacket() { return { newestTick: 0, sendMs: 0, ackSnap: 0, n: 0, data: new Uint8Array(INPUT_FRAME * INPUT_REDUNDANCY) }; }

/** Decode an INPUT packet: data holds n × INPUT_FRAME bytes for ticks newestTick−n+1..newestTick. */
export function decodeInputPacket(bytes, out = createInputPacket()) {
  const v = dv(bytes);
  if (v.getUint8(0) !== MSG.INPUT) throw new Error('decodeInputPacket: not an input packet');
  out.newestTick = v.getUint32(1, true);
  out.sendMs = v.getUint16(5, true);
  out.ackSnap = v.getUint8(7);
  const n = Math.min(v.getUint8(8), INPUT_REDUNDANCY, Math.floor((bytes.byteLength - 9) / INPUT_FRAME));
  out.n = n;
  for (let k = 0; k < n * INPUT_FRAME; k++) out.data[k] = bytes[9 + k];
  return out;
}

// ---------------------------------------------------------------------------
// PING / PONG
// ---------------------------------------------------------------------------
export function encodePing(t0, out = new Uint8Array(PING_BYTES)) {
  const v = dv(out); v.setUint8(0, MSG.PING); v.setFloat64(1, t0, true); return out;
}
export function encodePong(t0, tRemote, out = new Uint8Array(PONG_BYTES)) {
  const v = dv(out); v.setUint8(0, MSG.PONG); v.setFloat64(1, t0, true); v.setFloat64(9, tRemote, true); return out;
}
export function decodePingPong(bytes, out = { type: 0, t0: 0, tRemote: 0 }) {
  const v = dv(bytes);
  out.type = v.getUint8(0); out.t0 = v.getFloat64(1, true);
  out.tRemote = out.type === MSG.PONG ? v.getFloat64(9, true) : 0;
  return out;
}

// ---------------------------------------------------------------------------
// FULL keyframe — every MatchState field, exact (f64 for continuous values).
// Carries form/ctl/aux (D-S6-2). Sent on the reliable channel.
// ---------------------------------------------------------------------------
const FULL_VERSION = 14;   // 14 (U67): the zones carry the set plays; 13 (U66): + zones flag byte and the drawn spots / zones per team; 12 (U65): attrs u8 = tenths; 11 (U16/R1 + J1): + u8 skill, f64 skCd per player after spr; ctl flag byte bit 6 prevSpr, + f64 sprT, sprA after ty; U16 J1: + u8 flags2 after sprA (bit 0 solo, bit 1 call follows: u8 call, f64 callT); 10 (U11): ctl flag byte (after asOwn) + bit 2 gk (keeper selected), bit 3 prevGk, bits 4–5 gkH (dive height); 9 (U10): + f64 spr (sprint energy) per player after stamina; 8 (U9): + ctl.loftT f64, thruT f64, i16 asOwn, u8 (bit 0 prevThru, bit 1 assist), f64 tx, ty after lockK; knockout (no version bump): + u8 n, f64 × KO_AUX_KEYS appended after the insts (a decoder reads them if present); 7 (U7): + ctl.shootT f64, lockK i16 after nbT, ctl byte bit 1 = prevShoot; 6 (U6, D-U6-game-0): + inst u8 × 11 per team after the duties, U6 AUX_KEYS (bp*, subs*); 5 (U5, D-U5-game-contract): attrs u8 × ATTRS (10), U5 AUX_KEYS, then tac u8 × TAC_KEYS + duty u8 × 11 per team after the referee; 4 (U4): + ctl.nbT, AUX_KEYS + fs*; 2 (U2): + f64 aux.pitch after the AUX_KEYS block; 3 (U3): + the referee after it

function writer(cap) {
  const w = { buf: new Uint8Array(cap), v: null, o: 0 };
  w.v = new DataView(w.buf.buffer);
  return w;
}
function need(w, n) {
  if (w.o + n <= w.buf.length) return;
  const nb = new Uint8Array(Math.max(w.buf.length * 2, w.o + n));
  nb.set(w.buf); w.buf = nb; w.v = new DataView(nb.buffer);
}
const W = {
  u8(w, x) { need(w, 1); w.v.setUint8(w.o, x); w.o += 1; },
  i8(w, x) { need(w, 1); w.v.setInt8(w.o, x); w.o += 1; },
  i16(w, x) { need(w, 2); w.v.setInt16(w.o, x, true); w.o += 2; },
  u32(w, x) { need(w, 4); w.v.setUint32(w.o, x >>> 0, true); w.o += 4; },
  f64(w, x) { need(w, 8); w.v.setFloat64(w.o, x, true); w.o += 8; },
  str(w, s) { const n = Math.min(s.length, 255); W.u8(w, n); for (let i = 0; i < n; i++) W.u8(w, s.charCodeAt(i) & 255); },
};
const R = {
  u8(r) { return r.v.getUint8(r.o++); },
  i8(r) { return r.v.getInt8(r.o++); },
  i16(r) { const x = r.v.getInt16(r.o, true); r.o += 2; return x; },
  u32(r) { const x = r.v.getUint32(r.o, true); r.o += 4; return x; },
  f64(r) { const x = r.v.getFloat64(r.o, true); r.o += 8; return x; },
  str(r) { const n = R.u8(r); let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(R.u8(r)); return s; },
};
const enumW = (list, v) => { const i = list.indexOf(v); return i < 0 ? 255 : i; };

/** A reusable FULL encoder (keeps its buffer). encode(state) → Uint8Array view (valid until the next call). */
export function createFullEncoder(cap = 4096) {
  const w = writer(cap);
  return { encode(state) { w.o = 0; writeFull(w, state); return w.buf.subarray(0, w.o); } };
}
/** One-shot FULL encode (allocates). */
export function encodeFull(state) { const w = writer(4096); writeFull(w, state); return w.buf.slice(0, w.o); }

function writeFull(w, s) {
  W.u8(w, MSG.FULL); W.u8(w, FULL_VERSION);
  W.u32(w, s.tick); W.u8(w, enumW(PHASES, s.phase)); W.f64(w, s.phaseT); W.f64(w, s.clock);
  W.u8(w, s.half); W.u32(w, s.score[0]); W.u32(w, s.score[1]); W.u32(w, s.rngState);
  const r = s.restart;
  W.u8(w, r ? 1 : 0);
  if (r) { W.u8(w, enumW(RESTART_KINDS, r.kind)); W.u8(w, r.team); W.f64(w, r.x); W.f64(w, r.y); W.i16(w, r.takerId); }
  const b = s.ball;
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'spin']) W.f64(w, b[k]);
  W.i16(w, b.owner); W.i16(w, b.lastTouch); W.i16(w, b.lastTeam);
  W.f64(w, b.at.t); W.f64(w, b.at.dx); W.f64(w, b.at.dy); W.i16(w, b.at.kicker); W.f64(w, b.at.mult);
  W.u8(w, b.flags);
  W.u8(w, s.players.length);
  for (const p of s.players) {
    W.u8(w, p.id); W.u8(w, p.team); W.u8(w, p.num); W.u8(w, enumW(ROLES, p.role));
    W.f64(w, p.x); W.f64(w, p.y); W.f64(w, p.vx); W.f64(w, p.vy); W.f64(w, p.face);
    W.u8(w, enumW(ACTS, p.act)); W.f64(w, p.actT); W.f64(w, p.actDir); W.f64(w, p.stamina); W.f64(w, p.spr);
    W.u8(w, (p.skill ?? 0) & 255); W.f64(w, p.skCd ?? 0);   // U16/R1
    W.u8(w, p.card); W.u8(w, p.sentOff ? 1 : 0); W.i8(w, p.ctrl);
    const a = p.attr; for (let k = 0; k < ATTRS.length; k++) W.u8(w, Math.round(10 * a[ATTRS[k]]));   // U65: tenths 0..100 (createMatch)
  }
  W.i16(w, s.ctrlOf[0]); W.i16(w, s.ctrlOf[1]);
  const form = s.form ?? ['4-4-2', '4-4-2'];
  W.str(w, form[0]); W.str(w, form[1]);
  const ctl = s.ctl ?? [makeCtl(), makeCtl()];
  for (let k = 0; k < 2; k++) {
    const c = ctl[k];
    W.f64(w, c.fireT); W.u8(w, (c.prevFire ? 1 : 0) | (c.prevShoot ? 2 : 0)); W.u8(w, c.prevFire2 ? 1 : 0);   // U7: bit 1 = prevShoot
    W.i16(w, c.atKicker); W.f64(w, c.switchT); W.f64(w, c.aim); W.f64(w, c.nbT ?? -1); W.f64(w, c.shootT ?? -1); W.i16(w, c.lockK ?? -2);
    W.f64(w, c.loftT ?? -1); W.f64(w, c.thruT ?? -1); W.i16(w, c.asOwn ?? -2);
    W.u8(w, (c.prevThru ? 1 : 0) | (c.assist ? 2 : 0) | (c.gk ? 4 : 0) | (c.prevGk ? 8 : 0) | (((c.gkH ?? 0) & 3) << 4) | (c.prevSpr ? 64 : 0));   // U9; U11: bit 2 gk, bit 3 prevGk, bits 4–5 gkH; U16/R1: bit 6 prevSpr
    W.f64(w, c.tx ?? -1); W.f64(w, c.ty ?? -1); W.f64(w, c.sprT ?? -1); W.f64(w, c.sprA ?? 0);   // U16/R1: sprT, sprA
    // U16 J1: flags2 bit 0 solo, bit 1 = a call for the ball follows (u8 call, f64 callT)
    const callOn = (c.call ?? 0) !== 0 || (c.callT ?? -1) >= 0;
    const duelOn = !!(c.gd || c.gdT || c.prevAsk || c.ask);   // U92: bit 3 = the guard / ask block follows
    W.u8(w, (c.solo ? 1 : 0) | (callOn ? 2 : 0) | (c.gkAuto ? 4 : 0) | (duelOn ? 8 : 0));   // U17 J2: bit 2 = keeper assist (gkAuto)
    if (callOn) { W.u8(w, c.call & 255); W.f64(w, c.callT ?? -1); }
    if (duelOn) { W.u8(w, (c.gd & 3) | ((c.ask & 3) << 2) | ((c.prevAsk & 7) << 4)); W.f64(w, c.gdT ?? 0); W.f64(w, c.askT ?? -1); W.i8(w, c.askId ?? -1); }
  }
  const aux = s.aux ?? makeAux({}, s.rngState);
  W.u8(w, AUX_KEYS.length);
  for (let k = 0; k < AUX_KEYS.length; k++) W.f64(w, aux[AUX_KEYS[k]]);
  W.f64(w, aux.pitch ?? 0);          // U2 (D-U2-game-3): pitch scale of the match; ≤ 0 = unknown (the sim keeps the active pitch)
  const rf = s.referee ?? makeReferee();   // U3 (D-U3-game-0)
  W.f64(w, rf.x); W.f64(w, rf.y); W.f64(w, rf.vx); W.f64(w, rf.vy); W.f64(w, rf.face);
  W.u8(w, enumW(REF_ACTS, rf.act)); W.f64(w, rf.actT); W.i8(w, rf.target); W.u8(w, rf.next | 0);
  // U5: each team's tactic (TAC_KEYS levels) and duties (11 slots, 255 = slot default)
  for (let t = 0; t < 2; t++) {
    const tc = s.tac?.[t] ?? DEFAULT_TAC, du = s.duty?.[t];
    for (let k = 0; k < TAC_KEYS.length; k++) W.u8(w, tc[TAC_KEYS[k]] & 255);
    for (let k = 0; k < 11; k++) W.u8(w, du ? du[k] & 255 : 255);
  }
  // U6: per-slot instruction bytes
  for (let t = 0; t < 2; t++) { const ins = s.inst?.[t]; for (let k = 0; k < 11; k++) W.u8(w, ins ? ins[k] & 255 : 0); }
  // U66: drawn spots and zones (a flag, then ZN bytes)
  for (let t = 0; t < 2; t++) { const z = s.zones?.[t], on = hasZones(z); W.u8(w, on ? 1 : 0); if (on) for (let k = 0; k < ZN; k++) W.u8(w, z[k] & 255); }
  // knockout bookkeeping (extra time / shootout; fixed size, 0 in normal matches)
  W.u8(w, KO_AUX_KEYS.length);
  for (let k = 0; k < KO_AUX_KEYS.length; k++) W.f64(w, aux[KO_AUX_KEYS[k]] ?? 0);
  // U11 match conditions (no version bump, like the knockout tail): u8 n + f64 × COND_AUX_KEYS,
  // written only when not normal / clear / calm (a decoder without the tail reads 0s)
  // U21 (E-ENG) per-match rules tail (setup.rules: aux.rSubs / bpRule and the back-pass bookkeeping), written
  // only when any is set; it follows the conditions tail, which is then always written (zeros = normal)
  const rules = anyRuleAux(aux);
  if (rules || hasConditions(aux)) {
    W.u8(w, COND_AUX_KEYS.length);
    for (let k = 0; k < COND_AUX_KEYS.length; k++) W.f64(w, aux[COND_AUX_KEYS[k]] ?? 0);
  }
  if (rules) {
    W.u8(w, RULE_AUX_KEYS.length);
    for (let k = 0; k < RULE_AUX_KEYS.length; k++) W.f64(w, aux[RULE_AUX_KEYS[k]] ?? 0);
  }
}
/** U21: any per-match rule aux key off its default (rules tail of the FULL keyframe). */
function anyRuleAux(a) { return !!(a.rSubs || a.bpRule || a.bpBan || (a.bpBy ?? -1) !== -1 || a.bpT || a.sim || a.mom || hasLive(a)); }   // U26: + sim

/**
 * Decode a FULL keyframe into `state` (a MatchState with 22 players, reused in
 * place; nested objects are created only when missing). Exact: every field
 * equals the encoded state's. Returns state.
 */
export function decodeFull(bytes, state) {
  const r = { v: dv(bytes), o: 0 };
  if (R.u8(r) !== MSG.FULL) throw new Error('decodeFull: not a FULL keyframe');
  if (R.u8(r) !== FULL_VERSION) throw new Error('decodeFull: version mismatch');
  state.tick = R.u32(r); state.phase = PHASES[R.u8(r)] ?? 'play'; state.phaseT = R.f64(r); state.clock = R.f64(r);
  state.half = R.u8(r);
  if (!state.score) state.score = [0, 0];
  state.score[0] = R.u32(r); state.score[1] = R.u32(r); state.rngState = R.u32(r);
  if (R.u8(r)) {
    const kind = RESTART_KINDS[R.u8(r)], team = R.u8(r), x = R.f64(r), y = R.f64(r), takerId = R.i16(r);
    if (!state.restart) state.restart = { kind, team, x, y, takerId };
    else { const q = state.restart; q.kind = kind; q.team = team; q.x = x; q.y = y; q.takerId = takerId; }
  } else state.restart = null;
  if (!state.ball) state.ball = { at: {} };
  const b = state.ball;
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'spin']) b[k] = R.f64(r);
  b.owner = R.i16(r); b.lastTouch = R.i16(r); b.lastTeam = R.i16(r);
  if (!b.at) b.at = {};
  b.at.t = R.f64(r); b.at.dx = R.f64(r); b.at.dy = R.f64(r); b.at.kicker = R.i16(r); b.at.mult = R.f64(r);
  b.flags = R.u8(r);
  const n = R.u8(r);
  if (!state.players) state.players = [];
  for (let i = 0; i < n; i++) {
    let p = state.players[i];
    if (!p) { p = state.players[i] = { attr: {} }; }
    p.id = R.u8(r); p.team = R.u8(r); p.num = R.u8(r); p.role = ROLES[R.u8(r)] ?? 'MF';
    p.x = R.f64(r); p.y = R.f64(r); p.vx = R.f64(r); p.vy = R.f64(r); p.face = R.f64(r);
    p.act = ACTS[R.u8(r)] ?? 'idle'; p.actT = R.f64(r); p.actDir = R.f64(r); p.stamina = R.f64(r); p.spr = R.f64(r);
    p.skill = R.u8(r); p.skCd = R.f64(r);   // U16/R1
    p.card = R.u8(r); p.sentOff = R.u8(r) === 1; p.ctrl = R.i8(r);
    if (!p.attr) p.attr = {};
    const a = p.attr; for (let k = 0; k < ATTRS.length; k++) a[ATTRS[k]] = R.u8(r) / 10;
  }
  state.players.length = n;
  if (!state.ctrlOf) state.ctrlOf = [-1, -1];
  state.ctrlOf[0] = R.i16(r); state.ctrlOf[1] = R.i16(r);
  if (!state.form) state.form = ['', ''];
  state.form[0] = R.str(r); state.form[1] = R.str(r);
  if (!state.ctl) state.ctl = [makeCtl(), makeCtl()];
  for (let k = 0; k < 2; k++) {
    const c = state.ctl[k];
    c.fireT = R.f64(r); { const f = R.u8(r); c.prevFire = (f & 1) !== 0; c.prevShoot = (f & 2) !== 0; } c.prevFire2 = R.u8(r) === 1;
    c.atKicker = R.i16(r); c.switchT = R.f64(r); c.aim = R.f64(r); c.nbT = R.f64(r); c.shootT = R.f64(r); c.lockK = R.i16(r);
    c.loftT = R.f64(r); c.thruT = R.f64(r); c.asOwn = R.i16(r); { const f = R.u8(r); c.prevThru = (f & 1) !== 0; c.assist = (f & 2) ? 1 : 0; c.gk = (f & 4) ? 1 : 0; c.prevGk = (f & 8) !== 0; c.gkH = (f >> 4) & 3; c.prevSpr = (f & 64) !== 0; }   // U9; U11 keeper bits; U16/R1 prevSpr
    c.tx = R.f64(r); c.ty = R.f64(r); c.sprT = R.f64(r); c.sprA = R.f64(r);
    { const f2 = R.u8(r); c.solo = (f2 & 1) ? 1 : 0; c.gkAuto = (f2 & 4) ? 1 : 0; if (f2 & 2) { c.call = R.u8(r); c.callT = R.f64(r); } else { c.call = 0; c.callT = -1; }
      if (f2 & 8) { const g = R.u8(r); c.gd = g & 3; c.ask = (g >> 2) & 3; c.prevAsk = (g >> 4) & 7; c.gdT = R.f64(r); c.askT = R.f64(r); c.askId = R.i8(r); }   // U92
      else { c.gd = 0; c.gdT = 0; c.prevAsk = 0; c.ask = 0; c.askT = -1; c.askId = -1; } }   // U16 J1
  }
  if (!state.aux) state.aux = makeAux({}, state.rngState);
  const na = R.u8(r);
  for (let k = 0; k < na; k++) { const x = R.f64(r); if (k < AUX_KEYS.length) state.aux[AUX_KEYS[k]] = x; }
  state.aux.pitch = R.f64(r);   // exact; sim.step applies a value > 0 (pitch.setPitchScale) on the next tick
  if (!state.referee) state.referee = makeReferee();
  const rf = state.referee;
  rf.x = R.f64(r); rf.y = R.f64(r); rf.vx = R.f64(r); rf.vy = R.f64(r); rf.face = R.f64(r);
  rf.act = REF_ACTS[R.u8(r)] ?? 'idle'; rf.actT = R.f64(r); rf.target = R.i8(r); rf.next = R.u8(r);
  if (!state.tac) state.tac = [{}, {}];
  if (!state.duty) state.duty = [new Array(11).fill(255), new Array(11).fill(255)];
  for (let t = 0; t < 2; t++) {
    const tc = state.tac[t] ?? (state.tac[t] = {}), du = state.duty[t] ?? (state.duty[t] = new Array(11).fill(255));
    for (let k = 0; k < TAC_KEYS.length; k++) tc[TAC_KEYS[k]] = R.u8(r);
    for (let k = 0; k < 11; k++) du[k] = R.u8(r);
  }
  if (!state.inst) state.inst = [new Array(11).fill(0), new Array(11).fill(0)];
  for (let t = 0; t < 2; t++) { const ins = state.inst[t] ?? (state.inst[t] = new Array(11).fill(0)); for (let k = 0; k < 11; k++) ins[k] = R.u8(r); }
  if (!state.zones) state.zones = [emptyZones(), emptyZones()];
  for (let t = 0; t < 2; t++) { const z = state.zones[t], on = R.u8(r); for (let k = 0; k < ZN; k++) z[k] = on ? R.u8(r) : 0; }   // U66
  const nk = r.o < bytes.byteLength ? R.u8(r) : 0;     // knockout block (absent in older keyframes)
  for (let k = 0; k < KO_AUX_KEYS.length; k++) state.aux[KO_AUX_KEYS[k]] = 0;
  for (let k = 0; k < nk; k++) { const x = R.f64(r); if (k < KO_AUX_KEYS.length) state.aux[KO_AUX_KEYS[k]] = x; }
  const nc = r.o < bytes.byteLength ? R.u8(r) : 0;     // U11 conditions tail (absent: normal / clear / calm)
  for (let k = 0; k < COND_AUX_KEYS.length; k++) state.aux[COND_AUX_KEYS[k]] = 0;
  for (let k = 0; k < nc; k++) { const x = R.f64(r); if (k < COND_AUX_KEYS.length) state.aux[COND_AUX_KEYS[k]] = x; }
  const nr = r.o < bytes.byteLength ? R.u8(r) : 0;     // U21 rules tail (absent: no per-match rules)
  for (let k = 0; k < RULE_AUX_KEYS.length; k++) state.aux[RULE_AUX_KEYS[k]] = RULE_AUX_KEYS[k] === 'bpBy' ? -1 : 0;
  for (let k = 0; k < nr; k++) { const x = R.f64(r); if (k < RULE_AUX_KEYS.length) state.aux[RULE_AUX_KEYS[k]] = x; }
  return state;
}

/** Tick of a FULL keyframe without decoding it. */
export function fullTick(bytes) { return dv(bytes).getUint32(2, true); }

export { BALL_FLAGS, quantizeAngle };
