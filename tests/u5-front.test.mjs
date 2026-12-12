// u5-front.test.mjs — U5 FRONT (docs/design/tactics.md §7, §10.5):
//  - OPTIONS v3: OFFSIDE defaults ON; a pre-v3 saved OFF is dropped once, a v3 choice sticks;
//  - SQUAD / TACTIC flow (keyboard, pad, touch): team select → SQUAD → TACTIC → PLAY; the start
//    action carries tactics / duties / lineups / formations / offside (+ the CPU's tactic);
//    preset picker, a control → PERSONAL, TRAP refused with the offside rule off; swaps, roles
//    (group rule), AUTO; QUICK START; persistence (su.tac.<CODE>);
//  - pause → TACTICS → APPLY sends setTactic for the human's team;
//  - pad LB / RB / Y → tabPrev / tabNext / auto;
//  - HUD: OFFSIDE caption (also with quick restarts, the free kick keeps it), tactic notice
//    (band names, MAN DOWN), full-time OFFSIDES row, radar offside line, names follow the lineup;
//  - the real module is used; there is no embedded copy of data/tactics.json (U5b: it drifted);
//    the front's local implementation over the json agrees with game/tactics.js for every preset
//    IN THE FILE (read at test time, no hard-coded levels); tactical view = levels in effect;
//  - the SQUAD screen spells out every abbreviation (stat words, legend, AI ONLY uses).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TM from '../src/game/tactics.js';
import { wrapApi, loadTacticsApi, CONTROLS, PERSONAL, PRESET_EN } from '../src/game/view/tactics-api.js';
import { ATTR_WORD, AI_ONLY_USE, SQUAD_LEGEND } from '../src/game/view/squad.js';
import { loadSavedTactic, saveTactic } from '../src/game/view/squad.js';
import { createMenus, loadOptions, saveOptions, OPTIONS_VERSION, DEFAULT_OPTIONS } from '../src/game/menus.js';
import { createHud, T_OFFSIDE, T_NOTICE } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';
import { matchSetup } from '../src/game/teams.js';
import { createMatch } from '../src/game/state.js';

const { T, teams } = loadData();
if (!T.tacRt) TM.attachTactics(T, JSON.parse(fs.readFileSync(`${ROOT}/data/tactics.json`, 'utf8')));
const api = wrapApi(T, TM);
const mem = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), m }; };

function mkMenus(o = {}) {
  const acts = [];
  const env = { actions: (k, d) => acts.push([k, d]), tactics: () => api, T: () => T, lastDevice: () => o.device || 'key', ...o.env };
  const options = { ...DEFAULT_OPTIONS, ...(o.options || {}) };
  const m = createMenus({ teams, options, env });
  return { m, acts, options };
}
/** CHOOSE TEAMS vs CPU → both locked (the CPU's cursor animation runs first). */
function toSquad(m, mode = 'cpu') {
  m.go('play'); m.openTeams(mode);
  m.handle({ type: 'fire' });
  for (let i = 0; i < 40; i++) m.tick();
  m.handle({ type: mode === 'local2' ? 'fire' : 'fire', pad: mode === 'local2' ? 1 : undefined, code: mode === 'local2' ? 'KeyF' : undefined });
}

test('options v3: OFFSIDE defaults ON; a pre-v3 OFF is dropped once; a v3 OFF sticks', () => {
  assert.ok(OPTIONS_VERSION >= 3);   // U10: 4 (the PITCH SIZE default became HUGE; tests/u10-setpieces)
  assert.equal(DEFAULT_OPTIONS.offside, true);
  assert.equal(loadOptions(mem()).offside, true);
  const old = loadOptions(mem({ 'su.options': JSON.stringify({ offside: false, radar: false, ov: 2, difficulty: 'hard' }) }));
  assert.equal(old.offside, true, 'pre-v3 OFF was only the old default');
  assert.equal(old.radar, false, 'a v2 radar choice is kept');
  assert.equal(old.difficulty, 'hard');
  const st = mem();
  saveOptions({ ...old, offside: false }, st);
  assert.equal(loadOptions(st).offside, false);
});

test('SQUAD / TACTIC (keyboard): team select → squad → tactic → PLAY carries the picks', () => {
  const store = mem();
  const prev = globalThis.localStorage; globalThis.localStorage = store;
  try {
    const { m, acts } = mkMenus();
    toSquad(m);
    assert.equal(m.screen, 'squad');
    assert.equal(m.squad.tab, 'squad');
    const L = createLayer(); m.draw(L);
    assert.ok(L.used, 'squad drawn');
    m.handle({ type: 'tabNext' });
    assert.equal(m.squad.tab, 'tactic');
    m.handle({ type: 'tabPrev' }); assert.equal(m.squad.tab, 'squad');
    m.handle({ type: 'tabNext' });
    // preset picker: → HIGH PRESS (PRESION ALTA, index 1)
    m.handle({ type: 'right' });
    assert.equal(m.squad.cfg.rec.preset, 1);
    assert.equal(api.presetName(m.squad.cfg.rec.preset), 'HIGH PRESS');
    assert.equal(m.squad.cfg.rec.block, TM.makeTacRec(T, 1).block);
    // BLOCK row (2 down): a change → PERSONAL
    m.handle({ type: 'down' }); m.handle({ type: 'down' });
    const b0 = m.squad.cfg.rec.block;
    m.handle({ type: 'left' });
    assert.equal(m.squad.cfg.rec.block, b0 - 1);
    assert.equal(m.squad.cfg.rec.preset, PERSONAL);
    m.draw(L);
    m.handle({ type: 'pause' });    // START / P = PLAY
    const st = acts.find((a) => a[0] === 'start');
    assert.ok(st, 'start action');
    const d = st[1];
    assert.equal(d.mode, 'cpu');
    assert.equal(d.tactics[0].block, b0 - 1);
    assert.equal(d.tactics[0].preset, PERSONAL);
    assert.ok(TM.validateTac(T, d.tactics[0], d.duties[0], d.formations[0]), 'valid human tactic');
    assert.ok(d.tactics[1] && d.tactics[1].auto === 1, 'the CPU tactic (autoTactic) goes in the setup');
    assert.ok(TM.validateTac(T, d.tactics[1], d.duties[1], d.formations[1]), 'valid CPU tactic');
    assert.equal(d.lineups[0].length, 11);
    assert.equal(d.offside, true);
    // saved for the next match
    const sv = loadSavedTactic(api, teams.teams.find((t) => t.code === d.home), store);
    assert.ok(sv && sv.rec.block === b0 - 1);
    // a setup built from it reaches the state (createMatch → state.tac / duty / order)
    const setup = matchSetup(teams, { home: d.home, away: d.away, humans: [{ team: 0 }, null], tactics: d.tactics, duties: d.duties, lineups: d.lineups, formations: d.formations, offside: d.offside });
    const state = createMatch(setup);
    assert.equal(state.tac[0].block, b0 - 1);
    assert.equal(state.aux.offRule, 1);
    assert.deepEqual(state.players.slice(0, 11).map((p) => p.num), d.lineups[0]);
  } finally { globalThis.localStorage = prev; }
});

test('SQUAD: swap starter ↔ bench and starter ↔ starter, roles stay in their group, AUTO', () => {
  const { m } = mkMenus();
  toSquad(m);
  const cfg = m.squad.cfg, lu0 = cfg.lineup.slice();
  // starter row 9 (a forward) ↔ first bench row (11)
  for (let i = 0; i < 9; i++) m.handle({ type: 'down' });
  m.handle({ type: 'fire' });
  m.handle({ type: 'down' }); m.handle({ type: 'down' });
  m.handle({ type: 'fire' });
  assert.notEqual(m.squad.cfg.lineup[9], lu0[9], 'bench player in');
  assert.equal(new Set(m.squad.cfg.lineup).size, 11);
  // starter ↔ starter (rows 9 and 10)
  const a = m.squad.cfg.lineup[9], b = m.squad.cfg.lineup[10];
  for (let i = 0; i < 2; i++) m.handle({ type: 'up' });
  m.handle({ type: 'fire' }); m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  assert.deepEqual([m.squad.cfg.lineup[9], m.squad.cfg.lineup[10]], [b, a]);
  // roles of a DF slot (row 1) cycle within DF duties only
  for (let i = 0; i < 9; i++) m.handle({ type: 'up' });
  const seen = new Set();
  for (let i = 0; i < 12; i++) { m.handle({ type: 'right' }); seen.add(api.duty(m.squad.cfg.duty[1]).id); }
  for (const id of seen) assert.ok(T.tactics.duties[id].group.includes('DF'), `${id} is a DF duty`);
  assert.ok(seen.size >= 4, `several DF roles (${[...seen]})`);
  // AUTO: 11 distinct players, a keeper in goal
  m.handle({ type: 'auto' });
  const lu = m.squad.cfg.lineup, team = m.squad.cfg.team;
  assert.equal(new Set(lu).size, 11);
  assert.equal(team.players.find((p) => p.num === lu[0]).pos, 'GK');
});

test('TACTIC: LINE TRAP is refused with the offside rule off', () => {
  const { m } = mkMenus({ options: { offside: false } });
  toSquad(m);
  m.handle({ type: 'tabNext' });
  for (let i = 0; i < 3; i++) m.handle({ type: 'down' });     // PRESET, FORMATION, BLOCK → LINE
  m.handle({ type: 'right' }); m.handle({ type: 'right' }); m.handle({ type: 'right' });
  assert.equal(m.squad.cfg.rec.lineMode, 1, 'DROP at most');
  // presets with TRAP come in as DROP
  for (let i = 0; i < 3; i++) m.handle({ type: 'up' });
  for (let i = 0; i < 12 && m.squad.cfg.rec.preset !== 1; i++) m.handle({ type: 'right' });   // PRESION ALTA (TRAP in the data)
  assert.equal(m.squad.cfg.rec.preset, 1);
  assert.equal(TM.makeTacRec(T, 1).lineMode, 2);
  assert.equal(m.squad.cfg.rec.lineMode, 1);
});

test('touch: tab, ◀ / ▶ zones and the PLAY button', () => {
  const { m, acts } = mkMenus({ device: 'touch' });
  toSquad(m);
  m.handle({ type: 'tap', x: 160, y: 6 });                     // TACTIC tab
  assert.equal(m.squad.tab, 'tactic');
  const b0 = m.squad.cfg.rec.block;
  m.handle({ type: 'tap', x: 147, y: 55 });                   // BLOCK ▶
  assert.equal(m.squad.cfg.rec.block, Math.min(4, b0 + 1));
  m.handle({ type: 'tap', x: 71, y: 55 });                    // BLOCK ◀
  assert.equal(m.squad.cfg.rec.block, b0);
  m.handle({ type: 'tap', x: 120, y: 6 });                     // SQUAD tab
  assert.equal(m.squad.tab, 'squad');
  const lu0 = m.squad.cfg.lineup.slice();
  m.handle({ type: 'tap', x: 40, y: 32 + 9 * 10 + 2 });       // row 10 (a forward) → pick
  m.handle({ type: 'tap', x: 40, y: 139 + 9 * 4 + 2 });       // bench row 5 → swap
  assert.notEqual(m.squad.cfg.lineup[10], lu0[10]);
  m.handle({ type: 'tap', x: 290, y: 245 });                  // PLAY
  assert.ok(acts.some((a) => a[0] === 'start'));
});

test('local 2P: P1 then P2 pick; QUICK START (START on CHOOSE TEAMS) skips the screens', () => {
  const { m, acts } = mkMenus();
  m.go('play'); m.openTeams('local2');
  m.handle({ type: 'fire' });                                 // P1 locks
  m.handle({ type: 'fire', pad: 1 });                         // P2 locks
  assert.equal(m.screen, 'squad');
  assert.equal(m.squad.cfg.side, 0);
  m.handle({ type: 'pause' });
  assert.equal(m.screen, 'squad');
  assert.equal(m.squad.cfg.side, 1, 'P2 next');
  m.handle({ type: 'pause' });
  const st = acts.find((a) => a[0] === 'start')[1];
  assert.ok(st.tactics[0] && st.tactics[1]);
  assert.equal(st.tactics[1].auto, 0);
  // quick start
  const q = mkMenus();
  q.m.go('play'); q.m.openTeams('cpu');
  q.m.handle({ type: 'pause' });
  for (let i = 0; i < 40; i++) q.m.tick();
  q.m.handle({ type: 'pause' });
  assert.notEqual(q.m.screen, 'squad');
  assert.ok(q.acts.some((a) => a[0] === 'start'), 'started without the squad screen');
});

test('pause → TACTICS → APPLY sends setTactic for the human team (U6: with the swap made)', () => {
  const setup = matchSetup(teams, { home: 'ESP', away: 'GER', humans: [{ team: 0 }, null] });
  const state = createMatch(setup);
  for (const p of state.players) p.stamina = 0.6;
  const { m, acts } = mkMenus({ env: { state: () => state, humanTeams: () => [{ team: 0, label: 'P1', side: 0 }], matchTeams: () => setup.teams } });
  m.go('pause', { replace: true });
  const its = m.items();
  assert.deepEqual(its.map((i) => i.label), ['RESUME', 'TACTICS', 'OPTIONS', 'QUIT MATCH']);
  m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  assert.equal(m.screen, 'squad');
  assert.equal(m.squad.tab, 'tactic');
  assert.equal(m.squad.cfg.mode, 'pause');
  const L = createLayer(); m.draw(L);
  m.handle({ type: 'tabNext' }); m.draw(L);                  // SQUAD with energy
  const lu = m.squad.cfg.lineup.slice();
  m.handle({ type: 'fire' }); m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  assert.deepEqual(m.squad.cfg.lineup, lu, 'U6: the keeper slot takes a keeper only in a match');
  m.handle({ type: 'fire' }); m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  assert.deepEqual(m.squad.cfg.lineup.slice(1, 3), [lu[2], lu[1]], 'U6: position swap in a match');
  m.handle({ type: 'tabNext' });
  m.handle({ type: 'right' });                               // preset → next
  m.handle({ type: 'pause' });                               // APPLY
  const ch = acts.find((a) => a[0] === 'setTactic');
  assert.ok(ch);
  assert.equal(ch[1].team, 0);
  assert.equal(ch[1].rec.preset, 1);
  assert.equal(ch[1].duty.length, 11);
  assert.deepEqual(ch[1].changes, [{ kind: 'swap', a: lu[1], b: lu[2] }], 'U6: the swap goes with the tactic');
  assert.ok(acts.some((a) => a[0] === 'resume'));
  // back from the pause tactic screen returns to the pause menu
  m.go('pause', { replace: true }); m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  m.handle({ type: 'back' });
  assert.equal(m.screen, 'pause');
});

test('pad: LB / RB / Y → tabPrev / tabNext / auto', async () => {
  let onConn = null;
  const prevW = globalThis.window;
  globalThis.window = { addEventListener: (n, f) => { if (n === 'gamepadconnected') onConn = f; } };
  try {
    const { createGamepads } = await import('../src/engine/input/gamepad.js');
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false }));
    const pad = { connected: true, axes: [0, 0], buttons };
    const gp = createGamepads({ getGamepads: () => [pad] });
    onConn?.();
    const got = [];
    const press = (k) => { buttons[k].pressed = true; gp.poll((t) => got.push(t)); buttons[k].pressed = false; gp.poll((t) => got.push(t)); };
    press(4); press(5); press(3);
    assert.deepEqual(got, ['tabPrev', 'tabNext', 'auto']);
  } finally { globalThis.window = prevW; }
});

test('persistence: su.tac.<CODE> round trip; a bad record is ignored', () => {
  const st = mem(), team = teams.teams[3];
  const res = { form: '4-3-3', lineup: api.defaultLineup(team, '4-3-3'), duty: api.dutiesFor('4-3-3', 6), rec: api.makeTacRec(6) };
  saveTactic(api, team, res, st);
  const back = loadSavedTactic(api, team, st);
  assert.deepEqual(back.rec, res.rec);
  assert.deepEqual(back.lineup, res.lineup);
  assert.equal(back.form, '4-3-3');
  st.setItem(`su.tac.${team.code}`, JSON.stringify({ v: 1, rec: [99], duty: [], lineup: [1], form: '4-4-2' }));
  assert.equal(loadSavedTactic(api, team, st), null);
});

test('HUD: OFFSIDE caption (quick restarts too; the free kick keeps it), tactic notices, OFFSIDES row', () => {
  const setup = matchSetup(teams, { home: 'BRA', away: 'ARG', humans: [{ team: 0 }, null] });
  const state = createMatch(setup);
  const hud = createHud({ T, setup });
  state.tick = 100;
  hud.update(state, [{ kind: 'offside', by: 9, team: 0, x: 30, y: 40 }, { kind: 'whistle', why: 'offside' }]);
  assert.equal(hud._s.caption.text, 'OFFSIDE');
  state.tick = 101;
  hud.update(state, [{ kind: 'phase', phase: 'freekick', prev: 'play' }]);
  assert.equal(hud._s.caption.text, 'OFFSIDE', 'the free kick keeps the OFFSIDE caption');
  const L = createLayer();
  state.tick = 100 + T_OFFSIDE - 1; hud.draw(L, { state, prev: state, camPx: [0, 0], quickRestarts: true });
  assert.ok(hud._s.caption, 'still shown at 1.5 s - 1 tick');
  state.tick = 100 + T_OFFSIDE; hud.draw(L, { state, prev: state, camPx: [0, 0], quickRestarts: true });
  assert.equal(hud._s.caption, null);
  // tactic notices
  hud.update(state, [{ kind: 'tactic', team: 1, band: 4, why: 'band' }]);
  assert.equal(hud._s.notice.text, 'ARG: ALL IN');
  state.aux.adj0 = 1 << 3;
  hud.update(state, [{ kind: 'tactic', team: 0, band: 0, why: 'band' }]);
  assert.equal(hud._s.notice.text, 'BRA: MAN DOWN');
  hud.notice('BRA: NEW TACTIC', state.tick);
  L.clear(); hud.draw(L, { state, prev: state, camPx: [0, 0] });
  assert.ok(hud._s.notice);
  state.tick += T_NOTICE; hud.draw(L, { state, prev: state, camPx: [0, 0] });
  assert.equal(hud._s.notice, null);
  // full time: OFFSIDES row
  state.aux.offs0 = 2; state.aux.offs1 = 0;
  L.clear(); hud.drawCard(L, 'full', state, 0);
  assert.ok(L.used);
});

test('HUD: radar offside line = the second-last defender (never in the own half); names follow the lineup', () => {
  const setup = matchSetup(teams, { home: 'BRA', away: 'ARG', humans: [{ team: 0 }, null] });
  const st0 = createMatch(setup);
  const hud = createHud({ T, setup });
  // kick-off: the line is the second-last defender (the CB line, ~20 m from his goal), both ends symmetric
  const y0 = hud.offsideLineY(st0, 0), y1 = hud.offsideLineY(st0, 1), Ln = st0.ball.y * 2;
  assert.ok(Math.abs(y0 + y1 - Ln) < 1e-6, `symmetric (${y0}, ${y1})`);
  assert.ok(Math.min(y0, Ln - y0) > 10 && Math.min(y0, Ln - y0) < 30, `CB line (${y0})`);
  // every defender of team 1 pushed past halfway → the line is capped at halfway (no offside in the own half)
  const far = y0 < Ln / 2 ? 1 : -1;      // direction away from team 1's goal
  for (let j = 12; j < 22; j++) st0.players[j].y = Ln / 2 + far * 20;
  assert.ok(Math.abs(hud.offsideLineY(st0, 0) - Ln / 2) < 1e-6, 'halfway cap');
  // the ball behind the defenders → the ball is the line
  for (let j = 12; j < 22; j++) st0.players[j].y = Ln / 2 - far * 30;
  st0.ball.y = Ln / 2 - far * 50;
  assert.ok(Math.abs(hud.offsideLineY(st0, 0) - st0.ball.y) < 1e-6, 'ball line');
  // names: a lineup with a bench player in slot 10 → the HUD name of player 10 is his
  const bra = teams.teams.find((t) => t.code === 'BRA');
  const lu = api.defaultLineup(bra, bra.formation);
  const benchFw = bra.players.find((p) => !p.starter && p.pos === 'FW');
  lu[10] = benchFw.num;
  const s2 = matchSetup(teams, { home: 'BRA', away: 'ARG', humans: [{ team: 0 }, null], lineups: [lu, null] });
  const state = createMatch(s2), h2 = createHud({ T, setup: s2 });
  h2.update(state, []);
  assert.equal(state.players[10].num, benchFw.num);
  assert.equal(h2.names[10], (benchFw.shortAscii || benchFw.short).toUpperCase().slice(0, 12));
});

test('tactics api: the real game/tactics.js is used; no embedded copy; local code agrees with the json', async () => {
  assert.equal(api.real, true);
  const real = JSON.parse(fs.readFileSync(`${ROOT}/data/tactics.json`, 'utf8'));
  const TA = await import('../src/game/view/tactics-api.js');
  assert.equal(TA.FALLBACK, undefined, 'no embedded tactics data in the front (D-U5b-front-1)');
  assert.throws(() => wrapApi({ formations: T.formations }, null).keys, /tactics\.json/);
  await assert.rejects(loadTacticsApi({ formations: T.formations }, { fetchJson: async () => null }), /tactics\.json/);
  // the front's local implementation (no GAME module) over the CURRENT json = game/tactics.js
  const loc = wrapApi({ formations: T.formations, ai: T.ai, gameplay: T.gameplay, tactics: real }, null);
  assert.equal(loc.real, false);
  assert.deepEqual(loc.keys, real.keys);
  assert.equal(loc.presetList().length, real.presets.length);
  real.presets.forEach((p, i) => {
    assert.ok(PRESET_EN[p.id], `English menu name for ${p.id}`);
    const a = loc.makeTacRec(i), b = TM.makeTacRec(T, i);
    for (const k of real.keys) if (k !== 'auto') assert.equal(a[k], b[k], `${p.id}.${k}`);
    for (let band = 0; band < (real.adjust?.bands?.length || 1); band++) {
      for (const mods of [0, 1, 2]) assert.deepEqual(loc.effective(b, band, mods), TM.applyBand(T, b, band, mods), `${p.id} band ${band} mods ${mods}`);
    }
  });
  for (const k of CONTROLS) {
    assert.ok(real.axes[k], k);
    assert.equal(loc.nLevels(k), api.nLevels(k), `${k} levels`);
  }
  assert.deepEqual(api.dutyOrder(), real.dutyOrder);
});

test('pause TACTICAL VIEW shows the levels in effect (applyBand), starred, with the band named', () => {
  const setup = matchSetup(teams, { home: 'BRA', away: 'ARG', humans: [{ team: 0 }, null] });
  const state = createMatch(setup);
  const { m } = mkMenus({ env: { state: () => state } });
  const base = state.tac[1];
  const l0 = m.boardLines(state, 1);
  assert.ok(!l0.some((s) => s.includes('*')), 'no band: no star');
  // CHASE (band 3) + man down: block / press / after loss move per data/tactics.json adjust
  state.aux.adj1 = 3 | (1 << 3);
  const eff = TM.applyBand(T, base, 3, 1);
  const l1 = m.boardLines(state, 1);
  assert.ok(l1.length <= 8 && l1.every((s) => s.length <= 25), JSON.stringify(l1));
  assert.ok(l1[1].includes(`BLOCK ${api.levelName('block', eff.block)}`), l1[1]);
  assert.ok(l1[2].startsWith(`PRESS ${api.levelName('press', eff.press)}`), l1[2]);
  assert.ok(l1.some((s) => s.startsWith(`AFTER LOSS ${api.levelName('afterLoss', eff.afterLoss)}`)), 'after loss in effect');
  if (eff.block !== base.block) assert.ok(l1[1].endsWith('*'), 'a moved level is starred');
  assert.equal(l1[l1.length - 1], '* = CHASE MAN DOWN');
  assert.ok(!l1.some((s) => s.startsWith('MODE ')), 'no more base levels + MODE');
});

test('SQUAD: every abbreviation is spelled out (stat words, legend, AI ONLY uses)', () => {
  for (const a of ['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling']) {
    assert.ok(ATTR_WORD[a] && ATTR_WORD[a].length <= 9, a);
  }
  for (const k of ['positioning', 'vision']) assert.ok(/^AI /.test(AI_ONLY_USE[k]) && AI_ONLY_USE[k].length <= 12, k);
  for (const k of ['pick', 'pause']) { assert.ok(SQUAD_LEGEND[k].length <= 51, k); assert.match(SQUAD_LEGEND[k], /OVR=.*(FIT|NRG)=.*AI ONLY/); }
});
