// U63: staff.js — posts, facilities, training, individual plans, morale and talks.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as S from '../src/game/manager/season.js';
import * as K from '../src/game/manager/staff.js';
import { roleOf } from '../src/game/manager/transfer.js';
import { careerWorld } from '../src/game/manager/people.js';

const rd = (f) => JSON.parse(fs.readFileSync(new URL(`../data/manager/1990/${f}`, import.meta.url)));
const D = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const start = (clubId = 'eng-liverpool', seed = 7) => { const c = S.createCareer(careerWorld(D, null), { clubId, seed }); return { c, w: S.prepareCareer(c, D) }; };
const step = (c, w) => { S.simulateUserMatch(c, w); while (S.nextUserFixture(c)?.cup) S.simulateUserMatch(c, w); };   // U64: a matchday, then the cup ties due
const play = (c, w, n) => { for (let i = 0; i < n && !c.finished; i++) { step(c, w); c.board.conf = 80; } };

test('the club\'s own men and normal training are neutral; a career without c.club has no factors', () => {
  const { c } = start(); c.club.level.train = 1;
  assert.deepEqual(K.condFactors(c), { fat: 1, inj: 1, cure: 0, up: 1 });
  assert.equal(K.growFactor(c, { pos: 'GK' }), 1); assert.equal(K.moraleForm(60), 1);
  delete c.club; assert.equal(K.condFactors(c), null); assert.equal(K.growFactor(c, { pos: 'MF' }), 1);
});

test('hire, pay, dismiss; better men and harder training move the factors the right way', () => {
  const { c, w } = start();
  for (const [r] of K.ROLES) assert.ok(K.hireStaff(c, r, 1).ok);
  const f = K.condFactors(c); assert.ok(f.fat < 1 && f.inj < 1 && f.cure > 0 && f.up > 1);
  K.setPlan(c, 2); assert.ok(K.condFactors(c).fat > f.fat); K.setPlan(c, 0); assert.ok(K.condFactors(c).fat < f.fat);
  const bill = K.staffWages(c); assert.ok(bill > 0); play(c, w, 3);
  assert.ok(c.fin.season.staff < 0); assert.ok(K.fireStaff(c, 'doctor').ok); assert.ok(K.staffWages(c) < bill);
});

test('facilities: paid at once, one at a time, ready after the works; the level lasts', () => {
  const { c, w } = start(); c.fin.bal = 5e7;
  const q = K.levelQuote(c, w, 'youth'), l0 = c.club.level.youth, bal = c.fin.bal;
  assert.ok(S.upgradeUserClub(c, w, 'youth').ok); assert.equal(c.fin.bal, bal - q.cost); assert.equal(S.upgradeUserClub(c, w, 'train').reason, 'works');
  play(c, w, q.len); assert.equal(c.club.level.youth, l0 + 1); assert.equal(c.club.work, null);
});

test('an individual plan lifts that attribute at the season end', () => {
  const run = (on) => { const { c, w } = start(); const p = w.squadOf(c.user.club).filter((x) => x.pos !== 'GK' && x.tackling <= 7).sort((a, b) => (b.birth > a.birth ? 1 : -1))[0]; if (on) assert.ok(K.setFocus(c, p.id, 'tackling').ok);
    play(c, w, 60); const r = S.advanceSeason(c, w, D); return (r.career.people.p[p.id].a || [])[3]; };
  assert.ok(run(true) > run(false));
  const { c, w } = start(), sq = w.squadOf(c.user.club);
  for (let i = 0; i < 3; i++) K.setFocus(c, sq[i].id, 'speed'); assert.equal(K.setFocus(c, sq[3].id, 'speed').reason, 'full');
});

test('morale: a key man left out gets angry, talks, and a broken promise puts him on the list', () => {
  const { c, w } = start(), U = c.user.club, key = w.squadOf(U).find((p) => roleOf(w, U, p.id) === 'key' && p.pos !== 'GK');
  const out = (n) => { let r; for (let i = 0; i < n; i++) { c.md++; r = K.staffAfterMatch(c, w, { onIds: new Set(w.squadOf(U).map((p) => p.id).filter((id) => id !== key.id)), outIds: new Set(), outcome: 0 }); if (r.leave.length) break; } return r; };
  out(20); assert.ok(K.moraleOf(c, key.id) < K.STF.mor.low);
  c.club.talks = [{ id: key.id, md: c.md }]; assert.ok(S.answerUserTalk(c, w, key.id, 'promise').ok); assert.ok(c.club.vows[key.id]);
  assert.deepEqual(out(6).leave, [key.id]);
  c.club.talks = [{ id: key.id, md: c.md }]; assert.ok(S.answerUserTalk(c, w, key.id, 'list').ok); assert.ok(c.mkt.listed[key.id]);
});

test('an unanswered talk ends by itself; automatic line-ups make few complaints; save and load play on the same', () => {
  let { c, w } = start('eng-coventry'); c.club.talks = [{ id: w.squadOf(c.user.club)[0].id, md: 0 }];
  play(c, w, 5); assert.ok(!c.club.talks.some((t) => t.md === 0));
  play(c, w, 60); const r = S.advanceSeason(c, w, D); c = r.career; w = r.world; assert.ok(c.club && !c.club.talks.length);
  const c2 = S.loadCareer(S.serializeCareer(c)), w2 = S.prepareCareer(c2, D);
  play(c, w, 12); play(c2, w2, 12); assert.equal(S.serializeCareer(c2), S.serializeCareer(c));
});
