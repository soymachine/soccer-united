// U76: the match from the bench — the same goals as the quick engine, orders that matter, talks, joining the match at 75'.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as S from '../src/game/manager/season.js';
import * as G from '../src/game/manager/dugout.js';
import { expected } from '../src/game/manager/quicksim.js';
import { careerWorld } from '../src/game/manager/people.js';
import { createMatch, hashState } from '../src/game/state.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8')), D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const W0 = careerWorld(D, null);
const start = (seed = 7, clubId = D.clubs.clubs[3].id) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const run = (L) => { while (!L.done) { L.need = null; G.playMinute(L); } return L; };

test('goals follow the quick engine: the mean of many matches is its expectation', () => {
  const { c, w } = start();
  const L0 = G.startDugout(c, w), sh = L0.sides, e = expected(sh[0].str, sh[1].str, L0.norm, 'BAL', 'BAL');
  let h = 0, a = 0; const N = 1500;
  for (let i = 0; i < N; i++) { const L = G.startDugout(c, w); L.h.rngState = (i * 2654435761 + 1) >>> 0; run(L); h += L.s[0]; a += L.s[1]; }
  h /= N; a /= N;
  assert.ok(Math.abs(h - e[0]) < 0.25 && Math.abs(a - e[1]) < 0.25, `${h.toFixed(2)}-${a.toFixed(2)} expected ${e.map((x) => x.toFixed(2))}`);
});

test('the same orders give the same match; other orders another', () => {
  const { c, w } = start();
  const A = run(G.startDugout(c, w)), B = run(G.startDugout(c, w));
  assert.deepEqual(A.ev, B.ev); assert.deepEqual(A.s, B.s);
  let att = [0, 0], def = [0, 0];
  for (let i = 0; i < 400; i++) for (const [st, acc] of [['ATT', att], ['DEF', def]]) { const L = G.startDugout(c, w); L.h.rngState = i * 7919 + 3; G.setStyle(L, st); run(L); acc[0] += L.s[L.U]; acc[1] += L.s[1 - L.U]; }
  assert.ok(att[0] > def[0] * 1.1 && att[1] > def[1] * 1.05, `${att} v ${def}`);
});

test('changes: the limit, a keeper for a keeper, nobody comes back; fresh legs help', () => {
  const { c, w } = start();
  const L = G.startDugout(c, w); for (let i = 0; i < 60; i++) { L.need = null; G.playMinute(L); }
  const s = L.sides[L.U], out = s.xi.find((n) => s.by.get(n).pos === 'MF'), bench = G.benchOf(L).filter((p) => p.pos !== 'GK'), gk = s.xi.find((n) => s.by.get(n).pos === 'GK');
  assert.equal(G.subOf(L, gk, bench[0].num).ok, false);
  const before = G.ratesNow(L)[L.U], same = bench.find((p) => p.pos === 'MF') || bench[0];
  assert.equal(G.subOf(L, out, same.num).ok, true);
  assert.ok(!G.benchOf(L).some((p) => p.num === out), 'subbed off');
  assert.ok(before > 0 && s.men.get(same.num).sta > 0.7);
  while (G.subsLeft(L) > 0) assert.equal(G.subOf(L, s.xi[1], G.benchOf(L).find((p) => p.pos !== 'GK').num).ok, true);
  assert.equal(G.subOf(L, s.xi[1], G.benchOf(L).find((p) => p.pos !== 'GK').num).ok, false);
});

test('a talk once before the match and once at half-time; it moves form and morale, and survives a save', () => {
  let up = 0, down = 0;
  for (let seed = 1; seed < 30; seed++) {
    const { c, w } = start(seed);
    const before = S.userTeam(c, w).players.map((p) => p.cupForm), r = G.sayTalk(c, w, 'demand');
    assert.ok(r && G.sayTalk(c, w, 'demand') === null, 'once');
    const after = S.userTeam(c, w).players.map((p) => p.cupForm), n = after.filter((v, i) => v !== before[i]).length;
    assert.ok(r.e === 0 ? n === 0 : n >= 1 && n <= 4);
    if (r.e > 0) up++; if (r.e < 0) down++;
    const c2 = S.loadCareer(S.serializeCareer(c)); assert.deepEqual(c2.tt, c.tt);
    const L = G.startDugout(c, w); assert.equal(G.canTalk(c, L), false);
    while (L.min < 45) { L.need = null; G.playMinute(L); }
    assert.equal(G.canTalk(c, L), true); assert.ok(G.sayTalk(c, w, 'focus', L)); assert.equal(G.canTalk(c, L), false);
  }
  assert.ok(up >= 4 && up + down < 29, `${up} up, ${down} down`);
});

test('the season takes the result from the bench, league and cup, and the injured are the ones seen', () => {
  const { c, w } = start(5);
  for (let i = 0; i < 12; i++) {
    const L = run(G.startDugout(c, w)), res = G.dugResult(L), f = L.f;
    assert.equal(res.scorers.length, res.score[0] + res.score[1]);
    const r = S.recordUserResult(c, w, res);
    assert.ok(r && r.u); if (!f.knockout) assert.deepEqual(r.s, L.s);
    assert.ok(c.last.r.length >= 22); assert.ok(c.last.r.every((x) => x[2] >= 10 && x[2] <= 100));
    assert.notEqual(S.nextUserFixture(c).id, f.id);
  }
});

test("from the bench to the pitch at 75': score, changes, legs; the two parts add up", () => {
  const { c, w } = start(9);
  const L = G.startDugout(c, w); while (L.min < 75) { L.need = null; G.playMinute(L); }
  const s = L.sides[L.U]; G.subOf(L, s.xi[5], G.benchOf(L).find((p) => p.pos !== 'GK').num);
  const st = createMatch({ seed: 3, teams: L.sides.map((x) => x.team), lineups: L.sides.map((x) => x.xi), halfLength_s: 150, start: G.joinStart(L) });
  assert.equal(st.half, 2); assert.equal(st.clock, 100); assert.deepEqual(st.score, L.s);
  assert.equal(L.U ? st.aux.subs1 : st.aux.subs0, s.n);
  assert.ok(st.players[L.U * 11 + 8].stamina < 0.95);
  const on = s.xi.map((num) => ({ num, frac: 1, sta: 0.4, live: true }));
  const res = G.joinResult(L, { score: [L.s[0] + 1, L.s[1]], scorers: [{ team: 0, num: 9, minute: 88 }], played: on, ratings: [{ team: L.U, num: s.xi[9], pos: 'FW', r: 8, min: 90, g: 1, a: 0, sv: 0, y: 0, rd: 0 }] });
  assert.equal(res.scorers.length, L.g.length + 1);
  const full = res.played.find((q) => q.num === s.xi[1]), fresh = res.played.find((q) => q.num === s.xi[5]);
  assert.ok(Math.abs(full.frac - 1) < 0.02 && fresh.frac < 0.2, `${full.frac} ${fresh.frac}`);
  assert.equal(hashState(createMatch({ seed: 3 })), hashState(createMatch({ seed: 3, start: undefined })));
});
void W0;
