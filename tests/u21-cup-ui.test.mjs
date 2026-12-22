// U21 G2 — the v2 INTERNATIONAL CUP screens and the v2 TEAM EDITOR (src/game/view/cup-ui/*),
// headless: the real cup-screens.js / team-editor.js state with a fake menus object, the real UI
// runtime on a font layer, events routed like scenes/game.js (tools/qa/lib/cup-ui-harness.mjs).
// Every screen draws (full + compact), the legacy actions are reachable from the new screens,
// mouse / keys work, the editor's modals guard delete / overwrite / unsaved changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cupHarness, TEAMS } from '../tools/qa/lib/cup-ui-harness.mjs';
import { cupStatus, nextUserMatch } from '../src/game/cup.js';
import * as TI from '../src/game/teamimport/index.js';

const CUP_SCREENS = ['cup', 'cupmode', 'cupteam', 'cupdraw', 'cuphub', 'cupgroups', 'cupbracket', 'cupresults', 'cupscorers', 'cupsquad'];
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Fresh harness with a new cup (ESP) on its hub. */
async function withCup(mode = 'full', code = 'ESP') {
  const h = await cupHarness({ mode });
  h.cs.open();
  h.cs.v2.fire('cupmode', '1 PLAYER');
  h.cs.newCup(code);
  h.cs.v2.hub();
  h.draw();
  return h;
}

test('every cup screen draws with the frame, full and compact, mouse / key / pad / touch', async () => {
  for (const mode of ['full', 'compact']) {
    const h = await withCup(mode);
    h.cs.v2.fire('cuphub', 'SIMULATE MATCH');   // a round of results
    for (const s of CUP_SCREENS) {
      h.m.screen = s;
      if (s === 'cup') h.cs.saved = h.cs.cup;
      for (const dev of ['mouse', 'key', 'pad', 'touch']) {
        const scr = h.draw(dev);
        assert.ok(scr, `${mode} ${s}: a v2 module`);
        assert.ok(h.used() > 0.12, `${mode} ${s} ${dev}: drawn (${h.used().toFixed(2)})`);
      }
      // the top bar is ui:LO (14) and the bottom bar line is ui:HI (13)
      assert.equal(h.L.px[2 * h.L.w + 300], 14 + 1, `${mode} ${s}: top bar`);
    }
    // champion + eliminated variants
    for (let i = 0; i < 9 && h.cs.cup.status === 'playing'; i++) h.cs.v2.fire('cuphub', 'SIMULATE MATCH');
    if (!h.cs.cup.finished) h.cs.v2.fire('cuphub', 'SIMULATE TO END');
    h.cs.v2.hub(); h.draw();
    assert.ok(h.m.screen === 'cupchamp' || h.m.screen === 'cuphub');
    assert.ok(h.used() > 0.2);
    h.m.screen = 'cupbracket'; h.draw();
    assert.ok(h.ui.rect('br:F1') || h.ui.rect(`br:${h.cs.cup.rounds[6].fixtures[0].id}`), 'the final box');
  }
});

test('hub: PLAY / SIMULATE / PLAYERS / ONLINE CO-OP are the legacy actions; keyboard reaches them', async () => {
  const h = await withCup();
  assert.equal(h.m.screen, 'cuphub');
  const mt = nextUserMatch(h.cs.cup);
  h.click('cup:play');
  assert.deepEqual(h.log.filter((x) => x[0] === 'play').pop(), ['play', mt.id], 'PLAY MATCH → playMatch (pre-match SQUAD)');
  h.draw();
  h.click('cup:players:inc'); h.draw();
  assert.equal(h.cs.cup.players, 2, 'PLAYERS → 2 co-op');
  h.click('cup:players:dec'); h.draw();
  assert.ok(!h.cs.cup.players || h.cs.cup.players === 1);
  h.click('cup:online');
  assert.ok(h.log.some((x) => x[0] === 'room'), 'ONLINE CO-OP → the room');
  h.draw();
  // keys: focus lands on a button, FIRE on SIMULATE plays the matchday → results
  h.ev({ type: 'down' }); h.draw('key');
  let guard = 0;
  while (h.ui.focusId !== 'cup:sim' && guard++ < 20) { h.ev({ type: guard < 10 ? 'right' : 'down' }); h.draw('key'); }
  assert.equal(h.ui.focusId, 'cup:sim', 'keyboard reaches SIMULATE');
  const cur = h.cs.cup.cur;
  h.ev({ type: 'fire' }); h.draw('key');
  assert.equal(h.cs.cup.cur, cur + 1);
  assert.equal(h.m.screen, 'cupresults');
  // results: ◀ ▶ rounds; CONTINUE → hub
  h.click('res:continue'); h.draw();
  assert.equal(h.m.screen, 'cuphub');
  // BACK on the hub = the legacy back (saves, to PLAY)
  h.ev({ type: 'back' });
  assert.equal(h.m.screen, 'play');
  assert.ok(globalThis.localStorage.getItem('su.cup.v1'), 'saved');
});

test('rail / tabs: groups, bracket, results, scorers, squad and back to the hub', async () => {
  for (const mode of ['full', 'compact']) {
    const h = await withCup(mode);
    h.cs.v2.fire('cuphub', 'SIMULATE MATCH'); h.cs.v2.hub(); h.draw();
    for (const id of ['cupgroups', 'cupbracket', ...(mode === 'full' ? ['cupresults', 'cupscorers'] : []), 'cupsquad']) {
      h.click('nav:' + id); h.draw();
      assert.equal(h.m.screen, id, `${mode}: rail ${id}`);
      h.ev({ type: 'back' }); h.draw();
      assert.equal(h.m.screen, id === 'cupresults' ? 'cuphub' : 'cuphub', `${mode}: back from ${id}`);
    }
    if (mode === 'compact') {
      h.click('nav:more'); h.draw();
      assert.ok(h.ui.menuOpen, 'MORE opens a menu');
      h.ev({ type: 'back' }); h.draw();
    }
  }
});

test('nation pick: region tabs, sortable columns, click selects, again picks; RANDOM row', async () => {
  const h = await cupHarness();
  h.cs.open(); h.cs.v2.fire('cupmode', '1 PLAYER'); h.draw(); h.draw();
  assert.equal(h.m.screen, 'cupteam');
  const scr = h.screen();
  assert.equal(scr.rows().length, TEAMS.teams.length + 1);
  assert.equal(scr.rows()[0].k, 0, 'RANDOM first');
  // AFRICA only
  h.click('pick:region:4'); h.draw();
  assert.ok(scr.rows().slice(1).every((r) => r.region === 'AFR'));
  // sort by code ascending (header click), then reverse
  h.click('pick:list:h:code'); h.draw();
  const codes = scr.rows().slice(1).map((r) => r.code);
  assert.deepEqual(codes, codes.slice().sort());
  h.click('pick:list:h:code'); h.draw();
  assert.deepEqual(scr.rows().slice(1).map((r) => r.code), codes.slice().reverse());
  h.click('pick:region:0'); h.draw();
  // click NGA: selected, again: the draw with NGA
  h.click('pick:list:r:NGA'); h.draw();
  assert.equal(h.cs.v2.pickCode(h.cs.pick), 'NGA');
  assert.equal(h.m.screen, 'cupteam');
  h.click('pick:list:r:NGA'); h.draw();
  assert.equal(h.m.screen, 'cupdraw');
  assert.equal(h.cs.cup.user, 'NGA');
  h.click('draw:continue'); h.draw();
  assert.equal(h.m.screen, 'cuphub');
  // the legacy 3D figures were turned off on entering the pick
  assert.ok(h.log.some((x) => x[0] === 'figures' && Array.isArray(x[1]) && x[1].length === 0));
  // RANDOM through the PICK button
  const h2 = await cupHarness({ seed: 9 });
  h2.cs.open(); h2.cs.v2.fire('cupmode', '1 PLAYER'); h2.draw(); h2.draw();
  h2.click('pick:list:r:RND'); h2.draw();
  h2.click('pick:go'); h2.draw();
  assert.equal(h2.m.screen, 'cupdraw');
  assert.ok(TEAMS.teams.some((t) => t.code === h2.cs.cup.user));
  // BACK from the pick → PLAYERS
  const h3 = await cupHarness();
  h3.cs.open(); h3.cs.v2.fire('cupmode', '1 PLAYER'); h3.draw();
  h3.ev({ type: 'back' });
  assert.equal(h3.m.screen, 'cupmode');
});

test('entry: CONTINUE and NEW CUP (confirm modal); bracket boxes open their round', async () => {
  const h = await withCup();
  h.cs.v2.fire('cuphub', 'SIMULATE MATCH');
  h.cs.open(); h.draw();
  assert.equal(h.m.screen, 'cup');
  h.click('cup:new'); h.draw();
  assert.ok(h.ui.modalOpen, 'NEW CUP asks first (replaces the saved cup)');
  h.ev({ type: 'back' }); h.draw();
  assert.ok(!h.ui.modalOpen);
  assert.equal(h.m.screen, 'cup');
  h.click('cup:continue'); h.draw();
  assert.equal(h.m.screen, 'cuphub');
  for (let i = 0; i < 3 && cupStatus(h.cs.cup) === 'playing'; i++) h.cs.v2.fire('cuphub', 'SIMULATE MATCH');
  if (cupStatus(h.cs.cup) !== 'playing') h.cs.v2.fire('cuphub', 'SIMULATE TO END');
  h.cs.v2.to('cupbracket'); h.draw();
  const r16 = h.cs.cup.rounds.find((r) => r.key === 'R16');
  h.click(`br:${r16.fixtures[0].id}`); h.draw();
  assert.equal(h.m.screen, 'cupresults');
  assert.equal(h.cs.cup.rounds[h.cs.round].key, 'R16');
  // ◀ ▶ change the round (unconsumed arrows on the results screen)
  const rd = h.cs.round;
  h.ev({ type: 'left' });
  h.ev({ type: 'left' }); h.draw();
  assert.ok(h.cs.round <= rd);
});

test('online guest hub is read-only: no PLAY / SIMULATE, LEAVE CUP in the rail', async () => {
  const h = await withCup();
  h.cs.net = { role: 'guest', room: { close() {} }, connected: true };
  h.draw();
  assert.equal(h.ui.rect('cup:play'), null);
  assert.equal(h.ui.rect('cup:sim'), null);
  assert.ok(h.ui.rect('nav:leave'));
  h.click('nav:leave'); h.draw();
  assert.ok(h.ui.modalOpen);
});

test('squad status and scorers sort by header click', async () => {
  const h = await withCup();
  for (let i = 0; i < 2; i++) h.cs.v2.fire('cuphub', 'SIMULATE MATCH');
  h.cs.v2.to('cupsquad'); h.draw();
  h.click('sq:list:h:fitp'); h.draw();
  assert.deepEqual(h.screen().state.sort, { key: 'fitp', dir: -1 });
  h.cs.v2.to('cupscorers'); h.draw();
  h.click('sc:list:h:name'); h.draw();
  assert.deepEqual(h.screen().state.sort, { key: 'name', dir: 1 });
});

test('team editor: paste a CSV → edit (text boxes, steppers, kit menu) → save; same code asks REPLACE; delete asks', async () => {
  for (const mode of ['full', 'compact']) {
    const h = await cupHarness({ mode });
    h.m.screen = 'editor'; h.editor.open(); await tick(); await tick();
    h.draw();
    assert.equal(h.editor.mode, 'list');
    // PASTE → the import page with the paste box focused; paste a CSV
    h.click('ed:paste'); h.draw(); h.draw();
    assert.equal(h.editor.mode, 'import');
    assert.equal(h.ui.focusId, 'ed:pastebox');
    const csv = TI.teamToCsv(TEAMS.teams.find((t) => t.code === 'SWE'));
    h.ev({ type: 'paste', text: csv }); await tick(); await tick(); h.draw();
    assert.equal(h.editor.mode, 'edit', `${mode}: pasted → edit (${h.editor.status})`);
    // full text entry turned on for the focused name box (letters, case kept)
    h.click('ed:name'); h.draw(); h.draw();
    assert.ok(h.log.some((x) => x[0] === 'textEntry' && x[1] === true && x[2] === true), 'full text entry');
    for (let i = 0; i < 20; i++) h.ev({ type: 'back', code: 'Backspace' });
    for (const ch of 'Svezia') h.ev({ type: 'char', ch });
    h.draw();
    assert.equal(h.editor.team.name, 'Svezia');
    h.click('ed:code'); h.draw();
    for (let i = 0; i < 4; i++) h.ev({ type: 'back', code: 'Backspace' });
    for (const ch of 'swe') h.ev({ type: 'char', ch });
    h.draw();
    assert.equal(h.editor.team.code, 'SWE');
    // kit colour: stepper and the colour menu
    const before = h.editor.team.kits.home.shirt;
    h.click('ed:k:shirt:inc'); h.draw();
    assert.notEqual(h.editor.team.kits.home.shirt, before);
    h.click('ed:sw:shorts'); h.draw();
    assert.ok(h.ui.menuOpen, 'swatch → colour menu');
    h.ev({ type: 'down' }); h.ev({ type: 'fire' }); h.draw();
    // player: number stepper, attribute stepper, XI toggle
    const p = h.editor.team.players[h.editor.psel], sp = p.speed;
    h.click('ed:a:speed:inc'); h.draw();
    assert.equal(p.speed, Math.min(10, Math.round(10 * sp + 1) / 10));   // U65: one point of 1-100
    h.click('ed:pxi'); h.draw();
    assert.equal(h.editor.team.players.filter((q) => q.starter).length, 10);
    h.click('ed:pxi'); h.draw();
    // SAVE → saved (new team)
    h.click('ed:save'); await tick(); await tick(); h.draw();
    assert.equal(h.customs().length, 1, `${mode}: saved (${h.editor.status})`);
    assert.equal(h.editor.dirty, false);
    // paste it again and SAVE: the same code asks REPLACE / SAVE AS NEW / CANCEL
    h.editor.v2.dropEdit(); h.draw();
    h.ev({ type: 'paste', text: csv }); await tick(); await tick(); h.draw();
    assert.equal(h.editor.mode, 'edit');
    h.click('ed:code'); h.draw();
    for (let i = 0; i < 4; i++) h.ev({ type: 'back', code: 'Backspace' });
    for (const ch of 'SWE') h.ev({ type: 'char', ch });
    h.draw();
    h.click('ed:save'); h.draw();
    assert.ok(h.ui.modalOpen, 'same code → modal');
    h.ev({ type: 'fire' }); await tick(); h.draw();   // default = CANCEL
    assert.equal(h.customs().length, 1);
    h.click('ed:save'); h.draw();
    h.ev({ type: 'left' }); h.ev({ type: 'left' }); h.ev({ type: 'fire' }); await tick(); await tick(); h.draw();   // REPLACE
    assert.equal(h.customs().length, 1, 'replaced, not added');
    // BACK with changes → modal; DROP CHANGES
    h.click('ed:a:speed:dec'); h.draw();
    assert.ok(h.editor.dirty);
    h.ev({ type: 'back' }); h.draw();
    assert.ok(h.ui.modalOpen, 'unsaved → modal');
    h.ev({ type: 'left' }); h.ev({ type: 'left' }); h.ev({ type: 'fire' }); h.draw();
    assert.equal(h.editor.mode, 'list');
    // DELETE asks; CANCEL keeps it; DELETE removes it
    h.draw();
    h.click('ed:del'); h.draw();   // the first team is selected
    assert.ok(h.ui.modalOpen);
    h.ev({ type: 'back' }); h.draw();
    assert.equal(h.customs().length, 1);
    h.click('ed:del'); h.draw();
    h.ev({ type: 'left' }); h.ev({ type: 'fire' }); h.draw();
    assert.equal(h.customs().length, 0, `${mode}: deleted`);
    // the row context menu has the legacy actions
    h.editor.v2.openImport(); h.draw();
    assert.ok(h.ui.rect('ed:url') && h.ui.rect('ed:fetch') && h.ui.rect('ed:lang:inc') && h.ui.rect('ed:year:inc'));
    h.ev({ type: 'back' }); h.draw();
    assert.equal(h.editor.mode, 'list');
    h.ev({ type: 'back' });
    assert.equal(h.m.screen, 'play');
  }
});

test('team editor: import page URL box and the squad pick page', async () => {
  const h = await cupHarness();
  h.m.screen = 'editor'; h.editor.open(); await tick(); h.draw();
  h.click('ed:import'); h.draw();
  h.click('ed:url'); h.draw();
  for (const ch of 'Brazil') h.ev({ type: 'char', ch });
  h.draw();
  assert.equal(h.editor.imp.url, 'Brazil');
  h.click('ed:lang:inc'); h.draw();
  assert.equal(h.editor.imp.lang, 'es');
  h.click('ed:year:inc'); h.draw();
  assert.equal(h.editor.imp.year, 2026);
  h.click('ed:yearclr'); h.draw();
  assert.equal(h.editor.imp.year, 0);
  // the fake fetch fails: the message is a toast (no crash)
  h.click('ed:fetch'); await tick(); await tick(); h.draw();
  assert.ok(/CONNECTION|FAILED|WIKIPEDIA/.test(h.editor.status), h.editor.status);
  assert.ok(h.ui.toasts.length >= 1);
  // the pick page (as after a page with several squads)
  Object.assign(h.editor.imp, { squads: [{ heading: 'Group A: Brazil', n: 23 }, { heading: 'Group A: Spain', n: 23 }], text: '', ref: { title: 'X' } });
  h.editor.mode = 'pick'; h.draw();
  assert.ok(h.ui.rect('ed:squads:r:1'));
  h.ev({ type: 'back' }); h.draw();
  assert.equal(h.editor.mode, 'import');
});

test('redraw cost: hub, pick and editor ≤ 4 ms per redraw (node)', async () => {
  const h = await withCup();
  h.cs.v2.fire('cuphub', 'SIMULATE MATCH'); h.cs.v2.hub();
  const time = (n = 30) => { for (let i = 0; i < 5; i++) h.draw(); const t0 = performance.now(); for (let i = 0; i < n; i++) h.draw(); return (performance.now() - t0) / n; };
  const hub = time();
  h.cs.v2.openPick(); const pick = time();
  h.m.screen = 'editor'; h.editor.open(); await tick();
  h.editor.startEdit(JSON.parse(JSON.stringify(TEAMS.teams[0])), -1); const ed = time();
  h.m.screen = 'cupbracket'; const br = time();
  for (const [k, v] of Object.entries({ hub, pick, ed, br })) assert.ok(v <= 4, `${k} ${v.toFixed(2)} ms`);
});
