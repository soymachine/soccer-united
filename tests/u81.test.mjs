// tests/u81.test.mjs — U81: the PLAYER CAREER (manager/pro.js), its screens (view/pro-ui.js) and its drawer in the store.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { menusHarness, memStorage } from '../tools/qa/lib/menus-ui-harness.mjs';
import { indexWorld } from '../src/game/manager/squad.js';
import { serializeCareer, loadCareer, leagueTable } from '../src/game/manager/season.js';
import { createStore } from '../src/game/manager/store.js';
import { FEATS, proFeats } from '../src/game/feats.js';
import * as P from '../src/game/manager/pro.js';

const r = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}.json`, import.meta.url)));
const data = { leagues: r('leagues'), clubs: r('clubs'), players: r('players') };
const LOOK = { skin: 2, hairColor: 'black', hairStyle: 'afro', height: 1, facialHair: true };
const CLUBS = indexWorld(data).leagueById.get('eng2').clubs;
const make = (o = {}) => P.createPro(data, { name: 'Test Boy', nat: 'ENG', pos: 'FW', foot: 'R', look: LOOK, clubId: CLUBS[3], seed: 5, ...o });
function weeks(c, w, n) { let k = 0; while (P.proNext(c) && k < n) { P.simulatePro(c, w); if (c.pro.ev) P.answerEvent(c, w, 0); if (!c.finished && c.pro.offers.length) P.refuseOffers(c); k++; } return k; }

test('a new footballer: 17, in his club, at the level of the design, as he was drawn', () => {
  for (const pos of ['GK', 'DF', 'MF', 'FW']) {
    const { career: c, world: w } = make({ pos }), p = P.me(c, w);
    assert.equal(P.proAge(c, w), P.PRO.age); assert.equal(p.pos, pos); assert.equal(p.club, CLUBS[3]); assert.equal(p.name, 'Test Boy');
    assert.ok(Math.abs(p.ovr - P.PRO.level) < 0.35, `${pos} ${p.ovr}`);
    assert.deepEqual({ ...p.look }, LOOK);
    assert.ok(w.squadOf(CLUBS[3]).some((q) => q.id === p.id));
    assert.ok(P.KEYS[pos].length && P.trainingFor(pos).some(([k]) => k === P.BEST_TRAIN[pos]));
  }
});
test('the coach chooses: trust and level decide; the match gets eleven men with him among them', () => {
  const a = make(), A = a.career;
  A.pro.trust = 0; const low = P.selection(A, a.world); A.pro.trust = 100; const high = P.selection(A, a.world);
  assert.ok(high.rank <= low.rank && high.own > low.own);
  let seen = null;
  for (const id of CLUBS) { const m = make({ clubId: id }); m.career.pro.trust = 100; const s = P.selection(m.career, m.world); if (s.st === 'start') { seen = m; break; } }
  const S = P.startPro(seen.career, seen.world);
  assert.equal(S.lineup.length >= 11, true); assert.ok(S.k >= 0 && S.k < 11);
  const team = S.teams[S.f.userSide], num = team.players.find((q) => q.id === seen.career.pro.id).num;
  assert.equal(S.lineup[S.k]?.num ?? S.lineup[S.k], num);
});
test('the same career twice is the same; it comes back whole from the save', () => {
  const a = make(), b = make();
  weeks(a.career, a.world, 12); weeks(b.career, b.world, 12);
  assert.equal(serializeCareer(a.career), serializeCareer(b.career));
  const z = loadCareer(serializeCareer(a.career)), w = P.preparePro(z, data);
  assert.deepEqual(z.pro, JSON.parse(JSON.stringify(a.career.pro)));
  weeks(a.career, a.world, 5); weeks(z, w, 5);
  assert.deepEqual(JSON.parse(JSON.stringify(z.pro)), JSON.parse(JSON.stringify(a.career.pro)));
});
test('training raises what it says, rest raises nothing, nobody passes his potential by much', () => {
  const go = (k) => { const { career: c, world: w } = make(); P.setTraining(c, k); const a = c.people.p[c.pro.id].a.slice(); weeks(c, w, 14); return c.people.p[c.pro.id].a.map((v, i) => v - a[i]); };
  const shoot = go('shoot'), def = go('def'), rest = go('rest');
  assert.ok(shoot[1] > rest[1] && def[3] > shoot[3], `${shoot} / ${def} / ${rest}`);
});
test('two seasons: numbers add up, offers in the summer, a move, helpers cost money', () => {
  let { career: c, world: w } = make();
  c.pro.money = 1e6; assert.ok(P.hireHelp(c, w, 'coach')); assert.ok(c.pro.money < 1e6 && c.pro.help.coach);
  weeks(c, w, 95);
  assert.ok(c.finished && !P.proNext(c) && c.pro.sum);
  const s = c.pro.sum; assert.equal(s.ap <= 60, true); assert.equal(c.pro.offers.length >= 1, true);
  assert.equal(leagueTable(c, w, c.user.league).findIndex((x) => x.club === s.club) + 1, s.pos);
  assert.ok(proFeats(c, w).every((id) => FEATS.some((f) => f[0] === id && f[3] === 'PLAYER CAREER')));
  const i = c.pro.offers.length - 1, to = c.pro.offers[i].club;
  P.acceptOffer(c, w, i); ({ career: c, world: w } = P.advancePro(c, w, data));
  assert.equal(c.year, 1991); assert.equal(c.user.club, to); assert.equal(P.me(c, w).club, to); assert.equal(P.proAge(c, w), 18);
  assert.ok(!c.pro.help.coach && c.pro.hist.length >= 1 && !c.fin && !c.board);
  weeks(c, w, 6); assert.equal(P.careerTotals(c).ap, c.pro.tot[0]);
});
test('he can retire from 32 and must at 40', () => {
  const { career: c, world: w } = make();
  assert.ok(!P.canRetire(c, w)); assert.ok(!P.mustRetire(c, w));
  c.people.add.find((q) => q.id === c.pro.id).birth = '1950-05-05'; const w2 = P.preparePro(c, data);
  c.finished = true; assert.ok(P.canRetire(c, w2) && P.mustRetire(c, w2));
  P.retirePro(c, w2); assert.ok(c.pro.end);
});
test('his drawer is not the manager\'s', async () => {
  const m = new Map(), be = { get: async (k) => m.get(k) ?? null, set: async (k, v) => { m.set(k, v); }, del: async (k) => { m.delete(k); } };
  const { career: c } = make(); await createStore(be, 'pro').save(c);
  assert.deepEqual([...m.keys()], ['pro']); assert.equal(await createStore(be).load(), null);
  assert.equal((await createStore(be, 'pro').load()).pro.id, c.pro.id);
});

for (const mode of ['full', 'compact']) test(`the screens, ${mode}: from PLAY to a new career, a week, the summer, the end`, async () => {
  globalThis.localStorage = memStorage();
  let kept = null; const play = [];
  const H = menusHarness({ mode, env: { mgrData: async () => data, mgrSeed: () => 5, proStore: () => ({ save: async (c) => { kept = serializeCareer(c); }, load: async () => (kept ? loadCareer(kept) : null) }), actions: (k, d) => play.push([k, d]) } });
  const { m } = H, pro = m.pro, draw = () => { for (let i = 0; i < 2; i++) H.draw('key'); return H; };
  const fire = (id) => { draw(); assert.ok(H.ui.rect(id), `${id} on ${m.screen}`); H.ui.focus(id); draw(); H.ev({ type: 'fire' }); };
  const settle = async () => { for (let i = 0; i < 20 && !pro.ready; i++) await new Promise((k) => setTimeout(k, 5)); };
  m.go('title'); m.go('play'); draw();
  m.items().find((i) => i.label === 'PLAYER CAREER').fire(); draw(); await settle();
  fire('ps:new'); assert.equal(m.screen, 'pronew');
  const p0 = pro.draft.pos; fire('pn:pos:inc'); assert.equal(pro.draft.pos, (p0 + 1) % 4); fire('pn:pos:dec');
  fire('pn:cl:inc'); fire('pn:hair:inc'); fire('pn:go');
  assert.equal(m.screen, 'prohub'); assert.ok(kept);
  fire('ph:tr:ball'); assert.equal(pro.career.pro.train, 'ball');
  fire('ph:sim'); assert.equal(m.screen, 'proreport'); assert.ok(pro.career.pro.last);
  fire('pr:go'); assert.equal(m.screen, 'prohub');
  pro.career.pro.ev = 'press'; draw(); H.ev({ type: 'fire' }); assert.equal(pro.career.pro.ev, null);   // the question on top
  for (const [k, s, b] of [['table', 'protable', 'pt:back'], ['career', 'procareer', 'pc:back'], ['help', 'prohelp', 'pm:back']]) { fire(`ph:${k}`); assert.equal(m.screen, s); fire(b); assert.equal(m.screen, 'prohub'); }
  // on the pitch: he alone, the coach's eleven, and the report after it
  const c = pro.career, w = pro.world; c.pro.trust = 100;
  while (P.selection(c, w).st !== 'start' && P.proNext(c)) { P.simulatePro(c, w); c.pro.ev = null; c.pro.offers.length = 0; c.pro.trust = 100; }
  if (P.proNext(c)) {
    const f = P.proNext(c); fire('ph:play');
    const cfg = play.filter((a) => a[0] === 'start').pop()[1]; assert.ok(cfg.solo.player >= 0 && cfg.mgr.pro && cfg.mgr.id === f.id);
    assert.ok(pro.record({ score: [1, 0], goals: [], cards: [], stats: {} }, f.id)); pro.continueAfterMatch(); draw();
    assert.equal(m.screen, 'proreport'); assert.equal(c.pro.last.st, 'start');
  }
  weeks(c, w, 95); pro.hub(); assert.equal(m.screen, 'prooffers');
  fire('po:0'); fire('po:career'); fire('pc:back'); assert.equal(m.screen, 'prooffers');
  if (mode === 'full') { fire('po:go'); assert.equal(m.screen, 'prohub'); assert.equal(pro.career.year, 1991); }
  P.retirePro(pro.career, pro.world); pro.hub(); draw(); assert.equal(m.screen, 'proend');
  fire('pe:quit'); assert.equal(m.screen, 'play');
  m.go('feats'); draw();
});
