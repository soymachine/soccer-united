// U61 — who is in the first team, who in the reserves, who is left out (tools/data/manager/select.mjs), and the
// guards on the shipped data: at most 26 a club, nobody twice, no blocks of placeholder births. Invented names only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mergeDuplicates, selectSquad, samePerson, SELECT } from '../tools/data/manager/select.mjs';
import { validatePeople } from '../tools/data/manager/build.mjs';

let k = 0;
const rec = (name, o = {}) => ({ key: `k${String(k++).padStart(3, '0')}`, name, pos: 'MF', member: 'season', src: {}, ...o });
const NAMES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijkl'.split('').map((c, i) => `Tom ${c.toUpperCase()}orland${'abcdefghijklmnop'[i % 16]}${i}`);
const team = (n, apps) => Array.from({ length: n }, (_, i) => rec(NAMES[i], { apps: apps(i), pos: ['GK', 'DF', 'DF', 'MF', 'MF', 'FW'][i % 6], birthDate: `19${60 + (i % 9)}-0${1 + (i % 9)}-${10 + (i % 18)}` }));

test('the same man from two sources becomes one record that keeps the best facts', () => {
  const a = rec('Tom Bloggson', { birthDate: '1965-03-02', qid: 'x1', title: 'Tom Bloggson', apps: 3, member: 'season' });
  const b = rec('T. Bloggson', { apps: 20 });
  const c = rec('Bob Bloggson', { apps: 5 });
  const out = mergeDuplicates([b, a, c]);
  assert.equal(out.length, 2);
  const m = out.find((r) => r.birthDate);
  assert.equal(m.apps, 20);
  assert.equal(m.birthDate, '1965-03-02');
  assert.equal(samePerson(rec('Ann Smitson', { birthDate: '1970-01-01' }), rec('Ann Smitson', { birthDate: '1971-01-01' })), false);
  assert.equal(samePerson(rec('Ed Poe', { pos: 'GK' }), rec('Ed Poe', { pos: 'FW' })), false);
});

test('everybody with a league game is in; the ones without only fill up to 22; young ones go to the reserves', () => {
  const t = team(20, (i) => (i < 20 ? 38 - i : null));
  const kids = Array.from({ length: 10 }, (_, i) => rec(`Kid Young${NAMES[i].slice(4)}`, { apps: 0, birthDate: '1971-05-05' }));
  const old = rec('Gone Veteran', { apps: 0, birthDate: '1955-05-05' });
  const s = selectSquad([...t, ...kids, old], { year: 1990 });
  assert.ok(t.every((r) => s.first.includes(r)));
  assert.equal(s.first.length, SELECT.fill);
  assert.ok(s.reserves.length <= SELECT.reserves && s.reserves.length > 0);
  assert.ok(s.reserves.every((r) => kids.includes(r)));
  assert.equal(new Set([...s.first, ...s.reserves, ...s.out]).size, t.length + 11, 'everybody in exactly one list');
});

test('never more than 26: the fewest games go first and two keepers stay', () => {
  const t = team(34, (i) => 40 - i);
  for (const r of t) if (r.pos === 'GK') r.pos = 'DF';
  t[32].pos = 'GK'; t[33].pos = 'GK';
  const s = selectSquad(t, { year: 1990 });
  assert.equal(s.first.length, 26);
  assert.equal(s.first.filter((r) => r.pos === 'GK').length, 2);
});

test('validatePeople catches a man twice in a club, a squad over the cap and a block of equal births', () => {
  const p = (i, o = {}) => ({ id: `p${i}`, club: 'a', name: `N${i}`, short: `S${i}`, birth: `1965-07-${String(1 + (i % 28)).padStart(2, '0')}`, pos: 'DF', src: {}, ...o });
  const n = (l) => l.length;
  assert.equal(n(validatePeople([p(1), p(2)])), 0);
  assert.ok(n(validatePeople(Array.from({ length: 27 }, (_, i) => p(i)))) > 0);
  assert.ok(n(validatePeople([p(1), p(2, { name: 'N1' })])) > 0);
  assert.ok(n(validatePeople(Array.from({ length: 12 }, (_, i) => p(i, { birth: '1965-07-01', club: `c${i}` })))) > 0);
});

const DIR = new URL('../data/manager/1990/', import.meta.url);
test('shipped data: revision 2, 18–26 in the first team, reserves young, nobody twice', () => {
  const rd = (f) => JSON.parse(fs.readFileSync(new URL(f, DIR), 'utf8'));
  const L = rd('leagues.json'), C = rd('clubs.json').clubs, P = rd('players.json').players;
  assert.equal(L.rev, 2);
  assert.deepEqual(validatePeople(P), []);
  for (const c of C) {
    const first = P.filter((p) => p.club === c.id && !p.res), res = P.filter((p) => p.club === c.id && p.res);
    assert.ok(first.length >= 18 && first.length <= 26, `${c.id}: ${first.length}`);
    assert.ok(first.filter((p) => p.pos === 'GK').length >= 2, c.id);
    assert.ok(res.length <= SELECT.reserves, c.id);
    for (const p of res) assert.ok(1990 - +p.birth.slice(0, 4) <= SELECT.reserveAge, p.id);
  }
});
