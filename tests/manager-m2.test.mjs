// U18 M2 — MANAGER season loop (src/game/manager/*): fixtures, the quick match engine,
// tables, promotion / relegation, the user's fixture (played or simulated), saves.
// node --test, no frameworks. Uses the shipped data/manager/1990 files (invented names only
// appear in assertions: club ids / codes, never real player names).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { indexWorld, buildTeam, clubCodes, bestXI, ageOn } from '../src/game/manager/squad.js';
import { doubleRoundRobin, singleRoundRobin, calendarWeeks } from '../src/game/manager/fixtures.js';
import { strengthOf, leagueNorm, expected, simMatch } from '../src/game/manager/quicksim.js';
import * as S from '../src/game/manager/season.js';
import { createStore, memoryBackend, exportName } from '../src/game/manager/store.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const NATIONAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/teams.json'), 'utf8')).teams.map((t) => t.code);
const fresh = () => indexWorld(DATA);
const WORLD = fresh();
const play = (c, w) => { while (!c.finished) S.simulateUserMatch(c, w); return c; };

test('fixtures: double round-robin, each pair twice (once at each ground), n−1 home games each', () => {
  for (const n of [18, 20, 24, 7]) {
    const h = { rngState: 12345 + n };
    const rounds = doubleRoundRobin(n, h);
    const even = n % 2 === 0;
    assert.equal(rounds.length, even ? 2 * (n - 1) : 2 * n, `rounds n=${n}`);
    const seen = new Map(), home = new Array(n).fill(0), per = new Array(n).fill(0);
    for (const r of rounds) {
      const inRound = new Set();
      for (const [a, b] of r) {
        assert.notEqual(a, b);
        assert.ok(!inRound.has(a) && !inRound.has(b), 'a club plays once per round');
        inRound.add(a); inRound.add(b);
        const k = `${a}>${b}`;
        assert.ok(!seen.has(k), `pair ${k} once at that ground`);
        seen.set(k, 1); home[a]++; per[a]++; per[b]++;
      }
      if (even) assert.equal(r.length, n / 2);
    }
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (a !== b) assert.ok(seen.has(`${a}>${b}`), `${a} hosts ${b}`);
    for (let a = 0; a < n; a++) { assert.equal(home[a], n - 1, `home games of ${a}`); assert.equal(per[a], 2 * (n - 1)); }
    // first leg: home / away nearly balanced (at most one apart), runs of home or away games ≤ 3
    const first = singleRoundRobin(n, Array.from({ length: n }, (_, i) => i));
    for (let a = 0; a < n; a++) {
      const seq = first.map((r) => r.find((p) => p.includes(a))).filter(Boolean).map((p) => (p[0] === a ? 'H' : 'A')).join('');
      const hn = seq.split('H').length - 1;
      assert.ok(Math.abs(hn - (seq.length - hn)) <= 1, `first-leg balance ${a}: ${seq}`);
      assert.ok(!/HHHH|AAAA/.test(seq), `runs ${a}: ${seq}`);
    }
  }
  const w = calendarWeeks(38, 46);
  assert.equal(w.length, 38); assert.equal(w[0], 0); assert.ok(w[37] <= 45);
  for (let i = 1; i < w.length; i++) assert.ok(w[i] > w[i - 1]);
});

test('clubs: unique 3-letter codes avoiding national codes; teams have 11 starters in 4-4-2 order', () => {
  const codes = clubCodes(WORLD, NATIONAL), vals = Object.values(codes);
  assert.equal(vals.length, WORLD.clubById.size);
  assert.equal(new Set(vals).size, vals.length);
  for (const v of vals) { assert.match(v, /^[A-Z0-9]{3}$/); assert.ok(!NATIONAL.includes(v), v); }
  for (const id of WORLD.clubById.keys()) {
    const t = buildTeam(WORLD, id, codes[id]);
    const st = t.players.filter((p) => p.starter);
    assert.equal(st.length, 11, id);
    assert.equal(t.players[0].pos, 'GK');
    assert.deepEqual(t.players.slice(0, 11).map((p) => p.role), ['GK', 'RB', 'CB', 'CB', 'LB', 'RM', 'CM', 'CM', 'LM', 'ST', 'ST']);
    const nums = t.players.map((p) => p.num);
    assert.equal(new Set(nums).size, nums.length);
    assert.ok(nums.every((n) => n >= 1 && n < 100));
    assert.ok(t.gk?.shirt && t.kits.home.shirt && t.kits.away.shirt);
  }
  assert.equal(ageOn('1966-10-10', 1990), 23);
  assert.equal(ageOn('1966-08-31', 1990), 24);
  // bestXI skips unavailable players
  const sq = WORLD.squadOf('eng-liverpool'), xi = bestXI(sq);
  const xi2 = bestXI(sq, new Set([xi[0].id, xi[9].id]));
  assert.ok(!xi2.some((p) => p.id === xi[0].id || p.id === xi[9].id));
  assert.equal(xi2[0].pos, 'GK');
});

test('quick engine: deterministic; stronger sides score more; tactics shift goals', () => {
  const codes = clubCodes(WORLD, NATIONAL);
  const s = WORLD.leagueById.get('eng1').clubs.map((id) => strengthOf(buildTeam(WORLD, id, codes[id])));
  const n = leagueNorm(s);
  const a = simMatch('x:1', s[0], s[19], n), b = simMatch('x:1', s[0], s[19], n);
  assert.deepEqual(a, b);
  const strong = s.slice().sort((x, y) => y.ovr - x.ovr)[0], weak = s.slice().sort((x, y) => x.ovr - y.ovr)[0];
  const [l1, l2] = expected(strong, weak, n);
  assert.ok(l1 > 1.5 * l2, `favourite ${l1.toFixed(2)} vs ${l2.toFixed(2)}`);
  const [h0] = expected(s[3], s[4], n, 'BAL', 'BAL'), [h1] = expected(s[3], s[4], n, 'ATT', 'BAL'), [h2] = expected(s[3], s[4], n, 'DEF', 'BAL');
  assert.ok(h1 > h0 && h0 > h2);
  // scorers come from the XI and add up
  for (let i = 0; i < 50; i++) {
    const r = simMatch(`y:${i}`, s[i % 20], s[(i + 7) % 20], n);
    assert.equal(r.g.length, r.s[0] + r.s[1]);
    for (const g of r.g) assert.ok((g[0] ? s[(i + 7) % 20] : s[i % 20]).xi.some((p) => p.id === g[1]));
  }
});

test('a full season of all 10 leagues: plausible goals, home wins, tables complete; < 2 s', () => {
  const w = fresh();
  const t0 = performance.now();
  const c = S.createCareer(w, { clubId: 'ita-milano', seed: 4242, reserved: NATIONAL });
  play(c, w);
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `season took ${ms.toFixed(0)} ms`);
  let n = 0, goals = 0, hw = 0, dr = 0;
  for (const l of c.leagues) for (const r of l.res) for (const x of r) { assert.ok(x); n++; goals += x.s[0] + x.s[1]; if (x.s[0] > x.s[1]) hw++; else if (x.s[0] === x.s[1]) dr++; }
  // 5 × first + 5 × second divisions: 20·19·2 ×2 (eng1, esp1, fra1) ... computed from the data
  const expect = w.leagues.reduce((t, l) => t + l.clubs.length * (l.clubs.length - 1), 0);
  assert.equal(n, expect);
  // several seasons for a stable rate
  for (let k = 1; k <= 3; k++) {
    const c2 = play(S.createCareer(w, { clubId: 'fra-marseille', seed: 900 + k }), w);
    for (const l of c2.leagues) for (const r of l.res) for (const x of r) { n++; goals += x.s[0] + x.s[1]; if (x.s[0] > x.s[1]) hw++; else if (x.s[0] === x.s[1]) dr++; }
  }
  const mean = goals / n, home = hw / n, draw = dr / n;
  console.log(`# season ${ms.toFixed(0)} ms; ${n} fixtures: goals ${mean.toFixed(2)}, home wins ${(100 * home).toFixed(1)} %, draws ${(100 * draw).toFixed(1)} %`);
  assert.ok(mean >= 2.3 && mean <= 2.7, `mean goals ${mean}`);
  assert.ok(home >= 0.42 && home <= 0.49, `home wins ${home}`);
  assert.ok(draw >= 0.22 && draw <= 0.32, `draws ${draw}`);
  for (const l of c.leagues) {
    const t = S.leagueTable(c, w, l.id), R = 2 * (l.clubs.length - 1);
    for (const r of t) assert.equal(r.p, R);
    const wp = w.leagueById.get(l.id).winPoints;
    assert.equal(wp, l.id.startsWith('eng') ? 3 : 2);
    const pts = t.reduce((s2, r) => s2 + r.pts, 0), wins = t.reduce((s2, r) => s2 + r.w, 0), draws = t.reduce((s2, r) => s2 + r.d, 0);
    assert.equal(pts, wins * wp + draws);
    assert.equal(t.reduce((s2, r) => s2 + r.gf, 0), t.reduce((s2, r) => s2 + r.ga, 0));
    // the champion is a strong side: at least 1.45 points per match (3-pt) / 1.2 (2-pt)
    assert.ok(t[0].pts / R >= (wp === 3 ? 1.45 : 1.2), `${l.id} champion ${t[0].pts}/${R}`);
  }
  assert.ok(c.finished && c.summary);
});

test('table order: points, goal difference, goals for, wins, name', () => {
  const rows = [
    { name: 'B', pts: 10, gd: 3, gf: 9, w: 4 }, { name: 'A', pts: 10, gd: 3, gf: 9, w: 4 },
    { name: 'C', pts: 10, gd: 3, gf: 10, w: 3 }, { name: 'D', pts: 10, gd: 5, gf: 6, w: 3 },
    { name: 'E', pts: 12, gd: -2, gf: 4, w: 5 }, { name: 'F', pts: 10, gd: 3, gf: 9, w: 5 },
  ];
  assert.deepEqual(rows.sort(S.compareRows).map((r) => r.name).join(''), 'EDCFAB');
});

test('user fixture: played result goes in with scorers by shirt number; the week is completed; deterministic', () => {
  const w = fresh();
  const mk = () => S.createCareer(w, { clubId: 'esp-madrid', seed: 77, reserved: NATIONAL });
  const c = mk(), c2 = mk();
  assert.equal(S.serializeCareer(c), S.serializeCareer(c2));
  const f = S.nextUserFixture(c);
  assert.ok(f && f.round === 0 && (f.home === 'esp-madrid' || f.away === 'esp-madrid'));
  assert.ok(f.cond && f.cond.surface);
  const ut = S.userTeam(c, w);
  const scorerNum = ut.players[9].num;
  const side = f.userSide;
  S.recordUserResult(c, w, { score: side ? [0, 2] : [2, 0], scorers: [{ team: side, num: scorerNum, minute: 12 }, { team: side, num: scorerNum, minute: 80 }] });
  const l = S.leagueOf(c, 'esp1');
  assert.ok(l.res[0].every(Boolean), 'round 1 complete');
  assert.equal(l.res[0][f.k].u, 1);
  assert.deepEqual(l.res[0][f.k].g.map((g) => g[1]), [ut.players[9].id, ut.players[9].id]);
  assert.equal(S.topScorers(c, w, 'esp1', 50).find((s) => s.id === ut.players[9].id)?.goals, 2);
  // every league played what is due by that week, and nothing beyond
  for (const lg of c.leagues) lg.weeks.forEach((wk, r) => assert.equal(lg.res[r].every(Boolean), wk <= f.week, `${lg.id} r${r}`));
  assert.equal(S.nextUserFixture(c).round, 1);
  assert.ok(c.news.some((n) => /^MD 1: WIN 2-0/.test(n.t)));
  // the other fixtures do not depend on the user's result (own seeds)
  S.simulateUserMatch(c2, w);
  const l2 = S.leagueOf(c2, 'esp1');
  l.res[0].forEach((r, k) => { if (k !== f.k) assert.deepEqual(r, l2.res[0][k]); });
  // condition: the played XI got tired
  const fat = Object.values(c.cond).filter((x) => x.fat > 0).length;
  assert.ok(fat >= 11, `fatigue on ${fat}`);
});

test('injured players miss simulated matches; condition shows in the user team', () => {
  const w = fresh();
  const c = S.createCareer(w, { clubId: 'ger-munchen', seed: 5 });
  const t0 = S.userTeam(c, w);
  const star = t0.players[10];
  c.cond[star.num] = { fat: 0, inj: 3, form: 0 };
  const t = S.userTeam(c, w);
  assert.equal(t.players.find((p) => p.num === star.num).cupInj, 3);
  assert.ok(!t.players.find((p) => p.num === star.num).starter, 'an injured starter drops to the bench');
  S.simulateUserMatch(c, w);
  const f = S.leagueOf(c, 'ger1').res[0].find((r) => r?.g && r.g.some((g) => g[1] === star.id));
  assert.equal(f, undefined, 'the injured player scored nothing');
  assert.equal(c.cond[star.num].inj, 2);
});

test('season end: champions, promotion / relegation by the data counts, next season swaps clubs', () => {
  const w = fresh();
  const c = play(S.createCareer(w, { clubId: 'eng-oldham', seed: 31 }), w);
  const s = c.summary;
  assert.equal(s.leagues.length, 10);
  for (const L of s.leagues) {
    const ld = w.leagueById.get(L.id);
    if (ld.tier === 1) { assert.equal(L.down.length, ld.relegate); assert.equal(L.up.length, 0); }
    else { assert.equal(L.up.length, ld.promote); assert.equal(L.down.length, 0); }
    const t = S.leagueTable(c, w, L.id);
    assert.equal(L.champion, t[0].club);
    if (ld.tier === 1) assert.deepEqual(L.down, t.slice(-ld.relegate).map((r) => r.club));
    // sizes unchanged after the swap
    assert.equal(s.comp[L.id].length, ld.clubs.length);
  }
  const n = S.nextSeason(c, w);
  assert.equal(n.year, 1991); assert.equal(n.season, '1991-92');
  assert.ok(!n.finished && S.nextUserFixture(n));
  for (const L of s.leagues) {
    const nl = S.leagueOf(n, L.id);
    for (const id of L.up) assert.ok(!nl.clubs.includes(id));
    for (const id of L.down) assert.ok(!nl.clubs.includes(id));
  }
  const eng1 = S.leagueOf(n, 'eng1').clubs, up = s.leagues.find((x) => x.id === 'eng2').up;
  for (const id of up) assert.ok(eng1.includes(id), `promoted ${id} in eng1`);
  assert.equal(n.user.league, up.includes('eng-oldham') ? 'eng1' : 'eng2');
  // U19 M3: the history row also keeps the board's verdict (board.js boardSeasonEnd)
  assert.deepEqual(n.history, [{ season: '1990-91', league: 'eng2', club: n.user.club, pos: s.user.pos, pts: s.user.pts, verdict: s.user.verdict }]);
  assert.equal(n.codes['eng-oldham'], c.codes['eng-oldham']);
});

test('save: serialize / load round-trip mid-season and in a store; bad saves refused', async () => {
  const w = fresh();
  const c = S.createCareer(w, { clubId: 'fra-marseille', seed: 9 });
  for (let i = 0; i < 5; i++) S.simulateUserMatch(c, w);
  const json = S.serializeCareer(c);
  const back = S.loadCareer(json);
  assert.equal(S.serializeCareer(back), json);
  // continuing from the loaded copy = continuing the original
  S.simulateUserMatch(c, w); S.simulateUserMatch(back, w);
  assert.equal(S.serializeCareer(back), S.serializeCareer(c));
  const st = createStore(memoryBackend());
  assert.equal(await st.load(), null);
  await st.save(c);
  assert.equal(S.serializeCareer(await st.load()), S.serializeCareer(c));
  await st.clear();
  assert.equal(await st.load(), null);
  assert.equal(S.loadCareer('{"kind":"other"}'), null);
  assert.equal(S.loadCareer('not json'), null);
  assert.equal(S.loadCareer({ ...JSON.parse(json), v: 99 }), null);
  assert.match(exportName(c), /^soccer-united-manager-1990-91-md6\.json$/);
  // a finished season stays well under a few MB
  play(c, w);
  assert.ok(S.serializeCareer(c).length < 600000);
});
