// tests/u82.test.mjs — U82: the training week (manager/training.js) and its screen (mgr-ui/coaching.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/game/manager/season.js';
import * as T from '../src/game/manager/training.js';
import * as K from '../src/game/manager/staff.js';
import { careerWorld } from '../src/game/manager/people.js';
import { ATTRS } from '../src/game/manager/names.js';
import { tenthsOf } from '../src/game/manager/contracts.js';
import { createManagerScreens } from '../src/game/view/manager-screens.js';
import { createUI } from '../src/game/ui/runtime.js';
import { createLayer } from '../src/engine/render/font.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}.json`, import.meta.url)));
const D = { leagues: rd('leagues'), clubs: rd('clubs'), players: rd('players') };
const start = (clubId = 'eng-liverpool', seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const play = (c, w, n, k = null) => { for (let i = 0; i < n && !c.finished; i++) { if (k) T.setWeek(c, k); S.simulateUserMatch(c, w); c.board.conf = 80; } };
const learnt = (c, w, k) => { const i = ATTRS.indexOf(k); return [...w.squadOf(c.user.club), ...w.reservesOf(c.user.club)].reduce((t, p) => t + tenthsOf(p)[i] - T.startOf(c.people, p)[i], 0); };

test('every theme shares out the same work; the theme gets the most of it', () => {
  for (const pos of ['GK', 'DF', 'MF', 'FW']) for (const [k, , on] of T.THEMES) {
    const w = T.weights(pos, k), n = T.learnKeys(pos).length;
    assert.ok(Math.abs(w.reduce((a, b) => a + b, 0) - n) < 1e-9 && w.every((x) => x >= 0));
    for (const a of on) if (T.learnKeys(pos).includes(a)) assert.equal(w[ATTRS.indexOf(a)], T.TRN.weight);
  }
});
test('the men learn week by week what is trained; the news and the shirts follow', () => {
  const a = start(), b = start(), nums = (q) => new Map(S.clubTeam(q.c, q.w, q.c.user.club).players.map((p) => [p.id, p.num])), n0 = nums(a);
  play(a.c, a.w, 16, 'att'); play(b.c, b.w, 16, 'def');
  assert.ok(learnt(a.c, a.w, 'shooting') > learnt(b.c, b.w, 'shooting')); assert.ok(learnt(b.c, b.w, 'tackling') > learnt(a.c, a.w, 'tackling'));
  assert.ok(a.c.news.some((n) => /^TRAINING: /.test(n.t)));
  const n1 = nums(a); for (const [id, n] of n0) if (n1.has(id)) assert.equal(n1.get(id), n);
});
test('a theme sharpens the next match only while it is chosen; changing your mind costs nothing; recovery rests the legs', () => {
  const { c, w } = start(), sum = (k) => S.userTeam(c, w).players.reduce((t, p) => t + p[k], 0), s0 = sum('passing');
  assert.equal(T.sharpness(c), 0); T.setWeek(c, 'pass'); assert.ok(sum('passing') > s0);
  play(c, w, 2); assert.equal(T.sharpness(c), T.TRN.sharp[2]);
  T.setWeek(c, 'bal'); assert.equal(T.sharpness(c), 0); T.setWeek(c, 'pass'); assert.equal(T.sharpness(c), T.TRN.sharp[2]);
  const p = S.userTeam(c, w).players.find((q) => q.cupFat > 0.1); T.setWeek(c, 'rest');
  assert.ok(S.userTeam(c, w).players.find((q) => q.id === p.id).cupFat < p.cupFat);
});
test('a season is worth what it was: nothing is learnt twice in the summer', () => {
  const from = [50, 50, 50, 50, 10, 50, 50, 50, 50, 50], dev = [53, 54, 50, 52, 10, 51, 50, 52, 50, 48];
  const now = [52, 53, 51, 50, 10, 50, 50, 50, 50, 50], out = T.settle(from, now, dev);
  assert.equal(out.length, 10); assert.ok(out.every((v, i) => v >= now[i] || dev[i] < from[i])); assert.equal(out[9], 48);
  const G = 12, got = out.reduce((t, v, i) => t + Math.max(0, v - from[i]), 0); assert.ok(Math.abs(got - G) <= 3, `${got}`);
  assert.ok(T.settle(from, from, dev, { keep: Array(10).fill(0.5) })[9] > 48);
  const lots = now.map((v) => v + 5); assert.deepEqual(T.settle(from, lots, dev).slice(0, 9), lots.slice(0, 9));
});
test('the individual plan comes in points along the season, never more than its worth', () => {
  const { c, w } = start(), p = w.squadOf(c.user.club).filter((x) => x.pos !== 'GK' && x.tackling <= 7).sort((a, b) => (b.birth > a.birth ? 1 : -1))[0];
  K.setFocus(c, p.id, 'tackling'); play(c, w, 80);
  assert.ok(c.finished && c.club.fp[p.id][1] >= 1 && c.club.fp[p.id][1] <= 4);
  const r = S.advanceSeason(c, w, D); assert.ok(!r.career.people.n0); assert.deepEqual(r.career.club.wks, {});
});
test('saved in the middle of a season it goes on the same', () => {
  const { c, w } = start('eng-leeds', 3); play(c, w, 9, 'phy');
  const c2 = S.loadCareer(S.serializeCareer(c)), w2 = S.prepareCareer(c2, D);
  play(c, w, 8, 'att'); play(c2, w2, 8, 'att'); assert.equal(S.serializeCareer(c2), S.serializeCareer(c));
});
test('the TRAINING tab: pick a theme, a man and his own plan, in both sizes; the hub shows the week', async () => {
  const m = { screen: 'play', prev: [], sel: 0, t: 0 }, env = { mgrData: async () => D, mgrStore: () => ({ save: async () => {}, load: async () => null }), mgrSeed: () => 7, actions: () => {}, ui: () => [11, 12], nationalCodes: () => [], isOnline: () => false };
  const ms = createManagerScreens({ m, env, go: (s) => { m.screen = s; }, drawItems: () => {}, hintLine: () => {}, keysOf: () => ['ENTER', 'ESC'], U: () => [11, 12], playMatch: () => {}, editTactic: () => {} });
  await ms.ensureData(); ms.startCareer('eng-leeds'); for (let i = 0; i < 6; i++) ms.simulate();
  for (const [mode, W, H] of [['full', 960, 540], ['full', 640, 360], ['compact', 480, 270]]) {
    const L = createLayer(W, H), ui = createUI({ mode }); let tick = 0;
    const draw = () => { const s = ms.v2Screen(); L.clear(); ui.frame(L, tick++, { device: 'key', mode }); s.draw(ui, { mode, layer: L, device: 'key' }); ui.end(); return s; };
    const fire = (id) => { draw(); assert.ok(ui.rect(id), `${id} ${mode} ${W}`); ui.focus(id); draw(); ui.event({ kind: 'key', type: 'fire' }); draw(); };
    m.screen = 'mgrstaff'; draw().state.tab = 1; draw();
    fire('st:wk:def'); assert.equal(T.weekOf(ms.career), 'def'); fire('st:wk:bal');
    const c = ms.career, y = ms.world.squadOf('eng-leeds').filter((p) => p.pos !== 'GK').sort((a, b) => (b.birth > a.birth ? 1 : -1))[0];
    ms.v2Screen().state.man = y.id; c.club.focus = []; fire('st:own:inc'); assert.equal(c.club.focus[0].id, y.id);
    m.screen = 'mgrhub'; draw(); if (W === 960) { fire('hub:week:inc'); assert.equal(T.weekOf(c), 'att'); T.setWeek(c, 'bal'); }
    m.screen = 'mgrresults'; draw();
  }
});
