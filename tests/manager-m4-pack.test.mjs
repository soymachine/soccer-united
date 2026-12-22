// U20 M4 stream C — compact career saves (manager/pack.js) and the 1990 birth-date fix
// (tools/data/manager/birth-overrides.json, build.mjs validateAges, birth-patch.mjs).
// node --test, no frameworks. Real data (data/manager/1990).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as S from '../src/game/manager/season.js';
import { careerWorld, emptyPeople } from '../src/game/manager/people.js';
import { packCareer, unpackCareer, isPacked, prunableIds, PACK_FORMAT, _codec } from '../src/game/manager/pack.js';
import { validateAges, AGE_RANGE, birthOverrideFor } from '../tools/data/manager/build.mjs';
import { rerate } from '../tools/data/manager/birth-patch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const play = (c, w, n = Infinity) => { for (let i = 0; i < n && !c.finished; i++) S.simulateUserMatch(c, w); return c; };
// U20 M4-I: season.js now runs the transfer market, which changes the results; the measuring manager is
// kept in the job (board confidence floored at 50, as tools/qa/u20-cpu-measure.mjs does) so the runs last.
const keep = (c, w, n = Infinity) => { for (let i = 0; i < n && !c.finished; i++) { S.simulateUserMatch(c, w); if (c.board && c.board.conf < 50) c.board.conf = 50; } return c; };
const jclone = (x) => JSON.parse(JSON.stringify(x));
const roundTrip = (c) => unpackCareer(JSON.parse(JSON.stringify(packCareer(c))));
/** The career as JSON with the prune rule applied (what unpack(pack(c)) must equal). */
function pruned(c) {
  const ids = prunableIds(c), e = jclone(c);
  if (e.people) {
    e.people.add = e.people.add.filter((r) => !ids.has(r.id));
    for (const id of ids) delete e.people.p[id];
  }
  return e;
}
/** World player records by id (the runtime `data` link dropped). */
const records = (w) => new Map([...w.playerById].map(([id, p]) => [id, jclone(p)]));

// One career run shared by the tests: Luton seed 7 (the M4 contract's measuring career), 5 seasons.
const LUTON = (() => {
  let w = careerWorld(DATA, emptyPeople());
  let c = S.createCareer(w, { clubId: 'eng-luton', seed: 7 });
  w = S.prepareCareer(c, DATA);   // as the game does (U61: fills the reserves)
  const ends = [], starts = [];
  for (let s = 1; s <= 5; s++) {
    keep(c, w);
    ends.push({ c: jclone(c), raw: JSON.stringify(c).length });
    const r = S.advanceSeason(c, w, DATA);
    if (!r) break;
    ({ career: c, world: w } = r);
    starts.push(jclone(c));
  }
  return { ends, starts };
})();

test('codec: varints, zigzag, fixed symbols and front-coded ids round-trip', () => {
  const { Writer, Reader, packIds, unpackIds, ALPHA } = _codec;
  assert.equal(ALPHA.length, 92);
  assert.ok(!/["\\\s]/.test(ALPHA), 'nothing JSON must escape');
  const nums = [0, 1, 45, 46, 47, 2115, 2116, 97335, 97336, 4477455, 2 ** 40 + 3];
  const w = new Writer();
  for (const n of nums) { w.u(n); w.i(n ? -n : 0); w.i(n); }
  for (let v = 0; v < 92; v++) w.f(v);
  w.str('Ñandú "x" \\ ok');
  const r = new Reader(w.done());
  for (const n of nums) { assert.equal(r.u(), n); assert.equal(r.i(), n ? -n : 0); assert.equal(r.i(), n); }
  for (let v = 0; v < 92; v++) assert.equal(r.f(), v);
  assert.equal(r.str(), 'Ñandú "x" \\ ok');
  const ids = ['p1990-0001', 'p1990-0002', 'p1990-0010', 'y1991-eng-luton-0', 'y1991-eng-luton-10', 'y1991-eng-luton-9', '', 'x'];
  assert.deepEqual(unpackIds(packIds(ids)), ids);
  // a damaged stream throws (the loader turns that into "no save")
  assert.throws(() => new Reader('').u(), /bad stream/);
  assert.throws(() => new Reader('a').f() && new Reader('').f(), /bad stream/);
  assert.throws(() => new Reader(ALPHA[5] + 'ab').str(), /bad stream/);
  const p = JSON.parse(JSON.stringify(packCareer(LUTON.starts[1])));
  p.people.e = p.people.e.slice(0, 100);
  assert.throws(() => unpackCareer(p), /bad stream/);
});

test('isPacked / unpackCareer leave v1 / v2 saves alone', () => {
  const c = LUTON.starts[0];
  assert.equal(isPacked(c), false);
  assert.equal(isPacked(null), false);
  assert.equal(unpackCareer(c), c, 'a v2 career comes back as the same object');
  const p = packCareer(c);
  assert.equal(p.pk, PACK_FORMAT);
  assert.ok(isPacked(JSON.parse(JSON.stringify(p))));
});

test('Luton seed 7, 5 seasons: exact round trip, sizes and times within the M4 targets', () => {
  // U20 M4-I: with the market wired in, c.mkt (≈ 20–48 kB verbatim, mostly the season's moves c.mkt.tx) is
  // replaced every season, not accumulated: the growth target is checked without it (sizes[] keep it).
  const sizes = [], noMkt = [];
  for (const [i, { c, raw }] of LUTON.ends.entries()) {
    const t0 = performance.now();
    const txt = JSON.stringify(packCareer(c));
    const t1 = performance.now();
    const u = unpackCareer(JSON.parse(txt));
    const t2 = performance.now();
    assert.deepStrictEqual(u, pruned(c), `season ${i + 1} end`);
    assert.ok(t2 - t0 <= 100, `pack + unpack ${Math.round(t2 - t0)} ms`);
    sizes.push(txt.length);
    noMkt.push(txt.length - JSON.stringify(c.mkt || null).length);
    assert.ok(txt.length < raw / 3, `season ${i + 1}: ${txt.length} vs ${raw}`);
    // the fixtures are regenerated, not stored
    assert.ok(JSON.parse(txt).leagues.every((l) => !('rounds' in l) && !('weeks' in l) && typeof l.r === 'string'));
  }
  for (const c of LUTON.starts) assert.deepStrictEqual(roundTrip(c), pruned(c), `season ${c.season} start`);
  assert.equal(sizes.length, 5);
  // U65: 60000 -> 75000: potentials in tenths that move with the seasons (measured 68.6 K in the second, 268 K after five)
  assert.ok(sizes[0] <= 150000, `after season 1: ${sizes[0]}`);
  for (let i = 1; i < sizes.length; i++) assert.ok(noMkt[i] - noMkt[i - 1] <= 75000, `growth season ${i + 1}: ${noMkt[i] - noMkt[i - 1]}`);
  assert.ok(sizes[4] <= 450000, `after season 5: ${sizes[4]}`);
});

test('an unpacked career builds the same world and keeps playing identically (mid-season and across NEXT SEASON)', () => {
  let c0 = jclone(LUTON.starts[1]);                         // 1992-93, a real overlay and youth
  let w0 = careerWorld(DATA, c0.people, c0.year);
  keep(c0, w0, 12);
  let c1 = roundTrip(c0);
  let w1 = careerWorld(DATA, c1.people, c1.year);
  assert.deepStrictEqual(records(w1), records(w0));
  keep(c0, w0, 10); keep(c1, w1, 10);
  assert.deepStrictEqual(jclone(c1), jclone(c0), 'ten more matchdays');
  keep(c0, w0); keep(c1, w1);
  ({ career: c0, world: w0 } = S.advanceSeason(c0, w0, DATA));
  ({ career: c1, world: w1 } = S.advanceSeason(c1, w1, DATA));
  assert.deepStrictEqual(jclone(c1), jclone(c0), 'the next season');
  assert.deepStrictEqual(records(w1), records(w0));
});

test('prune: retired youth go unless referenced; the rest of a long career still plays identically', () => {
  // Liverpool seed 7 reaches retired youth from the 6th season (free agents for two seasons)
  // U20 M4-R: the manager is kept in the job (board confidence floored) so every season is played whatever
  // the results: the trajectory changes with every market rule (Liverpool were sacked in 1995 with retention)
  const play = (c, w) => { while (!c.finished) { S.simulateUserMatch(c, w); if (c.board && c.board.conf < 50) c.board.conf = 50; } return c; };
  let w = careerWorld(DATA, emptyPeople());
  let c = S.createCareer(w, { clubId: 'eng-liverpool', seed: 7 });
  w = S.prepareCareer(c, DATA);   // as the game does (U61: fills the reserves)
  // (U20 M4-R: 6 seasons — with retention the 5-season career left a single prunable id, the test needs two)
  for (let s = 0; s < 6; s++) { play(c, w); ({ career: c, world: w } = S.advanceSeason(c, w, DATA)); }
  const ids = prunableIds(c);
  assert.ok(ids.size >= 2, 'some retired youth');
  for (const id of ids) assert.ok(c.people.p[id].ret && c.people.add.some((r) => r.id === id));
  const u = roundTrip(c);
  assert.deepStrictEqual(u, pruned(c));
  for (const id of ids) assert.ok(!(id in u.people.p) && !u.people.add.some((r) => r.id === id));
  // retired data players keep their marker
  const retData = Object.keys(c.people.p).filter((id) => c.people.p[id].ret && id.startsWith('p1990-'));
  assert.ok(retData.length > 100);
  for (const id of retData) assert.deepStrictEqual(u.people.p[id], c.people.p[id]);
  // the same world records, pruned players aside
  const w1 = careerWorld(DATA, u.people, u.year);
  const r0 = records(w), r1 = records(w1);
  for (const id of ids) { assert.ok(r0.get(id).retired); r0.delete(id); }
  assert.deepStrictEqual(r1, r0);
  // a season on both: the packed forms agree (pack prunes the original the same way)
  play(c, w); play(u, w1);
  const a = S.advanceSeason(c, w, DATA), b = S.advanceSeason(u, w1, DATA);
  assert.equal(JSON.stringify(packCareer(b.career)), JSON.stringify(packCareer(a.career)));

  // a reference anywhere outside the overlay keeps the record (here a market move and a talks key)
  const [keep, keep2] = [...ids];
  const c2 = jclone(c);
  c2.mkt = { y: c2.year, tx: [{ w: 0, id: keep, from: null, to: 'eng-luton', fee: 0, t: 'free' }], listed: {}, neg: {}, inbox: [], cpu: {}, last: -1 };
  c2.people.talks = { [keep2]: 1 };
  const ids2 = prunableIds(c2);
  assert.ok(!ids2.has(keep) && !ids2.has(keep2) && ids2.size === ids.size - 2);
  const u2 = roundTrip(c2);
  assert.deepStrictEqual(u2, pruned(c2));
  assert.ok(u2.people.add.some((r) => r.id === keep) && u2.people.p[keep2]);
});

test('unknown and odd fields survive verbatim (M4 market, loans, future fields)', () => {
  const c = jclone(LUTON.starts[2]);
  const [a, b] = Object.keys(c.people.p).filter((id) => !c.people.p[id].ret);
  c.people.p[a].ln = { from: 'eng-liverpool', y: c.year };        // a loan (stream A)
  c.people.p[a].club = 'eng-luton';
  c.people.p[b].a = [5, 200, 30, 40, 50, 60, 70, 80, 90, 100];       // out of the packed range
  c.people.p[b].k = { until: c.year + 1, wage: 1000, bonus: 5 };     // extra key in k
  c.people.p['x-odd'] = 'not an object';
  c.people.add[0].value = 12345;                                     // a field youth records do not have
  c.people.add[1].look = { ...c.people.add[1].look, extra: 1 };
  c.people.add[2].birth = '1975-7-1';                                // not YYYY-MM-DD
  c.people.add[3].short = 'SOMETHING ELSE';
  c.people.add.push({ id: 'y-odd', weird: [1, 2] }, 42);
  c.mkt = { y: c.year, tx: [], listed: { [a]: 1 }, neg: {}, inbox: [], cpu: { 'eng-luton': 1e6 }, last: 3 };
  c.leagues[0].extra = { note: 'kept' };
  c.leagues[1].res[0][0] = { s: [1, 0], g: [[0, a, 12]], xg: 1.2 };  // an unknown result field: league res verbatim
  c.leagues[2].rounds = c.leagues[2].rounds.slice().reverse();       // not the generator's: rounds kept verbatim
  c.futureField = { deep: [1, { x: null }] };
  const p = JSON.parse(JSON.stringify(packCareer(c)));
  assert.ok('res' in p.leagues[1] && !('r' in p.leagues[1]));
  assert.ok('rounds' in p.leagues[2] && 'r' in p.leagues[2]);
  assert.deepStrictEqual(unpackCareer(p), pruned(c));
});

test('player-id strings with odd characters and negative / large numbers survive', () => {
  const c = jclone(LUTON.starts[0]);
  const id = Object.keys(c.people.p)[0];
  c.people.p['p "quoted" \\ ñ'] = { k: { until: 1850, wage: 2 ** 40 }, pot: 0, fa: 1700, club: null, lc: 'nowhere' };
  c.people.p[id] = { ...c.people.p[id], pot: 9 };
  c.leagues[0].res[3][1] = { s: [0, 0], g: [[1, null, 0], [0, 'p "quoted" \\ ñ', 130, 1]], u: 1 };
  assert.deepStrictEqual(roundTrip(c), pruned(c));
});

// ---------------------------------------------------------------------------
// Data: the 5 impossible birth dates (M3 leftover)
// ---------------------------------------------------------------------------
const rd1 = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990-r1', f), 'utf8'));
const R1 = { leagues: rd1('leagues.json'), clubs: rd1('clubs.json'), players: rd1('players.json') };   // U61: the archived data these checks were written for (older saves still use it)
const OVR = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/data/manager/birth-overrides.json'), 'utf8'));
const FIXED = Object.entries(OVR).filter(([k]) => k !== '_doc');

test('every 1990 player is 15..42 in the data year; the overrides are applied', () => {
  assert.deepEqual(validateAges(R1.players.players, 1990), []);
  assert.deepEqual(validateAges(DATA.players.players, 1990), []);
  assert.deepEqual(AGE_RANGE, { min: 15, max: 42 });
  assert.equal(FIXED.length, 5);
  const byId = new Map(R1.players.players.map((p) => [p.id, p]));
  for (const [key, ov] of FIXED) {
    const p = byId.get(ov.id);
    if (ov.drop) { assert.ok(!p, `${ov.id} (duplicate) removed`); continue; }   // U21
    assert.ok(p, ov.id);
    if (ov.heightCm != null) assert.equal(p.heightCm, ov.heightCm);
    assert.equal(p.birth, ov.birth);
    assert.equal(p.src.birth, 'override');
    assert.equal(ov.note, `${p.name} (${p.club})`, 'note = shipped name (club)');
    assert.equal(birthOverrideFor(OVR, /^Q\d+$/.test(key) ? key : null, p.club, p.name), ov);
  }
  // a bad age is caught
  assert.equal(validateAges([{ id: 'x', club: 'y', birth: '1997-07-01' }, { id: 'z', birth: '1900-01-01' }, { id: 'w', birth: 'n/a' }], 1990).length, 3);
});

test('only the 5 overridden records differ from the committed players.json (when it still has the old dates)', (t) => {
  let head;
  try { head = JSON.parse(execFileSync('git', ['show', 'HEAD:data/manager/1990-r1/players.json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 })); } catch { t.skip('no git HEAD'); return; }
  const dropped = new Set(FIXED.filter(([, ov]) => ov.drop).map(([, ov]) => ov.id));   // U21: duplicates removed
  const now = R1.players.players, before = head.players.filter((p) => !dropped.has(p.id));
  assert.equal(now.length, before.length);
  for (const id of dropped) assert.ok(!now.some((p) => p.id === id), `${id} removed`);
  assert.deepEqual({ ...R1.players, players: null }, { ...head, players: null });
  const ids = new Set(FIXED.map(([, ov]) => ov.id));
  const clubs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990-r1/clubs.json'), 'utf8')).clubs;
  const leagueOf = new Map(clubs.map((c) => [c.id, c.league]));
  for (let i = 0; i < now.length; i++) {
    const a = now[i], b = before[i];
    assert.equal(a.id, b.id);
    if (!ids.has(a.id)) { assert.deepStrictEqual(a, b, a.id); continue; }
    // the record may change only in birth and what the build derives from the age
    // (U21: plus the height, look.height and src.height when the override carries a heightCm)
    const hOv = FIXED.find(([, o]) => o.id === a.id)?.[1].heightCm != null;
    const keep = (p) => {
      const { birth, attrs, potential, contract, value, src, ...rest } = p; const { birth: sb, ...srest } = src;
      if (hOv) { delete rest.heightCm; rest.look = { ...rest.look, height: null }; delete srest.height; }
      return { ...rest, src: srest };
    };
    assert.deepStrictEqual(keep(a), keep(b), a.id);
    assert.deepStrictEqual(Object.keys(a), Object.keys(b), 'key order kept');
    if (b.src.birth !== 'override') {
      // birth-patch.mjs re-rates the old record to exactly the committed new one
      const [key, ov] = FIXED.find(([, o]) => o.id === a.id);
      assert.deepStrictEqual(rerate(b, key, ov, { year: 1990, league: leagueOf.get(b.club) }).rec, a);
    }
  }
  // the text keeps build.mjs's one-record-per-line format
  const txt = fs.readFileSync(path.join(ROOT, 'data/manager/1990-r1/players.json'), 'utf8');
  assert.equal(txt.split('\n').length, now.length + 3);
});
