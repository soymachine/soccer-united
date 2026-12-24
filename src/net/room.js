// room.js — online rooms: the API the menus and the match scene use
// (src/net/README.md documents it; SYNTHESIS §5, netcode.md §1.5, §7.7–§7.8).
//
//   host:  const room = await createRoom({ T, teams, name });  room.code → 'K7MQX', room.link → '#join=K7MQX'
//          room.on('ready', () => room.start({ home, away, halfLength_s }))
//   guest: const room = await joinRoom('K7M-QX', { T, teams, name })
//   both:  room.on('start', ({ session }) => …)  then every frame session.update(nowMs, input)
//
// Layers: broker.js (PeerJS-protocol signalling over a WebSocket) carries the
// OFFER / ANSWER / CANDIDATE exchange; rtc.js gives the two DataChannels;
// sync.js runs the host-authoritative match over them. This file adds:
//  - room codes: 5 chars from ROOM_ALPHABET; the host registers broker id
//    `sutd1-<CODE>-h` (a taken id → a new code), a guest uses `sutd1-g-<rand10>`;
//    a guest OFFER answered by EXPIRE means "room not found";
//  - the handshake on the reliable channel: hello{proto,build,name,rejoin?} →
//    welcome{token} | reject{reason} (protocol version check; one guest per room);
//  - match start: setup{config,token} → both sides build the same MatchState
//    (matchSetup + createMatch) and the sync.js host/guest; the host sends a
//    FULL keyframe at once;
//  - PING/PONG (codec 0x03/0x04) on 'u' at 4 Hz → room.rtt, and liveness;
//  - determinism guard: after every FULL keyframe the host sends
//    hash{tick, hashState(state)}; the guest hashes its decoded keyframe and
//    counts checks/mismatches (session.hashes);
//  - drops: a closed channel, ICE failure or 5 s of silence → the host holds
//    the match (status 'paused') and waits up to 30 s for a rejoin; the guest
//    re-offers on a fresh connection with its session token (also after a tab
//    reload / reopen: the token is kept in localStorage per code). A rejoin
//    gets setup + a FULL keyframe and a 3-2-1 countdown. If the host is gone
//    (EXPIRE) the guest's room closes with 'host-left' (no host migration, v1);
//  - clean close: bye on 'r', then the channels, the peer and the broker socket;
//  - CUP co-op rooms (createRoom({ coop: true, cup: true })): the welcome carries cup; the host
//    owns the cup and pushes it whole ({t:'cup', cup: serializeCup JSON} → the guest's 'cup'
//    event) whenever it changes; matches are started one after another on the same room
//    (start() again once the previous match reached 'end'); config.knockout / cup / coopTeam.
//  - U18 J3 online PLAYER MODE (room.solo, set by the host with setSolo before the match; the
//    guest learns it from the welcome / {t:'mode'}): each side picks ONE footballer of its team
//    ({t:'ppick', player: formation slot 0..10, gk: keeper assist, locked} both ways, event
//    'playerpick'); in a co-op room the two picks must differ (the host refuses a taken slot with
//    {t:'ppickNo'} → the guest's 'playerpickNo'). start() puts config.solo = [{player, gkAssist}, …]
//    (host, guest) and buildMatch turns it into setup.humans[s] = {team, solo, player, gkAssist}.
// Randomness: crypto.getRandomValues via platform.js (codes, ids, tokens,
// seeds) — never Math.random; this layer is outside the deterministic sim.
// Times come from opts.now (default platform.monoNow).

import { validateZones } from '../game/zones.js';   // U66
import { connectBroker, rand36, DEFAULT_BROKERS } from './broker.js';
import { createPeer, DEFAULT_ICE } from './rtc.js';
import { createHost, createGuest } from './sync.js';
import { MSG, encodePing, encodePong, decodePingPong, decodeFull, fullTick, PING_BYTES, PONG_BYTES } from './codec.js';
import { createMatch, hashState, clone } from '../game/state.js';
import { PITCH_SCALE, clampPitchScale } from '../game/pitch.js';
import { matchSetup } from '../game/teams.js';
import { cpuSub } from '../game/cpu-subs.js';   // U75
import { gameMinute } from '../game/rules.js';
import { normalizeConditions, isDefaultConditions } from '../game/conditions.js';
import { applyOptions } from '../game/tuning.js';
import { validateTac, decodeTac, encodeTac, applyTacticChange, validateInst } from '../game/tactics.js';
import { applySquadChange, squadCheck } from '../game/teams.js';
import { normalizeBallOpts, isDefaultBall } from '../game/tuning.js';
import { mergeTeams, packTeam, unpackTeam, makeCode } from '../game/teamimport/index.js';
import { monoNow, epochNow, fillRandom } from './platform.js';

export const PROTO = 24;   // 24 (U96): the hardest shots held back, cushioned first touch of a person's side, back line that follows its attack; 23 (U92): contain, directed first touch, shield, asks, loose balls, push (duel.js), the duel codes of skReq; 22 (U89): speed, shot power, wall pass, passing and trapping of the CPU (an older peer would simulate another match); 21 (U83): star players (attributes above 10) and the CPU's own styles (an older peer would simulate another match); 20 (U75-U78): handball and indirect free kicks (aux.indir), advantage rule, added time, injuries on the pitch (three new event kinds, FULL rules tail + 10 keys); 19 (U74): keeper dives along the ground, reflexes, free kick saves; 18 (U73): the free kick shot (kicks.fkShot, fine aim, top spin flag DIP), leaping dives, 4+ men walls, IQ and offside, closer lines on big pitches; 17 (U72): new player act 'steal' (ACTS 18), buffered headers (ctl.shootT < -1), stronger slides, clean A passes, faster bars; 16 (U68): the elastico's timing and ball path (an older peer would simulate another match); 15 (U67): the drawn set plays (longer zones, FULL v14), the CPU's own drawings; 14 (U66): spots and action zones (state.zones, FULL v13, 'pick' / 'tac' zones), a bigger goal, quicker keepers, the lofted pass nudge; 13 (U65): the goal is 20 % bigger and the balls-out boards stand farther (an older peer would simulate another match); 12 (U57): new phase 'out' (PHASES 14, the ball-out run-on; an older peer has no such phase) and its restart kind in snapshot player 21 flag bits 6-7; 11 (U56): InputFrame byte 2 bits 2..7 = skReq (right-stick dribble request; an older peer would ignore it); 10 (U26): config.sim (SIMULATION match: aux.sim, its tuning overlay; FULL rules tail + sim); 9 (U22): new player act 'trap' (ACTS 17; SNAPSHOT anim codes 40..47 = 'trap' + body part in actDir), first-touch rules in the sim; 8 (U18 J3): online PLAYER MODE — config.solo [{player, gkAssist}, …] → setup.humans[s].solo (the hash), welcome/'mode' solo flag, 'ppick' / 'ppickNo' player picks; 7 (U16/R1): new player act 'skill' (ACTS 16; SNAPSHOT anim codes 48..63 = 'skill' + subtype), FULL v11 (skill, skCd, ctl prevSpr/sprT); 6 (U13): new player acts 'divehead' and 'roll' (ACTS 14/15; an older client would decode them as undefined); 5 (U11): match conditions in the config (config.cond: surface, weather, wind; FULL conditions tail); KEEPER input bit (buttons2 bit 1: select / leave the keeper), FULL v10 (ctl keeper bits); 4 (U10): SPRINT input bit (3-byte input frames, 33 B INPUT packets), FULL v9 (+ player sprint energy); 3 (U9): THRU input bit (B = lofted pass, Y = through pass, LB/RB = FIRE2+THRU switch), FULL v8, switchAssist in the config; 2 (U7): SHOOT input bit, FULL v7, pause menus ('menu', hold.menu), team select ('tsel')
const MENU_GRACE_S = 0.75; // U7: a pause request this soon after a restart still holds the match
export const BUILD = 'b3';
export const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LEN = 5;
export const ID_PREFIX = 'sutd1';
const TICK_MS = 1000 / 60;

/** Timings (ms); tests may override some through opts.timing. */
export const TIMING = Object.freeze({
  ping: 250,            // PING period (4 Hz)
  lost: 3000,           // silence that counts as a lost peer (sync.js already holds the sim after 2 s)
  rejoinWindow: 30000,  // how long the host waits for a dropped guest
  answer: 10000,        // guest: no ANSWER → 'host-timeout'
  open: 15000,          // no DataChannel → 'ice-failed'
  hello: 5000,          // host: open channel without hello → drop it
  countdown: 1000,      // per 3-2-1 step after a rejoin
  maxTicksPerUpdate: 8, // host catch-up cap per update()
  tacEvery: 2000,       // U5: at most one mid-match tactic change per team per 2 s (host-checked)
  squadWait: 120000,     // U6-fix: a queued sub waits up to 2 min for a dead ball
  squadEvery: 500,      // U6: at most one mid-match swap / substitution per team per 0.5 s (host-checked)
});

// ---------------------------------------------------------------------------
// codes and ids
// ---------------------------------------------------------------------------

/** A random room code (32-letter alphabet, so `byte & 31` is unbiased). */
export function randomCode() {
  const a = fillRandom(new Uint8Array(CODE_LEN));
  let s = '';
  for (let i = 0; i < CODE_LEN; i++) s += ROOM_ALPHABET[a[i] & 31];
  return s;
}
/** Upper-case, strip spaces and dashes; returns the code or null when invalid. */
export function normalizeCode(s) {
  if (typeof s !== 'string') return null;
  const c = s.toUpperCase().replace(/[\s-]/g, '');
  return isValidCode(c) ? c : null;
}
export function isValidCode(c) {
  if (typeof c !== 'string' || c.length !== CODE_LEN) return false;
  for (const ch of c) if (!ROOM_ALPHABET.includes(ch)) return false;
  return true;
}
/** 'K7MQX' → 'K7M-QX' for display. */
export function formatCode(c) { return `${c.slice(0, 3)}-${c.slice(3)}`; }
/** '#join=K7MQX' (or '?join=' / 'join=') → 'K7MQX', else null. */
export function parseJoinHash(hash) {
  const m = /(?:^|[#?&])join=([A-Za-z0-9-]+)/.exec(hash ?? '');
  return m ? normalizeCode(m[1]) : null;
}
/** The host's broker id for a code (deterministic: any guest can derive it). */
export function hostIdFor(code) { return `${ID_PREFIX}-${code}-h`; }
export function guestIdNew() { return `${ID_PREFIX}-g-${rand36(10)}`; }

function randU32() { return fillRandom(new Uint32Array(1))[0] >>> 0; }

// rejoin token storage (per code; survives a tab close in the same browser)
const TOKEN_KEY = (code) => `su.rejoin.${code}`;
const TOKEN_MAX_AGE_MS = 3 * 3600 * 1000;
function storage() { try { return globalThis.localStorage ?? null; } catch { return null; } }
function saveToken(code, token) { try { storage()?.setItem(TOKEN_KEY(code), JSON.stringify({ token, at: epochNow() })); } catch { /* private mode */ } }
function loadToken(code) {
  try {
    const v = JSON.parse(storage()?.getItem(TOKEN_KEY(code)) ?? 'null');
    return v && epochNow() - v.at < TOKEN_MAX_AGE_MS ? v.token : null;
  } catch { return null; }
}
function clearToken(code) { try { storage()?.removeItem(TOKEN_KEY(code)); } catch { /* ignore */ } }

class RoomError extends Error {
  constructor(code, message) { super(message ?? code); this.code = code; }
}
export { RoomError };

/** Short hash of the tuning both sides simulate with (mismatch → poorer prediction, not a desync). */
function tuningHash(T) {
  const s = JSON.stringify([T?.gameplay ?? null, T?.ai?.level ?? null, T?.formations ?? null, T?.tactics ?? null]);   // U5: + tactics.json
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

// ---------------------------------------------------------------------------
// shared room core
// ---------------------------------------------------------------------------

function createCore(role, opts) {
  const now = opts.now ?? monoNow;
  const timing = { ...TIMING, ...(opts.timing ?? {}) };
  const handlers = { status: new Set(), peer: new Set(), ready: new Set(), start: new Set(), closed: new Set(), error: new Set(), squad: new Set(), pick: new Set(), tactic: new Set(), teamsel: new Set(), menu: new Set(), cup: new Set(), mode: new Set(), playerpick: new Set(), playerpickNo: new Set() };   // U18 J3: + mode, playerpick, playerpickNo; U6-fix: + pick/tactic (U5 emitted them with no Set → TypeError in onmessage); U7: + teamsel, menu
  const emit = (k, v) => { const h = handlers[k]; if (!h) return; for (const f of [...h]) { try { f(v); } catch (e) { console.error(e); } } };
  const pingBuf = new Uint8Array(PING_BYTES), pongBuf = new Uint8Array(PONG_BYTES), pp = { type: 0, t0: 0, tRemote: 0 };

  const room = {
    role, code: null, link: null, status: 'connecting', peer: null, rtt: 0, config: null, session: null,
    on(evt, fn) { if (!handlers[evt]) throw new Error(`room: unknown event '${evt}'`); handlers[evt].add(fn); return () => handlers[evt].delete(fn); },
    off(evt, fn) { handlers[evt]?.delete(fn); },
  };
  const core = {
    room, opts, now, timing, emit,
    broker: null, peer: null, lastRecv: 0, closed: false, timers: new Set(),
    setStatus(s, detail) { if (room.status === s && !detail) return; room.status = s; emit('status', detail ? { status: s, detail } : { status: s }); },
    every(ms, fn) { const t = setInterval(fn, ms); core.timers.add(t); return t; },
    later(ms, fn) { const t = setTimeout(() => { core.timers.delete(t); fn(); }, ms); core.timers.add(t); return t; },
    clear(t) { clearTimeout(t); clearInterval(t); core.timers.delete(t); },
    /**
     * Send on the current peer (no-op while disconnected). Unreliable packets
     * are dropped while > 16 KB wait in the 'u' buffer (SYNTHESIS §5: a
     * congested link sheds snapshots instead of queueing stale ones).
     */
    send(ch, data) {
      const p = core.peer;
      if (!p) return false;
      if (ch === 'u' && p.bufferedAmount('u') > 16384) { core.shed++; return false; }
      return p.send(ch, data);
    },
    shed: 0,
    sendJson(m) { return core.send('r', JSON.stringify(m)); },
    /** Handle ping/pong; returns true when the packet was one. */
    pingPong(data) {
      if (data[0] === MSG.PING && data.byteLength >= PING_BYTES) {
        decodePingPong(data, pp);
        core.send('u', encodePong(pp.t0, now(), pongBuf));
        return true;
      }
      if (data[0] === MSG.PONG && data.byteLength >= PONG_BYTES) {
        decodePingPong(data, pp);
        const s = now() - pp.t0;
        if (s >= 0 && s < 10000) room.rtt = room.rtt ? room.rtt + 0.2 * (s - room.rtt) : s;
        if (room.peer) room.peer.rtt = room.rtt;
        return true;
      }
      return false;
    },
    ping() { if (core.peer?.state === 'open') core.send('u', encodePing(now(), pingBuf)); },
    shutdown(reason) {
      if (core.closed) return;
      core.closed = true;
      for (const t of core.timers) { clearTimeout(t); clearInterval(t); }
      core.timers.clear();
      const p = core.peer; core.peer = null;
      if (p) setTimeout(() => p.close(), 60);     // let a queued 'bye' flush
      core.broker?.close();
      core.setStatus('closed');
      emit('closed', { reason });
    },
  };
  return core;
}

/**
 * U7 (owner: "online, the opponent should pick his own team"): team-select message
 * {t:'tsel', code, kit, locked, custom?}. Each side moves its own cursor; the other side shows it.
 * A custom (imported) team travels packed so the peer can show it (and the host can start with it).
 */
function tselMsg(sel) {
  const team = sel?.team;
  return { t: 'tsel', code: String(sel?.code ?? '').slice(0, 16), kit: sel?.kit === 'away' ? 'away' : 'home', locked: !!sel?.locked,
    custom: team && team.custom ? packTeam(team) : null };
}
function readTsel(msg) {
  if (typeof msg.code !== 'string' || !msg.code || msg.code.length > 16) return null;
  let team = null;
  if (msg.custom) { try { team = unpackTeam(msg.custom); } catch { team = null; } if (team) team.custom = true; }
  return { code: msg.code, kit: msg.kit === 'away' ? 'away' : 'home', locked: !!msg.locked, team };
}

/** Co-op: the team both humans play for (0, or config.coopTeam = 1 for a cup match away). */
export const coopTeamOf = (config) => (config?.coop && config.coopTeam === 1 ? 1 : 0);
/**
 * U18 J3 (D-U18-J3-1): online PLAYER MODE picks in the config: config.solo = [{ player, gkAssist }, { … }]
 * (slot 0 host, slot 1 guest; player = formation slot 0..10). Returns the normalised pair, or null when
 * absent or invalid (both slots needed; a co-op room needs two different players).
 */
export function soloOf(config) {
  const a = config?.solo;
  if (!Array.isArray(a) || a.length !== 2) return null;
  const out = [];
  for (const x of a) {
    if (!x || !Number.isInteger(x.player) || x.player < 0 || x.player > 10) return null;
    out.push({ player: x.player, gkAssist: x.gkAssist !== false });
  }
  if (config.coop && out[0].player === out[1].player) return null;
  return out;
}
/** U18 J3: setup.humans of a room config (co-op: both on the shared team; PLAYER MODE: each on his footballer). */
export function roomHumans(config) {
  const so = soloOf(config);
  const team = (s) => (config?.coop ? coopTeamOf(config) : s);
  return [0, 1].map((s) => (so ? { team: team(s), solo: true, player: so[s].player, gkAssist: so[s].gkAssist } : { team: team(s) }));
}
/** U18 J3: a peer's player pick message → { player, gkAssist, locked } or null. */
function readPpick(msg) {
  if (!Number.isInteger(msg.player) || msg.player < 0 || msg.player > 10) return null;
  return { player: msg.player, gkAssist: msg.gk !== false, locked: !!msg.locked };
}
const ppickMsg = (p) => ({ t: 'ppick', player: p?.player | 0, gk: p?.gkAssist !== false, locked: !!p?.locked });

/** CUP: the cup JSON a host may push (a string; bounded so a bad peer cannot flood the menus). */
export const CUP_MSG_MAX = 262144;

/** Build both sides' match from a config (identical on host and guest). */
export function buildMatch(opts, config) {   // exported for tests (U6)
  const T = opts.T;
  // U6 (D-U6-game-6): custom (imported) teams travel in the setup, packed; both sides merge them
  const custom = Array.isArray(config.custom) ? config.custom.map((c) => (c ? unpackTeam(c) : null)).filter(Boolean) : [];
  const teams = custom.length && opts.teams ? mergeTeams(opts.teams, custom) : opts.teams;
  if (!T || !teams) throw new RoomError('no-tuning', 'room: opts.T and opts.teams are needed to start a match');
  if (config.difficulty) applyOptions(T, { difficulty: config.difficulty });
  const setup = matchSetup(teams, {
    home: config.home, away: config.away, seed: config.seed >>> 0,
    halfLength_s: config.halfLength_s, formations: config.formations,
    // U8 (D-U8-4): co-op = host and guest both on team 0 against the CPU (team 1)
    // CUP co-op: config.coopTeam = the user's nation side (1 when it plays away)
    humans: roomHumans(config),        // U18 J3: + PLAYER MODE (config.solo → humans[s].solo / player / gkAssist)
    knockout: !!config.knockout,       // CUP knockout: extra time + penalty shootout (aux.ko; codec knockout tail)
    pitchScale: config.pitchScale,     // U2: the host's pitch (both sides; absent in old configs → active pitch)
    // U5 (D-U5-game-contract): each human's tactic (number[24] TAC_KEYS), duties, lineup; offside on by default
    T, tactics: config.tactics ? config.tactics.map((a) => (a ? decodeTac(a) : null)) : null,
    duties: config.duties ?? null, lineups: config.lineups ?? null, offside: config.offside ?? true,
    zones: config.zones ?? null,                                  // U66
    insts: config.insts ?? null, ball: config.ball ?? null,     // U6: per-player instructions, the host's ball physics
    switchAssist: !!config.switchAssist,                          // U9: the host's SWITCH option applies to both slots
    sim: !!config.sim,                                            // U26 (D-U26-2): SIMULATION match (aux.sim → hash)
  });
  // U11: the host's match conditions (surface, weather, wind; game/conditions.js) apply to both
  if (config.cond) setup.conditions = normalizeConditions(config.cond);
  return { setup, state: createMatch(setup) };
}

/**
 * U5: validate a peer's tactic message part { tac:number[24], duty?:number[11], form?, lineup?:number[11] }
 * against T (ranges, duty groups, formation known, lineup 11 distinct shirt numbers 1..99 (state.js lineupOf)).
 * Returns the normalised { rec, tac, duty, form, lineup } or null.
 */
export function checkPick(T, m, formFallback) {
  if (!m || !Array.isArray(m.tac) || m.tac.length !== 24) return null;
  const rec = decodeTac(m.tac);
  const form = typeof m.form === 'string' && T.formations?.[m.form] ? m.form : formFallback;
  const duty = Array.isArray(m.duty) ? m.duty.map((v) => v | 0) : null;
  if (!validateTac(T, rec, duty, form)) return null;
  const inst = Array.isArray(m.inst) ? m.inst.map((v) => v | 0) : null;    // U6
  if (inst && !validateInst(T, form, inst)) return null;
  const zones = Array.isArray(m.zones) ? m.zones.map((v) => v | 0) : null;   // U66
  if (zones && !validateZones(zones)) return null;
  let lineup = null;
  if (Array.isArray(m.lineup)) {
    if (m.lineup.length !== 11) return null;
    const seen = new Set();
    for (const v of m.lineup) { if (!Number.isInteger(v) || v < 1 || v > 99 || seen.has(v)) return null; seen.add(v); }
    lineup = m.lineup.slice();
  }
  const custom = m.custom ? unpackTeam(m.custom) : null;                   // U6: the guest's own imported team
  return { rec, tac: encodeTac(rec), duty, form, lineup, inst, zones, custom };
}

/** U6: validate a peer's squad change message { kind:'swap', a, b } | { kind:'sub', out, in } (shirt numbers 1..99). */
export function checkSquadMsg(m) {
  const n = (v) => Number.isInteger(v) && v >= 1 && v <= 99;
  if (!m || (m.kind !== 'swap' && m.kind !== 'sub')) return null;
  if (m.kind === 'swap') return n(m.a) && n(m.b) ? { kind: 'swap', a: m.a, b: m.b } : null;
  return n(m.out) && n(m.in) ? { kind: 'sub', out: m.out, in: m.in } : null;
}

/**
 * Session wrapper shared by both roles (see README "Session").
 * host: fixed-step accumulator over host.tick; guest: guest.frame.
 */
function makeHostSession(core, config, setup, state) {
  const room = core.room;
  const events = [];
  let last = -1, acc = 0;
  let eventId = 0;
  const sess = {
    role: 'host', slot: 0, team: 0, config, setup, state, view: state, host: null, guest: null,
    countdown: 0, hashes: { checks: 0, mismatches: 0, sent: 0 },
    get link() { return sess.host.link; },
    get paused() { return sess.host.held || sess.host.paused; },
    preUpdate: null,   // U7: room.js menu-pause check (a pending pause starts at the next dead ball)
    update(nowMs, input) {
      if (squadQ.length) pumpSquad();
      if (config?.coop && state.phase !== 'play' && (state.tick & 63) === 0) {   // U75: the CPU side makes its changes
        const t = 1 - coopTeamOf(config), ch = cpuSub(core.opts.T, state, t, setup.teams?.[t], gameMinute(state, core.opts.T));
        if (ch) sess.applySquad(t, ch);
      }
      if (sess.preUpdate) sess.preUpdate();
      if (last < 0) last = nowMs;
      acc += nowMs - last; last = nowMs;
      let n = 0;
      while (acc >= TICK_MS && n < core.timing.maxTicksPerUpdate) {
        acc -= TICK_MS; n++;
        const ev = sess.host.tick(input, nowMs);
        if (ev) for (let k = 0; k < ev.length; k++) { eventId++; events.push({ ...ev[k], t: 'ev', id: eventId, tick: ev[k].t ?? ev[k].tick }); }
        if (state.phase === 'end') { acc = 0; break; }
      }
      if (acc > TICK_MS * core.timing.maxTicksPerUpdate) acc = 0;   // tab was asleep: don't fast-forward
      if (events.length > 256) events.splice(0, events.length - 256);
      return n;
    },
    drainEvents(out = []) { for (const e of events) out.push(e); events.length = 0; return out; },
    /** U5: apply a tactic change to team t now (host-authoritative) and send a FULL keyframe at once. */
    applyTactic(t, pick) {
      const T = core.opts.T;
      const changed = applyTacticChange(T, state, t, { rec: pick.rec, duty: pick.duty ?? undefined, form: pick.form !== state.form[t] ? pick.form : undefined, inst: pick.inst ?? undefined, zones: pick.zones ?? undefined });
      if (!changed) return false;
      eventId++;
      events.push({ t: 'ev', kind: 'tactic', team: t, band: -1, why: 'change', id: eventId, tick: state.tick });
      sess.host.sendKeyframe();
      return true;
    },
    /**
     * U6-fix (D-U6-fix-game-3): queue a swap / substitution of team t. It is applied at the next
     * update() tick boundary where squadCheck allows it (a sub waits for a dead ball; ≤ 1 per
     * squadEvery ms per team; dropped after squadWait ms). Refusals other than 'phase' are final:
     * onRefuse(why) (the guest gets 'squadNo'). Returns the queue length for team t (≤ 8).
     */
    queueSquad(t, change, onRefuse) {
      // U6-fix: a repeated request (the guest reopened SQUAD before the FULL arrived) is ignored, not refused
      const same = (q) => q.t === t && q.change.kind === change.kind && q.change.a === change.a && q.change.b === change.b && q.change.out === change.out && q.change.in === change.in;
      if (squadQ.some(same)) return squadQ.filter((q) => q.t === t).length;
      if (squadQ.filter((q) => q.t === t).length >= 8) { onRefuse?.('rate'); return -1; }
      squadQ.push({ t, change, at: core.now(), onRefuse });
      pumpSquad();
      return squadQ.filter((q) => q.t === t).length;
    },
    get squadPending() { return [squadQ.filter((q) => q.t === 0).length, squadQ.filter((q) => q.t === 1).length]; },
    /** U6: apply a swap / substitution to team t now (host-authoritative) and send a FULL keyframe at once. */
    applySquad(t, change) {
      const ev = applySquadChange(core.opts.T, state, t, change, setup.teams?.[t]);
      if (!ev) return null;
      eventId++;
      events.push({ ...ev, t: 'ev', id: eventId, tick: state.tick });
      sess.host.sendKeyframe();
      return ev;
    },
  };
  const squadQ = [], squadAt = [-1e9, -1e9];
  function pumpSquad() {
    const now = core.now();
    for (let t = 0; t < 2; t++) {
      const i = squadQ.findIndex((q) => q.t === t);
      if (i < 0 || now - squadAt[t] < core.timing.squadEvery) continue;
      const q = squadQ[i];
      const chk = squadCheck(core.opts.T, state, t, q.change, setup.teams?.[t]);
      if (!chk.ok && chk.why === 'phase' && state.phase !== 'end' && now - q.at < core.timing.squadWait) continue;
      squadQ.splice(i, 1);
      if (!chk.ok) { q.onRefuse?.(chk.why); continue; }
      squadAt[t] = now;
      sess.applySquad(t, q.change);
    }
  }
  // the sync host sends through the room's current peer; FULL keyframes are followed by their state hash
  sess.host = createHost({
    T: core.opts.T, state, guestSlot: 1,
    send(ch, data) {
      core.send(ch, data);
      if (typeof data !== 'string' && data[0] === MSG.FULL) {
        core.sendJson({ t: 'hash', tick: fullTick(data), h: hashState(state) });
        sess.hashes.sent++;
      }
    },
  });
  room.session = sess;
  return sess;
}

function makeGuestSession(core, config, setup, state) {
  const scratch = clone(state);
  const keyHash = new Map();
  const sess = {
    role: 'guest', slot: 1, team: config?.coop ? coopTeamOf(config) : 1, config,   // U8 co-op: the guest plays for the host's team
    setup, state: null, view: null, host: null, guest: null,
    countdown: 0, held: false, hashes: { checks: 0, mismatches: 0 },
    get link() { return core.now() - core.lastRecv > 2000 ? 'paused' : core.now() - core.lastRecv > 500 ? 'warn' : 'ok'; },
    get paused() { return sess.held || sess.link === 'paused'; },
    update(nowMs, input) { return sess.guest.frame(nowMs, input); },
    drainEvents(out = []) { const e = sess.guest.events; for (const x of e) out.push(x); e.length = 0; return out; },
    /** Room → session packet path (also records keyframe hashes). */
    receive(ch, data) {
      if (typeof data !== 'string' && data[0] === MSG.FULL) {
        decodeFull(data, scratch);
        keyHash.set(fullTick(data), hashState(scratch));
        if (keyHash.size > 64) keyHash.delete(keyHash.keys().next().value);
      }
      sess.guest.receive(ch, data);
    },
    checkHash(tick, h) {
      if (!keyHash.has(tick)) return;
      sess.hashes.checks++;
      if (keyHash.get(tick) !== h) { sess.hashes.mismatches++; core.emit('error', { code: 'desync', message: `state hash mismatch at tick ${tick}` }); }
    },
  };
  sess.guest = createGuest({ T: core.opts.T, state, guestSlot: 1, send: (ch, d) => core.send(ch, d), now: core.now });
  sess.view = sess.guest.view;
  core.room.session = sess;
  return sess;
}

// ---------------------------------------------------------------------------
// HOST
// ---------------------------------------------------------------------------

/**
 * Create a room: registers `sutd1-<CODE>-h` on the first reachable broker
 * (retrying new codes if one is taken) and waits for a guest.
 * @returns {Promise<Room>}
 */
export async function createRoom(opts = {}) {
  const core = createCore('host', opts);
  const { room, timing } = core;
  const name = String(opts.name ?? 'Host').slice(0, 16);
  const coop = !!opts.coop;           // U8: co-op room (both players on team 0 vs the CPU)
  room.coop = coop;
  const cupRoom = coop && !!opts.cup;  // CUP co-op: the host's International Cup, played together
  room.cupRoom = cupRoom;
  let lastCup = null;                 // the cup JSON last pushed (sent again to a guest that (re)joins)
  const token = rand36(12);           // broker reconnect secret
  const sessionToken = rand36(16);    // rejoin secret given to the guest in setup
  for (let attempt = 0; attempt < 5 && !core.broker; attempt++) {
    const code = opts.code && attempt === 0 ? normalizeCode(opts.code) ?? randomCode() : randomCode();
    try {
      core.broker = await connectBroker({ urls: opts.brokers ?? DEFAULT_BROKERS, id: hostIdFor(code), token, WebSocketImpl: opts.WebSocketImpl });
      room.code = code;
    } catch (e) {
      if (e.code !== 'id-taken') throw new RoomError('broker-unreachable', e.message);
    }
  }
  if (!core.broker) throw new RoomError('broker-unreachable', 'could not register a room code');
  room.link = `#join=${room.code}`;
  room.brokerUrl = core.broker.url;

  let remote = null;          // { id, cid } of the guest whose OFFER we answered
  let guestOk = false;        // the current peer passed the hello
  let offerAt = 0;            // core.now() when the current OFFER was accepted
  let lostAt = 0, lostTimer = null;
  let session = null;
  let guestPick = null;               // U5: the guest's validated pre-match tactic
  let guestSel = null;                // U7: the guest's team-select cursor { code, kit, locked, team }
  let guestPlayer = null, hostPlayer = null;   // U18 J3: PLAYER MODE picks { player, gkAssist, locked }
  room.solo = !!opts.solo && !cupRoom;          // U18 J3: online PLAYER MODE (host's choice, setSolo)
  const lastTac = [-1e9, -1e9];       // U5: last accepted mid-match change per team (core.now ms)

  core.broker.on('error', (e) => core.emit('error', e));
  core.broker.on('close', (e) => { if (!core.closed && e.reason === 'id-taken') core.shutdown('broker-lost'); });
  core.broker.on('message', (m) => {
    if (core.closed) return;
    if (m.type === 'OFFER') onOffer(m);
    else if (m.type === 'CANDIDATE' && remote && m.src === remote.id && m.payload?.connectionId === remote.cid) core.peer?.addCandidate(m.payload.candidate);
  });

  /** Reject an OFFER without WebRTC: the side channel of netcode.md §1.3 (the guest also times out). */
  function rejectOffer(m, reason) {
    core.broker.send({ type: 'CANDIDATE', dst: m.src, payload: { candidate: { candidate: '', sdpMid: '0', sdpMLineIndex: 0 }, type: 'data', connectionId: m.payload?.connectionId ?? 'x', su: { t: 'reject', reason } } });
  }

  async function onOffer(m) {
    const p = m.payload ?? {}, meta = p.metadata ?? {};
    if (meta.v !== PROTO) { rejectOffer(m, 'version'); return; }
    // one guest per room: while a match runs, only the token holder may (re)connect
    const live = core.peer && guestOk && core.peer.state === 'open';
    if (session ? meta.rejoin !== sessionToken : live) { rejectOffer(m, 'room-full'); return; }
    // lobby: a guest mid-handshake (no hello yet) is protected for timing.hello ms, so OFFER
    // spam from anyone who knows the code cannot keep replacing it. The same guest id may retry.
    if (!session && core.peer && !guestOk && remote && m.src !== remote.id && core.now() - offerAt < timing.hello) {
      rejectOffer(m, 'room-full'); return;
    }
    // a new handshake starts the protection window; a retry from the same id mid-handshake does not extend it
    if (!core.peer || m.src !== remote?.id) offerAt = core.now();
    if (core.peer) { const old = core.peer; core.peer = null; old.close(); }
    remote = { id: m.src, cid: p.connectionId };
    guestOk = false;
    const peer = createPeer({
      iceServers: opts.iceServers ?? DEFAULT_ICE, openTimeoutMs: timing.open,
      onCandidate: (c) => core.broker.send({ type: 'CANDIDATE', dst: remote.id, payload: { candidate: c, type: 'data', connectionId: remote.cid } }),
    });
    core.peer = peer;
    wirePeer(peer);
    try {
      const sdp = await peer.answer(p.sdp?.sdp);
      if (core.peer !== peer) return;
      core.broker.send({ type: 'ANSWER', dst: remote.id, payload: { sdp: { type: 'answer', sdp }, type: 'data', connectionId: remote.cid } });
      if (room.status === 'waiting') core.setStatus('connecting');
    } catch (e) {
      core.emit('error', { code: 'bad-offer', message: String(e?.message ?? e) });
      if (core.peer === peer) { core.peer = null; peer.close(); }
    }
  }

  function wirePeer(peer) {
    let helloTimer = null;
    peer.on('open', () => {
      if (core.peer !== peer) return;
      core.lastRecv = core.now();
      helloTimer = core.later(timing.hello, () => { if (core.peer === peer && !guestOk) { core.peer = null; peer.close(); afterLoss('no-hello'); } });
    });
    peer.on('message', (ch, data) => {
      if (core.peer !== peer) return;
      core.lastRecv = core.now();
      if (typeof data === 'string') {
        let msg; try { msg = JSON.parse(data); } catch { return; }
        if (!msg || typeof msg !== 'object') return;   // "null", numbers, strings: ignore quietly
        if (msg.t === 'hello') { core.clear(helloTimer); onHello(msg); return; }
        if (!guestOk) return;
        if (msg.t === 'bye') { onBye(); return; }
        if (msg.t === 'pick') { onPick(msg); return; }
        if (msg.t === 'tac') { onTac(msg); return; }
        if (msg.t === 'squad') { onSquad(msg); return; }
        if (msg.t === 'menu') { guestMenu = !!msg.on; menuSync(); return; }
        if (msg.t === 'tsel') { if (session) return; const t = readTsel(msg); if (t) { guestSel = t; core.emit('teamsel', { side: 1, ...t }); } return; }
        if (msg.t === 'ppick') { onPpick(msg); return; }   // U18 J3
        session?.host.receive(ch, data);
        return;
      }
      if (core.pingPong(data)) return;
      if (guestOk) session?.host.receive(ch, data);
    });
    peer.on('close', ({ reason }) => { if (core.peer === peer) { core.peer = null; afterLoss(reason); } });
  }

  function onHello(msg) {
    if (msg.proto !== PROTO) { core.sendJson({ t: 'reject', reason: 'version' }); return; }
    const rejoin = !!session;
    if (rejoin && msg.rejoin !== sessionToken) { core.sendJson({ t: 'reject', reason: 'room-full' }); return; }
    guestOk = true;
    room.peer = { name: String(msg.name ?? 'Guest').slice(0, 16), rtt: room.rtt };
    core.sendJson({ t: 'welcome', proto: PROTO, build: BUILD, name, rejoin, coop, ...(cupRoom ? { cup: true } : {}), ...(room.solo ? { solo: true } : {}) });   // U18 J3: + solo
    if (!rejoin) guestPlayer = null;
    if (cupRoom && lastCup) core.sendJson({ t: 'cup', cup: lastCup });
    if (lostTimer) { core.clear(lostTimer); lostTimer = null; }
    if (!rejoin) {
      core.setStatus('lobby');
      core.emit('peer', { state: 'joined', name: room.peer.name });
      core.emit('ready', { peer: { name: room.peer.name }, rejoin: false });
      return;
    }
    // ---- rejoin: setup + keyframe, then 3-2-1 ----
    core.sendJson({ t: 'setup', config: room.config, token: sessionToken, tune: tuningHash(opts.T), rejoin: true });
    session.host.sendKeyframe();
    core.emit('peer', { state: 'back', name: room.peer.name, rejoin: true });
    countdown();
  }

  // U5: the guest's tactic before the match ('pick') and mid-match changes ('tac', ≤ 1 per tacEvery ms)
  function onPick(msg) {
    if (session) return;
    const p = checkPick(opts.T, msg, msg.form);
    if (!p) { core.emit('error', { code: 'bad-pick', message: 'guest tactic rejected (out of range)' }); return; }
    guestPick = p;
    core.emit('pick', { team: 1, tac: p.tac, duty: p.duty, form: p.form });
  }
  function onTac(msg) {
    if (!session || !session.state) return;
    if (coop) { core.sendJson({ t: 'tacNo', reason: 'coop' }); return; }   // U8: the CPU side is not the guest's
    const t = core.now();
    if (t - lastTac[1] < timing.tacEvery) { core.sendJson({ t: 'tacNo', reason: 'rate' }); return; }
    const p = checkPick(opts.T, msg, session.state.form[1]);
    if (!p) { core.sendJson({ t: 'tacNo', reason: 'invalid' }); return; }
    lastTac[1] = t;
    session.applyTactic(1, p);
    core.emit('tactic', { team: 1, tac: p.tac });
  }

  // U18 J3: the guest's PLAYER MODE pick (co-op: a slot the host has locked is refused)
  function onPpick(msg) {
    if (session && session.state.phase !== 'end') return;
    const p = readPpick(msg);
    if (!p || !room.solo) return;
    if (p.locked && coop && hostPlayer?.locked && hostPlayer.player === p.player) {
      guestPlayer = { ...p, locked: false };
      core.sendJson({ t: 'ppickNo', reason: 'taken', player: p.player });
      core.emit('playerpick', { side: 1, ...guestPlayer });
      return;
    }
    guestPlayer = p;
    core.emit('playerpick', { side: 1, ...p });
  }

  // U6: guest swap / substitution (≤ 1 per squadEvery ms; validated against the live state)
  function onSquad(msg) {
    if (!session || !session.state) return;
    if (coop) { core.sendJson({ t: 'squadNo', reason: 'coop' }); return; }
    const c = checkSquadMsg(msg);
    if (!c) { core.sendJson({ t: 'squadNo', reason: 'invalid' }); return; }
    // U6-fix: queued on the host (rate / live ball no longer lose the change); only final refusals answer squadNo
    session.queueSquad(1, c, (why) => core.sendJson({ t: 'squadNo', reason: why, kind: c.kind, a: c.a, b: c.b, out: c.out, in: c.in }));
    core.emit('squad', { team: 1, ...c });
  }

  function countdown() {
    let n = 3;
    session.host.setHold(true);
    const step = () => {
      if (core.closed || !guestOk) return;
      if (n > 0) {
        session.countdown = n;
        core.sendJson({ t: 'hold', on: true, countdown: n });
        core.setStatus('countdown', { countdown: n });
        n--; core.later(timing.countdown, step);
      } else {
        session.countdown = 0;
        if (!manualPause) session.host.setHold(false);
        core.sendJson({ t: 'hold', on: manualPause, countdown: 0, menu: [hostMenu, guestMenu] });
        core.setStatus(manualPause ? 'paused' : 'playing');
      }
    };
    step();
  }

  function onBye() {
    const p = core.peer; core.peer = null; p?.close();
    guestOk = false;
    if (session) { core.shutdown('peer-left'); return; }
    room.peer = null;
    core.emit('peer', { state: 'left' });
    core.setStatus('waiting');
  }

  function afterLoss(reason) {
    if (core.closed) return;
    const wasOk = guestOk;
    guestOk = false;
    if (!session) {
      if (wasOk) core.emit('peer', { state: 'lost', reason });
      room.peer = null;
      core.setStatus('waiting');
      return;
    }
    if (lostTimer) return;          // already waiting for a rejoin
    guestMenu = false; room.menu.guest = false;   // U7: a dropped guest is not in its pause menu any more
    session.host.setHold(true);
    lostAt = core.now();
    core.emit('peer', { state: 'lost', reason, name: room.peer?.name });
    core.setStatus('paused', { rejoinUntilMs: lostAt + timing.rejoinWindow });
    lostTimer = core.later(timing.rejoinWindow, () => { lostTimer = null; if (!guestOk) core.shutdown('peer-timeout'); });
  }

  // liveness + ping
  core.every(timing.ping, () => {
    core.ping();
    if (core.peer && guestOk && core.now() - core.lastRecv > timing.lost) { const p = core.peer; core.peer = null; p.close(); afterLoss('silent'); }
  });

  // U7 (owner: "online, the pause menu only when the ball is out or there is a foul; play resumes
  // only when both players have left it"): each side reports its pause menu (host: room.pause,
  // guest: {t:'menu'}); the match is held while either is in it, but a hold starts only at a
  // dead ball (phase ≠ 'play', or within MENU_GRACE_S of a restart: the guest sees the dead ball
  // a little late). A request during play waits for the next stoppage (session.preUpdate).
  let manualPause = false, starting = false, hostMenu = false, guestMenu = false;
  room.menu = { host: false, guest: false, pending: false };
  function menuSync() {
    room.menu.host = hostMenu; room.menu.guest = guestMenu;
    if (!session) return;
    const want = hostMenu || guestMenu, st = session.state;
    const can = manualPause || st.phase !== 'play' || st.phaseT < MENU_GRACE_S;
    const on = want && can;
    room.menu.pending = want && !on;
    const changed = on !== manualPause;
    manualPause = on;
    if (session.countdown || lostTimer) return;     // the countdown/rejoin decides when to release
    if (changed) session.host.setHold(on);
    core.sendJson({ t: 'hold', on, countdown: 0, menu: [hostMenu, guestMenu] });
    if (changed) core.setStatus(on ? 'paused' : 'playing');
    core.emit('menu', { ...room.menu });
  }
  function menuPending() {
    if ((hostMenu || guestMenu) && !manualPause && session && session.state.phase !== 'play') menuSync();
  }
  Object.assign(room, {
    status: 'waiting',
    /** Host: start the match with a matchSetup config; the guest gets the same config. */
    start(cfg = {}) {
      // U6-fix: idempotent — a second PLAY (double press, menu re-entry) returns the running session and
      // never throws out of the caller's frame loop (the throw froze both peers at tick 0)
      // CUP co-op: the next match of the cup starts once the previous one has ended
      if (session && !(cupRoom && session.state.phase === 'end')) return session;
      if (starting) return null;
      if (!guestOk) throw new RoomError('no-peer', 'room: no guest connected');
      const config = { home: cfg.home, away: cfg.away, seed: (cfg.seed ?? randU32()) >>> 0,
        halfLength_s: cfg.halfLength_s, formations: cfg.formations, difficulty: cfg.difficulty,
        pitchScale: clampPitchScale(cfg.pitchScale ?? PITCH_SCALE) };   // U2 (D-U2-game-3): the host decides the pitch
      // U8 co-op: team 1 is the CPU — the guest's pre-match tactic picks do not apply to it
      const gp = coop ? null : guestPick;
      if (coop) config.coop = true;
      if (coop && cfg.coopTeam === 1) config.coopTeam = 1;      // CUP: the user's nation plays away
      if (cfg.knockout) config.knockout = true;                 // CUP knockout (extra time + shootout)
      if (cfg.cup && typeof cfg.cup === 'object') config.cup = { id: String(cfg.cup.id ?? ''), round: String(cfg.cup.round ?? ''), knockout: !!cfg.cup.knockout, userSide: cfg.cup.userSide === 1 ? 1 : 0 };
      // U5: tactics (number[24] per team, TAC_KEYS order), duties, lineups — host's from cfg, guest's from its 'pick'
      const tac = [cfg.tactics?.[0] ?? null, cfg.tactics?.[1] ?? gp?.tac ?? null];
      const toArr = (x) => (Array.isArray(x) ? x : x && typeof x === 'object' ? encodeTac(x) : null);
      if (tac[0] || tac[1]) config.tactics = tac.map(toArr);
      const duties = [cfg.duties?.[0] ?? null, cfg.duties?.[1] ?? gp?.duty ?? null];
      if (duties[0] || duties[1]) config.duties = duties;
      const lineups = [cfg.lineups?.[0] ?? null, cfg.lineups?.[1] ?? gp?.lineup ?? null];
      if (lineups[0] || lineups[1]) config.lineups = lineups;
      if (gp?.form && !cfg.formations?.[1]) config.formations = [cfg.formations?.[0] ?? undefined, gp.form];
      config.offside = cfg.offside ?? true;
      if (cfg.switchAssist) config.switchAssist = true;   // U9 (D-U9-3): host's SWITCH ASSIST option
      if (cfg.sim) config.sim = true;                     // U26 (D-U26-2): host's MODE SIMULATION (aux.sim)
      if (cfg.cond && !isDefaultConditions(cfg.cond)) config.cond = normalizeConditions(cfg.cond);   // U11: host's pitch + weather
      // U18 J3: online PLAYER MODE — the host's pick (cfg.solo[0] or playerPick) and the guest's ('ppick')
      if (room.solo) {
        const hp = cfg.solo?.[0] ?? hostPlayer, gpk = cfg.solo?.[1] ?? guestPlayer;
        config.solo = [hp, gpk].map((x) => (x ? { player: x.player, gkAssist: x.gkAssist !== false } : null));
        if (!soloOf(config)) throw new RoomError('bad-solo', 'room: PLAYER MODE needs a valid player pick from both sides (co-op: two different players)');
      }
      // U6: per-player instructions (host's + guest's pick), the host's ball physics, custom teams (packed)
      const insts = [cfg.insts?.[0] ?? null, cfg.insts?.[1] ?? gp?.inst ?? null];
      if (insts[0] || insts[1]) config.insts = insts;
      const zones = [cfg.zones?.[0] ?? null, cfg.zones?.[1] ?? gp?.zones ?? null];   // U66
      if (zones[0] || zones[1]) config.zones = zones;
      if (cfg.ball && !isDefaultBall(normalizeBallOpts(cfg.ball))) config.ball = normalizeBallOpts(cfg.ball);
      const selCustom = guestSel?.team && guestSel.code === cfg.away ? guestSel.team : null;   // U7: the guest's own (custom) team
      const custom = [cfg.custom?.[0] ?? null, cfg.custom?.[1] ?? guestPick?.custom ?? selCustom];
      // U6-fix (D-U6-fix-game-4): the guest's custom team never shadows a team of the host's list
      // (shipped or the host's own custom) — it is re-coded when its code is taken
      if (custom[1]) {
        const taken = (opts.teams?.teams ?? []).map((x) => x.code);
        if (custom[0]) taken.push(custom[0].code);
        if (taken.includes(custom[1].code)) {
          const old = custom[1].code, code = makeCode(custom[1].name, custom[1].year, taken);
          custom[1] = { ...custom[1], code };
          if (config.away === old && (cfg.custom?.[1] || guestPick?.custom || selCustom)) config.away = code;
        }
      }
      if (!cfg.custom?.[1] && guestPick?.custom && cfg.away === undefined) config.away = custom[1].code;
      if (custom[0] || custom[1]) config.custom = [custom[0] ? packTeam(custom[0]) : null, custom[1] ? packTeam(custom[1]) : null];
      starting = true;
      let built;
      try { built = buildMatch(opts, config); } finally { starting = false; }
      const { setup, state } = built;
      room.config = config;
      hostPlayer = null; guestPlayer = null;   // U18 J3: picks are per match
      core.sendJson({ t: 'setup', config, token: sessionToken, tune: tuningHash(opts.T), rejoin: false });
      session = makeHostSession(core, config, setup, state);
      session.preUpdate = menuPending;
      session.host.sendKeyframe();
      core.setStatus('playing');
      core.emit('start', { session, config, rejoin: false });
      return session;
    },
    /** U5: host's own mid-match tactic change { tac:number[24] | rec, duty?, form? } (team 0). */
    setTactic(change) {
      if (!session) return false;
      const ht = coopTeamOf(room.config);     // CUP co-op away: the host's team is 1
      const p = checkPick(opts.T, { ...change, tac: Array.isArray(change.tac) ? change.tac : encodeTac(change.tac ?? change.rec) }, session.state.form[ht]);
      if (!p) return false;
      lastTac[ht] = core.now();
      return session.applyTactic(ht, p);
    },
    /** U6: host's own mid-match swap / substitution (team 0): { kind:'swap', a, b } | { kind:'sub', out, in }. Returns the event or null. */
    squad(change) {
      if (!session) return null;
      const c = checkSquadMsg(change);
      if (!c) return null;
      // U6-fix: queued like the guest's (a sub waits for a dead ball); refusals reach the 'error' event
      const ht = coopTeamOf(room.config);
      session.queueSquad(ht, c, (why) => core.emit('error', { code: 'squad-rejected', message: `squad change refused: ${why}`, reason: why }));
      return session.squadPending[ht] === 0 ? { queued: false } : { queued: true };
    },
    /** U7: our team-select cursor { code, kit, locked, team } (the guest shows it on the left). */
    teamSel(sel) { return core.sendJson(tselMsg(sel)); },
    /** U18 J3: PLAYER MODE on / off for the coming match (host; not in a CUP room; the guest gets {t:'mode'}). */
    setSolo(on) {
      if (cupRoom || (session && session.state.phase !== 'end')) return false;
      room.solo = !!on; hostPlayer = null; guestPlayer = null;
      if (guestOk) core.sendJson({ t: 'mode', solo: room.solo });
      return true;
    },
    /** U18 J3: our PLAYER MODE pick { player, gkAssist, locked } (co-op: refused when the guest has locked it). */
    playerPick(p) {
      if (!room.solo || !p || !Number.isInteger(p.player) || p.player < 0 || p.player > 10) return false;
      if (p.locked && coop && guestPlayer?.locked && guestPlayer.player === p.player) return false;
      hostPlayer = { player: p.player, gkAssist: p.gkAssist !== false, locked: !!p.locked };
      return core.sendJson(ppickMsg(hostPlayer));
    },
    /** CUP co-op: push the cup (serializeCup JSON) to the guest; kept and re-sent when a guest (re)joins. */
    sendCup(json) {
      if (!cupRoom || typeof json !== 'string' || json.length > CUP_MSG_MAX) return false;
      lastCup = json;
      return guestOk ? core.sendJson({ t: 'cup', cup: json }) : false;
    },
    /** Host: our pause menu opened / closed (U7: the match holds while either side is in it, from a dead ball). */
    pause(on) {
      hostMenu = !!on;
      menuSync();
    },
    close() { core.sendJson({ t: 'bye' }); core.shutdown('closed'); },
  });
  /** U18 J3: the picks as the host sees them [host, guest] ({ player, gkAssist, locked } | null). */
  Object.defineProperty(room, 'playerPicks', { get: () => [hostPlayer, guestPlayer] });
  core.setStatus('waiting');
  return room;
}

// ---------------------------------------------------------------------------
// GUEST
// ---------------------------------------------------------------------------

/**
 * Join a room by code. Resolves once the DataChannels are open and the host
 * accepted the hello. Rejects with err.code: 'bad-code' | 'broker-unreachable' |
 * 'room-not-found' | 'host-timeout' | 'ice-failed' | 'version' | 'room-full' | 'rejected'.
 * @returns {Promise<Room>}
 */
export async function joinRoom(codeIn, opts = {}) {
  const code = normalizeCode(codeIn);
  if (!code) throw new RoomError('bad-code', 'room code must be 5 characters');
  const core = createCore('guest', opts);
  const { room, timing } = core;
  room.code = code; room.link = `#join=${code}`;
  const name = String(opts.name ?? 'Guest').slice(0, 16);
  const hostId = hostIdFor(code);
  let sessionToken = opts.rejoinToken ?? loadToken(code);
  try {
    core.broker = await connectBroker({ urls: opts.brokers ?? DEFAULT_BROKERS, id: guestIdNew(), WebSocketImpl: opts.WebSocketImpl });
  } catch (e) { throw new RoomError('broker-unreachable', e.message); }
  room.brokerUrl = core.broker.url;

  let attempt = null;         // { cid, resolve, reject, timer } of the connection being set up
  let session = null, welcomed = false, reconnecting = false;
  core.broker.on('error', (e) => core.emit('error', e));
  core.broker.on('message', (m) => {
    if (core.closed || m.src !== hostId) return;
    const p = m.payload ?? {};
    if (m.type === 'EXPIRE' || m.type === 'LEAVE') { if (attempt) attempt.fail('room-not-found'); else if (!core.peer) core.shutdown('host-left'); return; }
    if (!attempt || p.connectionId !== attempt.cid) return;
    if (m.type === 'ANSWER') attempt.answer(p.sdp?.sdp);
    else if (m.type === 'CANDIDATE') {
      if (p.su?.t === 'reject') attempt.fail(p.su.reason === 'version' || p.su.reason === 'room-full' ? p.su.reason : 'rejected');
      else core.peer?.addCandidate(p.candidate);
    }
  });

  /** One connection attempt: OFFER → ANSWER → channels open → hello → welcome. */
  function connect() {
    return new Promise((resolve, reject) => {
      const cid = `dc_${rand36(10)}`;
      const peer = createPeer({
        iceServers: opts.iceServers ?? DEFAULT_ICE, openTimeoutMs: timing.open,
        onCandidate: (c) => core.broker.send({ type: 'CANDIDATE', dst: hostId, payload: { candidate: c, type: 'data', connectionId: cid } }),
      });
      if (core.peer) { const old = core.peer; core.peer = null; old.close(); }
      core.peer = peer;
      welcomed = false;
      const a = attempt = {
        cid,
        timer: core.later(timing.answer, () => a.fail('host-timeout')),
        async answer(sdp) {
          core.clear(a.timer);
          a.timer = core.later(timing.open, () => a.fail('ice-failed'));
          try { await peer.accept(sdp); } catch (e) { a.fail('rejected', String(e?.message ?? e)); }
        },
        fail(codeErr, msg) {
          if (attempt !== a) return;
          attempt = null; core.clear(a.timer);
          if (core.peer === peer) core.peer = null;
          peer.close();
          reject(new RoomError(codeErr, msg ?? codeErr));
        },
        ok() { if (attempt !== a) return; attempt = null; core.clear(a.timer); resolve(); },
      };
      wirePeer(peer, a);
      peer.offer().then((sdp) => {
        if (attempt !== a) return;
        core.broker.send({ type: 'OFFER', dst: hostId, payload: {
          sdp: { type: 'offer', sdp }, type: 'data', connectionId: cid, label: cid, reliable: false, serialization: 'raw',
          // no player name here: the OFFER passes through the third-party broker; the name goes in the DataChannel hello
          metadata: sessionToken ? { v: PROTO, rejoin: sessionToken } : { v: PROTO },
        } });
      }, (e) => a.fail('ice-failed', String(e?.message ?? e)));
    });
  }

  function wirePeer(peer, a) {
    peer.on('open', () => {
      if (core.peer !== peer) return;
      core.lastRecv = core.now();
      core.sendJson({ t: 'hello', proto: PROTO, build: BUILD, name, ...(sessionToken ? { rejoin: sessionToken } : {}) });
    });
    peer.on('message', (ch, data) => {
      if (core.peer !== peer) return;
      core.lastRecv = core.now();
      if (typeof data === 'string') {
        let msg; try { msg = JSON.parse(data); } catch { return; }
        if (!msg || typeof msg !== 'object') return;   // "null", numbers, strings: ignore quietly
        switch (msg.t) {
          case 'welcome':
            welcomed = true;
            room.peer = { name: String(msg.name ?? 'Host').slice(0, 16), rtt: room.rtt };
            room.coop = !!msg.coop;     // U8: co-op room (set by the host)
            room.cupRoom = !!(msg.coop && msg.cup);   // CUP co-op: the host's cup (arrives as 'cup')
            room.solo = !!msg.solo;     // U18 J3: online PLAYER MODE (the host's choice)
            if (!msg.rejoin) { core.setStatus('lobby'); }
            a.ok();
            if (!msg.rejoin) core.emit('ready', { peer: { name: room.peer.name }, rejoin: false });
            return;
          case 'reject': a.fail(msg.reason === 'version' || msg.reason === 'room-full' ? msg.reason : 'rejected'); return;
          case 'setup': onSetup(msg); return;
          case 'hash': session?.checkHash(msg.tick, msg.h); return;
          case 'tacNo': core.emit('error', { code: 'tactic-rejected', message: `host rejected the tactic change (${msg.reason})` }); return;
          case 'squadNo': core.emit('error', { code: 'squad-rejected', reason: msg.reason, message: `host rejected the substitution (${msg.reason})` }); return;
          case 'hold':
            if (session) { session.held = !!msg.on; session.countdown = msg.countdown ?? 0; }
            if (Array.isArray(msg.menu)) { room.menu.host = !!msg.menu[0]; room.menu.guest = !!msg.menu[1]; core.emit('menu', { ...room.menu }); }
            core.setStatus(msg.countdown ? 'countdown' : msg.on ? 'paused' : 'playing', msg.countdown ? { countdown: msg.countdown } : undefined);
            return;
          case 'tsel': { if (session) return; const t = readTsel(msg); if (t) core.emit('teamsel', { side: 0, ...t }); return; }
          case 'mode': room.solo = !!msg.solo; core.emit('mode', { solo: room.solo }); return;   // U18 J3
          case 'ppick': { const p = readPpick(msg); if (p) core.emit('playerpick', { side: 0, ...p }); return; }   // U18 J3: the host's pick
          case 'ppickNo': core.emit('playerpickNo', { reason: String(msg.reason || 'taken'), player: msg.player | 0 }); return;   // U18 J3
          case 'cup': if (room.cupRoom && typeof msg.cup === 'string' && msg.cup.length <= CUP_MSG_MAX) { room.lastCup = msg.cup; core.emit('cup', msg.cup); } return;
          case 'bye': clearToken(code); core.shutdown('host-left'); return;
          default: session?.receive(ch, data);
        }
        return;
      }
      if (core.pingPong(data)) return;
      if (welcomed) session?.receive(ch, data);
    });
    peer.on('close', ({ reason }) => {
      if (core.peer !== peer) return;
      core.peer = null;
      if (attempt === a) { a.fail(reason === 'ice-timeout' || reason === 'ice-failed' ? 'ice-failed' : 'rejected'); return; }
      onLost(reason);
    });
  }

  function onSetup(msg) {
    room.config = msg.config;
    sessionToken = msg.token;
    saveToken(code, sessionToken);
    const { setup, state } = buildMatch(opts, msg.config);   // applies the difficulty first, so the hash compares like the host's
    if (msg.tune !== undefined && msg.tune !== tuningHash(opts.T)) core.emit('error', { code: 'tuning-mismatch', message: 'host and guest tuning differ (prediction will be worse)' });
    session = makeGuestSession(core, msg.config, setup, state);
    if (msg.rejoin) session.held = true;
    core.setStatus(msg.rejoin ? 'countdown' : 'playing');
    core.emit('start', { session, config: msg.config, rejoin: !!msg.rejoin });
  }

  /** Lost the host connection: re-offer with the session token until the rejoin window closes. */
  async function onLost(reason) {
    if (core.closed || reconnecting) return;
    if (!session) { core.shutdown('host-left'); return; }
    reconnecting = true;
    const until = core.now() + timing.rejoinWindow;
    core.emit('peer', { state: 'lost', reason });
    core.setStatus('paused', { rejoinUntilMs: until });
    while (!core.closed && core.now() < until) {
      try { await connect(); reconnecting = false; core.emit('peer', { state: 'back', rejoin: true }); return; }
      catch (e) {
        if (e.code === 'room-not-found' || e.code === 'room-full' || e.code === 'version') { core.shutdown(e.code === 'room-not-found' ? 'host-left' : 'rejected'); return; }
        await new Promise((r) => core.later(1000, r));
      }
    }
    reconnecting = false;
    if (!core.closed) core.shutdown('peer-timeout');
  }

  core.every(timing.ping, () => {
    core.ping();
    if (core.peer && welcomed && core.now() - core.lastRecv > timing.lost) { const p = core.peer; core.peer = null; p.close(); onLost('silent'); }
  });

  Object.assign(room, {
    start() { throw new RoomError('not-host', 'room: only the host starts the match'); },
    /** U5: send the guest's pre-match tactic { tac:number[24] | rec, duty?, form?, lineup? } (before the host starts). */
    pick(p) { return core.sendJson({ t: 'pick', tac: Array.isArray(p.tac) ? p.tac : encodeTac(p.tac ?? p.rec), duty: p.duty ?? null, form: p.form ?? null, lineup: p.lineup ?? null, inst: p.inst ?? null, zones: p.zones ?? null, custom: p.custom ? packTeam(p.custom) : null }); },
    /** U5: ask the host for a mid-match change (applied by the host, ≤ 1 per 2 s; arrives in the next FULL). */
    /** D-U5-game-contract name for pick(). */
    sendPick(p) { return room.pick(p); },
    setTactic(c) { return core.sendJson({ t: 'tac', tac: Array.isArray(c.tac) ? c.tac : encodeTac(c.tac ?? c.rec), duty: c.duty ?? null, form: c.form ?? null, inst: c.inst ?? null, zones: c.zones ?? null }); },
    /** U6: ask the host for a swap / substitution of the guest's team (applied by the host; arrives in the next FULL). */
    squad(c) { const m = checkSquadMsg(c); return m ? core.sendJson({ t: 'squad', ...m }) : false; },
    /** U7: our team-select cursor { code, kit, locked, team } (the host shows it on the right). */
    teamSel(sel) { return core.sendJson(tselMsg(sel)); },
    /** U18 J3: our PLAYER MODE pick { player, gkAssist, locked } (the host may refuse a taken co-op slot: 'playerpickNo'). */
    playerPick(p) {
      if (!room.solo || !p || !Number.isInteger(p.player) || p.player < 0 || p.player > 10) return false;
      return core.sendJson(ppickMsg(p));
    },
    /** U7: our pause menu opened / closed; the host holds the match (from a dead ball) while either side is in it. */
    pause(on) { room.menu.guest = !!on; core.sendJson({ t: 'menu', on: !!on }); },
    close() { core.sendJson({ t: 'bye' }); clearToken(code); core.shutdown('closed'); },
  });

  room.menu = { host: false, guest: false, pending: false };
  core.setStatus('connecting');
  try { await connect(); }
  catch (e) {
    // a stale token for a room that no longer exists or was reset: retry once without it
    if (e.code === 'room-full' && sessionToken && !opts.rejoinToken) { clearToken(code); sessionToken = null; try { await connect(); } catch (e2) { core.shutdown('rejected'); throw e2; } }
    else { core.shutdown(e.code === 'room-not-found' ? 'host-left' : 'rejected'); throw e; }
  }
  return room;
}
