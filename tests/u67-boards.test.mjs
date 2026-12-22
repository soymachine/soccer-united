// U67: advertisers by country and by standing, the exclusive European set, the partner's money, old saves.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LADDER, EURO, EURO_MIN, countryAds, euroAds, nationAds, tierOfBrand, TIERS } from '../src/game/ads.js';
import { WORLD_BRANDS } from '../src/engine/render/board-brands-world.js';
import { BRANDS, COLOURS, LOGOS } from '../src/engine/render/board-brands.js';
import { drawPanel, panelWidth } from '../src/engine/render/boards.js';
import * as B from '../src/game/manager/boards.js';
import * as Z from '../src/game/manager/business.js';
import * as S from '../src/game/manager/season.js';
import { careerWorld } from '../src/game/manager/people.js';
import { seasonIncome } from '../src/game/manager/finance.js';
import { BOARD_INK } from '../src/game/ui/palette.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8')), D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const start = (clubId, seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const euro = new Set(EURO.map(([n]) => n));
const home = (c, id) => ({ id: 'x', home: id || c.user.club, away: 'y' });
const all = (a) => [...a.top, ...a.bottom];

test('five countries, four steps of six brands, ten European ones: all drawable, none repeated', () => {
  assert.deepEqual(Object.keys(LADDER).sort(), ['ENG', 'ESP', 'FRA', 'GER', 'ITA']);
  const seen = new Set(), put = [];
  for (const L of [...Object.values(LADDER).flat(), [...euro]]) {
    assert.ok(L.length === 6 || L.length === 10);
    for (const n of L) {
      assert.ok(!seen.has(n), n); seen.add(n);
      const s = WORLD_BRANDS[n] || BRANDS[n]; assert.ok(s, n); assert.match(n, /^[A-Z &.'-]+$/);
      for (const k of [s.g, s.t, s.a, s.c]) assert.ok(k in COLOURS && k in BOARD_INK, `${n} ${k}`);
      assert.notEqual(s.g, s.t, n); if (s.logo) assert.ok(LOGOS[s.logo], `${n} ${s.logo}`);
      const w = panelWidth(n); assert.ok(w > 40 && w < 260, `${n} ${w}`); drawPanel((x, r, k) => { if (!(k in COLOURS)) put.push([n, k]); }, 20, 0, n);
    }
  }
  assert.deepEqual(put, []);
  assert.equal(tierOfBrand('BANCO ZAFIRAL').land, 'ESP'); assert.equal(TIERS[tierOfBrand('BANCO ZAFIRAL').tier], 'TOP'); assert.equal(tierOfBrand('BIZZELO COLA'), null);
  for (let i = 1; i < EURO.length; i++) assert.ok(EURO[i][1] > EURO[i - 1][1]);
});

test('a ground shows its country and its step; other countries keep the international boards', () => {
  for (const land of Object.keys(LADDER)) for (let t = 0; t < 4; t++) for (const n of all(countryAds(land, t, 'k'))) { const q = tierOfBrand(n); assert.equal(q.land, land); assert.ok(q.tier === t || q.tier === t - 1); }
  assert.deepEqual(countryAds('ESP', 2, 'k'), countryAds('ESP', 2, 'k')); assert.equal(countryAds('BRA', 2, 'k'), null); assert.equal(nationAds('BRA'), null);
  assert.ok(all(nationAds('ITA')).every((n) => tierOfBrand(n).land === 'ITA' && tierOfBrand(n).tier >= 2));
  const { c, w } = start('eng-luton');
  assert.ok(all(Z.boardAds(c, home(c), w)).every((n) => tierOfBrand(n)?.land === 'ENG' && tierOfBrand(n).tier === 0));
  assert.ok(all(Z.boardAds(c, home(c, 'ita-milano'), w)).every((n) => tierOfBrand(n).land === 'ITA' && tierOfBrand(n).tier >= 2), 'an away match: the home club\'s');
  Z.sellBoard(c, w, 0); assert.ok(all(Z.boardAds(c, home(c), w)).includes(c.biz.boards[0].b));
});

test('standing: a big club starts at the top, a small one climbs; the offers follow it', () => {
  const big = start('esp-barcelona'), low = start('eng-luton'), s = B.standing(big.c, big.w), l = B.standing(low.c, low.w);
  assert.equal(s.tier, 3); assert.equal(l.tier, 0); assert.ok(l.next > l.v);
  for (const { c, w } of [big, low]) for (let i = 0; i < 3; i++) { const o = Z.boardOffer(c, w, i); assert.deepEqual(o, Z.boardOffer(c, w, i)); assert.ok(Math.abs(o.t - B.standing(c, w).tier) <= 1); }
  low.w.clubById.get('eng-luton').reputation = 5; assert.equal(B.standing(low.c, low.w).tier, 1);
  // neutral on average: over many matchdays a club at its usual step gets what it used to
  let k = 0; for (let m = 0; m < 400; m++) k += B.boardBrand({ ...big.c, md: 0, seed: m }, big.w, 0).k; assert.ok(k / 400 > 0.95 && k / 400 < 1.02, `${k / 400}`);
});

test('the European set: only European nights, only with prestige, the partner first', () => {
  assert.equal(euroAds(EURO_MIN - 1, 'k'), null); assert.ok(all(euroAds(100, 'k')).includes('HALVERSTONE WATCHES')); assert.ok(!all(euroAds(80, 'k')).includes('HALVERSTONE WATCHES'));
  const { c, w } = start('esp-barcelona'), cup = B.euroCup(c); assert.ok(cup);
  assert.ok(all(Z.boardAds(c, home(c), w)).every((n) => !euro.has(n)));
  assert.ok(all(Z.boardAds(c, { ...home(c), cup: 'nat' }, w)).every((n) => !euro.has(n)));
  assert.ok(all(Z.boardAds(c, { ...home(c), cup: cup.k }, w)).every((n) => euro.has(n)));
  assert.ok(all(Z.boardAds(c, { ...home(c, 'eng-luton'), cup: cup.k }, w)).every((n) => tierOfBrand(n)?.land === 'ENG'), 'no prestige: its country\'s boards');
  const o = c.biz.offers.euro, p = B.prestige(c, w).v; assert.equal(o.length, 2);
  for (const x of o) { assert.ok(EURO.find(([n]) => n === x.b)[1] <= p); assert.ok(x.base < 0.15 * seasonIncome(c, w).comm); }
  assert.ok(Z.signSponsor(c, 'euro', 1).ok); assert.equal(c.biz.euro.b, o[1].b);
  const a = Z.boardAds(c, { ...home(c), cup: cup.k }, w); assert.equal(a.top[0], o[1].b); assert.equal(a.bottom[0], o[1].b);
  assert.ok(!start('eng-luton').c.biz.offers.euro);
});

test('prestige grows with the European record; the board signs by itself; the money is in the ledger', () => {
  let { c, w } = start('esp-barcelona', 11); Z.signSponsor(c, 'euro', 1); const r = c.biz.euro.round; assert.ok(r > 0);
  while (!c.finished) { S.simulateUserMatch(c, w, { market: false }); c.board.conf = 80; }
  const pts = B.euroPoints(c); assert.ok(pts > 0);
  const n = S.advanceSeason(c, w, D); assert.equal(n.career.euroRec[0], pts); assert.equal(n.career.biz.euro, null);
  const c0 = { ...n.career, euroRec: [] }; assert.ok(B.prestige(n.career, n.world).v > B.prestige(c0, n.world).v);
  const x = start('ger-munchen'); for (let i = 0; i < 9; i++) S.simulateUserMatch(x.c, x.w, { market: false }); assert.ok(x.c.biz.euro && !x.c.biz.offers.euro, 'the board signed the partner');
});

test('a save from before: old brands stay, the new parts appear, nothing breaks', () => {
  const { c, w } = start('ita-milano'); delete c.biz.eu; delete c.biz.offers.euro; delete c.biz.tier; c.biz.boards[0] = { b: 'CAFE TURMAL', base: 1000, until: c.year };
  const o = JSON.parse(JSON.stringify(c)), w2 = S.prepareCareer(o, D); assert.ok(o.biz.offers.euro);
  assert.ok(all(Z.boardAds(o, home(o), w2)).includes('CAFE TURMAL')); assert.ok(Z.boardOffer(o, w2, 1).b); assert.ok(Z.boardAds(o, home(o)).top.length, 'without a world: the international set');
});
