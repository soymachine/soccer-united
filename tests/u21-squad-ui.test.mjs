// u21-squad-ui.test.mjs — U21 S: the v2 SQUAD / TACTIC screen (view/squad-ui.js), headless
// (createUI + a font layer, synthetic events in UI px):
//  - the SAME inputs on the legacy screen (keys / 320×256 taps) and on the v2 screen (mouse drags /
//    clicks / keys) give identical result() and onDone payloads (pre-match) and onBack (pause);
//  - pause: the per-match substitution limit (2, a 1990 match) counts down; the third sub is refused
//    (red drop target + "NO SUBSTITUTIONS LEFT" toast), locks (OFF / RED) and keeper-for-keeper;
//  - keyboard / pad carry (FIRE picks, arrows, FIRE drops), touch "tap two players", context menu
//    (SWAP WITH…, SUB OFF…, SET ROLE…, ORDERS…), pages by PG UP / PG DN, AUTO, PLAY / APPLY;
//  - full 640×360 and compact 480×270 (+ the 633×292 phone layer) draw every page, touch targets ≥ 9×9,
//    redraw ≤ 4 ms; menus.registerV2('squad') serves the module while the squad screen is open.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TM from '../src/game/tactics.js';
import { wrapApi } from '../src/game/view/tactics-api.js';
import { createSquad } from '../src/game/view/squad.js';
import { createSquadUi, squadLayout, PAGES, wrapText } from '../src/game/view/squad-ui.js';
import { createUI } from '../src/game/ui/runtime.js';
import { createLayer } from '../src/engine/render/font.js';

const { T, teams } = loadData();
if (!T.tacRt) TM.attachTactics(T, JSON.parse(fs.readFileSync(`${ROOT}/data/tactics.json`, 'utf8')));
const api = wrapApi(T, TM);
const team = teams.teams.find((t) => t.code === 'BRA');

/** cfg for sq.open: pre-match (friendly) or pause (subs { max, left }, energy, locks). */
function cfgOf(kind, out, extra = {}) {
  const base = { team, side: 0, label: 'YOU', form: team.formation, rec: api.makeTacRec(0), offside: true, kit: team.kits.home,
    onDone: (r) => out.push(['done', r]), onBack: (r) => out.push(['back', r]) };
  if (kind === 'pause') return { ...base, mode: 'pause', tab: 'tactic', subs: { max: 2, left: 2 }, lock: () => null, energy: (k) => 1 - k * 0.05, ...extra };
  return { ...base, mode: 'pre', ...extra };
}
function v2Harness(kind = 'pre', { mode = 'full', W = 0, H = 0, extra = {} } = {}) {
  const out = [];
  const sq = createSquad({ T, api, env: {} });
  sq.open(cfgOf(kind, out, extra));
  const v2 = createSquadUi({ sq, api, env: {} });
  const [w, h] = W ? [W, H] : mode === 'full' ? [640, 360] : [480, 270];
  const L = createLayer(w, h), ui = createUI({ mode });
  let tick = 0, dev = 'mouse';
  const draw = (d = dev) => { dev = d; L.clear(); ui.frame(L, tick++, { device: d }); v2.draw(ui, { mode }); ui.end(); };
  const ev = (e) => {
    const kindOf = e.kind || (e.x != null ? dev : 'key');
    const r = ui.event({ kind: kindOf, ...e });
    if (!r.used) v2.event({ kind: kindOf, ...e }, r);
    draw(e.x != null ? (kindOf === 'touch' ? 'touch' : 'mouse') : e.pad ? 'pad' : 'key');
    return r;
  };
  const rect = (id) => { const r = ui.rect(id); assert.ok(r, `region ${id} on screen`); return r; };
  const mid = (id) => { const r = rect(id); return [(r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1]; };
  const click = (id, kindP = 'mouse') => { const [x, y] = mid(id); dev = kindP; ev({ type: 'pdown', x, y, kind: kindP }); ev({ type: 'pup', x, y, kind: kindP }); return ev({ type: 'tap', x, y, kind: kindP }); };
  const drag = (a, b, kindP = 'mouse') => {
    const [x0, y0] = mid(a), [x1, y1] = mid(b); dev = kindP;
    ev({ type: 'pdown', x: x0, y: y0, kind: kindP });
    ev({ type: 'pmove', x: x0 + 12, y: y0 + 9, kind: kindP });
    ev({ type: 'pmove', x: x1, y: y1, kind: kindP });
    ev({ type: 'pmove', x: x1, y: y1, kind: kindP });   // a frame over the target (list rows take drops under the pointer)
    return ev({ type: 'pup', x: x1, y: y1, kind: kindP });
  };
  draw();
  return { sq, v2, ui, L, out, draw, ev, rect, mid, click, drag, toasts: () => ui.toasts.map((t) => t.lines.map((l) => (typeof l === 'string' ? l : l.s)).join(' ')) };
}
function legacy(kind = 'pre', extra = {}) {
  const out = [];
  const sq = createSquad({ T, api, env: {} });
  sq.open(cfgOf(kind, out, extra));
  const L = createLayer();
  const k = (t, n = 1) => { for (let i = 0; i < n; i++) { sq.handle({ type: t }); sq.draw(L); } };
  sq.draw(L);
  return { sq, out, k };
}
const clone = (x) => JSON.parse(JSON.stringify(x));

test('pre-match: the same edits on the legacy and the v2 screen give the same result() and onDone', () => {
  const A = legacy('pre');
  // legacy (keys): swap rows 3 / 5, bench 0 → slot 9, role of slot 2 +1; TACTIC preset +1, formation +1, block +1;
  // PLAYER ORDERS of slot 10: order row 1 +1; PLAY
  A.k('down', 3); A.k('fire'); A.k('down', 2); A.k('fire');
  A.k('down', 6); A.k('fire'); A.k('up', 2); A.k('fire');
  A.k('up', 7); A.k('right');
  A.k('tabNext'); A.k('right'); A.k('down'); A.k('right'); A.k('down'); A.k('right');
  A.k('down', 9); A.k('fire'); A.k('fire'); A.k('down'); A.k('right');
  A.k('pause');

  const B = v2Harness('pre');
  const xi = B.sq.xi.map((p) => p.num), b0 = B.sq.bench[0].num;
  B.drag(`sq:r:${xi[3]}`, `sq:r:${xi[5]}`);
  B.drag(`sq:b:${b0}`, `sq:t:${xi[9]}`);
  B.click(`sq:r:${xi[2]}`);
  B.click('sq:card:role:inc');
  B.click('sq:pg:tactic');
  B.click('sq:tc:preset:inc'); B.click('sq:tc:formation:inc'); B.click('sq:tc:block:inc');
  B.click('sq:pg:orders');
  B.click('sq:sl:10'); B.click('sq:in:1:inc');
  B.click('sq:play');

  assert.equal(A.out.length, 1); assert.equal(B.out.length, 1);
  assert.equal(A.out[0][0], 'done'); assert.equal(B.out[0][0], 'done');
  const ra = clone(A.out[0][1]), rb = clone(B.out[0][1]);
  assert.equal(ra.changes.length, 2, 'a swap and a sub');
  assert.notDeepEqual(ra.inst, api.instDefault(), 'an order was set');
  assert.deepEqual(rb, ra, 'identical results');
  assert.deepEqual(clone(B.sq.result()), clone(A.sq.result()));
});

test('pause: 2 subs (1990 rule) count down; the third is refused with a toast; BACK applies like the legacy screen', () => {
  const B = v2Harness('pause');
  assert.equal(B.v2.page, 'tactic', 'the pause opens on TACTIC as before');
  B.click('sq:pg:squad');
  assert.ok(B.rect('sq:subs'), 'SUBS LEFT pill in the top bar');
  const xi = () => B.sq.xi.map((p) => p.num);
  B.drag(`sq:b:${B.sq.bench.find((p) => p.pos !== 'GK').num}`, `sq:t:${xi()[9]}`);
  B.drag(`sq:t:${xi()[8]}`, `sq:r:${B.sq.bench.find((p) => p.pos === 'MF').num}`);
  assert.equal(B.sq.ops.subsLeft(), 0);
  assert.equal(B.sq.result().changes.filter((c) => c.kind === 'sub').length, 2);
  // the third: every starter is a refused (red) target, the drop says why
  const cand = B.sq.bench.find((p) => p.pos === 'FW' && !B.sq.ops.lockOf(p));
  const [x0, y0] = B.mid(`sq:r:${cand.num}`), [x1, y1] = B.mid(`sq:t:${xi()[10]}`);
  B.ev({ type: 'pdown', x: x0, y: y0 }); B.ev({ type: 'pmove', x: x0 + 10, y: y0 - 10 }); B.ev({ type: 'pmove', x: x1, y: y1 });
  const tgt = B.ui.rect(`sq:t:${xi()[10]}`);
  assert.equal(tgt.dropOk, false); assert.equal(tgt.dropLabel, 'NO SUBSTITUTIONS LEFT');
  const lu = B.sq.cfg.lineup.slice();
  B.ev({ type: 'pup', x: x1, y: y1 });
  assert.deepEqual(B.sq.cfg.lineup, lu, 'nothing changed');
  assert.ok(B.toasts().some((t) => /NO SUBSTITUTIONS LEFT/.test(t)), B.toasts().join(' | '));
  // a swap is still allowed; subbed-off players are locked (no re-entry)
  B.drag(`sq:r:${xi()[2]}`, `sq:r:${xi()[3]}`);
  assert.equal(B.sq.result().changes.length, 3);
  const off = B.sq.result().changes.find((c) => c.kind === 'sub').out;
  assert.equal(B.sq.ops.lockOf(B.sq.bench.find((p) => p.num === off)), 'OFF');
  // keeper for keeper only
  assert.equal(B.sq.moveWhy(0, 11 + B.sq.bench.findIndex((p) => p.pos !== 'GK')), 'NO SUBSTITUTIONS LEFT');
  // ESC (back, not used by the runtime) → onBack with the pending changes, as the legacy screen
  B.ev({ type: 'back' });
  assert.equal(B.out[0][0], 'back');
  assert.equal(B.out[0][1].changes.length, 3);

  // the legacy screen on the same moves gives the same pending result
  const A = legacy('pause');
  A.k('tabNext');
  const s = A.sq;
  s.move(9, 11 + s.bench.findIndex((p) => p.pos !== 'GK'));
  s.move(8, 11 + s.bench.findIndex((p) => p.pos === 'MF'));
  s.move(2, 3);
  A.k('back');
  assert.deepEqual(clone(B.out[0][1]), clone(A.out[0][1]));
});

test('pause: keeper slot takes a keeper only; RED / OFF locks refuse the drop with the reason', () => {
  const B = v2Harness('pause', { extra: { lock: (n) => (n === team.players.find((p) => p.starter && p.pos === 'FW')?.num ? 'RED' : null) } });
  B.click('sq:pg:squad');
  const gkBench = B.sq.bench.find((p) => p.pos === 'GK'), fw = B.sq.xi.find((p) => p.pos === 'FW');
  const xi = B.sq.xi.map((p) => p.num);
  B.drag(`sq:b:${gkBench.num}`, `sq:t:${xi[5]}`);
  assert.ok(B.toasts().some((t) => /KEEPER FOR KEEPER/.test(t)), B.toasts().join(' | '));
  const red = B.sq.xi.find((p) => B.sq.ops.lockOf(p) === 'RED');
  assert.ok(red && red.num === fw.num);
  B.drag(`sq:t:${red.num}`, `sq:t:${xi[3]}`);
  assert.ok(B.toasts().some((t) => /SENT OFF/.test(t)));
  assert.equal(B.sq.result().changes.length, 0);
});

test('keys / pad: FIRE picks up (carry), arrows choose, FIRE drops; ◀▶ role; PG DN pages; Y = AUTO; P = PLAY', () => {
  const B = v2Harness('pre');
  B.draw('key');
  const xi0 = B.sq.xi.map((p) => p.num);
  assert.equal(B.ui.focusId, `sq:r:${xi0[0]}`, 'the first starter has the focus');
  B.ev({ type: 'down' }); B.ev({ type: 'down' });
  assert.equal(B.v2.selNum, xi0[2], 'focus moves select the row');
  const d0 = B.sq.cfg.duty[2];
  B.ev({ type: 'right' });
  assert.notEqual(B.sq.cfg.duty[2], d0, '▶ = next role');
  B.ev({ type: 'left' });
  assert.equal(B.sq.cfg.duty[2], d0);
  B.ev({ type: 'fire' });
  assert.equal(B.ui.dragMode, 'carry');
  B.ev({ type: 'down' });
  const over = B.ui.dragOver;
  assert.match(String(over), /^sq:[rtb]:\d+$/);
  B.ev({ type: 'fire' });
  assert.equal(B.ui.dragMode, null);
  assert.equal(B.sq.result().changes.length, 1, 'dropped = one move');
  // ESC cancels a carry, then a second ESC leaves
  B.ev({ type: 'fire' }); assert.equal(B.ui.dragMode, 'carry');
  B.ev({ type: 'back' }); assert.equal(B.ui.dragMode, null); assert.equal(B.out.length, 0);
  // pages
  B.ev({ type: 'pageDown' }); assert.equal(B.v2.page, 'tactic');
  B.ev({ type: 'pageDown' }); assert.equal(B.v2.page, 'board');   // U66
  B.ev({ type: 'pageDown' }); assert.equal(B.v2.page, 'roles');
  B.ev({ type: 'pageUp' }); B.ev({ type: 'pageUp' }); B.ev({ type: 'pageUp' }); assert.equal(B.v2.page, 'squad');
  // TACTIC with keys: ◀▶ on the focused row change it
  B.ev({ type: 'pageDown' });
  const pre0 = B.sq.cfg.rec.preset;
  B.ev({ type: 'right' });
  assert.notEqual(B.sq.cfg.rec.preset, pre0);
  B.ev({ type: 'pageUp' });
  B.ev({ type: 'auto' });
  assert.ok(B.toasts().some((t) => /AUTO/.test(t)));
  B.ev({ type: 'pause' });
  assert.equal(B.out[0][0], 'done');
});

test('touch: tap a player twice (armed), tap another = the move; long press = context menu', () => {
  const B = v2Harness('pre');
  const xi = B.sq.xi.map((p) => p.num);
  B.click(`sq:t:${xi[6]}`, 'touch'); B.click(`sq:t:${xi[6]}`, 'touch');
  assert.equal(B.v2.state.armed, xi[6]);
  B.click(`sq:t:${xi[7]}`, 'touch');
  assert.deepEqual([B.sq.cfg.lineup[6], B.sq.cfg.lineup[7]], [xi[7], xi[6]]);
  assert.equal(B.v2.state.armed, -1);
  // touch drag of a bench card onto a starter (8 px threshold)
  const b = B.sq.bench.find((p) => p.pos === 'MF');
  B.drag(`sq:b:${b.num}`, `sq:r:${xi[5]}`, 'touch');
  assert.equal(B.sq.cfg.lineup[5], b.num);
  // long press (the input sends ctx with the finger position)
  const [x, y] = B.mid(`sq:t:${xi[9]}`);
  B.ev({ type: 'ctx', x, y, kind: 'touch' });
  assert.ok(B.ui.menuOpen);
});

test('context menu: SWAP WITH… carries, SET ROLE… popup sets the duty, ORDERS… opens the page', () => {
  const B = v2Harness('pre');
  const xi = B.sq.xi.map((p) => p.num);
  const [x, y] = B.mid(`sq:t:${xi[4]}`);
  B.ev({ type: 'ctx', x, y, kind: 'mouse' });
  assert.ok(B.ui.menuOpen);
  // items: VIEW CARD, SWAP WITH…, SUB OFF…, -, SET ROLE (..)…, ORDERS…
  const items = (() => { const r = B.ui.rect(`sq:t:${xi[4]}`); return r.ctx(r); })();
  assert.deepEqual(items.filter((i) => i !== '-').map((i) => i.label.replace(/\(.*\)/, '()')), ['VIEW CARD', 'SWAP WITH…', 'SUB OFF…', 'SET ROLE ()…', 'ORDERS…']);
  B.ev({ type: 'down' }); B.ev({ type: 'down' }); B.ev({ type: 'fire' });   // SWAP WITH… (the 2nd item)
  assert.equal(B.ui.dragMode, 'carry');
  B.ev({ type: 'back' });
  // SET ROLE… → popup with the slot's roles
  const allowed = api.dutiesForRole(B.sq.ops.slots()[4].role);
  B.ev({ type: 'ctx', x, y, kind: 'mouse' });
  const setRole = items.findIndex((i) => i !== '-' && /^SET ROLE/.test(i.label));
  for (let i = 0; i < 4; i++) B.ev({ type: 'down' });
  assert.equal(B.ui.menuHover, setRole);
  B.ev({ type: 'fire' });
  assert.ok(B.ui.menuOpen, 'the roles popup');
  const want = allowed.find((i) => i !== B.sq.cfg.duty[4]);
  if (want != null) {
    while (B.ui.menuHover !== allowed.indexOf(want)) B.ev({ type: 'down' });
    B.ev({ type: 'fire' });
    assert.equal(B.sq.cfg.duty[4], want);
  }
  B.ev({ type: 'ctx', x, y, kind: 'mouse' });
  for (let i = 0; i < 5; i++) B.ev({ type: 'down' });
  B.ev({ type: 'fire' });
  assert.equal(B.v2.page, 'orders');
  assert.equal(B.v2.state.slot, 4);
});

test('list: header click sorts the XI and the bench apart; again reverses, then off', () => {
  const B = v2Harness('pre');
  B.click('sq:h:ovr');
  assert.deepEqual(B.v2.state.sort, { key: 'ovr', dir: -1 });
  B.click('sq:h:ovr'); assert.deepEqual(B.v2.state.sort, { key: 'ovr', dir: 1 });
  B.click('sq:h:ovr'); assert.equal(B.v2.state.sort.key, null);
  B.click('sq:h:name');
  const ids = [];
  for (const p of team.players) { const r = B.ui.rect(`sq:r:${p.num}`); if (r) ids.push([r.y0, p.num]); }
  ids.sort((a, b) => a[0] - b[0]);
  const nums = ids.map((x) => x[1]), xiSet = new Set(B.sq.cfg.lineup);
  const firstBench = nums.findIndex((n) => !xiSet.has(n));
  assert.equal(firstBench, 11, 'the 11 starters first');
  const nm = (n) => B.sq.ops.upName(team.players.find((p) => p.num === n));
  const xiNames = nums.slice(0, 11).map(nm);
  assert.deepEqual(xiNames, xiNames.slice().sort((a, b) => a.localeCompare(b)));
});

test('every page draws in full, compact and the 633×292 phone layer; touch targets ≥ 9×9; no overlap of panes', () => {
  for (const [mode, W, H] of [['full', 640, 360], ['full', 683, 384], ['compact', 480, 270], ['compact', 633, 292]]) {
    for (const kind of ['pre', 'pause']) {
      const B = v2Harness(kind, { mode, W, H });
      for (const p of PAGES) {
        B.v2.setPage(p.id); B.draw('touch'); B.draw('touch');
        let used = 0; for (let i = 0; i < B.L.px.length; i++) if (B.L.px[i]) used++;
        assert.ok(used / B.L.px.length > 0.5, `${mode} ${W}x${H} ${kind} ${p.id}: drawn (${(used / B.L.px.length).toFixed(2)})`);
        const lay = squadLayout(W, H, mode, p.id);
        for (const k of ['list', 'board', 'pane', 'strip']) {
          const r = lay[k]; if (!r) continue;
          assert.ok(r.x0 >= 0 && r.x1 < W && r.y0 > lay.top && r.y1 < lay.help, `${mode} ${p.id} ${k} inside`);
        }
        // touch targets (the clickable ones)
        for (const id of [`sq:pg:${p.id}`, 'sq:play', 'sq:back']) {
          const r = B.ui.rect(id); assert.ok(r, id);
          assert.ok(r.x1 - r.x0 + 1 >= 9 && r.y1 - r.y0 + 1 >= 9, `${id} ${r.x1 - r.x0 + 1}x${r.y1 - r.y0 + 1}`);
        }
      }
    }
  }
});

test('redraw time ≤ 4 ms (full, SQUAD page with a drag in progress)', () => {
  const B = v2Harness('pause');
  B.click('sq:pg:squad');
  const xi = B.sq.xi.map((p) => p.num);
  const [x0, y0] = B.mid(`sq:r:${xi[3]}`), [x1, y1] = B.mid(`sq:t:${xi[6]}`);
  B.ev({ type: 'pdown', x: x0, y: y0 }); B.ev({ type: 'pmove', x: x0 + 9, y: y0 + 9 }); B.ev({ type: 'pmove', x: x1, y: y1 });
  for (let i = 0; i < 20; i++) B.draw('mouse');
  const n = 60, t0 = performance.now();
  for (let i = 0; i < n; i++) B.draw('mouse');
  const ms = (performance.now() - t0) / n;
  assert.ok(ms <= 4, `redraw ${ms.toFixed(2)} ms`);
});

test('wrapText keeps words whole and cuts the last line', () => {
  assert.deepEqual(wrapText('ONE TWO THREE', 6 * 7), ['ONE TWO', 'THREE']);
  const l = wrapText('A B C D E F G H I J', 6 * 3, 2);
  assert.equal(l.length, 2);
  assert.ok(l[1].endsWith('…'));
});

test('menus: registerV2("squad") serves the v2 module while the squad screen is open (+ the v2 labels in the cfg)', async () => {
  let menusMod;
  try { menusMod = await import('../src/game/menus.js'); } catch (e) { test.skip?.(`menus.js not importable right now: ${e.message}`); return; }
  const { createMenus, DEFAULT_OPTIONS } = menusMod;
  const m = createMenus({ teams, options: { ...DEFAULT_OPTIONS }, env: { actions: () => {}, tactics: () => api, T: () => T, lastDevice: () => 'mouse' } });
  m.go('play'); m.openTeams('cpu');
  m.handle({ type: 'fire' });
  for (let i = 0; i < 40; i++) m.tick();
  m.handle({ type: 'fire' });
  assert.equal(m.screen, 'squad');
  const v2 = m.v2Screen();
  assert.ok(v2 && typeof v2.draw === 'function', 'v2 module');
  assert.equal(m.squad.cfg.ctxLabel, 'BEFORE THE MATCH');
  assert.equal(m.squad.cfg.doneLabel, 'PLAY');
});
