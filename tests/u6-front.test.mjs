// u6-front.test.mjs — U6 FRONT (owner round-6 items 1, 2, 4, 5; D-U6-front-*):
//  - SQUAD board: mouse / touch drag (pdown → pmove > 3 px → pup) swaps two starters and brings a
//    bench player on; the tap after a drop is swallowed; keyboard pick / drop does the same;
//    the result carries `changes` by shirt number; moveFits gives before / after fit;
//  - in a match (pause): the keeper slot takes a keeper only, subs count down, none left = refused;
//  - TACTIC: PLAYER ORDERS → board → instruction rows change the inst byte of that slot only;
//  - BALL PHYSICS: sliders step, pointer drag sets a value, Y resets, onChange gets normalized opts,
//    save / load round-trip, the preview flies faster with SPEED and the defaults are sane;
//  - 3×5 font: every glyph 15 cells, accent folding, widths;
//  - input hub: textEntry full mode keeps case and passes any printable char.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TM from '../src/game/tactics.js';
import { wrapApi } from '../src/game/view/tactics-api.js';
import { createMenus, DEFAULT_OPTIONS } from '../src/game/menus.js';
import { createLayer } from '../src/engine/render/font.js';
import { FONT3, foldAscii, smallWidth, drawSmall } from '../src/engine/render/font3x5.js';
import { BOARD, slotPos, tokenAt } from '../src/game/view/board.js';
import { distinctNames } from '../src/game/view/squad.js';
import { ballPreview, createBallScreen, saveBallOpts, loadBallOpts, BALL_KEY } from '../src/game/view/ball-physics.js';
import { BALL_OPTS } from '../src/game/tuning.js';
import { matchSetup } from '../src/game/teams.js';
import { createMatch } from '../src/game/state.js';

const { T, teams } = loadData();
if (!T.tacRt) TM.attachTactics(T, JSON.parse(fs.readFileSync(`${ROOT}/data/tactics.json`, 'utf8')));
const api = wrapApi(T, TM);
const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };

function mkMenus(env = {}) {
  const acts = [];
  const m = createMenus({ teams, options: { ...DEFAULT_OPTIONS }, env: { actions: (k, d) => acts.push([k, d]), tactics: () => api, T: () => T, lastDevice: () => 'mouse', ...env } });
  return { m, acts };
}
function toSquad(m) {
  m.go('play'); m.openTeams('cpu');
  m.handle({ type: 'fire' });
  for (let i = 0; i < 40; i++) m.tick();
  m.handle({ type: 'fire' });
}
const ROW = (i) => 28 + 9 * i + 3;            // LS.row0 + rowH·i (+3: inside the row)
const BENCH = (j) => 139 + 9 * j + 3;          // LS.bench0
function drag(m, x0, y0, x1, y1) {
  m.handle({ type: 'pdown', x: x0, y: y0 });
  m.handle({ type: 'pmove', x: (x0 + x1) >> 1, y: (y0 + y1) >> 1 });
  m.handle({ type: 'pmove', x: x1, y: y1 });
  m.handle({ type: 'pup', x: x1, y: y1 });
  m.handle({ type: 'tap', x: x1, y: y1 });    // the hub's tap after a pup: must be swallowed
}

test('SQUAD: drag starter→starter swaps, bench→starter subs; changes by shirt number', () => {
  const { m } = mkMenus();
  toSquad(m);
  assert.equal(m.screen, 'squad');
  assert.equal(m.squad.tab, 'squad');
  const lu = m.squad.cfg.lineup.slice();
  drag(m, 60, ROW(3), 60, ROW(5));
  let now = m.squad.cfg.lineup;
  assert.deepEqual([now[3], now[5]], [lu[5], lu[3]], 'list row → list row swaps');
  // board: drag the slot-7 shirt onto the slot-8 shirt
  const pos = slotPos((T.formations[m.squad.cfg.form] || T.formations['4-4-2']).slots);
  assert.equal(tokenAt(pos, pos[7][0], pos[7][1]), 7);
  const before = m.squad.cfg.lineup.slice();
  drag(m, pos[7][0], pos[7][1], pos[8][0], pos[8][1]);
  now = m.squad.cfg.lineup;
  assert.deepEqual([now[7], now[8]], [before[8], before[7]], 'board shirt → board shirt swaps');
  // bench row 0 → slot 9
  const b0 = m.squad.cfg.lineup.slice();
  const L = createLayer(); m.draw(L);
  drag(m, 60, BENCH(0), 60, ROW(9));
  now = m.squad.cfg.lineup;
  assert.notEqual(now[9], b0[9], 'the bench player came on');
  assert.ok(!now.slice(0, 11).includes(b0[9]) || now.indexOf(b0[9]) >= 11, 'the starter went off');
  assert.equal(m.screen, 'squad', 'the swallowed tap did not trigger anything else');
  m.draw(L);
  const res = m.squad.result();
  assert.equal(res.changes.length, 3);
  for (const c of res.changes) assert.ok(c.kind === 'swap' ? c.a > 0 && c.b > 0 : c.out > 0 && c.in > 0, JSON.stringify(c));
  assert.equal(res.changes[2].kind, 'sub');
});

test('SQUAD: a short press (≤ 3 px) is not a drag; mid-drag draws with a fit preview', () => {
  const { m } = mkMenus();
  toSquad(m);
  const lu = m.squad.cfg.lineup.slice();
  m.handle({ type: 'pdown', x: 60, y: ROW(2) });
  m.handle({ type: 'pmove', x: 61, y: ROW(2) + 1 });
  m.handle({ type: 'pup', x: 61, y: ROW(2) + 1 });
  assert.deepEqual(m.squad.cfg.lineup, lu);
  m.handle({ type: 'pdown', x: 60, y: ROW(2) });
  m.handle({ type: 'pmove', x: 60, y: ROW(6) });
  assert.ok(m.squad.drag?.active);
  assert.equal(m.squad.drag.over, 6);
  const f = m.squad.moveFits(2, 6);
  assert.ok(Array.isArray(f) && f.length === 2 && f.every((x) => Number.isFinite(x.old) && Number.isFinite(x.now)));
  const L = createLayer(); m.draw(L);
  m.handle({ type: 'pcancel', x: 60, y: ROW(6) });
  assert.equal(m.squad.drag, null);
  assert.deepEqual(m.squad.cfg.lineup, lu, 'a cancelled drag changes nothing');
});

test('SQUAD keyboard: FIRE pick, ▼ target, FIRE drop swaps', () => {
  const { m } = mkMenus({ lastDevice: () => 'key' });
  toSquad(m);
  const lu = m.squad.cfg.lineup.slice();
  m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  m.handle({ type: 'down' }); m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  assert.deepEqual(m.squad.cfg.lineup.slice(1, 4), [lu[3], lu[2], lu[1]]);
});

test('pause: keeper-for-keeper, subs count down, no subs left = refused', () => {
  const setup = matchSetup(teams, { home: 'ESP', away: 'GER', humans: [{ team: 0 }, null] });
  const state = createMatch(setup);
  const { m, acts } = mkMenus({ state: () => state, humanTeams: () => [{ team: 0, label: 'P1', side: 0 }], matchTeams: () => setup.teams });
  m.go('pause', { replace: true });
  m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  m.handle({ type: 'tabNext' });
  assert.equal(m.squad.tab, 'squad');
  const sq = m.squad;
  assert.ok(sq.moveWhy(0, 3), 'an outfielder cannot go in goal mid-match');
  const left0 = sq.cfg.subsLeft;
  assert.ok(left0 >= 1 && left0 <= 5);
  const lu = sq.cfg.lineup.slice();
  const nb = sq.bench.length, end = 11 + nb;
  let b = 11;
  while (b < end && sq.moveWhy(b, 6)) b++;                  // first bench outfielder (bench GK refused)
  assert.ok(b < end, 'an outfielder on the bench');
  const inNum = sq.bench[b - 11].num;
  assert.ok(sq.move(b, 6));
  assert.equal(sq.cfg.subsLeft, left0 - 1);
  assert.notEqual(sq.cfg.lineup[6], lu[6]);
  sq.cfg.subsLeft = 0;
  assert.ok(sq.moveWhy(12, 4), 'no subs left');
  m.handle({ type: 'pause' });
  const ch = acts.find((a) => a[0] === 'setTactic');
  assert.ok(ch);
  assert.deepEqual(ch[1].changes, [{ kind: 'sub', out: lu[6], in: inNum }]);
});

test('pause (U6-fix): a man subbed off in this visit cannot come back; BACK applies pending changes', () => {
  const setup = matchSetup(teams, { home: 'ESP', away: 'GER', humans: [{ team: 0 }, null] });
  const state = createMatch(setup);
  const { m, acts } = mkMenus({ state: () => state, humanTeams: () => [{ team: 0, label: 'P1', side: 0 }], matchTeams: () => setup.teams });
  m.go('pause', { replace: true });
  m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  m.handle({ type: 'tabNext' });
  const sq = m.squad, out = sq.cfg.lineup[6];
  let b = 11;
  while (b < 11 + sq.bench.length && sq.moveWhy(b, 6)) b++;
  assert.ok(sq.move(b, 6));
  const r = 11 + sq.bench.findIndex((p) => p.num === out);
  assert.ok(r >= 11, 'the subbed-off man is on the bench list');
  assert.match(sq.moveWhy(r, 7), /ALREADY SUBBED OFF/);
  assert.equal(sq.move(r, 7), false);
  assert.ok(!sq.cfg.lineup.includes(out));
  const L = createLayer(); m.draw(L);
  // ESC: back to the pause menu WITH the change sent to the sim (not dropped)
  m.handle({ type: 'back' });
  assert.equal(m.screen, 'pause');
  const ch = acts.filter((a) => a[0] === 'setTactic');
  assert.equal(ch.length, 1);
  assert.equal(ch[0][1].changes.length, 1);
  assert.ok(!acts.some((a) => a[0] === 'resume'), 'BACK stays in the pause');
  m.draw(L);
  // nothing changed → BACK sends nothing
  m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  m.handle({ type: 'back' });
  assert.equal(acts.filter((a) => a[0] === 'setTactic').length, 1);
});

test('pause (U6-fix): subbed off in the sim (aux.subOff) or still queued for a dead ball = locked', () => {
  const setup = matchSetup(teams, { home: 'ESP', away: 'GER', humans: [{ team: 0 }, null] });
  const state = createMatch(setup);
  const n0 = state.players.map((p) => p.num);
  state.aux.subOff0 = n0[5]; state.aux.subs0 = 1;
  assert.equal(api.subInfo(state, 0).lock(n0[5]), 'OFF');
  assert.equal(api.subInfo(state, 0).left, 4);
  const bench = setup.teams[0].players.filter((p) => !n0.slice(0, 11).includes(p.num) && p.pos !== 'GK');
  const pend = [{ kind: 'sub', out: n0[7], in: bench[0].num }];
  const { m } = mkMenus({ state: () => state, humanTeams: () => [{ team: 0, label: 'P1', side: 0 }], matchTeams: () => setup.teams, pendingSquad: () => pend });
  m.go('pause', { replace: true });
  m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  const sq = m.squad;
  assert.equal(sq.cfg.lineup[7], bench[0].num, 'the queued sub shows as made');
  assert.equal(sq.cfg.subsLeft, 3);
  const r = 11 + sq.bench.findIndex((p) => p.num === n0[7]);
  assert.match(sq.moveWhy(r, 8), /ALREADY SUBBED OFF/);
});

test('distinctNames: duplicate short names get an initial (or the number)', () => {
  const n = distinctNames([{ num: 4, name: 'Javier Zanetti', short: 'Zanetti' }, { num: 13, name: 'Cristian Zanetti', short: 'Zanetti' },
    { num: 2, name: 'Ana Gorrin', short: 'Gorrin' }, { num: 3, name: 'Alba Gorrin', short: 'Gorrin' }, { num: 9, name: 'X Y', short: 'Solo' }]);
  assert.deepEqual([n.get(4), n.get(13), n.get(2), n.get(3), n.get(9)], ['J.ZANETTI', 'C.ZANETTI', 'GORRIN2', 'GORRIN3', 'SOLO']);
});

test('TACTIC: PLAYER ORDERS → board → an order row changes that slot\'s inst byte only', () => {
  const { m } = mkMenus({ lastDevice: () => 'key' });
  toSquad(m);
  m.handle({ type: 'tabNext' });
  assert.equal(m.squad.tab, 'tactic');
  const inst0 = m.squad.result().inst.slice();
  assert.equal(inst0.length, 11);
  // walk to the PLAYER ORDERS row
  for (let i = 0; i < 20 && m.squad.focus === 'rows'; i++) {
    m.handle({ type: 'down' });
    if (m.squad.tsel === 11) m.handle({ type: 'fire' });
  }
  assert.equal(m.squad.focus, 'board');
  const k = m.squad.psel;
  assert.ok(k >= 1 && k <= 10, `an outfielder is selected (${k})`);
  const groups = api.instGroups(m.squad.cfg.form, k);
  assert.ok(groups.length >= 1 && groups.every((g) => g.opts.length >= 2), JSON.stringify(groups.map((g) => g.key)));
  m.handle({ type: 'fire' });
  assert.equal(m.squad.focus, 'instr');
  m.handle({ type: 'down' });                  // ROLE → first order group
  m.handle({ type: 'right' });
  const inst1 = m.squad.result().inst;
  assert.notEqual(inst1[k], inst0[k], 'the order changed');
  inst1.forEach((b, i) => { if (i !== k) assert.equal(b, inst0[i]); });
  assert.equal(api.instGet(inst1[k], groups[0].key), 1);
  const L = createLayer(); m.draw(L);
  assert.deepEqual(api.instGroups(m.squad.cfg.form, 0).map((g) => g.key).filter((x) => x !== 'move'), [], 'the keeper has movement orders only');
});

test('BALL PHYSICS: keys, pointer drag, reset, onChange, save/load', () => {
  const got = [];
  const st = mem();
  const s = createBallScreen({ T, env: { onChange: (o) => { got.push({ ...o }); saveBallOpts(o, st); }, lastDevice: () => 'key' } });
  s.open({});
  s.handle({ type: 'right' });
  const sp = BALL_OPTS.find((d) => d.key === 'speed');
  assert.equal(got.at(-1).speed, +(sp.def + sp.step).toFixed(2));
  // drag the gravity knob to the right end of the bar (row 1 at y = 40 + 13)
  s.handle({ type: 'pdown', x: 184, y: 55 });
  s.handle({ type: 'pmove', x: 244, y: 55 });
  s.handle({ type: 'pup', x: 244, y: 55 });
  const gv = BALL_OPTS.find((d) => d.key === 'gravity');
  assert.equal(got.at(-1).gravity, gv.max);
  assert.equal(loadBallOpts(st).gravity, gv.max);
  assert.ok(st.m.has(BALL_KEY));
  const L = createLayer(); s.draw(L);
  s.handle({ type: 'auto' });
  for (const d of BALL_OPTS) assert.equal(got.at(-1)[d.key], d.def, d.key);
  // locked (online guest): no change
  const n = got.length;
  const g = createBallScreen({ T, env: { onChange: (o) => got.push(o), locked: () => true } });
  g.open({}); g.handle({ type: 'right' }); g.handle({ type: 'auto' }); g.draw(L);
  assert.equal(got.length, n);
});

test('BALL PHYSICS preview: defaults are sane; more SPEED = quicker pass, more FRICTION = shorter roll', () => {
  const d = ballPreview(T, {});
  assert.ok(d.pass20_s > 0.5 && d.pass20_s < 1.6, `pass 20 m in ${d.pass20_s}`);
  assert.ok(d.lobHang_s > 0.8 && d.lobHang_s < 2.5, `lob hang ${d.lobHang_s}`);
  assert.ok(d.shot_mps > 20 && d.shot_mps < 50);
  assert.ok(d.lobPath.length > 5);
  const f = ballPreview(T, { speed: 1.3 });
  assert.ok(f.pass20_s < d.pass20_s && f.shot_mps > d.shot_mps);
  const h = ballPreview(T, { friction: 1.5 });
  assert.ok(h.roll_m < d.roll_m);
  const g = ballPreview(T, { gravity: 1.4 });
  assert.ok(g.lobHang_s < d.lobHang_s);
});

test('3×5 font: glyphs are 15 cells, accents fold, widths add up, drawing stays in the layer', () => {
  for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789') {
    assert.ok(FONT3.has(ch), ch);
    assert.equal(FONT3.get(ch).length, 15, ch);
  }
  assert.equal(foldAscii('MÜLLER ÑÚÑEZ ØDEGAARD ŁUKASZ STRAßE'), 'MULLER NUNEZ ODEGAARD LUKASZ STRASSE');
  assert.equal(smallWidth('ABC'), 11);
  assert.equal(smallWidth(''), 0);
  const L = createLayer();
  drawSmall(L, 'GOAL 10', 314, 250, 4);
  drawSmall(L, 'X', -2, -2, 4);
});

test('board: slot positions sit inside the board and every token hits itself', () => {
  for (const [name, f] of Object.entries(T.formations)) {
    const pos = slotPos(f.slots);
    pos.forEach(([x, y], k) => {
      assert.ok(x >= BOARD.x0 && x <= BOARD.x1 && y >= BOARD.y0 && y <= BOARD.y1, `${name} ${k}`);
      assert.equal(tokenAt(pos, x, y), k, `${name} ${k}`);
    });
  }
});

test('input hub: textEntry full mode keeps case and passes any printable char', async () => {
  const src = fs.readFileSync(`${ROOT}/src/engine/input/index.js`, 'utf8');
  assert.match(src, /textMode\s*=\s*[^;]*'full'/);
  assert.match(src, /key\.length\s*===\s*1/);
});
