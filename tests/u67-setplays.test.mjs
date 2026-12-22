// U67 (D-U67-1..2): the set plays drawn on the board (zones.js SETS, ai/setdraw.js, setplays.js, view/set-board.js) and
// the CPU's own drawings (cpu-plan.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TM from '../src/game/tactics.js';
import * as Z from '../src/game/zones.js';
import { SETPLAYS, applySet, setOf, setAdvice, clearSet } from '../src/game/setplays.js';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, hashState as hash } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { award } from '../src/game/rules.js';
import { attackSign, attackGoalY, ownGoalY } from '../src/game/common.js';
import { CX, WIDTH } from '../src/game/pitch.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { wrapApi } from '../src/game/view/tactics-api.js';
import { createSquad, loadSavedTactic } from '../src/game/view/squad.js';
import { createSquadUi } from '../src/game/view/squad-ui.js';
import { setLayout } from '../src/game/view/set-board.js';
import { createUI } from '../src/game/ui/runtime.js';
import { createLayer } from '../src/engine/render/font.js';

const { T, teams } = loadData();
if (!T.tacRt) TM.attachTactics(T, JSON.parse(fs.readFileSync(`${ROOT}/data/tactics.json`, 'utf8')));
const api = wrapApi(T, TM), team = teams.teams.find((t) => t.code === 'BRA');
const flat = (k, a) => ({ heading: k % 7, passing: (k * 3) % 8, shooting: (k * 5) % 9, speed: 5, tackling: 5, positioning: 5 }[a]);
const make = (zones, o = {}) => createMatch(matchSetup(teams, { seed: 5, home: 0, away: 1, humans: [null, null], halfLength_s: 90, T, auto: [true, true], cpuPlan: false, zones, ...o }));
const plan = (...l) => { const z = Z.emptyZones(); for (const [kind, i] of l) applySet(z, kind, i, flat); return z; };

test('set plays: every plan is valid, has ten men, is recognised; bad data is refused; an old drawing is upgraded', () => {
  for (let kind = 0; kind < 4; kind++) SETPLAYS[kind].forEach((s, i) => {
    const z = plan([kind, i]); assert.equal(s.pts.length, 10, s.name); assert.ok(Z.validateZones(z), s.name);
    assert.equal(setOf(z, kind), i); assert.ok(Z.hasSet(z, kind) && !Z.hasSpots(z)); assert.ok(setAdvice(z, kind, flat, (k) => `P${k}`).length);
    for (let a = 0; a < 10; a++) for (let b = 0; b < a; b++) if (s.pts[a][2] !== 2) assert.ok(Math.hypot(s.pts[a][0] - s.pts[b][0], s.pts[a][1] - s.pts[b][1]) >= 1.5, `${s.name}: two men on one spot`);
    if (!(kind & 1)) assert.equal(s.pts.filter((p) => p[2] === 1).length, 1); assert.ok(!Z.hasZones(clearSet(z, kind)));
  });
  const z = plan([0, 0]), bad = (f) => { const c = z.slice(); f(c); return !Z.validateZones(c); };
  assert.ok(bad((c) => { c[Z.setAt(0, 1)] = 200; })); assert.ok(bad((c) => { c[Z.setAt(0, 1) + 2] = 2; })); assert.ok(bad((c) => { c[Z.setAt(0, 0)] = 5; c[Z.setAt(0, 0) + 1] = 5; }));
  assert.ok(bad((c) => { for (const k of [1, 2]) c[Z.setAt(0, k) + 2] = 1; }), 'one taker');
  const old = Z.emptyZones().slice(0, Z.ZP); old[Z.ZF] = 0;
  assert.equal(Z.makeZones(old).length, Z.ZN); assert.ok(Z.validateZones(Z.upgradeZones(old)));
});

/** Award a restart and run it until just before the kick; → the state at that moment. */
function stage(st, kind, by, x, y) {
  const sim = createSim(T), inp = [null, null];
  for (let i = 0; i < 400; i++) sim.step(st, inp);
  while (st.phase !== 'play') sim.step(st, inp);
  // the play was already at that end, as when a corner or a foul comes out of an attack
  const gy = attackGoalY(by, st.half), sg = attackSign(by, st.half);
  for (const p of st.players) if (p.id % 11) { p.y = gy - sg * (8 + (p.id * 7) % 38); p.x = 12 + (p.id * 13) % 78; }
  award(sim, st, kind, by, x, y);
  let last = null;
  for (let i = 0; i < 1200 && st.phase === kind; i++) { last = st.players.map((p) => ({ x: p.x, y: p.y, off: p.sentOff })); sim.step(st, inp); }
  assert.notEqual(st.phase, kind, 'the kick was taken'); return last;
}

test('corner and free kick: the men are where they were drawn, mirrored on the left, in either direction', () => {
  for (const kind of [Z.CK_FOR, Z.FK_FOR]) for (const by of [0, 1]) for (const right of [true, false]) {
    const z = plan([kind, 0], [kind + 1, 0]), st = make([z, z]), sg = attackSign(by, st.half), gy = attackGoalY(by, st.half), R = right === (sg < 0);
    const at = stage(st, kind === 0 ? 'corner' : 'freekick', by, kind === 0 ? (R ? WIDTH - 0.3 : 0.3) : CX + (R ? 14 : -14), kind === 0 ? gy - sg * 0.3 : gy - sg * 26);
    let near = 0, n = 0;
    for (let k = 1; k < 11; k++) {
      const v = Z.getSet(z, kind, k), p = at[by * 11 + k]; if (v.job === 1 || v.d > 30) continue;
      const ax = (right ? 1 : -1) * (v.x - Z.SW / 2), x = CX + (sg < 0 ? ax : -ax), y = gy - sg * v.d;
      n++; if (Math.hypot(p.x - x, p.y - y) < 3) near++;
    }
    assert.ok(near >= n - 2, `kind ${kind} by ${by} ${right ? 'right' : 'left'}: ${near} of ${n} on their spots`);
    // the defenders: nobody inside 9 m of the ball, the men of a zone on it
    const own = ownGoalY(1 - by, st.half); let zn = 0, zg = 0;
    for (let k = 1; k < 11; k++) { const v = Z.getSet(z, kind + 1, k), p = at[(1 - by) * 11 + k]; if (v.job || v.d > 30) continue; zn++; if (Math.abs(Math.abs(p.y - own) - v.d) < 3) zg++; }
    assert.ok(zg >= zn - 1, `defenders ${zg} of ${zn}`);
  }
});

test('the drawn taker takes it, man markers stand by a man, the wall is the drawn one', () => {
  const z = plan([0, 1], [1, 1]), st = make([z, z]), gy = attackGoalY(0, st.half), sg = attackSign(0, st.half);
  let who = -1; for (let k = 1; k < 11; k++) if (Z.getSet(z, 0, k).job === 1) who = k;
  const sim = createSim(T); for (let i = 0; i < 300; i++) sim.step(st, [null, null]);
  while (st.phase !== 'play') sim.step(st, [null, null]);
  st.players[who].x = CX; st.players[who].y = gy - sg * 25;
  award(sim, st, 'corner', 0, WIDTH - 0.3, gy - sg * 0.3); assert.equal(st.restart.takerId, who);
  const at = stage(make([z, z]), 'corner', 0, WIDTH - 0.3, gy - sg * 0.3); let ok = 0;
  for (let k = 1; k < 11; k++) if (Z.getSet(z, 1, k).job === 1) { const p = at[11 + k]; let d = 1e9; for (let j = 1; j < 11; j++) d = Math.min(d, Math.hypot(p.x - at[j].x, p.y - at[j].y)); if (d < 3.5) ok++; }
  assert.ok(ok >= 5, `${ok} markers by a man`);
  const w = plan([3, 1]), s2 = make([null, w]), sm = createSim(T); for (let i = 0; i < 300; i++) sm.step(s2, [null, null]); while (s2.phase !== 'play') sm.step(s2, [null, null]);
  award(sm, s2, 'freekick', 0, CX + 14, gy - sg * 24);
  let mask = 0; for (let k = 1; k < 11; k++) if (Z.getSet(w, 3, k).job === 2) mask |= 1 << (11 + k);
  assert.equal(s2.aux.fsMask & mask, mask, 'the drawn men are in it');
  let n = 0; for (let m = s2.aux.fsMask; m; m &= m - 1) n++;
  assert.ok(n >= T.gameplay.match.wallMin, `U73: filled up to ${T.gameplay.match.wallMin} (${n})`);
});

test('set plays travel: hash, codec; without a drawing nothing changes', () => {
  const z = plan([0, 2], [3, 3]), a = make([z, null]); assert.notEqual(hash(a), hash(make(null)));
  const back = make(null), dec = decodeFull(encodeFull(a), back) ?? back; assert.equal(hash(dec.state ?? dec), hash(a));
  assert.equal(hash(make([Z.emptyZones(), null])), hash(make(null)));
});

test('the CPU draws too: nothing on easy, shapes and four set plays above it; deterministic; a human side is left alone', () => {
  const seen = new Set();
  for (const a of teams.teams.slice(0, 20)) for (const d of ['easy', 'normal', 'hard']) {
    const r = TM.autoTactic(T, a, teams.teams[3], { difficulty: d, seed: 9 }), r2 = TM.autoTactic(T, a, teams.teams[3], { difficulty: d, seed: 9 });
    assert.deepEqual(r.zones, r2.zones);
    if (d === 'easy') { assert.equal(r.zones, null); continue; }
    assert.ok(Z.validateZones(r.zones)); for (let k = 0; k < 4; k++) assert.ok(Z.hasSet(r.zones, k)); assert.ok(Z.hasSpots(r.zones));
    seen.add([0, 1, 2, 3].map((k) => setOf(r.zones, k)).join());
  }
  assert.ok(seen.size >= 4, `different set plays: ${[...seen]}`);
  const s = matchSetup(teams, { seed: 5, home: 0, away: 1, humans: [0, null], halfLength_s: 90, T, auto: [false, true] }); assert.ok(!s.zones[0] && Z.hasZones(s.zones[1]));
});

function screen(mode = 'full') {
  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) }, out = [];
  const sq = createSquad({ T, api, env: {} });
  sq.open({ team, side: 0, label: 'YOU', form: '4-3-3', rec: api.makeTacRec(0), offside: true, kit: team.kits.home, mode: 'pre', onDone: (r) => out.push(r), onBack: () => out.push('back') });
  const v2 = createSquadUi({ sq, api, env: { storage } }), [w, h] = mode === 'full' ? [640, 360] : [480, 270], L = createLayer(w, h), ui = createUI({ mode });
  let tick = 0;
  const draw = () => { L.clear(); ui.frame(L, tick++, { device: 'mouse' }); v2.draw(ui, { mode }); ui.end(); };
  const ev = (e) => { const kind = e.x != null ? 'mouse' : 'key', r = ui.event({ kind, ...e }); if (!r.used) v2.event({ kind, ...e }, r); draw(); };
  const mid = (id) => { const r = ui.rect(id); assert.ok(r, `region ${id}`); return [(r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1]; };
  const click = (id) => { const [x, y] = mid(id); ev({ type: 'pdown', x, y }); ev({ type: 'pup', x, y }); ev({ type: 'tap', x, y }); };
  const drag = (id, x1, y1) => { const [x, y] = mid(id); ev({ type: 'pdown', x, y }); ev({ type: 'pmove', x: (x + x1) >> 1, y: (y + y1) >> 1 }); ev({ type: 'pmove', x: x1, y: y1 }); ev({ type: 'pup', x: x1, y: y1 }); };
  draw(); click('sq:pg:board'); click('tb:ph:2');
  return { sq, out, mem, storage, ev, click, drag, mid };
}
test('the SET PLAYS tab: plans, drag, swap, jobs, clear; PLAY carries it; an old save still loads', () => {
  for (const mode of ['full', 'compact']) {
    const s = screen(mode), z = () => s.sq.cfg.zones;
    s.click('tb:plan:inc'); assert.equal(setOf(z(), 0), 0);
    s.click('tb:set:1'); s.click('tb:plan:inc'); s.click('tb:plan:inc'); assert.equal(setOf(z(), 1), 1); assert.equal(setOf(z(), 0), 0);
    const [x, y] = s.mid('tb:t:4'), a = Z.getSet(z(), 1, 4), b = Z.getSet(z(), 1, 5);
    s.drag('tb:t:5', x, y); assert.deepEqual([Z.getSet(z(), 1, 5), Z.getSet(z(), 1, 4)], [a, b], `${mode}: they swap`);
    s.drag('tb:t:5', x + 40, y - 20); assert.notDeepEqual(Z.getSet(z(), 1, 5), a); assert.equal(setOf(z(), 1), -1);
    const j = Z.getSet(z(), 1, 5).job; s.click('tb:job:inc'); assert.notEqual(Z.getSet(z(), 1, 5).job, j);
    s.click('tb:sreset'); assert.equal(Z.getSet(z(), 1, 5), null);
    s.click('tb:sclear'); s.click('tb:sclear'); assert.ok(!Z.hasSet(z(), 1) && Z.hasSet(z(), 0));
    s.click('tb:ph:0'); s.click('tb:shape:inc'); assert.ok(Z.validateZones(z()));
    s.click('sq:pg:tactic'); s.click('sq:tc:formation:inc'); assert.ok(!Z.hasSpots(z()) && Z.hasSet(z(), 0), 'a new formation keeps the set plays');
    s.click('sq:play'); assert.ok(Z.hasSet(s.out[0].zones, 0));
    const rec = s.sq.cfg, save = { v: 1, preset: 0, rec: api.encodeTac(rec.rec), duty: rec.duty, lineup: rec.lineup, form: rec.form, zones: Z.applyShape(T, T.formations[rec.form].slots, Z.emptyZones(), 0, 0).slice(0, Z.ZP) };
    s.storage.setItem('su.tac.BRA', JSON.stringify(save)); assert.equal(loadSavedTactic(api, team, s.storage).zones.length, Z.ZN);
  }
  for (const lay of [{ mode: 'full', W: 640, y0: 36, yb: 345 }, { mode: 'full', W: 960, y0: 36, yb: 525 }, { mode: 'compact', W: 480, y0: 31, yb: 257 }, { mode: 'compact', W: 633, y0: 31, yb: 279 }]) {
    const P = setLayout(lay); for (const r of [P.board, P.ctl, P.adv]) assert.ok(r.x0 >= 0 && r.x1 < lay.W && r.y1 < lay.yb && r.x1 - r.x0 > 100 && r.y1 - r.y0 > 28, JSON.stringify([lay, r]));
    assert.ok(P.adv.y0 > P.board.y1 && P.ctl.x0 > P.board.x1);
  }
});
