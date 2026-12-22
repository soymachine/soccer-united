// U21 C — the second block of v2 manager screens (entry / league + club pick / contracts / contracts
// ending / finances / board / league / results / scorers / squad status / news / report / end /
// sacked): pure helpers in mgr-ui/model.js, every screen drawn headless in both layouts, the
// keyboard renew + release flows, the NEXT SEASON confirmation, the legacy fallback.
// node --test, real 1990 data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as MD from '../src/game/view/mgr-ui/model.js';
import * as S from '../src/game/manager/season.js';
import { careerWorld, emptyPeople } from '../src/game/manager/people.js';
import { createManagerScreens } from '../src/game/view/manager-screens.js';
import { createUI } from '../src/game/ui/runtime.js';
import { createLayer } from '../src/engine/render/font.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };

async function screens(club = 'eng-leeds', { start = true } = {}) {
  const m = { screen: 'play', prev: [], sel: 0, t: 0 };
  const go = (s) => { m.screen = s; };
  const env = { mgrData: () => Promise.resolve(DATA), mgrStore: () => ({ save: async () => {}, load: async () => null }), mgrSeed: () => 7, actions: () => {}, ui: () => [11, 12] };
  const ms = createManagerScreens({ m, env, go, drawItems: () => {}, hintLine: () => {}, keysOf: () => ['ENTER', 'ESC'], U: () => [11, 12], playMatch: () => {}, editTactic: () => {} });
  await ms.ensureData();
  if (start) ms.startCareer(club);
  return { ms, m };
}
function harness(ms, mode = 'full') {
  const [W, H] = mode === 'full' ? [640, 360] : [480, 270];
  const L = createLayer(W, H), ui = createUI({ mode });
  let tick = 0;
  const draw = (device = 'mouse') => {
    const scr = ms.v2Screen();
    assert.ok(scr, 'a v2 screen');
    L.clear(); ui.frame(L, tick++, { device, mode }); scr.draw(ui, { mode, layer: L, device }); ui.end();
    return scr;
  };
  const ev = (e) => {
    const scr = ms.v2Screen(); const r = ui.event({ kind: 'key', ...e });
    if (r.action != null) scr?.action?.(r.action, e);
    if (!r.used && !scr?.event?.(e, r) && e.type === 'back') ms.handle(e);
    return r;
  };
  const used = () => { let n = 0; for (let i = 0; i < L.px.length; i++) if (L.px[i]) n++; return n / L.px.length; };
  return { L, ui, draw, ev, used };
}
const playTo = (ms, n) => { for (let i = 0; i < n && !ms.career.finished; i++) ms.simulate(); };

// ------------------------------------------------------------------ pure helpers
test('zoneOf / zoneLegend: champions, promotion, relegation', () => {
  const top = { tier: 1, relegate: 3 }, second = { tier: 2, promote: 3, relegate: 0 };
  assert.equal(MD.zoneOf(0, 20, top), 'champ');
  assert.equal(MD.zoneOf(5, 20, top), null);
  assert.equal(MD.zoneOf(17, 20, top), 'down');
  assert.equal(MD.zoneOf(16, 20, top), null);
  assert.equal(MD.zoneOf(2, 24, second), 'up');
  assert.equal(MD.zoneOf(3, 24, second), null);
  assert.equal(MD.zoneOf(23, 24, second), null);
  assert.equal(MD.zoneOf(0, 20, null), null);
  assert.ok(typeof MD.zoneLegend(top) === 'string' && MD.zoneLegend(top).length > 0);
});

test('finRows: the signed rows add up to NET on a real season', async () => {
  const { ms } = await screens();
  playTo(ms, 20);
  const f = MD.finRows(ms.career.fin);
  const sum = f.rows.reduce((a, r) => a + r.v, 0);
  assert.ok(Math.abs(sum - f.net) <= f.rows.length, `rows ${sum} vs net ${f.net}`);
  assert.equal(f.net, f.in - f.out);
  assert.ok(f.in > 0 && f.out > 0);
  // ledger → chart: one bar per matchday, oldest first, the same total as the ledger
  const bars = MD.netByMd(ms.career.fin.log);
  assert.ok(bars.length > 0);
  for (let i = 1; i < bars.length; i++) assert.ok(bars[i - 1].md < bars[i].md);
  assert.equal(bars.reduce((a, b) => a + b.net, 0), ms.career.fin.log.reduce((a, e) => a + Math.round(e.amt), 0));
  assert.deepEqual(MD.finRows(null).rows.map((r) => r.v).filter((v) => v !== 0), []);
});

test('foreignLine / boardMood / careerRows / offerPct', () => {
  assert.deepEqual(MD.foreignLine({ foreign: 2, assim: 0 }, { rule: 'limit', total: 3 }), { text: 'FOREIGN 2/3', over: false });
  assert.equal(MD.foreignLine({ foreign: 4, assim: 0 }, { rule: 'limit', total: 3 }).over, true);
  const l32 = MD.foreignLine({ foreign: 3, assim: 3 }, { rule: '3+2', foreign: 3, total: 5 });
  assert.equal(l32.text, 'FOREIGN 3/3 - WITH ASSIM 6/5');
  assert.equal(l32.over, true);
  assert.equal(MD.foreignLine({ foreign: 1, assim: 0 }, { rule: 'bosman', foreign: 3 }).text, 'NON-EU 1/3');
  assert.deepEqual(MD.foreignLine(null, null), { text: '', over: false });
  assert.equal(MD.boardMood({ conf: 90 })[1], 'good');
  assert.equal(MD.boardMood({ conf: 50 })[1], 'ok');
  assert.equal(MD.boardMood({ conf: 30 })[1], 'bad');
  assert.match(MD.boardMood({ conf: 90, warn: 2 })[0], /FINAL WARNING/);
  const c = { season: '1991-92', user: { league: 'eng-1' }, history: [{ season: '1990-91', league: 'eng-1', pos: 1, pts: 79, verdict: 'delighted' }], board: { sacked: true }, sackedAt: { pos: 18, pts: 9 } };
  const rows = MD.careerRows(c);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[1], { season: '1991-92', league: 'eng-1', pos: 18, pts: 9, verdict: 'sacked' });
  assert.equal(MD.careerRows({ history: [] }).length, 0);
  assert.equal(MD.offerPct(9000, 10000), 90);
  assert.equal(MD.offerPct(100, 0), 10000);
});

test('the legacy action map covers every legacy row of the migrated screens', async () => {
  const { ms, m } = await screens();
  m.screen = 'mgrleave';
  const labels = (s) => (ms.items(s) || []).map((it) => it.label).filter(Boolean);
  for (const s of ['mgrleave', 'mgrresults', 'mgrend', 'mgrreport']) {
    for (const lb of labels(s)) {
      const key = Object.keys(MD.C_SCREENS_MAP[s]).find((k) => lb.startsWith(k));
      assert.ok(key, `${s}: legacy row "${lb}" has a v2 home`);
    }
  }
});

// ------------------------------------------------------------------ screens
const CAREER_SCREENS = ['mgrcontracts', 'mgrfin', 'mgrboard', 'mgrtable', 'mgrresults', 'mgrscorers', 'mgrsquad', 'mgrnews'];

test('every migrated screen draws in both layouts (entry → club pick → a season → report → sacked)', async () => {
  const { ms, m } = await screens('eng-leeds', { start: false });
  const shot = (scr, min = 0.05) => {
    for (const mode of ['full', 'compact']) {
      m.screen = scr;
      const H = harness(ms, mode);
      H.draw(); H.draw('key');
      assert.ok(H.used() > min, `${scr} ${mode}: ui layer not empty (${H.used().toFixed(3)})`);
    }
  };
  shot('mgr'); shot('mgrleague');
  ms.league = 0; shot('mgrclub');
  ms.startCareer('eng-leeds');
  playTo(ms, 12);
  for (const s of CAREER_SCREENS) shot(s);
  const mine = [...ms.world.playerById.values()].find((p) => p.club === ms.career.user.club);
  ms.offerInit(mine.id); shot('mgrplayer');   // the legacy player panel maps onto CONTRACTS
  playTo(ms, 99);
  assert.ok(ms.career.finished);
  shot('mgrend'); shot('mgrleave');
  ms.nextSeason(true);
  assert.equal(m.screen, 'mgrreport');
  shot('mgrreport');
  ms.career.board.sacked = { season: ms.career.season, md: 3, reason: 'results' };
  shot('mgrsacked');
  for (const s of ['mgrtable', 'mgrresults', 'mgrnews']) shot(s, 0.03);   // still open when sacked (bare frame)
  m.screen = 'mgrcontracts';
  assert.equal(ms.v2Screen(), null, 'career screens are closed after the sack');
});

test('?ui=legacy: no v2 screen at all', async () => {
  const { ms, m } = await screens();
  m.screen = 'mgrfin';
  assert.ok(ms.v2Screen());
  ms.uiLegacy = true;
  for (const s of ['mgr', 'mgrleague', 'mgrclub', ...CAREER_SCREENS, 'mgrleave', 'mgrreport', 'mgrend']) { m.screen = s; assert.equal(ms.v2Screen(), null, s); }
});

// ------------------------------------------------------------------ keyboard flows
test('CONTRACTS by keyboard: row → offer → MAKE OFFER (renewed); menu → RELEASE… → modal → released', async () => {
  const { ms, m } = await screens();
  playTo(ms, 5);
  m.screen = 'mgrcontracts';
  const H = harness(ms, 'full');
  H.draw('key');
  // a player whose contract ends this season
  const cr = ms.career, uc = cr.user.club;
  const squad = [...ms.world.playerById.values()].filter((p) => p.club === uc);
  const exp = squad.find((p) => !p.res && (p.contract?.until ?? p.until) === cr.year + 1) || squad[3];
  const untilOf = (id) => { const p = ms.world.playerById.get(id); return p.contract?.until ?? p.until; };
  const before = untilOf(exp.id);
  H.ui.focus(`ct:list:r:${exp.id}`); H.draw('key');
  H.ev({ type: 'fire' }); H.draw('key');       // FIRE on an unselected row selects it (arrows select too)
  assert.equal(ms.offer?.id, exp.id, 'the row opens the offer');
  H.ev({ type: 'fire' }); H.draw('key');
  assert.equal(H.ui.focusId, 'ct:offer', 'focus jumps to MAKE OFFER');
  // pay what he asks, for the years he prefers, plus one step: accepted
  H.ui.focus('ct:wage:inc'); H.draw('key'); H.ev({ type: 'fire' }); H.draw('key');
  H.ui.focus('ct:offer'); H.draw('key');
  H.ev({ type: 'fire' }); H.draw('key');
  assert.match(ms.offer.msg, /^ACCEPTED/, ms.offer.msg);
  assert.ok(untilOf(exp.id) > before, 'the contract is longer');

  // release by the context menu: last item = RELEASE…
  const victim = squad.filter((p) => !p.res && p.pos === 'MF' && p.id !== exp.id).pop();
  const n0 = [...ms.world.playerById.values()].filter((p) => p.club === uc).length;
  H.ui.focus(`ct:list:r:${victim.id}`); H.draw('key');
  H.ev({ type: 'ctx' }); H.draw('key');
  assert.ok(H.ui.menuOpen, 'the row menu opens');
  H.ev({ type: 'up' }); H.draw('key');        // wraps to the last item, RELEASE…
  H.ev({ type: 'fire' }); H.draw('key');
  assert.ok(H.ui.modalOpen, 'a danger modal asks first');
  H.ev({ type: 'fire' }); H.draw('key');      // default = CANCEL
  assert.ok(!H.ui.modalOpen);
  assert.equal(ms.world.playerById.get(victim.id).club, uc, 'CANCEL keeps him');
  H.ui.focus('ct:release'); H.draw('key');
  H.ev({ type: 'fire' }); H.draw('key');
  assert.ok(H.ui.modalOpen);
  H.ev({ type: 'left' }); H.draw('key');      // CANCEL → RELEASE
  H.ev({ type: 'fire' }); H.draw('key');
  assert.notEqual(ms.world.playerById.get(victim.id)?.club, uc, 'released');
  assert.equal([...ms.world.playerById.values()].filter((p) => p.club === uc).length, n0 - 1);
  assert.equal(m.screen, 'mgrcontracts');
});

test('NEXT SEASON with expiring contracts: CONTRACTS ENDING → LET THEM GO asks, CANCEL stays, confirm → report', async () => {
  const { ms, m } = await screens();
  playTo(ms, 99);
  assert.ok(ms.career.finished);
  m.screen = 'mgrend';
  const H = harness(ms, 'full');
  H.draw('key');
  H.ui.focus('en:next'); H.draw('key');
  H.ev({ type: 'fire' }); H.draw('key');
  assert.equal(m.screen, 'mgrleave', 'expiring contracts: asked first');
  H.draw('key');
  H.ui.focus('lv:go'); H.draw('key');
  H.ev({ type: 'fire' }); H.draw('key');
  assert.ok(H.ui.modalOpen);
  H.ev({ type: 'back' }); H.draw('key');
  assert.ok(!H.ui.modalOpen);
  assert.equal(m.screen, 'mgrleave');
  assert.ok(ms.career.finished, 'still the old season');
  const season = ms.career.season;
  H.ev({ type: 'fire' }); H.draw('key');      // LET THEM GO again
  H.ev({ type: 'left' }); H.draw('key');      // CANCEL → LET THEM GO
  H.ev({ type: 'fire' }); H.draw('key');
  assert.equal(m.screen, 'mgrreport');
  assert.notEqual(ms.career.season, season);
});
