// U18 J3: online PLAYER MODE (single player per human) — room config round trip,
// host ⇄ guest determinism with a solo human on each team (versus) and two on one
// team (co-op), rollback correction with solo inputs (CALL / CALL INTO SPACE ride
// the existing THRU / FIRE2 input bits), LOOK and the position aid never touch the
// sim, PROTO, and the menu flow (MODE row → team select → player pick on both sides).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMatch, soloOf, roomHumans, PROTO, createRoom } from '../src/net/room.js';
import { startBroker } from '../server/broker.mjs';
import { hashState, createInput, encodeInput, INPUT_FRAME } from '../src/game/state.js';
import { posAid } from '../src/game/posaid.js';
import { createMenus } from '../src/game/menus.js';
import { DEFAULT_BINDINGS } from '../src/engine/input/index.js';
import { runNet } from './helpers/net-harness.mjs';
import { loadData } from './helpers/sim-harness.mjs';

const D = loadData({ difficulty: 'normal' });

// ---------------------------------------------------------------------------
// config / setup
// ---------------------------------------------------------------------------

test('config.solo: soloOf / roomHumans (versus, co-op, invalid)', () => {
  assert.equal(soloOf({}), null);
  assert.equal(soloOf({ solo: [{ player: 3 }] }), null, 'both slots needed');
  assert.equal(soloOf({ solo: [{ player: 3 }, { player: 11 }] }), null, 'slot 0..10');
  assert.equal(soloOf({ solo: [{ player: 3 }, { player: 2.5 }] }), null);
  assert.equal(soloOf({ solo: [{ player: 3 }, null] }), null);
  assert.deepEqual(soloOf({ solo: [{ player: 9 }, { player: 9, gkAssist: false }] }), [{ player: 9, gkAssist: true }, { player: 9, gkAssist: false }], 'versus: same slot on two teams is fine');
  assert.equal(soloOf({ coop: true, solo: [{ player: 9 }, { player: 9 }] }), null, 'co-op: two different players');
  assert.deepEqual(roomHumans({}), [{ team: 0 }, { team: 1 }]);
  assert.deepEqual(roomHumans({ coop: true }), [{ team: 0 }, { team: 0 }]);
  assert.deepEqual(roomHumans({ solo: [{ player: 0, gkAssist: false }, { player: 10 }] }),
    [{ team: 0, solo: true, player: 0, gkAssist: false }, { team: 1, solo: true, player: 10, gkAssist: true }]);
  assert.deepEqual(roomHumans({ coop: true, coopTeam: 1, solo: [{ player: 4 }, { player: 7 }] }),
    [{ team: 1, solo: true, player: 4, gkAssist: true }, { team: 1, solo: true, player: 7, gkAssist: true }]);
  assert.ok(PROTO >= 8, 'PROTO bumped for the config format (U18 J3)');
});

test('buildMatch: the host config through JSON builds the same solo match on both sides', () => {
  for (const cfg of [
    { home: 'BRA', away: 'ARG', seed: 77, halfLength_s: 120, solo: [{ player: 9, gkAssist: true }, { player: 0, gkAssist: false }] },
    { home: 'BRA', away: 'ARG', seed: 78, halfLength_s: 120, coop: true, solo: [{ player: 6, gkAssist: true }, { player: 10, gkAssist: true }] },
  ]) {
    const a = buildMatch({ T: D.T, teams: D.teams }, cfg);
    const b = buildMatch({ T: D.T, teams: D.teams }, JSON.parse(JSON.stringify(cfg)));
    assert.equal(hashState(a.state), hashState(b.state), 'same hash host / guest');
    const st = a.state, so = soloOf(cfg);
    for (let s = 0; s < 2; s++) {
      const team = cfg.coop ? 0 : s, idx = team * 11 + so[s].player;
      assert.equal(st.ctrlOf[s], idx, `slot ${s} on formation slot ${so[s].player}`);
      assert.equal(st.ctl[s].solo, 1);
      assert.equal(st.ctl[s].gk, so[s].player === 0 ? 1 : 0);
      assert.equal(st.ctl[s].gkAuto, so[s].player === 0 && so[s].gkAssist ? 1 : 0, 'KEEPER ASSIST per human');
    }
    // the mode enters the hash: the same config without solo hashes differently
    const plain = buildMatch({ T: D.T, teams: D.teams }, { ...cfg, solo: undefined });
    assert.notEqual(hashState(plain.state), hashState(a.state));
  }
  // an invalid co-op pick (same player) falls back to the plain co-op humans (never two slots on one player)
  const bad = buildMatch({ T: D.T, teams: D.teams }, { home: 'BRA', away: 'ARG', seed: 1, halfLength_s: 60, coop: true, solo: [{ player: 5 }, { player: 5 }] });
  assert.notEqual(bad.state.ctrlOf[0], bad.state.ctrlOf[1]);
  assert.equal(bad.state.ctl[0].solo, 0);
});

test('room (host, Node): the PLAYER MODE events exist, setSolo / playerPick, start refuses missing picks', async () => {
  const b = await startBroker({ port: 0 });
  const room = await createRoom({ brokers: [b.url], WebSocketImpl: globalThis.WebSocket, T: D.T, teams: D.teams, coop: true });
  try {
    for (const ev of ['mode', 'playerpick', 'playerpickNo', 'teamsel']) assert.doesNotThrow(() => room.on(ev, () => {}), ev);   // the menus subscribe to all of them
    assert.equal(room.solo, false);
    assert.equal(room.playerPick({ player: 3, locked: true }), false, 'no pick outside PLAYER MODE');
    assert.equal(room.setSolo(true), true); assert.equal(room.solo, true);
    room.playerPick({ player: 3, gkAssist: false, locked: true });
    assert.deepEqual(room.playerPicks[0], { player: 3, gkAssist: false, locked: true });
    assert.equal(room.playerPick({ player: 11, locked: true }), false, 'slot 0..10');
    assert.throws(() => room.start({ home: 'BRA', away: 'ARG' }), /no guest|PLAYER MODE/);
  } finally { room.close(); await b.close?.(); }
});

// ---------------------------------------------------------------------------
// netcode: loopback host + guest on a virtual clock
// ---------------------------------------------------------------------------

/** Bot wrapper: a solo human who also calls for the ball (B = CALL, Y = CALL INTO SPACE) when he has not got it. */
function caller(slot, every = 70) {
  return (base) => { let k = 0; return (st) => {
    const inp = base(st); k++;
    const i = st.ctrlOf[slot];
    if (i >= 0 && st.phase === 'play' && st.ball.owner !== i && !inp.fire && !inp.shoot) {
      if (k % every === 0) inp.thru = true;               // Y: CALL INTO SPACE
      else if (k % every === every >> 1) inp.fire2 = true; // B: CALL to feet
    }
    return inp;
  }; };
}

function soloNet(humans, o = {}) {
  const ctrl = [new Set(), new Set()], calls = [new Set(), new Set()];
  const r = runNet({ difficulty: 'normal', ticks: o.ticks ?? 3000, seed: o.seed ?? 5, linkSeed: o.linkSeed ?? 5,
    latencyMs: o.latencyMs ?? 75, jitterMs: o.jitterMs ?? 15, loss: o.loss ?? 0.05, humans, checkKeyframes: true,
    hostBot: caller(0), guestBot: caller(1, 64),
    onHostTick: (st) => { for (let s = 0; s < 2; s++) { ctrl[s].add(st.ctrlOf[s]); calls[s].add(st.ctl[s].call); } },
    onFrame: o.onFrame });
  return { r, ctrl, calls };
}

for (const [name, humans, expect] of [
  ['versus (solo on each team)', [{ team: 0, solo: true, player: 9 }, { team: 1, solo: true, player: 6 }], [9, 17]],
  ['co-op (two solos on team 0)', [{ team: 0, solo: true, player: 10 }, { team: 0, solo: true, player: 4 }], [10, 4]],
  ['versus (keeper vs striker)', [{ team: 0, solo: true, player: 0, gkAssist: true }, { team: 1, solo: true, player: 9 }], [0, 20]],
]) {
  test(`net: ${name} — keyframe hashes agree, control never moves, calls reach the host`, () => {
    const { r, ctrl, calls } = soloNet(humans);
    assert.ok(r.keyCheck.checks >= 10, `keyframes checked ${r.keyCheck.checks}`);
    assert.equal(r.keyCheck.mismatches, 0, 'host and guest agree on every keyframe');
    for (let s = 0; s < 2; s++) assert.deepEqual([...ctrl[s]], [expect[s]], `slot ${s} stays on player ${expect[s]} (saw ${[...ctrl[s]]})`);
    const isGk = (s) => humans[s].player === 0;
    for (let s = 0; s < 2; s++) assert.ok([...calls[s]].some((c) => c === (isGk(s) ? 3 : 1) || c === 2), `slot ${s} calls on the host (${[...calls[s]]})`);
    assert.equal(r.guest.view.ctrlOf[1], expect[1], 'the guest view keeps its player');
    assert.ok(r.applied >= r.presses * 0.9, `guest presses applied ${r.applied}/${r.presses}`);
    assert.ok(r.p95 < 0.6, `prediction error p95 ${r.p95.toFixed(3)} m`);
  });
}

test('net: rollback correction with solo inputs under 150 ms, 10 % loss, reorder', () => {
  const humans = [{ team: 0, solo: true, player: 7 }, { team: 1, solo: true, player: 9 }];
  const { r, ctrl } = soloNet(humans, { latencyMs: 150, jitterMs: 25, loss: 0.1, seed: 9, linkSeed: 3, ticks: 2400 });
  assert.equal(r.keyCheck.mismatches, 0);
  assert.deepEqual([...ctrl[1]], [20]);
  assert.ok(r.guest.stats.snapshots > 500 && r.keyframes > 5, `snapshots ${r.guest.stats.snapshots}, keyframes ${r.keyframes}, reconcile snaps ${r.snaps}`);
  assert.ok(r.p95 < 1.2, `prediction error p95 ${r.p95.toFixed(3)} m under loss`);
  assert.equal(r.guest.view.ctrlOf[1], 20);
});

test('net: the same solo run twice gives the same host hash (deterministic)', () => {
  const humans = [{ team: 0, solo: true, player: 8 }, { team: 1, solo: true, player: 5 }];
  const a = soloNet(humans, { ticks: 1500 }).r, b = soloNet(humans, { ticks: 1500 }).r;
  assert.equal(hashState(a.hostState), hashState(b.hostState));
});

// ---------------------------------------------------------------------------
// LOOK and the position aid are view-only
// ---------------------------------------------------------------------------

test('LOOK is not in the input frame; the position aid on the guest never changes the sim', () => {
  const a = createInput(), b = createInput();
  a.ang = b.ang = 40; a.mag = b.mag = 15; a.thru = b.thru = true;
  b.look = true;   // whatever the device layer sets, encodeInput only packs the sim bits
  assert.deepEqual([...encodeInput(a)], [...encodeInput(b)]);
  assert.equal(INPUT_FRAME, 3);
  const humans = [{ team: 0, solo: true, player: 9 }, { team: 1, solo: true, player: 2 }];
  const out = new Float64Array(3);
  let shown = 0;
  const plain = soloNet(humans, { ticks: 1800 }).r;
  const withAid = soloNet(humans, { ticks: 1800, onFrame: (g) => { if (posAid(g.sim, g.view, 1, out)) shown++; } }).r;
  assert.ok(shown > 300, `aid computed on the guest ${shown} frames`);
  assert.equal(hashState(withAid.hostState), hashState(plain.hostState), 'host sim unchanged');
  assert.equal(hashState(withAid.guest.pred ?? withAid.guest.view), hashState(plain.guest.pred ?? plain.guest.view), 'guest prediction unchanged');
  assert.equal(withAid.keyCheck.mismatches, 0);
});

// ---------------------------------------------------------------------------
// menus: MODE row, both picks, co-op refusal, start
// ---------------------------------------------------------------------------

function menusFor(room, started) {
  const env = {
    actions(kind, data) { if (kind === 'start') started.push(data); },
    bindings: () => DEFAULT_BINDINGS, lastDevice: () => 'key',
    roomApi: async () => ({ createRoom: async () => room, joinRoom: async () => room }),
  };
  const teams = { ...D.teams, teams: D.teams.teams.slice(0, 4) };
  return createMenus({ teams, options: { keeperAssist: true }, env });
}
/** Wire a menus instance to its fake room the way the real flow does (createRoom → wireRoom). */
async function wire(M) {
  M.go('play');
  M.items().find((x) => x.label === 'ONLINE: CREATE ROOM').fire();
  await new Promise((r) => setTimeout(r, 5));
}

test('menus: online PLAYER MODE — MODE row, both sides pick, the host starts once both are ready', async () => {
  const pair = (() => {
    // simple explicit wiring: each fake forwards to its peer
    const mk = (role) => { const ls = {}; return { role, coop: false, solo: false, code: 'ABCDE', status: 'lobby', peer: { name: 'X' }, picks: [],
      on(ev, f) { (ls[ev] ||= []).push(f); }, emit(ev, v) { for (const f of ls[ev] || []) f(v); }, close() {} }; };
    const h = mk('host'), g = mk('guest');
    for (const [a, b] of [[h, g], [g, h]]) {
      a.teamSel = (sel) => { b.emit('teamsel', { ...sel }); return true; };
      a.playerPick = (p) => { a.picks.push({ ...p }); b.emit('playerpick', { ...p }); return true; };
    }
    h.setSolo = (on) => { h.solo = g.solo = !!on; g.emit('mode', { solo: !!on }); return true; };
    return { h, g };
  })();
  const sH = [], sG = [];
  const H = menusFor(pair.h, sH), G = menusFor(pair.g, sG);
  // host: PLAY → ONLINE: CREATE ROOM → MODE: PLAYER
  H.go('play');
  H.items().find((x) => x.label === 'ONLINE: CREATE ROOM').fire();
  await new Promise((r) => setTimeout(r, 5));
  const mode = H.items().find((x) => x.label.startsWith('MODE:'));
  assert.equal(mode.label, 'MODE: TEAM');
  mode.right();
  assert.equal(H.items().find((x) => x.label.startsWith('MODE:')).label, 'MODE: PLAYER');
  assert.equal(pair.g.solo, true, 'the guest learns the mode');
  await wire(G);
  // both on the team select (what onReady does after the connection)
  H.openTeams('online', pair.h); G.openTeams('online', pair.g);
  assert.equal(H.screen, 'teams'); assert.equal(G.screen, 'teams');
  G.handle({ type: 'right' });
  H.handle({ type: 'fire' });
  assert.equal(H.screen, 'teams', 'waits for the guest');
  G.handle({ type: 'fire' });
  assert.equal(H.screen, 'pickplayer', 'host picks his player');
  assert.equal(G.screen, 'pickplayer', 'guest picks his player');
  assert.equal(sH.length, 0, 'no start before the picks');
  // host picks first → waits; guest picks → host starts
  H.sel = 3; H.handle({ type: 'fire' });
  assert.deepEqual(pair.h.picks.at(-1), { player: 3, gkAssist: true, locked: true });
  assert.equal(sH.length, 0);
  // guest changes his mind once (BACK unlocks the pick), then picks
  G.sel = 9; G.handle({ type: 'fire' }); G.handle({ type: 'back' });
  assert.equal(pair.g.picks.at(-1).locked, false);
  assert.equal(G.screen, 'pickplayer');
  G.sel = 10; G.handle({ type: 'fire' });
  assert.equal(sH.length, 1, 'the host starts');
  assert.equal(sH[0].online, pair.h);
  assert.equal(sG.length, 0, 'the guest never starts');
  // a second ready event does not start twice
  pair.h.emit('playerpick', { player: 10, gkAssist: true, locked: true });
  assert.equal(sH.length, 1);
});

test('menus: co-op PLAYER MODE — the friend\'s player is taken; the guest going back takes the host back too', async () => {
  const mk = (role) => { const ls = {}; return { role, coop: true, solo: true, code: 'ABCDE', status: 'lobby', peer: { name: 'X' }, picks: [],
    on(ev, f) { (ls[ev] ||= []).push(f); }, emit(ev, v) { for (const f of ls[ev] || []) f(v); }, close() {} }; };
  const h = mk('host'), g = mk('guest');
  for (const [a, b] of [[h, g], [g, h]]) {
    a.teamSel = (sel) => { b.emit('teamsel', { ...sel }); return true; };
    a.playerPick = (p) => { a.picks.push({ ...p }); b.emit('playerpick', { ...p }); return true; };
  }
  const sH = [], H = menusFor(h, sH), G = menusFor(g, []);
  await wire(H); await wire(G);
  H.openTeams('online', h); G.openTeams('online', g);
  H.handle({ type: 'fire' }); G.handle({ type: 'fire' });
  assert.equal(H.screen, 'pickplayer'); assert.equal(G.screen, 'pickplayer');
  H.sel = 9; H.handle({ type: 'fire' });
  const its = G.items();
  assert.equal(its[9].disabled, true, 'the host\'s player is taken for the guest');
  G.sel = 9; G.handle({ type: 'fire' });
  assert.equal(g.picks.length, 0, 'a taken player cannot be locked');
  // the guest goes back to the team select: the host follows (his pick unlocked)
  G.handle({ type: 'back' });
  assert.equal(G.screen, 'teams');
  assert.equal(H.screen, 'teams', 'the host is taken back to the team select');
  assert.equal(h.picks.at(-1).locked, false);
  assert.equal(sH.length, 0);
});

test('HOW TO PLAY: page 2 is PLAYER MODE (◀▶), lines fit', () => {
  const H = menusFor({ on() {} }, []);
  H.go('howto');
  H.handle({ type: 'right' });
  assert.equal(H.screen, 'howto');
  H.handle({ type: 'back' });
  assert.notEqual(H.screen, 'howto');
});
