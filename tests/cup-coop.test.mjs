// CUP co-op round: the International Cup in LOCAL CO-OP (P1 + P2 on the user's nation) and
// ONLINE CO-OP (host owns the cup, pushes it to the guest; both on one team vs the CPU).
// Covers: two humans on the user team (home / away) and the co-op shootout turns, the cup save
// keeping the mode, the knockout snapshot tail (ET halves 3/4, shootout half 5/6 + aux so*),
// a loopback online knockout match (host + guest reach the shootout and agree on the result),
// room configs (coopTeam / knockout) and the menus' cup room flow with stub rooms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, clone, KO_AUX_KEYS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { matchResult } from '../src/game/rules.js';
import {
  MSG, SNAPSHOT_BYTES, SNAPSHOT_KO_BYTES, encodeSnapshot, decodeSnapshot, snapshotBytes, encodeFull, decodeFull,
} from '../src/net/codec.js';
import { createLoopback } from '../src/net/loopback.js';
import { wireLoopback } from '../src/net/sync.js';
import * as C from '../src/game/cup.js';

const D = loadData({ difficulty: 'easy' });
const { T, teams } = D;
const TICK = 1000 / 60;

function coopMatch(team, o = {}) {
  // U26: seed 2 (with the braking CPU receiver, seed 1 away scores in the 12 s halves; seeds 2-8 all reach the shootout)
  return createMatch(matchSetup(teams, { seed: 2, home: 'ENG', away: 'FRA', humans: [{ team }, { team }], halfLength_s: 12, knockout: true, ...o }));
}

/** Run a match (sim only) to 'end' with idle humans; onTick(state, events) per tick. */
function runTo(st, onTick, maxTicks = 60 * 900) {
  const sim = createSim(T), inp = [createInput(), createInput()];
  let n = 0;
  while (st.phase !== 'end' && n < maxTicks) { const ev = sim.step(st, inp); n++; if (onTick) onTick(st, ev); }
  return n;
}

// ---------------------------------------------------------------------------
// Local co-op: two humans on the user's nation, home or away; shootout turns
// ---------------------------------------------------------------------------
for (const team of [0, 1]) {
  test(`local co-op: P1 and P2 both on the user team (${team ? 'away' : 'home'}), distinct players, shootout turns`, () => {
    const st = coopMatch(team);
    assert.deepEqual([st.players[st.ctrlOf[0]].team, st.players[st.ctrlOf[1]].team], [team, team]);
    assert.notEqual(st.ctrlOf[0], st.ctrlOf[1]);
    // to the shootout: every tick both humans control a player of their team (never none, never the same)
    const kicks = [], keepers = [];
    let lastPhase = '', soTicks = 0;
    runTo(st, (s) => {
      assert.ok(s.ctrlOf[0] >= 0 && s.ctrlOf[1] >= 0, `tick ${s.tick}: both humans control a player`);
      assert.notEqual(s.ctrlOf[0], s.ctrlOf[1]);
      assert.equal(s.players[s.ctrlOf[0]].team, team); assert.equal(s.players[s.ctrlOf[1]].team, team);
      if (s.half >= 5) soTicks++;
      if (s.half >= 5 && s.phase === 'penalty' && lastPhase !== 'penalty') {
        const k = s.half - 5, r = s.restart;
        if (k === team) kicks.push({ n: k ? s.aux.soN1 : s.aux.soN0, slot: s.players[r.takerId].ctrl });
        else keepers.push({ n: k ? s.aux.soN1 : s.aux.soN0, slot: s.players[(1 - k) * 11].ctrl });
      }
      lastPhase = s.phase;
    });
    assert.equal(st.phase, 'end');
    assert.ok(soTicks > 0, 'this seed reaches the shootout');
    assert.ok(kicks.length >= 3 && keepers.length >= 3, `kicks ${kicks.length} / saves ${keepers.length}`);
    // P1 takes the team's 1st, 3rd, 5th kick, P2 the 2nd, 4th; in goal the same turns
    for (const k of kicks) assert.equal(k.slot, k.n & 1, `kick ${k.n + 1} by P${(k.n & 1) + 1}`);
    for (const k of keepers) assert.equal(k.slot, k.n & 1, `opponent kick ${k.n + 1}: P${(k.n & 1) + 1} in goal`);
    assert.ok(matchResult(st).winner >= 0);
  });
}

test('local co-op cup: PLAYERS toggle on the hub is saved; PLAY MATCH starts with coop + the user side', async () => {
  const { createMenus, DEFAULT_OPTIONS } = await import('../src/game/menus.js');
  await withStorage(async (store) => {
    const acts = [];
    const m = createMenus({ teams, options: { ...DEFAULT_OPTIONS }, env: { actions: (k, d) => acts.push([k, d]), cupSeed: () => 77, lastDevice: () => 'key' } });
    m.go('play'); m.cup.open();
    assert.equal(m.screen, 'cupmode');
    m.sel = 1; m.handle({ type: 'fire' });            // 2 PLAYERS CO-OP
    assert.equal(m.screen, 'cupteam');
    m.handle({ type: 'right' }); m.handle({ type: 'fire' });
    assert.equal(m.screen, 'cupdraw');
    assert.equal(C.cupPlayers(m.cup.cup), 2);
    assert.equal(C.cupPlayers(C.loadCup(store.get('su.cup.v1'))), 2, 'the mode is in the save');
    m.handle({ type: 'fire' });
    assert.equal(m.screen, 'cuphub');
    const its = m.items(), pi = its.findIndex((i) => i.label.startsWith('PLAYERS'));
    assert.equal(its[pi].label, 'PLAYERS: 2 CO-OP');
    for (const it of its) assert.ok(it.y >= 84 && it.y + 8 <= 180, `${it.label} y ${it.y} clear of the header and the table panel`);
    m.sel = pi; m.handle({ type: 'left' });
    assert.equal(m.items()[pi].label, 'PLAYERS: 1');
    assert.equal(C.cupPlayers(C.loadCup(store.get('su.cup.v1'))), 1);
    m.handle({ type: 'right' });
    assert.equal(C.cupPlayers(C.loadCup(store.get('su.cup.v1'))), 2);
    const mt = C.nextUserMatch(m.cup.cup);
    m.sel = 0; m.handle({ type: 'fire' });
    const st = acts.filter((a) => a[0] === 'start').pop()?.[1];
    assert.ok(st, 'start');
    assert.equal(st.coop, true); assert.equal(st.humanSide, mt.userSide); assert.equal(st.online, null);
    assert.equal(st.cup.id, mt.id);
  });
});

test('cup save: players round-trips; 1-player cups keep their JSON (no players key)', () => {
  const a = C.createCup({ teams, userCode: 'ESP', seed: 5 });
  const b = C.createCup({ teams, userCode: 'ESP', seed: 5, players: 2 });
  assert.equal(C.cupPlayers(a), 1); assert.equal(C.cupPlayers(b), 2);
  assert.equal('players' in a, false);
  assert.equal(C.cupPlayers(C.loadCup(C.serializeCup(b))), 2);
  C.setCupPlayers(b, 1);
  assert.equal(C.serializeCup(a), C.serializeCup(b), 'back to 1: the same JSON as a 1-player cup');
  C.simulateUserMatch(b); C.setCupPlayers(b, 2);
  const back = C.loadCup(C.serializeCup(b));
  assert.equal(C.cupPlayers(back), 2); assert.equal(C.cupHash(back), C.cupHash(b));
});

// ---------------------------------------------------------------------------
// Codec: the knockout snapshot tail
// ---------------------------------------------------------------------------
/** States of a knockout match (CPU only) at ET halves 3, 4 and two shootout moments. */
function koStates() {
  // U15: the first seed whose short match reaches extra time and a usable shootout (seed 1 was decided
  // in normal time after the U15 AI changes)
  for (let seed = 1; seed < 40; seed++) {
    const out = koStatesSeed(seed);
    if (out.et3 && out.et4 && out.so && out.so2) return out;
  }
  return {};
}
function koStatesSeed(seed) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [null, null], halfLength_s: 12, knockout: true }));
  const out = {};
  runTo(st, (s) => {
    if (s.half === 3 && !out.et3 && s.clock > 1) out.et3 = clone(s);
    if (s.half === 4 && !out.et4 && s.clock > 1) out.et4 = clone(s);
    // U10: the first state with ≥ 3 kicks AND a shootout goal (seed 1 on the bigger default pitch
    // misses the first 3 kicks; the codec check needs non-zero soBits)
    if (s.half >= 5 && s.aux.soN0 + s.aux.soN1 >= 3 && s.aux.soBits0 + s.aux.soBits1 > 0 && !out.so) out.so = clone(s);
    if (s.half >= 5 && s.aux.soN0 + s.aux.soN1 >= 4 && s.phase === 'penalty' && !out.so2) out.so2 = clone(s);
  });
  return out;
}
const KO = koStates();

test('codec: knockout snapshots carry the full half and the shootout fields (231 B); normal ones stay 215 B', () => {
  assert.equal(SNAPSHOT_BYTES, 215); assert.equal(SNAPSHOT_KO_BYTES, 231);
  for (const k of ['et3', 'et4', 'so', 'so2']) assert.ok(KO[k], `reached ${k}`);
  assert.equal(KO.et3.half, 3); assert.equal(KO.et4.half, 4);
  assert.ok(KO.so.half === 5 || KO.so.half === 6);
  for (const [k, s] of Object.entries(KO)) {
    assert.equal(snapshotBytes(s), SNAPSHOT_KO_BYTES);
    const bytes = encodeSnapshot(s, { ackInput: 1, echoMs: 2, eventSeq: 3 });
    assert.equal(bytes.byteLength, SNAPSHOT_KO_BYTES, k);
    assert.equal(bytes[0], MSG.SNAPSHOT);
    assert.ok(bytes[34] & 128, 'tail flag');
    // decode into a state from another moment (the half and every so* field must come from the packet)
    const dst = clone(k === 'et3' ? KO.so : KO.et3);
    decodeSnapshot(bytes, dst);
    assert.equal(dst.half, s.half, `${k} half`);
    assert.equal(dst.phase, s.phase, `${k} phase`);
    for (const key of KO_AUX_KEYS) assert.equal(dst.aux[key], s.aux[key], `${k} aux.${key}`);
    // a 215-byte buffer (old caller) gets no tail, and a tail-less packet leaves the aux alone
    const short = encodeSnapshot(s, {}, 1, new Uint8Array(SNAPSHOT_BYTES));
    assert.equal(short[34] & 128, 0);
  }
  // shootout tallies are really carried (not zeros by chance)
  assert.ok(KO.so.aux.soN0 + KO.so.aux.soN1 >= 3 && KO.so.aux.soBits0 + KO.so.aux.soBits1 > 0);
  // a normal match: 215 B, no flag, bytes identical whatever the output buffer size
  const n = createMatch(matchSetup(teams, { seed: 1, home: 'ENG', away: 'FRA', humans: [null, null] }));
  const a = encodeSnapshot(n, {}), b = encodeSnapshot(n, {}, 1, new Uint8Array(SNAPSHOT_KO_BYTES));
  assert.equal(a.byteLength, SNAPSHOT_BYTES);
  assert.equal(a[34] & 128, 0);
  assert.deepEqual([...b.subarray(0, SNAPSHOT_BYTES)], [...a]);
  // FULL keyframe mid-shootout still exact (knockout block)
  const f = decodeFull(encodeFull(KO.so), clone(KO.et3));
  assert.equal(f.half, KO.so.half);
  for (const key of KO_AUX_KEYS) assert.equal(f.aux[key], KO.so.aux[key]);
});

// ---------------------------------------------------------------------------
// Loopback: an online co-op knockout match through extra time and the shootout
// ---------------------------------------------------------------------------
test('loopback online co-op knockout: host + guest reach the shootout and agree on the result', () => {
  for (const team of [0, 1]) {
    const setup = matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team }, { team }], halfLength_s: 12, knockout: true });
    const hs = createMatch(setup);
    const link = createLoopback({ latencyMs: 40, jitterMs: 5, loss: 0.02, seed: 3 });
    const { host, guest } = wireLoopback(link, { T, state: hs, sim: createSim(T) }, { T, state: createMatch(setup), sim: createSim(T), now: () => link.now });
    const idle = createInput(), push = createInput();
    const gHalves = new Set(), hHalves = new Set();
    let t = 0, n = 0, guestKicks = 0, soView = 0, minuteOk = true;
    while (hs.phase !== 'end' && n < 60 * 900) {
      t += TICK; link.advance(t);
      host.tick(idle, t);
      // the guest presses FIRE when it is its turn to take a kick (it must have control then)
      const v = guest.view, gp = v.ctrlOf[1];
      const myKick = v.half >= 5 && v.phase === 'penalty' && v.restart && gp >= 0 && v.restart.takerId === gp;
      if (myKick) guestKicks++;
      guest.frame(t, myKick && (n % 40) < 20 ? inputFromVector(0, -1, true, false, push) : idle);
      n++;
      hHalves.add(hs.half); gHalves.add(guest.view.half);
      if (guest.view.half >= 5) {
        soView++;
        if (guest.view.phase === 'play' || guest.view.phase === 'shootout') minuteOk &&= guest.view.aux.ko === 1;
      }
    }
    for (let k = 0; k < 180; k++) { t += TICK; link.advance(t); host.tick(idle, t); guest.frame(t, idle); }
    assert.equal(hs.phase, 'end');
    assert.deepEqual([...hHalves].sort(), [1, 2, 3, 4, 5, 6], 'host: ET and the shootout');
    assert.deepEqual([...gHalves].sort(), [1, 2, 3, 4, 5, 6], 'guest view: halves 3/4 and 5/6 (not wrapped to 1/2)');
    assert.ok(soView > 0 && minuteOk);
    assert.ok(guestKicks > 0, 'the guest had control of a taker in the shootout');
    assert.equal(guest.view.phase, 'end');
    assert.deepEqual(matchResult(guest.view), matchResult(hs), 'same result on both sides');
    for (const key of KO_AUX_KEYS) assert.equal(guest.view.aux[key], hs.aux[key], `aux.${key}`);
    assert.ok(matchResult(hs).pens, 'decided on penalties');
  }
});

// ---------------------------------------------------------------------------
// Room configs and the menus' online cup flow (stub rooms)
// ---------------------------------------------------------------------------
test('room: CUP co-op configs build both humans on the user side (away too) and the knockout flag', async () => {
  const { buildMatch, coopTeamOf } = await import('../src/net/room.js');
  for (const ct of [0, 1]) {
    const config = { home: 'ENG', away: 'FRA', seed: 9, halfLength_s: 30, coop: true, knockout: true, ...(ct ? { coopTeam: 1 } : {}) };
    const { setup, state } = buildMatch({ T, teams }, config);
    assert.equal(coopTeamOf(config), ct);
    assert.deepEqual(setup.humans, [{ team: ct }, { team: ct }]);
    assert.equal(state.aux.ko, 1);
    assert.equal(state.players[state.ctrlOf[0]].team, ct); assert.equal(state.players[state.ctrlOf[1]].team, ct);
  }
  // normal co-op rooms are as before
  const { setup } = buildMatch({ T, teams }, { home: 'ENG', away: 'FRA', seed: 9, coop: true });
  assert.deepEqual(setup.humans, [{ team: 0 }, { team: 0 }]);
});

test('menus: online cup — the host pushes the cup on every save, the guest mirrors it read-only', async () => {
  const { createMenus, DEFAULT_OPTIONS } = await import('../src/game/menus.js');
  await withStorage(async (store) => {
    // host
    const acts = [];
    const hm = createMenus({ teams, options: { ...DEFAULT_OPTIONS }, env: { actions: (k, d) => acts.push([k, d]), cupSeed: () => 99, lastDevice: () => 'key' } });
    hm.go('play'); hm.cup.open();
    hm.sel = 2; hm.handle({ type: 'fire' });        // ONLINE CO-OP
    hm.handle({ type: 'right' }); hm.handle({ type: 'fire' });
    assert.equal(hm.screen, 'cupdraw');
    const hr = stubRoom('host');
    hm.handle({ type: 'fire' });                    // CONTINUE → hub → the CUP CO-OP room screen
    assert.equal(hm.screen, 'create');
    hm.cup.online(hr);                              // (menus' onReady once the friend joined)
    assert.equal(hm.screen, 'cuphub');
    assert.ok(hr.sent.length >= 1, 'cup pushed when the friend joined');
    assert.equal(C.loadCup(hr.sent.at(-1)).user, hm.cup.cup.user);
    const hub = hm.items().map((i) => i.label);
    assert.deepEqual(hub, ['PLAY MATCH', 'SIMULATE MATCH', 'SQUAD STATUS', 'GROUPS', 'BRACKET', 'RESULTS', 'TOP SCORERS', 'SAVE AND QUIT']);
    for (const it of hm.items()) assert.ok(it.y >= 95 && it.y + 8 <= 180, `${it.label} y ${it.y}`);
    // the guest's own saved cup must survive
    const own = C.serializeCup(C.createCup({ teams, userCode: 'BRA', seed: 1 }));
    store.set('su.cup.v1', own);
    const gm = createMenus({ teams, options: { ...DEFAULT_OPTIONS }, env: { actions: () => {}, lastDevice: () => 'key' } });
    gm.go('play'); gm.go('join');
    const gr = stubRoom('guest');
    gr.lastCup = hr.sent.at(-1);
    gm.cup.online(gr);
    assert.equal(gm.screen, 'cuphub');
    assert.equal(gm.cup.isGuest(), true);
    assert.equal(gm.cup.cup.user, hm.cup.cup.user);
    assert.deepEqual(gm.items().map((i) => i.label), ['GROUPS', 'BRACKET', 'RESULTS', 'TOP SCORERS', 'LEAVE CUP']);
    // host simulates a match: saved + pushed; the guest's mirror follows; the guest's save untouched
    const before = hr.sent.length;
    hm.sel = 1; hm.handle({ type: 'fire' });
    assert.ok(hr.sent.length > before);
    assert.notEqual(store.get('su.cup.v1'), own, 'host saved');
    const hostSave = store.get('su.cup.v1');
    gr.emit('cup', hr.sent.at(-1));
    assert.equal(C.cupHash(gm.cup.cup), C.cupHash(hm.cup.cup));
    gm.cup.continueAfterMatch();                    // guest full time CONTINUE: results, no save
    assert.equal(gm.screen, 'cupresults');
    assert.equal(store.get('su.cup.v1'), hostSave, 'the guest never writes the cup save');
    // PLAY MATCH on the host: 'start' with the room, the cup fixture, the user side
    hm.cup.hub(); hm.sel = 0; hm.handle({ type: 'fire' });
    const st = acts.filter((a) => a[0] === 'start').pop()?.[1];
    assert.equal(st.online, hr); assert.ok(st.cup); assert.equal(st.coop, undefined);
    // the host leaves: the guest's mirror goes, back to its wait screen
    gr.emit('closed', { reason: 'host-left' });
    assert.equal(gm.cup.cup, null);
    gm.cup.hub();
    assert.equal(gm.screen, 'play');
    // drawing every cup screen in both roles does not throw
    const { createLayer } = await import('../src/engine/render/font.js');
    for (const mm of [hm, gm]) for (const s of ['cupmode', 'cupwait', 'cuphub', 'cupresults', 'create']) { const L = createLayer(320, 256); mm.screen = s; if (s !== 'cuphub' || mm.cup.cup) mm.draw(L); }
  });
});

function stubRoom(role) {
  const h = {};
  const r = {
    role, code: 'K7MQX', sent: [], closed: false, lastCup: null,
    on(e, f) { (h[e] ||= []).push(f); return () => {}; },
    emit(e, v) { for (const f of h[e] || []) f(v); },
    sendCup(json) { r.sent.push(json); return true; },
    close() { r.closed = true; r.emit('closed', { reason: 'closed' }); },
  };
  return r;
}

async function withStorage(fn) {
  const store = new Map();
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  try { await fn(store); } finally { if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage; }
}
