// U66 (D-U66-5..8): spots and zones per phase (game/zones.js), what the match AI does with them, how they travel
// (state, hash, codec, room, saves), and the tactical board that draws them (view/tac-board.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TM from '../src/game/tactics.js';
import * as Z from '../src/game/zones.js';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, clone, copyInto, hashState as hash } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createShapePreview } from '../src/game/shape-preview.js';
import { attackSign, ownGoalY } from '../src/game/common.js';
import { WIDTH, PITCH_SCALE } from '../src/game/pitch.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { checkPick } from '../src/net/room.js';
import { wrapApi } from '../src/game/view/tactics-api.js';
import { createSquad, loadSavedTactic, saveTactic } from '../src/game/view/squad.js';
import { createSquadUi } from '../src/game/view/squad-ui.js';
import { boardLayout } from '../src/game/view/tac-board.js';
import { createUI } from '../src/game/ui/runtime.js';
import { createLayer } from '../src/engine/render/font.js';

const { T, teams } = loadData();
if (!T.tacRt) TM.attachTactics(T, JSON.parse(fs.readFileSync(`${ROOT}/data/tactics.json`, 'utf8')));
const api = wrapApi(T, TM), team = teams.teams.find((t) => t.code === 'BRA'), FORMS = Object.keys(T.formations).filter((k) => T.formations[k].slots);
const slotsOf = (f) => T.formations[f].slots;
const shapes = (form, a, d) => { const z = Z.emptyZones(); if (a >= 0) Z.applyShape(T, slotsOf(form), z, Z.ATT, a); if (d >= 0) Z.applyShape(T, slotsOf(form), z, Z.DEF, d); return z; };
const start = (zones, o = {}) => createMatch(matchSetup(teams, { seed: 5, humans: [null, null], halfLength_s: 90, T, auto: [true, true], cpuPlan: false, zones: [zones, null], ...o }));

test('zones: every shape on every formation is valid, uses each spot once, and is recognised', () => {
  for (const f of FORMS) for (const ph of [Z.ATT, Z.DEF]) Z.SHAPES[ph].forEach((s, i) => {
    const z = Z.applyShape(T, slotsOf(f), Z.emptyZones(), ph, i);
    assert.ok(Z.validateZones(z), `${f} ${s.name}`); assert.equal(s.pts.length, 10);
    const at = new Set(); for (let k = 1; k < 11; k++) { const v = Z.getZone(z, k, ph); at.add(`${v.x},${v.d}`); assert.equal(Z.getZone(z, k, 1 - ph), null); }
    assert.equal(at.size, 10); assert.equal(Z.shapeOf(z, ph), i);
  });
  const z = Z.setZone(Z.emptyZones(), 9, Z.ATT, { x: 900, d: -4, x0: 3, x1: 4, d0: 200, d1: 1, freedom: 7, effort: -2 });
  assert.ok(Z.validateZones(z), 'nonsense is normalised');
  for (const bad of [null, [], z.slice(1), z.map((v, i) => (i === 150 ? 1.5 : v)), z.map((v, i) => (i === 0 ? 20 : v)), z.map((v) => (v ? v + 90 : v))]) assert.ok(!Z.validateZones(bad));
  assert.deepEqual(Z.makeZones([1, 2]), Z.emptyZones());
});

test('zones travel: copy, clone, hash (only when drawn), FULL codec, room pick, applyTacticChange', () => {
  const z = shapes('4-4-2', 0, 0), a = start(z), b = start(null);
  assert.notEqual(hash(a), hash(b)); assert.equal(hash(b), hash({ ...b, zones: undefined }), 'nothing drawn: the old hash');
  assert.deepEqual(clone(a).zones, a.zones);
  const c = start(null); copyInto(c, a); assert.equal(hash(c), hash(a));
  const sim = createSim(T); for (let i = 0; i < 300; i++) sim.step(a, [null, null]);
  const back = createMatch(matchSetup(teams, { seed: 5, humans: [null, null], halfLength_s: 90, T }));
  const dec = decodeFull(encodeFull(a), back) ?? back; assert.equal(hash(dec.state ?? dec), hash(a));
  const rec = TM.encodeTac(api.makeTacRec(0));
  assert.deepEqual(checkPick(T, { tac: rec, form: '4-4-2', zones: z }, '4-4-2').zones, z);
  assert.equal(checkPick(T, { tac: rec, form: '4-4-2', zones: z.slice(2) }, '4-4-2'), null);
  assert.ok(TM.applyTacticChange(T, b, 0, { zones: z })); assert.deepEqual(b.zones[0], z);
  TM.applyTacticChange(T, b, 0, { form: b.form[0] === '5-3-2' ? '4-4-2' : '5-3-2' }); assert.ok(!Z.hasZones(b.zones[0]), 'a new formation clears the old slots');
});

test('with the ball on the centre spot they stand on the drawn spots, and never leave their zones wherever it goes', () => {
  const form = '4-3-3', S = slotsOf(form), z = shapes(form, 0, 0), pv = createShapePreview(T, team);
  const q = { form, rec: api.makeTacRec(0), duty: api.dutiesFor(form, 0), inst: api.instDefault(), zones: z };
  for (const ph of [Z.ATT, Z.DEF]) {
    const at = pv.at({ ...q, ph, x: 34, d: 55 }).slice();
    for (let k = 1; k < 11; k++) { const v = Z.getZone(z, k, ph); assert.ok(Math.abs(at[k * 2] - v.x) < 1 && Math.abs(at[k * 2 + 1] - v.d) < 3.5, `${ph} ${S[k].tag}: ${at[k * 2].toFixed(1)},${at[k * 2 + 1].toFixed(1)} v ${v.x},${v.d}`); }
    for (const x of [2, 20, 34, 60]) for (const d of [4, 25, 55, 90, 106]) {
      const p = pv.at({ ...q, ph, x, d });
      for (let k = 1; k < 11; k++) { const v = Z.getZone(z, k, ph); assert.ok(p[k * 2] > v.x0 - 1.6 && p[k * 2] < v.x1 + 1.6 && p[k * 2 + 1] < v.d1 + 0.1 && (ph === Z.ATT || p[k * 2 + 1] > v.d0 - 0.1), `${ph} ${S[k].tag} ball ${x},${d}`); }
    }
  }
});

test('a winger told to come back in defence does it in a match, and pays for it in stamina', () => {
  const form = '4-3-3', S = slotsOf(form), k = S.findIndex((s) => s.tag === 'RW' || s.tag === 'RM'), z = Z.emptyZones();
  Z.setZone(z, k, Z.DEF, { x: 60, d: 30, ...Z.sizeRect(1, 60, 30), freedom: 0, effort: 1 });
  // U72: 2 -> 24 matches: over 80 the cost is 0.080 +- 0.013 (0.18.1: 0.068 +- 0.012), but single matches go either way
  const SEEDS = Array.from({ length: 24 }, (_, i) => i + 3);
  const run = (zones) => {
    let sum = 0, n = 0, st2 = 0;
    for (const seed of SEEDS) {
      const st = start(zones, { seed, formations: [form, '4-4-2'], auto: null }), sim = createSim(T); let since = 0;
      for (let t = 0; t < 5000; t++) {
        sim.step(st, [null, null]);
        since = st.phase === 'play' && sim.znPh[0] === Z.DEF ? since + 1 : 0;
        if (since < 180) continue;
        const sgn = attackSign(0, st.half); sum += ((st.players[k].y - ownGoalY(0, st.half)) * sgn - (st.ball.y - ownGoalY(0, st.half)) * sgn) / PITCH_SCALE; n++;
      }
      st2 += st.players[k].stamina / SEEDS.length;
    }
    return { rel: sum / n, stamina: st2 };
  };
  const free = run(null), told = run(z);
  assert.ok(told.rel < free.rel - 10, `metres ahead of the ball without it: ${free.rel.toFixed(1)} → ${told.rel.toFixed(1)}`);
  assert.ok(told.stamina < free.stamina, `stamina ${free.stamina.toFixed(2)} → ${told.stamina.toFixed(2)}`);
});

test('advice: long runs, nobody back, an empty flank and no outlet are said, worst first', () => {
  const form = '4-3-3', S = slotsOf(form), z = shapes(form, 2, 6);
  const say = (zz, endurance = 5) => Z.zoneAdvice({ slots: S, get: (k, ph) => Z.zoneOrAuto(T, S, zz, k, ph), drawn: (k) => !!Z.getZone(zz, k, 0), endurance: () => endurance });
  const l = say(z); assert.ok(l.some((a) => a.lv === 2 && /TIRE/.test(a.s))); assert.ok(l.some((a) => /NO OUTLET/.test(a.s)));
  assert.ok(l.every((a, i) => !i || l[i - 1].lv >= a.lv));
  for (let k = 1; k < 11; k++) { const v = Z.getZone(z, k, 1); Z.setZone(z, k, 1, { ...v, x: Math.max(v.x, 30), x0: 20, x1: 68 }); }
  assert.ok(say(z).some((a) => a.lv === 2 && /LEFT IS EMPTY/.test(a.s)));
});

// ---------------------------------------------------------------- the screen
function screen(mode = 'full', extra = {}) {
  const out = [], mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const sq = createSquad({ T, api, env: {} });
  sq.open({ team, side: 0, label: 'YOU', form: '4-3-3', rec: api.makeTacRec(0), offside: true, kit: team.kits.home, mode: 'pre', onDone: (r) => out.push(r), onBack: () => out.push('back'), ...extra });
  const v2 = createSquadUi({ sq, api, env: { storage } }), [w, h] = mode === 'full' ? [640, 360] : [480, 270], L = createLayer(w, h), ui = createUI({ mode });
  let tick = 0, dev = 'mouse', slow = 0;
  const draw = () => { L.clear(); const t = performance.now(); ui.frame(L, tick++, { device: dev }); v2.draw(ui, { mode }); ui.end(); slow = Math.max(tick > 20 ? performance.now() - t : 0, slow); };
  const ev = (e) => { const kind = e.kind || (e.x != null ? 'mouse' : 'key'); dev = kind; const r = ui.event({ kind, ...e }); if (!r.used) v2.event({ kind, ...e }, r); draw(); return r; };
  const mid = (id) => { const r = ui.rect(id); assert.ok(r, `region ${id}`); return [(r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1]; };
  const click = (id) => { const [x, y] = mid(id); ev({ type: 'pdown', x, y }); ev({ type: 'pup', x, y }); ev({ type: 'tap', x, y }); };
  const drag = (id, dx, dy) => { const [x, y] = mid(id); ev({ type: 'pdown', x, y }); ev({ type: 'pmove', x: x + dx / 2, y: y + dy / 2 }); ev({ type: 'pmove', x: x + dx, y: y + dy }); ev({ type: 'pup', x: x + dx, y: y + dy }); ev({ type: 'tap', x: x + dx, y: y + dy }); };
  draw(); click('sq:pg:board');
  return { sq, v2, ui, L, out, mem, storage, ev, click, drag, mid, slow: () => slow };
}

test('the board: drag a man, his zone and the ball; shapes; mirror, copy, reset; PLAY carries it', () => {
  for (const mode of ['full', 'compact']) {
    const s = screen(mode), z = () => s.sq.cfg.zones, w = slotsOf('4-3-3').findIndex((q) => q.tag === 'RW');
    assert.ok(!Z.hasZones(z()));
    s.drag(`tb:t:${w}`, mode === 'full' ? 0 : -40, mode === 'full' ? 40 : 0);
    const v = Z.getZone(z(), w, Z.ATT); assert.ok(v && v.d < Z.formationSpot(T, slotsOf('4-3-3')[w], Z.ATT).d - 8, `${mode}: he moved back ${JSON.stringify(v)}`);
    assert.equal(z().filter((q) => q > 0).length, 6, 'only he is drawn');
    s.drag('tb:z:d1', mode === 'full' ? 0 : 30, mode === 'full' ? -30 : 0); assert.ok(Z.getZone(z(), w, Z.ATT).d1 > v.d1 && Z.sizeOf(Z.getZone(z(), w, Z.ATT)) < 0);
    s.click('tb:size:inc'); assert.ok(Z.sizeOf(Z.getZone(z(), w, Z.ATT)) >= 0);
    s.click('tb:eff:inc'); s.click('tb:free:inc'); assert.deepEqual([Z.getZone(z(), w, 0).effort, Z.getZone(z(), w, 0).freedom], [1, 1]);
    s.click('tb:mirror'); const m = Z.mirrorSlot(slotsOf('4-3-3'), w); assert.equal(Z.getZone(z(), m, 0).x, 68 - Z.getZone(z(), w, 0).x);
    s.click('tb:copy'); assert.deepEqual(Z.getZone(z(), w, 1), Z.getZone(z(), w, 0));
    s.click('tb:reset'); assert.equal(Z.getZone(z(), w, 0), null);
    s.click('tb:ph:1'); s.click('tb:shape:inc'); assert.equal(Z.shapeOf(z(), Z.DEF), 0);
    const before = z().slice(); s.drag('tb:ball', 30, 30); assert.deepEqual(z(), before, 'the ball only shows'); assert.notDeepEqual(s.v2.board.state.ball, [34, 55]);
    assert.ok(Z.validateZones(z()));
    s.click('sq:play'); assert.deepEqual(s.out[0].zones, before);
    assert.ok(s.slow() < 60, `${mode}: a frame took ${s.slow().toFixed(1)} ms`);
  }
});

test('the board with the keys: ENTER takes a man, the arrows move him, ESC lets go and does not leave', () => {
  const s = screen(); s.ui.focus('tb:t:9'); s.ev({ type: 'fire' });
  const d0 = Z.zoneOrAuto(T, slotsOf('4-3-3'), s.sq.cfg.zones, 9, 0).d;
  s.ev({ type: 'down' }); s.ev({ type: 'down' }); s.ev({ type: 'left' });
  assert.equal(Z.getZone(s.sq.cfg.zones, 9, 0).d, d0 - 4);
  s.ev({ type: 'back' }); assert.equal(s.out.length, 0); assert.equal(s.v2.board.state.grab, null);
  s.ev({ type: 'back' }); assert.equal(s.out[0], 'back');
});

test('my tactics on this device, the team\'s own save, and a new formation clears the drawing', () => {
  const s = screen(); s.click('tb:shape:inc'); s.click('tb:save:0');
  const z = s.sq.cfg.zones.slice(); s.click('tb:clear'); s.click('tb:clear'); assert.ok(!Z.hasZones(s.sq.cfg.zones));
  s.click('tb:load:0'); assert.deepEqual(s.sq.cfg.zones, z);
  s.click('tb:shape:inc'); s.click('tb:save:0'); assert.deepEqual(JSON.parse(s.mem.get('su.board'))[0].zones, z, 'the first press only asks');
  s.mem.set('su.board', '[{"form":"9-9-9"}]'); s.click('tb:load:0'); assert.ok(Z.hasZones(s.sq.cfg.zones));
  const res = s.sq.result(); saveTactic(api, team, res, s.storage); assert.deepEqual(loadSavedTactic(api, team, s.storage).zones, res.zones);
  s.click('sq:pg:tactic'); s.click('sq:tc:formation:inc'); assert.ok(!Z.hasZones(s.sq.cfg.zones));
});

test('board layouts keep their panes on the screen and apart', () => {
  for (const lay of [{ mode: 'full', W: 640, y0: 36, yb: 345 }, { mode: 'full', W: 960, y0: 36, yb: 525 }, { mode: 'compact', W: 480, y0: 31, yb: 257 }, { mode: 'compact', W: 633, y0: 31, yb: 279 }]) {
    const P = boardLayout(lay), R = [P.board, P.ctl, P.adv, P.mine].filter(Boolean);
    for (const r of R) assert.ok(r.x0 >= 0 && r.x1 < lay.W && r.y0 >= lay.y0 && r.y1 < lay.yb && r.x1 - r.x0 > 60 && r.y1 - r.y0 > 28, JSON.stringify([lay, r]));
    for (let i = 0; i < R.length; i++) for (let j = 0; j < i; j++) assert.ok(R[i].x0 > R[j].x1 || R[j].x0 > R[i].x1 || R[i].y0 > R[j].y1 || R[j].y0 > R[i].y1);
  }
});
