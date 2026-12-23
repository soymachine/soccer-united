// tests/u83.test.mjs — U83 (stars, CPU styles), U84 (stadiums), U85 (several careers), U86 (rival report).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TRAITS, traitOf, boostedAttr, isStar, starsOf } from '../src/game/traits.js';
import { styleOf, leagueNorms, autoTactic } from '../src/game/tactics.js';
import { stadiumOf, stadiumMargin, groundText, MOW, KIND } from '../src/game/stadiums.js';
import { createSlots, createStore, memoryBackend, SLOTS } from '../src/game/manager/store.js';
import { rivalDossier, clubLast, STYLE_TEXT } from '../src/game/manager/report.js';
import * as S from '../src/game/manager/season.js';
import { careerWorld } from '../src/game/manager/people.js';
import { createManagerScreens } from '../src/game/view/manager-screens.js';
import { createUI } from '../src/game/ui/runtime.js';
import { createLayer } from '../src/engine/render/font.js';
import { attachTactics } from '../src/game/tactics.js';
import { loadData } from './helpers/sim-harness.mjs';

const json = (f) => JSON.parse(fs.readFileSync(new URL(`../${f}`, import.meta.url)));
const T = loadData().T, TEAMS = json('data/teams.json'); attachTactics(T, json('data/tactics.json')); const N = leagueNorms(T, TEAMS);
const D = { leagues: json('data/manager/1990/leagues.json'), clubs: json('data/manager/1990/clubs.json'), players: json('data/manager/1990/players.json') };
const start = (clubId = 'eng-leeds', seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };

test('a star has one trait, his best thing, and only that one goes beyond the scale', () => {
  const p = { num: 9, pos: 'FW', shooting: 9.2, dribbling: 8.6, passing: 7, speed: 8, heading: 7, tackling: 3, keeping: 1 };
  const t = traitOf(p); assert.equal(t.id, 'killer');
  assert.equal(boostedAttr(p, 'shooting'), 11.2); assert.equal(boostedAttr(p, 'dribbling'), 8.6);
  assert.ok(isStar({ ...p, shooting: 11.2 })); assert.ok(!isStar(p));
  assert.equal(traitOf({ ...p, shooting: 8, dribbling: 8 }), null); assert.equal(traitOf({ ...p, pos: 'GK' })?.id, undefined);
  for (const q of TRAITS) assert.ok(q.from + q.add > 10);
});
test('stars are few: a treat in the big sides, not in every one', () => {
  const { c: cr, w } = start(), by = D.clubs.clubs.map((c) => starsOf(S.clubTeam(cr, w, c.id).players).length), all = by.reduce((a, b) => a + b, 0);
  assert.ok(all > 60 && all < 250, `${all}`); assert.ok(by.filter((n) => !n).length > by.length / 2);
});
test('every side has its own style, the same each time, and the CPU mostly plays it', () => {
  const ids = T.tactics.presets.map((p) => p.id), n = {}; let own = 0, tot = 0;
  for (const t of TEAMS.teams) {
    const s = styleOf(T, t, N); assert.equal(styleOf(T, t, N), s); n[ids[s]] = (n[ids[s]] || 0) + 1;
    for (const o of TEAMS.teams.slice(0, 12)) if (o !== t) { tot++; if (autoTactic(T, t, o, { norms: N }).rec.preset === s) own++; }
  }
  assert.ok(Object.keys(n).length >= 6, JSON.stringify(n)); assert.ok(Math.max(...Object.values(n)) < TEAMS.teams.length * 0.4, JSON.stringify(n)); assert.ok(own / tot > 0.75, `${own / tot}`);
});
test('grounds: the same for the same club, varied among them, bigger with more seats', () => {
  const st = D.clubs.clubs.map((c) => stadiumOf({ ...c, club: c.id })), kinds = new Set(st.map((s) => s.kind)), mows = new Set(st.map((s) => s.mow));
  assert.ok(kinds.size >= 4 && mows.size === MOW.length);
  assert.deepEqual(stadiumOf({ club: 'x' }, { seats: 50000 }), stadiumOf({ club: 'x' }, { seats: 50000 }));
  assert.equal(stadiumOf({ club: 'x' }, { seats: 5000 }).kind, KIND.RAIL); assert.ok(stadiumOf({ club: 'x' }, { seats: 60000 }).kind >= KIND.STAND);
  for (const s of st) { const m = stadiumMargin(s); assert.ok(m.side >= 0 && m.top >= 0 && m.bottom >= 0); assert.ok(groundText(s).endsWith('GRASS')); }
});

test('several careers live side by side; the old one becomes place 1', async () => {
  const be = memoryBackend(), sum = (c) => ({ name: c.user.club }), a = start('eng-leeds').c, b = start('esp-cadiz').c;
  await createStore(be).save(a);                                                     // saved by an older version
  const st = createSlots(be, sum); let l = await st.list();
  assert.equal(l.rows.length, SLOTS); assert.equal(l.last, 1); assert.equal(l.rows[0].name, 'eng-leeds'); assert.equal(l.rows[1], null);
  await Promise.all([st.save(3, b), st.save(1, a)]); await st.save(3, b);
  l = await createSlots(be, sum).list(); assert.equal(l.last, 3); assert.equal(l.rows[2].name, 'esp-cadiz');
  assert.equal((await st.load(3)).user.club, 'esp-cadiz'); assert.equal((await st.load(1)).user.club, 'eng-leeds');
  await st.del(3); l = await st.list(); assert.equal(l.rows[2], null); assert.equal(l.last, 1); assert.equal(await st.load(3), null);
});
const tac = new Map(), mem = { getItem: (k) => tac.get(k) ?? null, setItem: (k, v) => tac.set(k, v), removeItem: (k) => tac.delete(k) };
function screens(be) {
  const m = { screen: 'play', prev: [], sel: 0, t: 0 }, env = { mgrData: async () => D, mgrBackend: () => be, tacticStorage: () => mem, mgrSeed: () => 7, actions: () => {}, ui: () => [11, 12], tactics: () => null };
  const ms = createManagerScreens({ m, env, go: (s) => { m.screen = s; }, drawItems: () => {}, hintLine: () => {}, keysOf: () => ['ENTER', 'ESC'], U: () => [11, 12], playMatch: () => {}, editTactic: () => {} });
  return { m, ms };
}
const until = async (f) => { for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 5)); assert.ok(f()); };
function rig(ms, m, mode, W, H) {
  const L = createLayer(W, H), ui = createUI({ mode }); let tick = 0;
  const draw = () => { const s = ms.v2Screen(); L.clear(); ui.frame(L, tick++, { device: 'key', mode }); s.draw(ui, { mode, layer: L, device: 'key' }); ui.end(); return s; };
  return { ui, draw, fire: (id) => { draw(); assert.ok(ui.rect(id), `${id} ${mode}`); ui.focus(id); draw(); ui.event({ kind: 'key', type: 'fire' }); draw(); } };
}
test('the entry screen: start three, go back to the first, delete one; each keeps its own tactic', async () => {
  const be = memoryBackend(), { m, ms } = screens(be); await ms.ensureData();
  for (const id of ['eng-leeds', 'esp-cadiz', 'eng-luton']) { ms.open(); await until(() => ms.slots); if (ms.pick) await until(() => ms.saved); ms.startCareer(id); ms.simulate(); }
  await until(() => ms.slots?.[2]); assert.equal(ms.slot, 3);
  const code = ms.career.codes[ms.career.user.club]; mem.setItem(`su.tac.${code}`, 'LUTON'); ms.open(); await until(() => ms.saved);
  const { draw, fire, ui } = rig(ms, m, 'full', 960, 540); draw(); assert.ok(ui.rect('en:slot:1') && ui.rect('en:slot:3') && !ui.rect('en:slot:4'));
  fire('en:slot:1'); await until(() => ms.saved?.user.club === 'eng-leeds'); fire('en:continue');
  assert.equal(ms.career.user.club, 'eng-leeds'); assert.equal(ms.slot, 1); mem.setItem(`su.tac.${code}`, 'CHANGED');
  ms.open(); await until(() => ms.saved); fire('en:slot:3'); await until(() => ms.saved?.user.club === 'eng-luton'); fire('en:continue');
  assert.equal(mem.getItem(`su.tac.${code}`), 'LUTON');
  ms.open(); await until(() => ms.saved); await ms.v2Screen() && rig(ms, m, 'compact', 426, 197).draw();
});

test('the rival report: what the match will use, for any rival; without scouts only what everybody sees', () => {
  const { c, w } = start(); for (let i = 0; i < 9; i++) { S.simulateUserMatch(c, w); c.board.conf = 80; }
  for (let i = 0; i < 4; i++) {
    const f = S.nextUserFixture(c), d = rivalDossier(T, c, w, f, { norms: N }), id = f.userSide ? f.home : f.away;
    assert.equal(d.id, id); assert.ok(STYLE_TEXT[d.style.id]); assert.equal(d.lines.length, 4);
    assert.equal(d.style.preset, autoTactic(T, S.clubTeam(c, w, id), S.userTeam(c, w), { norms: N }).rec.preset);
    assert.ok(d.lines.every((l) => l.his > 2 && l.his <= 10 && l.ours > 2 && l.ours <= 10)); assert.ok(d.best.f - d.best.a >= d.all.at(-1).f - d.all.at(-1).a);
    assert.ok(d.last.length <= 5 && clubLast(c, id, 3).length <= 3); assert.equal(d.now, null);
    const staff = c.scout.staff; c.scout.staff = []; const q = rivalDossier(T, c, w, f, { norms: N }); assert.ok(!q.full && !q.style && !q.best && q.ground); c.scout.staff = staff;
    S.simulateUserMatch(c, w); c.board.conf = 80;
  }
});
test('the report screen draws in both sizes', async () => {
  const { m, ms } = screens(memoryBackend()); await ms.ensureData(); ms.startCareer('eng-leeds'); for (let i = 0; i < 4; i++) ms.simulate();
  for (const [mode, W, H] of [['full', 960, 540], ['full', 640, 360], ['compact', 480, 270]]) {
    const r = rig(ms, m, mode, W, H); m.screen = 'mgrhub'; r.fire('hub:rival'); assert.equal(m.screen, 'mgrrival'); r.fire('rv:back'); assert.equal(m.screen, 'mgrhub');
  }
});
