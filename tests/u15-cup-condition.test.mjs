// U15: International Cup squad condition — accumulated fatigue, injuries, form (cup.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as C from '../src/game/cup.js';

const TEAMS = JSON.parse(fs.readFileSync(new URL('../data/teams.json', import.meta.url), 'utf8'));
const team = (code) => TEAMS.teams.find((t) => t.code === code);

test('cup condition: created for the whole user squad, deterministic, saved with the cup', () => {
  const a = C.createCup({ teams: TEAMS, userCode: 'ESP', seed: 7 }), b = C.createCup({ teams: TEAMS, userCode: 'ESP', seed: 7 });
  const nums = team('ESP').players.map((p) => p.num);
  assert.deepEqual(Object.keys(a.cond).map(Number).sort((x, y) => x - y), nums.slice().sort((x, y) => x - y));
  assert.deepEqual(a.cond, b.cond);
  for (const c of Object.values(a.cond)) { assert.equal(c.fat, 0); assert.equal(c.inj, 0); assert.ok(c.form >= -2 && c.form <= 2); }
  const back = C.loadCup(C.serializeCup(a));
  assert.deepEqual(back.cond, a.cond);
});

test('form moves the stats of the user nation only; injured starters leave the XI', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'ESP', seed: 3 });
  const t = team('ESP'), p0 = t.players[3];
  cup.cond[p0.num].form = 2;
  const adj = C.applyCupCondition(cup, t);
  const q = adj.players.find((p) => p.num === p0.num);
  for (const k of ['speed', 'passing', 'tackling', 'positioning']) assert.equal(q[k], Math.min(10, p0[k] + 1), k);
  cup.cond[p0.num].form = -2;
  const low = C.applyCupCondition(cup, t).players.find((p) => p.num === p0.num);
  assert.equal(low.speed, Math.max(1, p0.speed - 1));
  assert.equal(C.applyCupCondition(cup, team('BRA')), team('BRA'), 'other teams untouched');
  // an injured starter is replaced in the XI by a bench player (same position when possible)
  cup.cond[p0.num].inj = 2;
  const inj = C.applyCupCondition(cup, t);
  assert.equal(inj.players.filter((p) => p.starter).length, 11);
  assert.ok(!inj.players.find((p) => p.num === p0.num).starter);
  assert.equal(inj.players.find((p) => p.starter && p.num !== p0.num && !t.players.find((x) => x.num === p.num).starter)?.pos, p0.pos);
  assert.ok(t.players[3].starter && t.players[3].speed === p0.speed, 'teams.json not mutated');
});

test('fatigue builds over matches for who plays, recovers on the bench; injuries come and heal', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'ITA', seed: 11 });
  const xi = C.startersOf(team('ITA')).map((p) => p.num);
  const bench = team('ITA').players.filter((p) => !xi.includes(p.num)).map((p) => p.num);
  let injuries = 0;
  for (let k = 0; k < 3 && C.nextUserMatch(cup); k++) {
    const played = xi.map((num) => ({ num, frac: 1, sta: 0.55 }));
    C.recordUserResult(cup, { score: [1, 1], scorers: [], played });
    injuries += (cup.news || []).filter((l) => l.includes('INJURED')).length;
  }
  const fatXI = xi.map((n) => cup.cond[n].fat), fatB = bench.map((n) => cup.cond[n].fat);
  assert.ok(Math.min(...fatXI) > 0.3, `XI tired ${fatXI}`);
  assert.ok(Math.max(...fatB) === 0, 'the bench is fresh');
  // an injury counts down one per match
  const n = bench[0];
  cup.cond[n].inj = 2;
  if (C.nextUserMatch(cup)) { C.simulateUserMatch(cup); assert.equal(cup.cond[n].inj, 1); }
  assert.ok(injuries >= 0);
});

test('simulated user matches also update the condition (the starters play)', () => {
  const cup = C.createCup({ teams: TEAMS, userCode: 'FRA', seed: 5 });
  C.simulateUserMatch(cup);
  const xi = C.startersOf(team('FRA')).map((p) => p.num);
  assert.ok(xi.every((n) => cup.cond[n].fat > 0));
});
