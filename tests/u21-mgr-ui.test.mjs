// U21 B-MKT — the v2 manager screens' pure helpers (src/game/view/mgr-ui/model.js) and the
// screens drawn headless (createUI + a font layer): hub / market / offers / transfers render, the
// legacy hub rows are all mapped, the shortlist survives the save, keyboard flow on the market.
// node --test, real 1990 data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as MD from '../src/game/view/mgr-ui/model.js';
import * as S from '../src/game/manager/season.js';
import * as M from '../src/game/manager/market.js';
import { careerWorld, emptyPeople } from '../src/game/manager/people.js';
import { createManagerScreens } from '../src/game/view/manager-screens.js';
import { createUI } from '../src/game/ui/runtime.js';
import { createLayer } from '../src/engine/render/font.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager/1990', f), 'utf8'));
const DATA = { leagues: rd('leagues.json'), clubs: rd('clubs.json'), players: rd('players.json') };
const fresh = (club = 'eng-leeds', seed = 7) => { const w = careerWorld(DATA, emptyPeople()); return { w, c: S.createCareer(w, { clubId: club, seed }) }; };

/** The manager screens with a fake menus object / env (what tools use headless). */
async function screens(club = 'eng-leeds') {
  const m = { screen: 'play', prev: [], sel: 0, t: 0 };
  const go = (s) => { m.screen = s; };
  const env = { mgrData: () => Promise.resolve(DATA), mgrStore: () => ({ save: async () => {}, load: async () => null }), mgrSeed: () => 7, actions: () => {}, ui: () => [11, 12] };
  const ms = createManagerScreens({ m, env, go, drawItems: () => {}, hintLine: () => {}, keysOf: () => ['ENTER', 'ESC'], U: () => [11, 12], playMatch: () => {}, editTactic: () => {} });
  await ms.ensureData();
  ms.startCareer(club);
  return { ms, m };
}
function harness(ms, mode = 'full') {
  const [W, H] = mode === 'full' ? [640, 360] : [480, 270];
  const L = createLayer(W, H), ui = createUI({ mode });
  let tick = 0;
  const draw = (device = 'mouse') => {
    const scr = ms.v2Screen();
    L.clear(); ui.frame(L, tick++, { device, mode }); scr.draw(ui, { mode, layer: L, device }); ui.end();
    return scr;
  };
  const ev = (e) => {
    const scr = ms.v2Screen(); const r = ui.event({ kind: 'key', ...e });
    if (r.action != null) scr.action?.(r.action, e);
    if (!r.used && !scr.event?.(e, r) && e.type === 'back') ms.handle(e);
    return r;
  };
  const used = () => { let n = 0; for (let i = 0; i < L.px.length; i++) if (L.px[i]) n++; return n / L.px.length; };
  return { L, ui, draw, ev, used };
}

test('chips / search filters / sort mapping', () => {
  const f = { ...MD.marketDefaults(), pos: 'MF', age: 0, ovr: 7, price: 5, league: 'eng-1', name: 'mar' };
  const ch = MD.chipsOf(f, [{ id: 'eng-1', country: 'ENG', tier: 1 }]);
  assert.deepEqual(ch.map((x) => x.key), ['pos', 'age', 'ovr', 'price', 'league']);
  assert.equal(ch[3].label, 'IN BUDGET');
  assert.equal(ch[4].label, 'ENG DIV 1');
  const sf = MD.searchFilters(f, { budget: 900000 });
  assert.deepEqual(sf, { sort: 'ovr', page: 0, per: 500, pos: 'MF', ageMax: 20, ovrMin: 7, priceMax: 900000, league: 'eng-1', name: 'MAR' });
  assert.equal(MD.searchFilters({ ...MD.marketDefaults(), league: 'listed' }).listedOnly, true);
  assert.equal(MD.searchFilters({ ...MD.marketDefaults(), league: 'free' }).league, 'free');
  // natural directions: ovr ▼ / age ▲ are the search's defaults; reversed → desc
  assert.deepEqual(MD.sortOf('ovr', -1), { sort: 'ovr', desc: false });
  assert.deepEqual(MD.sortOf('ovr', 1), { sort: 'ovr', desc: true });
  assert.deepEqual(MD.sortOf('age', 1), { sort: 'age', desc: false });
  assert.deepEqual(MD.sortOf('price', -1), { sort: 'asking', desc: true });
  assert.equal(MD.sortOf('name', 1), null);
  assert.equal(MD.sortOf('club', -1), null);
  // the filters reach market.js: ages / positions respected
  const { w, c } = fresh();
  const r = M.searchPlayers(c, w, MD.searchFilters({ ...MD.marketDefaults(), pos: 'DF', age: 1, sort: { key: 'age', dir: 1 } }));
  assert.ok(r.total > 0 && r.rows.every((x) => x.pos === 'DF' && x.age <= 22));
  for (let i = 1; i < r.rows.length; i++) assert.ok(r.rows[i - 1].age <= r.rows[i].age);
});

test('row flags: blocks, foreign rules (1990 / 3+2 / Bosman), list / free / loan / tribunal / assimilated', () => {
  const fx = (reg) => MD.rowFlag({ block: 'foreign', reg });
  assert.equal(fx({ ok: false, reason: 'foreign', rule: 'limit', max: 3 }).code, 'FRGN');
  assert.equal(fx({ ok: false, reason: 'foreign', rule: 'limit', max: 3 }).tip[0], 'FOREIGN PLAYER LIMIT REACHED (3)');
  assert.equal(fx({ ok: false, reason: 'foreign', rule: '3+2', cls: 'total', max: 5 }).code, '3+2');
  assert.equal(fx({ ok: false, reason: 'foreign', rule: '3+2', cls: 'total', max: 5 }).tip[0], '3+2 RULE: 5 FOREIGNERS ALREADY');
  assert.equal(fx({ ok: false, reason: 'foreign', rule: 'bosman', max: 3 }).code, 'NON-EU');
  assert.match(fx({ ok: false, reason: 'foreign', rule: 'bosman', max: 3 }).tip[0], /NON-EU PLAYER LIMIT/);
  const full = MD.rowFlag({ block: 'full', reg: { ok: false, reason: 'full', max: 40 } });
  assert.equal(full.code, 'FULL'); assert.equal(full.tip[0], 'YOUR SQUAD IS FULL (40 PLAYERS)');
  assert.equal(MD.rowFlag({ block: 'budget', asking: 1.2e6 }, { budget: 9e5 }).tip[1].s, 'ASKING 1.2M > BUDGET 900K');
  assert.equal(MD.rowFlag({ block: 'nfs', id: 'x' }, { nfsWhy: () => 'key' }).tip[1].s, 'A KEY PLAYER FOR THEM');
  assert.equal(MD.rowFlag({ block: 'window' }).code, 'SHUT');
  assert.equal(MD.rowFlag({ retained: true, owner: 'a', asking: 2e5 }, { ownerCode: () => 'LIV' }).code, 'TRIB');
  assert.equal(MD.rowFlag({ listed: 1 }).code, 'LIST');
  assert.equal(MD.rowFlag({ free: true }).code, 'FREE');
  assert.equal(MD.rowFlag({ loanable: true }).code, 'LOAN');
  assert.equal(MD.rowFlag({ fcls: 'assim' }).code, 'ASSIM');
  assert.equal(MD.rowFlag({}), null);
});

test('bid bar zones follow the seller stance and the counter', () => {
  const z = MD.bidZones({ asking: 1e6, min: 7e5 });
  assert.ok(z.min < 7e5 && z.max >= 1.3e6 && z.step >= 5000);
  assert.equal(MD.bidZone(z, 6e5), 'no');
  assert.equal(MD.bidZone(z, 8e5), 'counter');
  assert.equal(MD.bidZone(z, 1e6), 'yes');
  const zc = MD.bidZones({ asking: 1e6, min: 7e5 }, 9e5);   // their counter: yes from 900K
  assert.equal(MD.bidZone(zc, 9e5), 'yes');
  assert.equal(MD.bidZone(zc, 8.9e5), 'counter');
});

test('shortlist ops: add / dup / full / delete (key dropped when empty) / clean', () => {
  const { w, c } = fresh();
  assert.deepEqual(MD.shortList(c), []);
  const others = [...w.playerById.values()].filter((p) => p.club && p.club !== c.user.club).slice(0, MD.SHORT_MAX + 1);
  assert.deepEqual(MD.shortAdd(c, others[0].id), { ok: true });
  assert.deepEqual(MD.shortAdd(c, others[0].id), { ok: false, reason: 'dup' });
  for (let i = 1; i < MD.SHORT_MAX; i++) MD.shortAdd(c, others[i].id);
  assert.deepEqual(MD.shortAdd(c, others[MD.SHORT_MAX].id), { ok: false, reason: 'full' });
  assert.equal(MD.shortList(c).length, MD.SHORT_MAX);
  // one of them becomes ours → shortClean drops him
  const mine = w.squadOf(c.user.club)[0];
  c.short[1] = mine.id;
  assert.equal(MD.shortClean(c, w), 1);
  assert.equal(MD.shortList(c).length, MD.SHORT_MAX - 1);
  for (const id of [...c.short]) MD.shortDel(c, id);
  assert.equal('short' in c, false);
});

test('shortlist survives serializeCareer / loadCareer', () => {
  const { w, c } = fresh();
  const ids = [...w.playerById.values()].filter((p) => p.club && p.club !== c.user.club).slice(0, 3).map((p) => p.id);
  for (const id of ids) MD.shortAdd(c, id);
  const back = S.loadCareer(S.serializeCareer(c));
  assert.ok(back);
  assert.deepEqual(back.short, ids);
});

test('frame model, window pill, table window, last results, transfers rows', () => {
  const { w, c } = fresh();
  const fm = MD.frameModel(c, w, { offers: 2, expiring: true });
  assert.equal(fm.club, 'LEEDS');
  assert.match(fm.md, /^MD 1\/38$/);
  assert.equal(fm.badges.offers, 2);
  const wp = MD.windowPill(c);
  assert.equal(wp.open, true);
  assert.match(wp.text, /^SUMMER WINDOW \d+ WK$/);
  assert.equal(MD.tableWindow(20, 0, 8), 0);
  assert.equal(MD.tableWindow(20, 19, 8), 12);
  assert.equal(MD.tableWindow(20, 10, 8), 7);
  assert.equal(MD.tableWindow(5, 3, 8), 0);
  assert.deepEqual(MD.lastResults(c), []);
  assert.ok(Array.isArray(MD.trfRows(c, w, 'all')));
});

test('v2 screens: hub / market / offers / transfers draw (full + compact); every legacy hub row is mapped', async () => {
  const { ms, m } = await screens();
  assert.equal(m.screen, 'mgrhub');
  const labels = (s) => ms.items(s).map((it) => it.label);
  for (const l of labels('mgrhub')) assert.ok(MD.HUB_ROWS_MAP[MD.hubRowKey(l)], `legacy hub row "${l}" mapped`);
  for (const mode of ['full', 'compact']) {
    const H = harness(ms, mode);
    for (const [open, scr] of [[ms.hub, 'hub'], [() => ms.v2ui().screens && m.screen !== 'mgrmarket' && (m.screen = 'mgrmarket'), 'market'], [() => { m.screen = 'mgroffers'; }, 'offers'], [() => { m.screen = 'mgrtrf'; }, 'trf']]) {
      open();
      const s = H.draw(); H.draw();
      assert.equal(s.id, scr, `${mode}: ${m.screen} → v2 ${scr}`);
      assert.ok(H.used() > 0.3, `${mode} ${scr}: UI drawn (${H.used().toFixed(2)})`);
    }
    ms.hub();
  }
  // legacy-only screens have no v2 module; ?ui=legacy turns v2 off
  m.screen = 'mgrfin'; assert.equal(ms.v2Screen(), null);
  ms.hub(); ms.uiLegacy = true; assert.equal(ms.v2Screen(), null); ms.uiLegacy = false;
  // season over: the legacy rows (SEASON SUMMARY, NEXT SEASON, CONTRACTS EXPIRE...) are mapped too
  for (let i = 0; i < 60 && !ms.career.finished; i++) { ms.simulate(); ms.hub(); }
  assert.ok(ms.career.finished, 'season simulated');
  for (const l of labels('mgrhub')) assert.ok(MD.HUB_ROWS_MAP[MD.hubRowKey(l)], `legacy hub row "${l}" mapped (season over)`);
  const H = harness(ms, 'full');
  H.draw(); H.draw();
  assert.ok(H.ui.rect('hub:next'), 'NEXT SEASON button on the season-over hub');
});

test('market by keyboard: list → card → bid modal → answer; header sort by mouse; ESC back to the hub', async () => {
  const { ms, m } = await screens();
  const H = harness(ms, 'full');
  m.screen = 'mgrmarket';
  let mk = H.draw('key'); H.draw('key');
  assert.equal(mk.id, 'market');
  assert.match(H.ui.focusId, /^mk:list:r:/, 'keys start on the list');
  H.ev({ type: 'down' }); H.draw('key');
  const id1 = mk.state.sel;
  assert.equal(H.ui.focusId, `mk:list:r:${id1}`);
  // a buyable player selected, FIRE → MAKE BID focused → FIRE → modal → FIRE → an answer
  const pick = mk.rows().find((x) => x.block == null && !x.free && x.pos !== 'GK' && x.asking > 1e5 && x.asking < 1.5e6);
  assert.ok(pick);
  mk.select(pick.id); H.ui.focus(`mk:list:r:${pick.id}`); H.draw('key'); H.draw('key');
  H.ev({ type: 'fire' }); H.draw('key');
  assert.equal(H.ui.focusId, 'card:bid');
  H.ev({ type: 'fire' }); H.draw('key');
  H.ev({ type: 'fire' }); H.draw('key'); H.draw('key');
  assert.ok(ms.card?.msg, `an answer (${ms.card?.msg})`);
  // mouse: click the AGE header → sorted by age ascending
  const h = H.ui.rect('mk:list:h:age');
  assert.ok(h);
  H.ui.event({ type: 'tap', kind: 'mouse', x: (h.x0 + h.x1) >> 1, y: (h.y0 + h.y1) >> 1 }); H.draw();
  assert.deepEqual(mk.state.sort, { key: 'age', dir: 1 });
  const ages = mk.rows().slice(0, 50).map((r) => r.age);
  assert.deepEqual(ages, [...ages].sort((a, b) => a - b));
  // BACK (twice at most: card focus → list → hub)
  H.ev({ type: 'back' }); H.draw('key');
  if (m.screen !== 'mgrhub') { H.ev({ type: 'back' }); H.draw('key'); }
  assert.equal(m.screen, 'mgrhub');
});

test('market redraw cost (headless, full): ≤ 4 ms average after the first search', async () => {
  const { ms, m } = await screens();
  const H = harness(ms, 'full');
  m.screen = 'mgrmarket';
  H.draw(); H.draw();
  const n = 20, t0 = performance.now();
  for (let i = 0; i < n; i++) H.draw();
  const avg = (performance.now() - t0) / n;
  assert.ok(avg <= 4, `market redraw ${avg.toFixed(2)} ms`);
});

test('compact market: the wider table shows NAT / VALUE / WAGE; touch targets ≥ 9×9', async () => {
  const { ms, m } = await screens();
  m.screen = 'mgrmarket';
  const F = harness(ms, 'full'); F.draw(); F.draw();
  assert.ok(F.ui.rect('mk:list:h:price') && !F.ui.rect('mk:list:h:wage'), 'full: the base columns (the card pane beside)');
  const H = harness(ms, 'compact'); H.draw('touch'); H.draw('touch');
  for (const k of ['nat', 'value', 'wage', 'price']) assert.ok(H.ui.rect(`mk:list:h:${k}`), `compact column ${k}`);
  const mk = ms.v2Screen();
  const check = (ids) => {
    for (const id of ids) {
      const r = H.ui.rect(id);
      assert.ok(r, `region ${id}`);
      const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1;   // inclusive edges (runtime.js inside())
      assert.ok(w >= 9 && h >= 9, `${id} ${w}×${h} ≥ 9×9`);
    }
  };
  check(['nav:hub', 'nav:market', 'nav:club', 'mtab:offers', 'mtab:trf', 'mk:chips:add', 'mk:name', `mk:list:r:${mk.state.sel}`, 'mk:list:h:ovr', 'mk:page:dec', 'mk:page:inc']);
  mk.select(mk.state.sel, { view: 'card' }); H.draw('touch'); H.draw('touch');
  check(['mk:list', 'card:short', 'card:fee:dec', 'card:fee:inc']);
});

test('row flag: over budget AND not for sale reads NFS', () => {
  const f = MD.rowFlag({ id: 'x', block: 'budget', forSale: false, asking: 2e6 }, { budget: 1e6, nfsWhy: () => 'key' });
  assert.equal(f.code, 'NFS');
  assert.equal(MD.rowFlag({ id: 'x', block: 'budget', forSale: true, asking: 2e6 }, { budget: 1e6 }).code, 'BUDG');
});
