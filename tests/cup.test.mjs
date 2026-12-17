// INTERNATIONAL CUP (src/game/cup.js): draw, fixtures, standings, knockouts,
// simulation, determinism, save/load. node --test, no frameworks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as C from '../src/game/cup.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEAMS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/teams.json'), 'utf8'));
const region = (c) => TEAMS.teams.find((t) => t.code === c).region;

test('field: 32 distinct teams; default field when the user team is in it', () => {
  const f = C.buildField(TEAMS, 'BRA');
  assert.equal(f.length, 32); assert.equal(new Set(f).size, 32);
  assert.deepEqual(f, [...C.DEFAULT_FIELD]);
});

test('user team outside the field replaces the weakest team of its region', () => {
  for (const code of ['BEL', 'SEN', 'CHI', 'CHN', 'DEN']) {
    const f = C.buildField(TEAMS, code);
    assert.ok(f.includes(code), code);
    assert.equal(f.length, 32);
    const removed = C.DEFAULT_FIELD.filter((c) => !f.includes(c));
    assert.equal(removed.length, 1);
    const reg = region(code);
    assert.equal(region(removed[0]), reg, `${code} replaced a ${reg} team`);
    const rating = (c) => C.teamRating(TEAMS.teams.find((t) => t.code === c)).ovr;
    const weakest = C.DEFAULT_FIELD.filter((c) => region(c) === reg).sort((a, b) => rating(a) - rating(b))[0];
    assert.equal(removed[0], weakest);
  }
});

test('draw: 8 groups of 4, all 32 teams, pots and regional limits over many seeds', () => {
  let constrained = 0;
  for (let s = 1; s <= 200; s++) {
    const cup = C.createCup({ teams: TEAMS, userCode: 'RANDOM', seed: s });
    assert.equal(cup.groups.length, 8);
    const all = cup.groups.flat();
    assert.equal(all.length, 32); assert.equal(new Set(all).size, 32);
    const sorted = all.slice().sort((a, b) => cup.teams[b].rating.ovr - cup.teams[a].rating.ovr || (a < b ? -1 : 1));
    let ok = true;
    cup.groups.forEach((g) => {
      assert.equal(g.length, 4);
      // slot p comes from pot p
      g.forEach((c, p) => assert.ok(sorted.slice(p * 8, p * 8 + 8).includes(c), `seed ${s}: ${c} pot ${p}`));
      const n = {};
      for (const c of g) n[cup.teams[c].region] = (n[cup.teams[c].region] || 0) + 1;
      for (const [r, k] of Object.entries(n)) if (k > (r === 'EUR' ? 2 : 1)) ok = false;
    });
    if (ok) constrained++;
  }
  assert.equal(constrained, 200, 'every draw meets the regional limits');
});

test('group fixtures: each pair meets once, 2 matches per team per matchday', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'ITA', seed: 7 });
  assert.equal(cup.rounds.length, 3);
  for (const r of cup.rounds) {
    assert.equal(r.fixtures.length, 16);
    const seen = new Set();
    for (const f of r.fixtures) { assert.ok(!seen.has(f.home) && !seen.has(f.away)); seen.add(f.home); seen.add(f.away); }
    assert.equal(seen.size, 32);
  }
  for (let g = 0; g < 8; g++) {
    const pairs = new Set();
    for (const r of cup.rounds) for (const f of r.fixtures) if (f.group === g) pairs.add([f.home, f.away].sort().join('-'));
    assert.equal(pairs.size, 6);
  }
});

function setGroup(cup, g, results) {
  // results: map 'HOME-AWAY' → [h, a] by slot order
  for (const r of cup.rounds) for (const f of r.fixtures) {
    if (f.group !== g) continue;
    const k = `${cup.groups[g].indexOf(f.home)}-${cup.groups[g].indexOf(f.away)}`;
    f.res = { score: results[k], et: false, pens: null, scorers: [] };
  }
}

test('standings: points, goal difference, goals for, head-to-head tiebreaks', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'BRA', seed: 3 });
  const order = (g) => C.groupTable(cup, g).map((r) => cup.groups[g].indexOf(r.code));
  // fixtures by slot: 0-1 2-3 | 0-2 3-1 | 3-0 1-2
  setGroup(cup, 0, { '0-1': [2, 0], '2-3': [1, 1], '0-2': [0, 1], '3-1': [0, 0], '3-0': [1, 3], '1-2': [2, 2] });
  assert.deepEqual(order(0).slice(0, 2), [0, 2]);
  assert.deepEqual(C.groupTable(cup, 0).map((r) => r.pts), [6, 5, 2, 2]);
  const t0 = C.groupTable(cup, 0)[0];
  assert.deepEqual([t0.p, t0.w, t0.d, t0.l, t0.gf, t0.ga, t0.gd], [3, 2, 0, 1, 5, 2, 3]);
  // goal difference beats goals for: slot 0 (5 pts, 2-0) over slot 1 (5 pts, 5-4)
  setGroup(cup, 1, { '0-1': [0, 0], '2-3': [0, 0], '0-2': [2, 0], '3-1': [3, 4], '3-0': [0, 0], '1-2': [1, 1] });
  assert.deepEqual(order(1).slice(0, 2), [0, 1]);
  // goals for: slots 0 and 1 level on pts (5) and gd (+1); slot 1 scored 5, slot 0 scored 4
  setGroup(cup, 3, { '0-1': [3, 3], '2-3': [0, 0], '0-2': [1, 0], '3-1': [1, 2], '3-0': [0, 0], '1-2': [0, 0] });
  assert.deepEqual(order(3).slice(0, 2), [1, 0]);
  setGroup(cup, 4, { '0-1': [2, 2], '2-3': [0, 0], '0-2': [1, 0], '3-1': [0, 2], '3-0': [0, 0], '1-2': [0, 1] });
  // 0: D W D = 5, 3-2 (+1); 1: D W L = 4 → not a gf case; slot 0 first
  assert.equal(order(4)[0], 0);
  // head-to-head: slots 0 and 1 level on pts (4), gd (0), gf (1); 1 beat 0 → 1 above 0
  setGroup(cup, 2, { '0-1': [0, 1], '2-3': [0, 1], '0-2': [1, 0], '3-1': [0, 0], '3-0': [0, 0], '1-2': [0, 1] });
  assert.deepEqual(order(2), [3, 1, 0, 2]);
});

test('knockout rounds have 8 / 4 / 2 / 1 fixtures and R16 pairs follow 1A-2B ...', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'GER', seed: 11 });
  C.simulateToEnd(cup);
  assert.ok(cup.finished);
  const ko = C.bracket(cup);
  assert.deepEqual(ko.map((r) => r.fixtures.length), [8, 4, 2, 1]);
  const tabs = [0, 1, 2, 3, 4, 5, 6, 7].map((g) => C.groupTable(cup, g));
  C.R16_PAIRS.forEach(([a, b], i) => {
    assert.equal(ko[0].fixtures[i].home, tabs[a][0].code);
    assert.equal(ko[0].fixtures[i].away, tabs[b][1].code);
  });
  for (let k = 1; k < 4; k++) ko[k].fixtures.forEach((f, i) => {
    assert.equal(f.home, ko[k - 1].fixtures[2 * i].winner);
    assert.equal(f.away, ko[k - 1].fixtures[2 * i + 1].winner);
  });
  for (const r of ko) for (const f of r.fixtures) assert.ok(f.winner, 'every knockout has a winner');
  assert.equal(cup.champion, ko[3].fixtures[0].winner);
});

test('a whole cup completes for every team and RANDOM over many seeds', () => {
  const codes = [...TEAMS.teams.map((t) => t.code), 'RANDOM'];
  let champs = 0, played = 0;
  for (const code of codes) for (let s = 1; s <= 6; s++) {
    const cup = C.createCup({ teams: TEAMS, userCode: code, seed: s * 977 + code.length });
    if (code !== 'RANDOM') assert.equal(cup.user, code);
    assert.ok(cup.teams[cup.user]);
    let guard = 0;
    while (C.cupStatus(cup) === 'playing' && !cup.finished && guard++ < 10) {
      const m = C.nextUserMatch(cup);
      assert.ok(m, 'a playing cup has a next user match');
      assert.ok(m.home === cup.user || m.away === cup.user);
      assert.equal(m.knockout, !m.round.startsWith('G'));
      // alternate: record a user result (a draw in knockouts → pens) or simulate
      if ((s + guard) % 2) C.recordUserResult(cup, { score: [1, 1], pens: m.knockout ? (m.userSide ? [3, 4] : [4, 3]) : null, scorers: [{ team: 0, num: 9, name: 'X', minute: 10 }, { team: 1, num: 10, name: 'Y', minute: 50 }] });
      else C.simulateUserMatch(cup);
      played++;
    }
    if (C.cupStatus(cup) === 'champion') { champs++; assert.ok(cup.finished); assert.equal(cup.champion, cup.user); }
    else { assert.equal(C.cupStatus(cup), 'eliminated'); assert.equal(C.nextUserMatch(cup), null); C.simulateToEnd(cup); }
    assert.ok(cup.finished);
    assert.ok(cup.champion);
    assert.equal(cup.rounds.length, 7);
    assert.ok(C.topScorers(cup, 10).length > 0);
  }
  assert.ok(champs > 0 && played > 0);
});

test('simulated scores are plausible: strong teams beat weak ones more often', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'BRA', seed: 1 });
  const rs = Object.values(cup.teams).sort((a, b) => b.rating.ovr - a.rating.ovr);
  const s = rs[0], w = rs[rs.length - 1];
  const lS = C.expectedGoals(cup, s.rating, w.rating), lW = C.expectedGoals(cup, w.rating, s.rating);
  assert.ok(lS > 1.6 && lS < 2.8, `strong ${lS}`);
  assert.ok(lW > 0.4 && lW < 0.9, `weak ${lW}`);
  let goals = 0, n = 0, wins = 0;
  for (let i = 0; i < 400; i++) {
    const r = C.simulateFixture(cup, { id: `t${i}`, home: s.code, away: w.code }, false);
    goals += r.score[0] + r.score[1]; n++; if (r.score[0] > r.score[1]) wins++;
    assert.equal(r.scorers.length, r.score[0] + r.score[1]);
  }
  assert.ok(wins / n > 0.55, `strong wins ${wins / n}`);
  assert.ok(goals / n > 1.8 && goals / n < 4.5);
});

test('knockout simulation: draws go to extra time and penalties, always a winner', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'BRA', seed: 2 });
  let et = 0, pens = 0;
  for (let i = 0; i < 300; i++) {
    const f = { id: `k${i}`, home: 'SWE', away: 'CRO' };
    f.res = C.simulateFixture(cup, f, true);
    assert.ok(C.winnerOf(f));
    if (f.res.et) et++;
    if (f.res.pens) { pens++; assert.notEqual(f.res.pens[0], f.res.pens[1]); assert.equal(f.res.score[0], f.res.score[1]); }
  }
  assert.ok(et > 0 && pens > 0);
});

test('determinism: same seed → same cup; a user result does not change other fixtures', () => {
  const a = C.createCup({ teams: TEAMS, userCode: 'RANDOM', seed: 42 });
  const b = C.createCup({ teams: TEAMS, userCode: 'RANDOM', seed: 42 });
  assert.equal(C.cupHash(a), C.cupHash(b));
  C.simulateToEnd(a); C.simulateToEnd(b);
  assert.equal(C.cupHash(a), C.cupHash(b));
  const c = C.createCup({ teams: TEAMS, userCode: 'FRA', seed: 9 });
  const d = C.createCup({ teams: TEAMS, userCode: 'FRA', seed: 9 });
  C.recordUserResult(c, { score: [5, 0], scorers: [] });
  C.simulateUserMatch(d);
  const others = (cup) => cup.rounds[0].fixtures.filter((f) => f.home !== 'FRA' && f.away !== 'FRA').map((f) => f.res.score.join(':')).join(',');
  assert.equal(others(c), others(d));
  assert.notEqual(C.cupHash(C.createCup({ teams: TEAMS, userCode: 'FRA', seed: 10 })), C.cupHash(C.createCup({ teams: TEAMS, userCode: 'FRA', seed: 9 })));
});

test('recordUserResult: scorers capped by the score, knockout draws need a winner', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'ENG', seed: 5 });
  const m = C.nextUserMatch(cup);
  C.recordUserResult(cup, { score: [1, 0], scorers: [{ team: 0, num: 9, name: 'Ömer', minute: 12 }, { team: 0, num: 9, name: 'X', minute: 80 }, { team: 1, num: 3, name: 'Z', minute: 5 }] });
  const f = cup.rounds[0].fixtures.find((x) => x.id === m.id);
  assert.deepEqual(f.res.score, [1, 0]);
  assert.equal(f.res.scorers.length, 1);
  assert.equal(f.res.scorers[0].name, 'OMER');
  assert.equal(C.cupStage(cup).key, 'G2');
  assert.throws(() => C.recordUserResult({ ...cup, status: 'eliminated' }, { score: [0, 0] }));
});

test('save / load round-trip; bad saves are rejected', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'JPN', seed: 77 });
  C.simulateUserMatch(cup);
  const s = C.serializeCup(cup);
  const back = C.loadCup(s);
  assert.deepEqual(back, JSON.parse(s));
  C.simulateToEnd(back); C.simulateToEnd(cup);
  assert.equal(C.cupHash(back), C.cupHash(cup));
  assert.equal(C.loadCup('{bad'), null);
  assert.equal(C.loadCup(JSON.stringify({ ...JSON.parse(s), v: 99 })), null);
  assert.equal(C.loadCup(null), null);
});

test('cup stage titles and next match info', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'ARG', seed: 8 });
  assert.equal(C.cupStage(cup).title, 'GROUP STAGE - MATCHDAY 1');
  const m = C.nextUserMatch(cup);
  assert.equal(m.knockout, false); assert.equal(m.group, C.groupOf(cup, 'ARG'));
  C.simulateToEnd(cup);
  assert.equal(C.cupStage(cup), null);
  assert.ok(C.ROUND_TITLES.F === 'FINAL');
});

test('menus: Play → INTERNATIONAL CUP → pick → draw → hub → PLAY MATCH starts the user fixture', async () => {
  const { createMenus, DEFAULT_OPTIONS } = await import('../src/game/menus.js');
  const store = new Map();
  const ls = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { value: ls, configurable: true, writable: true });
  try {
    const acts = [];
    const m = createMenus({ teams: TEAMS, options: { ...DEFAULT_OPTIONS }, env: { actions: (k, d) => acts.push([k, d]), cupSeed: () => 1234, lastDevice: () => 'key' } });
    m.go('play');
    const its = m.items();
    assert.equal(its[0].label, 'VS CPU');
    const ci = its.findIndex((i) => i.label === 'INTERNATIONAL CUP');
    assert.ok(ci > 0);
    for (const it of its) assert.ok(it.y > 40 && it.y < 236, `${it.label} y ${it.y}`);
    m.sel = ci; m.handle({ type: 'fire' });
    // no saved cup: PLAYERS first (co-op round: 1 PLAYER / 2 PLAYERS CO-OP / ONLINE CO-OP), then the pick
    assert.equal(m.screen, 'cupmode');
    assert.deepEqual(m.items().map((i) => i.label), ['1 PLAYER', '2 PLAYERS CO-OP', 'ONLINE CO-OP', 'BACK']);
    m.handle({ type: 'fire' });
    assert.equal(m.screen, 'cupteam');
    m.handle({ type: 'right' }); m.handle({ type: 'fire' });   // the first team in the list
    assert.equal(m.screen, 'cupdraw');
    assert.equal(m.cup.cup.user, TEAMS.teams[0].code);
    assert.ok(store.has('su.cup.v1'), 'saved at once');
    m.handle({ type: 'fire' });
    assert.equal(m.screen, 'cuphub');
    const hub = m.items().map((i) => i.label);
    // co-op round: + the PLAYERS toggle and ONLINE CO-OP (offline hub)
    assert.deepEqual(hub, ['PLAY MATCH', 'SIMULATE MATCH', 'PLAYERS: 1', 'ONLINE CO-OP', 'SQUAD STATUS', 'GROUPS', 'BRACKET', 'RESULTS', 'TOP SCORERS', 'SAVE AND QUIT']);
    // SIMULATE MATCH → results of the matchday → CONTINUE → hub at matchday 2
    m.sel = 1; m.handle({ type: 'fire' });
    assert.equal(m.screen, 'cupresults');
    m.handle({ type: 'fire' });
    assert.equal(m.screen, 'cuphub');
    assert.equal(C.cupStage(m.cup.cup).key, 'G2');
    // PLAY MATCH without a tactics api: straight to 'start' with the cup fixture
    const mt = C.nextUserMatch(m.cup.cup);
    m.sel = 0; m.handle({ type: 'fire' });
    const st = acts.filter((a) => a[0] === 'start').pop()?.[1];
    assert.ok(st);
    assert.equal(st.home, mt.home); assert.equal(st.away, mt.away);
    assert.equal(st.humanSide, mt.userSide); assert.equal(st.knockout, false);
    assert.equal(st.cup.id, mt.id);
    // full time: the scene records the result; a stale id is ignored
    assert.equal(m.cup.record({ score: [0, 0], scorers: [] }, 'nope'), false);
    assert.equal(m.cup.record({ score: [2, 1], scorers: [{ team: 0, num: 9, name: 'A', minute: 3 }] }, mt.id), true);
    assert.equal(C.cupStage(m.cup.cup).key, 'G3');
    // the saved cup is offered on the next visit
    const m2 = createMenus({ teams: TEAMS, options: { ...DEFAULT_OPTIONS }, env: { actions: () => {}, lastDevice: () => 'key' } });
    m2.go('play'); m2.cup.open();
    assert.equal(m2.screen, 'cup');
    assert.deepEqual(m2.items().map((i) => i.label), ['CONTINUE CUP', 'NEW CUP', 'BACK']);
    m2.handle({ type: 'fire' });
    assert.equal(m2.screen, 'cuphub');
    assert.equal(C.cupStage(m2.cup.cup).key, 'G3');
    // every cup screen draws without throwing
    const { createLayer } = await import('../src/engine/render/font.js');
    for (const s of ['cup', 'cupmode', 'cupwait', 'cupteam', 'cupdraw', 'cuphub', 'cupgroups', 'cupbracket', 'cupresults', 'cupscorers', 'cupchamp']) {
      const L = createLayer(320, 256); L.origin?.(0, 0);
      m2.screen = s; m2.draw(L);
    }
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had); else delete globalThis.localStorage;
  }
});
