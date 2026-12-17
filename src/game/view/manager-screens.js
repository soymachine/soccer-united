// manager-screens.js — U18 M2: MANAGER mode front end (menus.js delegates the 'mgr*' screens
// here, as it does the 'cup*' screens to cup-screens.js): entry (continue / new / import), league
// pick, club pick (kit figures, rating), the season hub (next fixture: PLAY / SIMULATE), league
// table (paged), matchday results, top scorers, squad status (form / fitness / injuries), news,
// season summary. U19 M3: CONTRACTS (renew / release), FINANCES, BOARD, the PRE-SEASON REPORT after
// NEXT SEASON and the SACKED screen; the hub shows the balance and the board's confidence.
// Pixel UI on the 320×256 HUD layer. The season is game/manager/season.js (pure);
// this module owns UI state, the lazy data load and the saves (manager/store.js, IndexedDB).
//
//   const ms = createManagerScreens({ m, env, go, drawItems, hintLine, keysOf, U, playMatch, editTactic });
//   ms.has(screen)  ms.items(screen)  ms.handle(ev) → consumed?  ms.draw(L)
//   ms.open()                      PLAY → MANAGER
//   ms.record(result, fixtureId)   full time of a manager match (scene) → result in, autosaved
//   ms.hub() / ms.continueAfterMatch()
//   ms.career / ms.world           (QA, tests)

import { drawText, drawTextC, drawTextR, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { condLabel } from '../conditions.js';
import { IDX } from '../hud.js';
import { asciiName } from '../cup.js';
import { indexWorld, buildTeam, clubCodes, teamOvr, ageOn } from '../manager/squad.js';
import { strengthOf, TACTICS, TACTIC_NAMES } from '../manager/quicksim.js';
import {
  createCareer, nextUserFixture, recordUserResult, simulateUserMatch, leagueTable, topScorers, roundOf, playedRounds,
  userTeam, clubTeam, clubName, leagueOf, setTactic, goalText, ordinal, serializeCareer, loadCareer,
  advanceSeason, prepareCareer, isSacked, releaseUserPlayer, renewUserPlayer, remapLineup,
} from '../manager/season.js';
import { contractStatus, releaseCost, preferredYears, MAX_TALKS } from '../manager/contracts.js';
import { fmtMoney, wageBill, stadium } from '../manager/finance.js';
import { goalLine, VERDICT_TEXT } from '../manager/board.js';
import { loadManagerData, createStore, exportName, pickFile } from '../manager/store.js';
import { loadSavedTactic } from './squad.js';

const SCREENS = new Set(['mgr', 'mgrleague', 'mgrclub', 'mgrhub', 'mgrtable', 'mgrresults', 'mgrscorers', 'mgrsquad', 'mgrnews', 'mgrend',
  'mgrcontracts', 'mgrplayer', 'mgrfin', 'mgrboard', 'mgrreport', 'mgrsacked']);   // U19 M3
const W = IDX.WHITE, G = IDX.GREY, R = IDX.RED;
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'WEST GERMANY', FRA: 'FRANCE' };
const TABLE_ROWS = 12, CLUB_ROWS = 10, SQUAD_ROWS = 20, NEWS_ROWS = 17;
const FORM_ARW = { '-2': '▼▼', '-1': '▼', 0: '-', 1: '▲', 2: '▲▲' };
// U19 M3
const HUB_ROWS = 8, CON_ROWS = 18, LINE_ORDER = { GK: 0, DF: 1, MF: 2, FW: 3 };
const KIND = { gate: 'GATE', tv: 'TV', comm: 'COMMERCIAL', wages: 'WAGES', costs: 'RUNNING COSTS', release: 'RELEASE', prize: 'PRIZE MONEY', bonus: 'PROMO BONUS', parachute: 'PARACHUTE' };
/** A monthly wage with one decimal under 100K ('12.4K'); fmtMoney above. */
export function fmtWage(x) {
  const v = Math.round(x || 0);
  if (Math.abs(v) >= 100000 || Math.abs(v) < 1000) return fmtMoney(v);
  return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}K`;
}
const signed = (x) => `${x > 0 ? '+' : ''}${fmtMoney(x)}`;
const pShort = (p) => asciiName(p?.shortAscii || p?.short || p?.name || '?');

export function createManagerScreens({ m, env, go, drawItems, hintLine, keysOf, U, playMatch, editTactic }) {
  const ms = {
    world: null, data: null, loading: null, loadErr: '',
    career: null, saved: null, store: null,
    league: 0, club: 0, clubScroll: 0,          // NEW CAREER picks
    tLeague: 0, tPage: 0,                        // table: league index, page
    rRound: 0, rNext: 'mgrhub',                  // results: round shown, where CONTINUE goes
    sLeague: 0, sqPage: 0, nPage: 0,
    note: null, noteT: -1e9, busy: false,
    baseWorld: null,                             // U19 M3: the data world (club pick); ms.world = the career's
    cSel: 0, offer: null,                        // CONTRACTS: selected row; the player panel's offer state
  };
  const has = (sc) => SCREENS.has(sc);
  const c = () => ms.career;
  const world = () => ms.world;
  function note(s) { ms.note = s; ms.noteT = m.t; }
  function to(screen) { go(screen, { replace: true }); m.prev.length = 0; m.prev.push('play'); }
  function to0(screen) { to(screen); m.sel = 0; }   // U19 M3: a screen whose only item is BACK / CONTINUE
  const store = () => ms.store || (ms.store = env.mgrStore?.() || createStore());
  const reserved = () => (env.nationalCodes?.() || []);

  // ---- data + saves (lazy: players.json is 2 MB, loaded only here) ----
  function ensureData() {
    if (ms.world) return Promise.resolve(ms.world);
    if (!ms.loading) {
      ms.loadErr = '';
      ms.loading = (env.mgrData?.() || loadManagerData(1990)).then((d) => {
        ms.data = d; ms.baseWorld = ms.world = indexWorld(d); return ms.world;
      }).catch((e) => { ms.loadErr = 'COULD NOT LOAD THE DATA'; ms.loading = null; console.warn('manager data', e); throw e; });
    }
    return ms.loading;
  }
  function save() {
    const cr = c();
    if (!cr) return;
    store().save(cr).catch((e) => { console.warn('manager save', e); note('SAVE FAILED'); });
  }

  // ---- entry ----
  function open() {
    to('mgr');
    ms.saved = null;
    ensureData().then(() => store().load()).then((s) => {
      if (s && ms.world?.clubById.has(s.user.club)) ms.saved = s;
      if (m.screen === 'mgr') m.sel = 0;
    }).catch(() => { /* loadErr shown */ });
  }
  function hub() {
    if (!c()) { to('mgr'); return; }
    env.actions('figures', []);
    if (isSacked(c())) { to0('mgrsacked'); return; }   // U19 M3: the career is over
    to('mgrhub');
  }
  /** U19 M3: take a career (new, loaded, imported) and build its world (player overlay; v1 saves upgraded). */
  function useCareer(cr) {
    ms.career = cr;
    if (cr && ms.data) ms.world = prepareCareer(cr, ms.data);
    ms.cSel = 0; ms.offer = null; ms.endShown = false; ms.note = null;
  }
  function startCareer(clubId) {
    const seed = (env.mgrSeed?.() ?? (Math.imul(m.t + 77, 2654435761) >>> 0)) >>> 0;
    ms.world = ms.baseWorld || ms.world;
    useCareer(createCareer(world(), { clubId, seed, reserved: reserved() }));
    save();
    hub();
  }
  /** U19 M3: NEXT SEASON — the player pass, the new season's world, then the pre-season report. */
  function goNextSeason() {
    const cr = c();
    if (!cr || !cr.finished || isSacked(cr)) return;
    const oldTeam = clubTeam(cr, world(), cr.user.club);
    const r = advanceSeason(cr, world(), ms.data);
    if (!r) return;
    ms.career = r.career; ms.world = r.world; ms.endShown = false; ms.cSel = 0; ms.note = null;
    remapSavedTactic(oldTeam, clubTeam(r.career, r.world, r.career.user.club));
    save();
    env.actions('figures', []);
    to0(r.career.report ? 'mgrreport' : 'mgrhub');
  }
  /** U19 M3: the saved tactic (localStorage su.tac.<code>, shirt numbers) follows the players by id after a squad change. */
  function remapSavedTactic(oldTeam, newTeam) {
    const st = env.tacticStorage?.() ?? globalThis.localStorage;
    try {
      const key = `su.tac.${newTeam.code}`, s = JSON.parse(st?.getItem(key) || 'null');
      if (!s || !Array.isArray(s.lineup)) return;
      const lu = remapLineup(s.lineup, oldTeam, newTeam);
      if (lu) st.setItem(key, JSON.stringify({ ...s, lineup: lu }));
    } catch { /* private mode */ }
  }
  async function importSave() {
    const txt = await (env.mgrPickFile?.() || pickFile());
    if (!txt) return;
    await ensureData().catch(() => null);
    const cr = loadCareer(txt);
    if (!cr || !ms.world?.clubById.has(cr.user.club)) { note('NOT A MANAGER SAVE'); return; }
    useCareer(cr); save(); hub();
  }
  function exportSave() {
    const cr = c();
    if (!cr) return;
    env.download?.(exportName(cr), serializeCareer(cr));
    note('SAVE EXPORTED');
  }

  // ---- league / club pick ----
  const leagues = () => world()?.leagues || [];
  const pickLeague = () => leagues()[ms.league];
  const pickClubs = () => (pickLeague()?.clubs || []).map((id) => world().clubById.get(id));
  let codesMemo = null;
  const codes = () => (codesMemo && codesMemo.w === world() ? codesMemo.c : (codesMemo = { w: world(), c: clubCodes(world(), reserved()) }).c);
  const pickTeam = (club) => buildTeam(world(), club.id, codes()[club.id]);
  function clubFigures() {
    const club = pickClubs()[ms.club];
    if (!club) { env.actions('figures', []); return; }
    const t = pickTeam(club);
    env.actions('figures', [{ side: 0, team: t, kit: 'home' }, { side: 1, team: t, kit: 'away' }]);
  }
  function openClubs(i) {
    ms.league = i; ms.club = 0; ms.clubScroll = 0;
    go('mgrclub', { replace: true }); m.prev.length = 0; m.prev.push('play');
    clubFigures();
  }
  function moveClub(d) {
    const n = pickClubs().length;
    ms.club = (ms.club + d + n) % n;
    if (ms.club < ms.clubScroll) ms.clubScroll = ms.club;
    if (ms.club >= ms.clubScroll + CLUB_ROWS) ms.clubScroll = ms.club - CLUB_ROWS + 1;
    clubFigures();
  }

  // ---- hub actions ----
  function fixtureTeams(f) {
    const cr = c(), w = world();
    const ut = userTeam(cr, w), ot = clubTeam(cr, w, f.userSide ? f.home : f.away);
    return f.userSide ? [ot, ut] : [ut, ot];
  }
  function play() {
    const cr = c(), f = cr && nextUserFixture(cr);
    if (!f) return;
    playMatch({ ...f, teams: fixtureTeams(f) });
  }
  function savedLineup() {
    const a = env.tactics?.(), cr = c();
    if (!a || !cr) return null;
    try { return loadSavedTactic(a, clubTeam(cr, world(), cr.user.club))?.lineup || null; } catch { return null; }
  }
  function simulate() {
    const cr = c(), f = cr && nextUserFixture(cr);
    if (!f) return;
    simulateUserMatch(cr, world(), { lineup: savedLineup() });
    afterMatchday(f.round);
  }
  function afterMatchday(round) {
    save();
    ms.rRound = round; ms.rNext = 'mgrhub';
    to('mgrresults');
  }
  function record(result, id) {
    const cr = c(), f = cr && nextUserFixture(cr);
    if (!f || (id && f.id !== id)) return false;
    recordUserResult(cr, world(), result);
    ms.lastRound = f.round;
    save();
    return true;
  }
  function continueAfterMatch() {
    if (!c()) { to('play'); return; }
    ms.rRound = ms.lastRound ?? Math.max(0, playedRounds(c()) - 1); ms.rNext = 'mgrhub';
    env.actions('figures', []);
    to('mgrresults');
  }
  function tactics() {
    const cr = c(), f = cr && nextUserFixture(cr);
    if (!cr || !editTactic) return;
    const ut = userTeam(cr, world()), ot = f ? clubTeam(cr, world(), f.userSide ? f.home : f.away) : ut;
    editTactic({ team: ut, opp: ot, userSide: f?.userSide | 0, onExit: () => hub() });
  }
  function cycleTactic(d) {
    const cr = c();
    const i = TACTICS.indexOf(cr.user.tactic);
    setTactic(cr, TACTICS[(i + d + TACTICS.length) % TACTICS.length]);
    save();
  }
  function openTable(lid = null) {
    const cr = c();
    ms.tLeague = Math.max(0, cr.leagues.findIndex((l) => l.id === (lid || cr.user.league)));
    const pos = leagueTable(cr, world(), cr.leagues[ms.tLeague].id).findIndex((r) => r.club === cr.user.club);
    ms.tPage = pos >= 0 ? Math.floor(pos / TABLE_ROWS) : 0;
    to('mgrtable');
  }

  // ---- U19 M3: contracts ----
  /** The user's squad for CONTRACTS: by line (GK, DF, MF, FW), then overall. */
  function conList() {
    const cr = c(), w = world();
    return w.squadOf(cr.user.club).slice().sort((a, b) => LINE_ORDER[a.pos] - LINE_ORDER[b.pos] || b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
  }
  function contractsInput(ev) {
    const t = ev.type, list = conList(), n = list.length, pages = Math.max(1, Math.ceil(n / CON_ROWS));
    ms.cSel = Math.max(0, Math.min(n - 1, ms.cSel));
    if (t === 'up') ms.cSel = (ms.cSel - 1 + n) % n;
    else if (t === 'down') ms.cSel = (ms.cSel + 1) % n;
    else if (t === 'left' || t === 'right') {
      const pg = (Math.floor(ms.cSel / CON_ROWS) + (t === 'left' ? -1 : 1) + pages) % pages;
      ms.cSel = Math.min(n - 1, pg * CON_ROWS + (ms.cSel % CON_ROWS));
    } else if (t === 'fire' || t === 'pause') { if (list[ms.cSel]) openPlayer(list[ms.cSel].id); }
    else if (t === 'tap') {
      if (ev.y >= 224) { hub(); return; }
      const r = Math.floor((ev.y - 45 + 2) / 9), k = Math.floor(ms.cSel / CON_ROWS) * CON_ROWS + r;
      if (r >= 0 && r < CON_ROWS && k < n) { if (k === ms.cSel) openPlayer(list[k].id); else ms.cSel = k; }
    }
  }
  function openPlayer(id) {
    const cr = c(), w = world(), p = w.playerById.get(id), st = contractStatus(cr, w, id);
    if (!p || !st) return;
    const age = ageOn(p.birth, cr.year) ?? 25;
    const years = Math.max(1, Math.min(5, preferredYears(p, age)));
    ms.offer = { id, wage: Math.ceil(st.demand / 10) * 10, years, msg: '', ink: W, confirm: false };
    go('mgrplayer', { replace: true }); m.prev.length = 0; m.prev.push('play');
    m.sel = 0;
  }
  function closePlayer() { ms.offer = null; to0('mgrcontracts'); }
  function wageStep() { const st = contractStatus(c(), world(), ms.offer.id); return Math.max(100, Math.round((st?.demand || 1000) * 0.05 / 10) * 10); }
  function stepWage(d) {
    const o = ms.offer, st = contractStatus(c(), world(), o.id), step = wageStep();
    o.wage = Math.max(step, Math.min(Math.round(3 * st.demand / 10) * 10, o.wage + d * step));
  }
  function makeOffer() {
    const cr = c(), o = ms.offer, w = world(), p = w.playerById.get(o.id);
    const r = renewUserPlayer(cr, w, ms.data, o.id, { wage: o.wage, years: o.years });
    if (r.ok) {
      ms.world = r.world;
      o.msg = `ACCEPTED: ${pShort(p)} SIGNS UNTIL ${r.until}`; o.ink = U()[0];
      save();
      return;
    }
    o.ink = R;
    o.msg = r.reason === 'talks' ? "HE WON'T TALK AGAIN UNTIL THE SUMMER"
      : r.reason === 'shorter' ? 'THAT WOULD SHORTEN HIS CONTRACT'
      : r.reason === 'counter' ? `CLOSE - HE WANTS ${fmtWage(r.counter.wage)} FOR ${r.counter.years} YEAR${r.counter.years > 1 ? 'S' : ''}`
      : r.reason === 'low' ? `REFUSED - HE ASKS ${fmtWage(r.counter.wage)} FOR ${r.counter.years} YEAR${r.counter.years > 1 ? 'S' : ''}`
      : 'NOT POSSIBLE';
    save();
  }
  function doRelease() {
    const cr = c(), o = ms.offer, w = world(), p = w.playerById.get(o.id);
    const r = releaseUserPlayer(cr, w, ms.data, o.id);
    o.confirm = false;
    if (!r.ok) {
      o.ink = R; o.msg = r.reason === 'squad' ? 'THE SQUAD CANNOT DROP BELOW 16' : r.reason === 'gk' ? 'YOU NEED TWO GOALKEEPERS' : 'NOT POSSIBLE';
      m.sel = 3;
      return;
    }
    ms.world = r.world;
    remapSavedTactic(r.oldTeam, r.newTeam);
    save();
    ms.offer = null;
    note(`${pShort(p)} RELEASED - ${fmtMoney(r.cost)} PAID`);
    to('mgrcontracts');
  }
  function playerItems() {
    const o = ms.offer;
    if (!o) return [{ label: 'BACK', x: 56, y: 176, fire: () => closePlayer() }];
    const yr = (d) => () => { o.years = Math.max(1, Math.min(5, o.years + d)); };
    const out = [
      { label: 'WAGE OFFER', fire: () => stepWage(1), left: () => stepWage(-1), right: () => stepWage(1) },
      { label: 'CONTRACT LENGTH', fire: yr(1), left: yr(-1), right: yr(1) },
      { label: 'MAKE THE OFFER', fire: () => makeOffer() },
    ];
    if (o.confirm) {
      out.push({ label: 'CONFIRM RELEASE', fire: () => doRelease() });
      out.push({ label: 'CANCEL', fire: () => { o.confirm = false; m.sel = 3; } });
    } else {
      out.push({ label: 'RELEASE PLAYER', fire: () => { o.confirm = true; o.msg = ''; m.sel = 3; } });
      out.push({ label: 'BACK', fire: () => closePlayer() });
    }
    out.forEach((it, i) => { it.x = 40; it.y = 116 + 12 * i; });
    return out;
  }

  // ---- items ----
  function items(screen) {
    const cr = c();
    switch (screen) {
      case 'mgr': {
        if (!ms.world) return [{ label: 'BACK', x: 140, y: 200, fire: () => to('play') }];
        const out = [];
        if (ms.saved) out.push({ label: 'CONTINUE CAREER', fire: () => { useCareer(ms.saved); hub(); } });
        out.push({ label: 'NEW CAREER', fire: () => { ms.world = ms.baseWorld || ms.world; to('mgrleague'); } });
        out.push({ label: 'IMPORT SAVE', fire: () => { importSave(); } });
        out.push({ label: 'BACK', fire: () => to('play') });
        out.forEach((it, i) => { it.x = 104; it.y = 140 + 14 * i; });
        return out;
      }
      case 'mgrleague': {
        const out = leagues().map((l, i) => ({
          label: `${(COUNTRY[l.country] || l.country).padEnd(13)}${asciiName(l.name)}`, x: 40, y: 44 + 15 * i,
          fire: () => openClubs(i),
        }));
        out.push({ label: 'BACK', x: 40, y: 44 + 15 * out.length + 4, fire: () => to('mgr') });
        return out;
      }
      case 'mgrhub': {
        if (!cr) return [];
        const out = [];
        if (!cr.finished) {
          out.push({ label: 'PLAY MATCH', fire: () => play() });
          out.push({ label: 'SIMULATE MATCH', fire: () => simulate() });
          const flip = (d) => () => cycleTactic(d);
          out.push({ label: `SIM STYLE: ${TACTIC_NAMES[cr.user.tactic]}`, fire: flip(1), left: flip(-1), right: flip(1) });
          if (editTactic) out.push({ label: 'SQUAD + TACTIC', fire: () => tactics() });
        } else {
          out.push({ label: 'SEASON SUMMARY', fire: () => to('mgrend') });
          out.push({ label: 'NEXT SEASON', fire: () => goNextSeason() });
        }
        out.push({ label: 'SQUAD STATUS', fire: () => { ms.sqPage = 0; to('mgrsquad'); } });
        // U19 M3: contracts, money, the board (and the pre-season report until the first match)
        out.push({ label: 'CONTRACTS', fire: () => { ms.offer = null; to0('mgrcontracts'); } });
        out.push({ label: 'FINANCES', fire: () => to0('mgrfin') });
        out.push({ label: 'THE BOARD', fire: () => to0('mgrboard') });
        if (cr.report && !cr.md && !cr.finished) out.push({ label: 'PRE-SEASON REPORT', fire: () => to0('mgrreport') });
        out.push({ label: 'LEAGUE TABLE', fire: () => openTable() });
        out.push({ label: 'RESULTS', disabled: playedRounds(cr) === 0, fire: () => { ms.rRound = Math.max(0, playedRounds(cr) - 1); ms.rNext = 'mgrhub'; to('mgrresults'); } });
        out.push({ label: 'TOP SCORERS', fire: () => { ms.sLeague = Math.max(0, cr.leagues.findIndex((l) => l.id === cr.user.league)); to('mgrscorers'); } });
        out.push({ label: 'NEWS', fire: () => { ms.nPage = 0; to('mgrnews'); } });
        out.push({ label: 'EXPORT SAVE', fire: () => exportSave() });
        out.push({ label: 'SAVE AND QUIT', fire: () => { save(); env.actions('mainMenu'); } });
        // U19 M3: two columns of HUB_ROWS (left / right jump between them)
        out.forEach((it, i) => { it.x = i < HUB_ROWS ? 24 : 172; it.y = 117 + 10 * (i % HUB_ROWS); });
        return out;
      }
      case 'mgrtable': case 'mgrscorers': case 'mgrsquad': case 'mgrnews': case 'mgrfin': case 'mgrboard':
        return [{ label: 'BACK', x: 140, y: 228, fire: () => hub() }];
      case 'mgrcontracts':
        return [{ label: 'BACK', x: 140, y: 228, fire: () => hub() }];
      case 'mgrplayer': return playerItems();
      case 'mgrreport':
        return [{ label: 'CONTINUE', x: 136, y: 228, fire: () => hub() }];
      case 'mgrsacked':
        return [
          { label: 'NEW CAREER', x: 60, y: 228, fire: () => { ms.world = ms.baseWorld || ms.world; to('mgrleague'); } },
          { label: 'MAIN MENU', x: 190, y: 228, fire: () => { env.actions('mainMenu'); } },
        ];
      case 'mgrresults':
        return [{ label: 'CONTINUE', x: 136, y: 228, fire: () => {
          if (ms.rNext !== 'mgrhub') { to(ms.rNext); return; }
          if (cr?.board?.sacked?.reason === 'results') { hub(); return; }   // U19 M3: sacked mid-season
          if (cr?.finished && !ms.endShown) { ms.endShown = true; to('mgrend'); return; }
          hub();
        } }];
      case 'mgrend':
        return isSacked(cr) ? [{ label: 'CONTINUE', x: 136, y: 228, fire: () => hub() }] : [
          { label: 'NEXT SEASON', x: 60, y: 228, fire: () => goNextSeason() },
          { label: 'HUB', x: 190, y: 228, fire: () => hub() },
        ];
      case 'mgrclub': return [];
      default: return null;
    }
  }

  /** Manager-specific input; false → the menus' generic handling (up/down/fire/tap on items). */
  function handle(ev) {
    const s = m.screen, t = ev.type, cr = c();
    if (s === 'mgrclub') {
      const n = pickClubs().length;
      if (t === 'up') moveClub(-1);
      else if (t === 'down') moveClub(1);
      else if (t === 'left' || t === 'right') moveClub(t === 'left' ? -CLUB_ROWS : CLUB_ROWS);
      else if (t === 'fire' || t === 'pause') { const cl = pickClubs()[ms.club]; if (cl) startCareer(cl.id); }
      else if (t === 'back') { env.actions('figures', []); go('mgrleague', { replace: true }); m.sel = ms.league; }
      else if (t === 'tap') {
        const r = Math.floor((ev.y - 34 + 2) / 12);
        if (ev.x < 158 && r >= 0 && r < CLUB_ROWS && r + ms.clubScroll < n) {
          const k = r + ms.clubScroll;
          if (k === ms.club) startCareer(pickClubs()[k].id); else { ms.club = k; clubFigures(); }
        }
      }
      return true;
    }
    if (t === 'back') {
      if (s === 'mgr') to('play');
      else if (s === 'mgrleague') to('mgr');
      else if (s === 'mgrhub') { save(); to('play'); }
      else if (s === 'mgrresults') items('mgrresults')[0].fire();
      else if (s === 'mgrplayer') { if (ms.offer?.confirm) { ms.offer.confirm = false; m.sel = 3; } else closePlayer(); }
      else if (s === 'mgrsacked') to('play');
      else if (s === 'mgrend' && isSacked(cr)) hub();
      else hub();
      return true;
    }
    if (!cr && s !== 'mgr' && s !== 'mgrleague') return false;
    // U19 M3: the hub's two columns (left / right jump; SIM STYLE keeps its own left / right), taps by column
    if (s === 'mgrhub' && (t === 'left' || t === 'right' || t === 'tap')) {
      const its = items('mgrhub');
      if (t === 'tap') {
        const i = its.findIndex((it) => ev.x >= it.x - 12 && ev.x < it.x + 136 && ev.y >= it.y - 2 && ev.y < it.y + 9);
        if (i < 0 || its[i].disabled) return true;
        if (m.sel === i) its[i].fire?.(); else m.sel = i;
        return true;
      }
      const it = its[m.sel];
      if (it?.left && it?.right) { (t === 'left' ? it.left : it.right)(); return true; }
      const j = m.sel + (t === 'left' ? -HUB_ROWS : HUB_ROWS);
      if (j >= 0 && j < its.length && !its[j].disabled) m.sel = j;
      else if (t === 'right' && m.sel < HUB_ROWS && its.length > HUB_ROWS) m.sel = its.length - 1;
      return true;
    }
    if (s === 'mgrcontracts') { contractsInput(ev); return true; }
    if (s === 'mgrplayer' && t === 'tap') {
      const its = playerItems(), i = its.findIndex((it) => ev.y >= it.y - 2 && ev.y < it.y + 10 && ev.x >= 20 && ev.x <= 299);
      if (i < 0 || its[i].disabled) return true;
      if (its[i].left && ev.x >= 190) { m.sel = i; (ev.x < 240 ? its[i].left : its[i].right)(); return true; }
      if (m.sel === i) its[i].fire?.(); else m.sel = i;
      return true;
    }
    const lr = t === 'left' ? -1 : t === 'right' ? 1 : 0, ud = t === 'up' ? -1 : t === 'down' ? 1 : 0;
    if (s === 'mgrtable' && (lr || ud)) {
      const nL = cr.leagues.length;
      if (ud) { ms.tLeague = (ms.tLeague + ud + nL) % nL; ms.tPage = 0; }
      else { const pages = Math.ceil(cr.leagues[ms.tLeague].clubs.length / TABLE_ROWS); ms.tPage = (ms.tPage + lr + pages) % pages; }
      return true;
    }
    if (s === 'mgrresults' && lr) {
      const last = Math.max(0, playedRounds(cr) - 1);
      ms.rRound = Math.max(0, Math.min(last, ms.rRound + lr));
      return true;
    }
    if (s === 'mgrscorers' && lr) { const n = cr.leagues.length; ms.sLeague = (ms.sLeague + lr + n) % n; return true; }
    if (s === 'mgrsquad' && lr) { const n = Math.ceil(userTeam(cr, world()).players.length / SQUAD_ROWS); ms.sqPage = (ms.sqPage + lr + n) % n; return true; }
    if (s === 'mgrnews' && lr) { const n = Math.max(1, Math.ceil(cr.news.length / NEWS_ROWS)); ms.nPage = (ms.nPage + lr + n) % n; return true; }
    return false;
  }

  // ---- drawing helpers ----
  const userInk = (id, base = W) => (c() && id === c().user.club ? U()[0] : base);
  const leagueTitle = (lid) => { const l = world().leagueById.get(lid); return `${COUNTRY[l.country] || l.country} - ${asciiName(l.name)}`; };
  const rating10 = (t) => Math.round(teamOvr(t) * 10);
  function bar(L, x, y, v, w = 50) {
    fillRect(L, x, y + 1, x + w, y + 5, IDX.BLACK);
    fillRect(L, x, y + 1, x + Math.round(Math.max(0, Math.min(10, v)) * w / 10), y + 5, v >= 7 ? U()[0] : W);
  }
  const textW = (str) => 6 * str.length;
  /** U19 M3: board confidence 0..100 as a bar (red under 25, grey under 40, the user colour above). */
  function confBar(L, x, y, v, w = 50, h = 4) {
    fillRect(L, x, y + 1, x + w, y + 1 + h, IDX.BLACK);
    const ink = v < 25 ? R : v < 40 ? G : U()[0];
    if (v > 0) fillRect(L, x, y + 1, x + Math.max(1, Math.round(Math.min(100, v) * w / 100)), y + 1 + h, ink);
  }
  /**
   * Home / away kit figures: the scene renders them at its source patches (game.js FIG_SRC, frame
   * px (20,170) and (180,170), 32×28), which must stay under opaque panels; the zoom windows show
   * them ×2 (64×56, as the team select).
   */
  function kitZoom(L, x0, y0) {
    const zoom = L.zoom;
    L.zoomN = 0;
    for (let s = 0; s < 2; s++) {
      const zx = x0 + 74 * s, zy = y0;
      fillRect(L, zx, zy, zx + 63, zy + 55, -1);
      const b = s * 7, src = env.figureSrc?.(s);
      zoom[b] = zx + L.ox; zoom[b + 1] = zy + L.oy; zoom[b + 2] = 64; zoom[b + 3] = 56;
      zoom[b + 4] = src ? src[0] : zx + L.ox; zoom[b + 5] = src ? src[1] : zy + L.oy; zoom[b + 6] = 2;
      L.zoomN = s + 1;
      drawTextC(L, s ? 'AWAY' : 'HOME', y0 + 58, G, { shadow: -1 }, zx + 32);
    }
  }

  function drawEntry(L) {
    drawTextC(L, 'MANAGER', 20, W, { scale: 3 });
    drawTextC(L, 'SEASON 1990-91 - FIVE NATIONS - TEN LEAGUES', 50, G);
    drawTextC(L, 'PICK A CLUB, PLAY OR SIMULATE EVERY MATCHDAY', 60, G);
    if (!ms.world) {
      drawTextC(L, ms.loadErr || 'LOADING 1990-91 DATA...', 110, ms.loadErr ? R : W);
      if (!ms.loadErr && (m.t % 60) < 40) drawTextC(L, '...', 122, G);
    } else if (ms.saved) {
      const s = ms.saved;
      panel(L, 50, 76, 269, 126);
      drawTextC(L, 'SAVED CAREER', 82, W);
      drawTextC(L, clubName(world(), s.user.club).slice(0, 30), 94, U()[0]);
      const f = nextUserFixture(s);
      drawTextC(L, `${s.season}  ${isSacked(s) ? 'SACKED' : s.finished ? 'SEASON OVER' : f ? `MATCHDAY ${f.round + 1}/${f.rounds}` : ''}`, 106, isSacked(s) ? R : G);
      drawTextC(L, leagueTitle(s.user.league).slice(0, 40), 116, G);
    }
    drawItems(L, items('mgr'));
    if (ms.note && m.t - ms.noteT < 180) drawTextC(L, ms.note, 214, R);
    const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:BACK`);
  }

  function drawLeague(L) {
    drawTextC(L, 'CHOOSE A LEAGUE', 8, W, { scale: 2 });
    drawText(L, 'COUNTRY', 40, 30, G, { shadow: -1 }); drawText(L, 'LEAGUE', 118, 30, G, { shadow: -1 }); drawTextR(L, 'CLUBS', 284, 30, G, { shadow: -1 });
    const its = items('mgrleague');
    drawItems(L, its);
    leagues().forEach((l, i) => {
      drawTextR(L, String(l.clubs.length), 284, its[i].y, G);
      if (l.synthetic) drawText(L, '*', 246, its[i].y, G);
    });
    drawTextC(L, '* SECOND DIVISIONS: INVENTED CLUBS AND PLAYERS', 214, G);
    const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:BACK`);
  }

  function drawClub(L) {
    const l = pickLeague(), clubs = pickClubs();
    drawTextC(L, 'CHOOSE YOUR CLUB', 6, W, { scale: 2 });
    drawTextC(L, leagueTitle(l.id), 22, U()[1]);
    for (let r = 0; r < CLUB_ROWS; r++) {
      const k = r + ms.clubScroll, cl = clubs[k];
      if (!cl) break;
      const y = 34 + 12 * r, sel = k === ms.club, t = pickTeam(cl);
      if (sel) strokeRect(L, 4, y - 3, 156, y + 9, (m.t % 30) < 20 ? R : W);
      drawText(L, t.code, 10, y, sel ? U()[0] : G);
      drawText(L, asciiName(cl.name).slice(0, 15), 34, y, sel ? W : G);
      drawTextR(L, String(rating10(t)), 152, y, sel ? W : G);
    }
    if (ms.clubScroll > 0) drawText(L, '▲', 148, 26, W);
    if (ms.clubScroll + CLUB_ROWS < clubs.length) drawText(L, '▼', 148, 34 + 12 * CLUB_ROWS - 4, W);
    // bottom-left panel: league facts (it also hides the home figure's source patch at (20,170))
    panel(L, 4, 156, 156, 236);
    const ld = world().leagueById.get(l.id);
    drawText(L, `SEASON ${world().season.replace(/[^0-9]/g, ' ').trim().replace(' ', '-')}`, 60, 166, W);
    drawText(L, `${ld.winPoints} PTS A WIN`, 60, 178, G);
    drawText(L, ld.tier > 1 ? `TOP ${ld.promote} GO UP` : `LAST ${ld.relegate} GO DOWN`, 60, 190, G);
    drawText(L, `${clubs.length} CLUBS`, 60, 202, G);
    if (clubs.length > CLUB_ROWS) drawText(L, `PAGE ${Math.floor(ms.club / CLUB_ROWS) + 1}/${Math.ceil(clubs.length / CLUB_ROWS)}`, 60, 214, G);
    // detail panel (it hides the away figure's source patch at (180,170); the zoom windows show both)
    panel(L, 162, 30, 314, 236);
    const cl = clubs[ms.club];
    if (cl) {
      const t = pickTeam(cl), st = strengthOf(t), sq = world().squadOf(cl.id);
      drawText(L, asciiName(cl.name).slice(0, 12), 168, 36, W, { scale: 2 });
      kitZoom(L, 168, 54);
      drawText(L, `OVR ${rating10(t)}`, 168, 122, U()[0]);
      for (let k = 0; k < 5; k++) fillRect(L, 230 + 9 * k, 123, 235 + 9 * k, 127, k < Math.round((cl.reputation || 1) / 2) ? U()[0] : G);
      [['ATT', st.att], ['MID', st.mid], ['DEF', st.def], ['GK', st.gk]].forEach(([lab, v], i) => {
        const y = 132 + 9 * i;
        drawText(L, lab, 168, y, G); bar(L, 194, y, v, 70); drawTextR(L, v.toFixed(1), 308, y, W);
      });
      const ages = t.players.map((p) => p.age).filter((x) => x != null);
      drawText(L, `SQUAD ${sq.length}`, 220, 174, G);
      drawText(L, `AGE ${ages.length ? (ages.reduce((a, b) => a + b, 0) / ages.length).toFixed(1) : '-'}`, 220, 186, G);
      const star = t.players.slice().sort((a, b) => (b.shooting + b.dribbling + b.passing) - (a.shooting + a.dribbling + a.passing))[0];
      if (star) drawText(L, `STAR: ${asciiName(star.shortAscii || star.short).slice(0, 18)}`, 168, 206, W);
      drawText(L, cl.synthetic ? 'INVENTED CLUB AND SQUAD' : `REPUTATION ${cl.reputation}/10`, 168, 218, G);
    }
    hintLine(L, `▲▼ CLUB  ◀▶ PAGE  ${keysOf()[0]}:START CAREER  ${keysOf()[1]}:BACK`);
  }

  function drawHub(L) {
    const cr = c(), w = world();
    if (!cr) return;
    const name = clubName(w, cr.user.club);
    drawTextC(L, name.slice(0, 26), 4, U()[0], { scale: 2 });
    const t = leagueTable(cr, w, cr.user.league), pos = t.findIndex((r) => r.club === cr.user.club), row = t[pos];
    const f = nextUserFixture(cr), l = leagueOf(cr, cr.user.league);
    drawTextC(L, `${cr.season}  ${leagueTitle(cr.user.league)}`.slice(0, 52), 22, G);
    drawTextC(L, `${cr.finished ? 'SEASON OVER' : `MATCHDAY ${f.round + 1}/${l.rounds.length}`}   ${ordinal(pos + 1)}  ${row.pts} PTS  ${row.w}-${row.d}-${row.l}`, 32, W);
    // next fixture
    panel(L, 8, 42, 311, 84);
    if (f) {
      const hc = cr.codes[f.home], ac = cr.codes[f.away];
      drawText(L, hc, 160 - 30 - 36, 48, userInk(f.home), { scale: 2 });
      drawTextC(L, 'VS', 52, R);
      drawText(L, ac, 160 + 30, 48, userInk(f.away), { scale: 2 });
      const ph = t.findIndex((r) => r.club === f.home) + 1, pa = t.findIndex((r) => r.club === f.away) + 1;
      drawTextC(L, `${clubName(w, f.home)} (${ordinal(ph)}) - ${clubName(w, f.away)} (${ordinal(pa)})`.slice(0, 50), 64, G);
      const cl = condLabel(f.cond);
      drawTextC(L, cl ? cl.slice(0, 50) : f.userSide ? 'AWAY MATCH' : 'HOME MATCH', 74, cl ? G : W);
    } else {
      const s = cr.summary?.user;
      drawTextC(L, s ? `FINAL POSITION: ${ordinal(s.pos)} - ${s.pts} PTS` : 'SEASON OVER', 52, W);
      drawTextC(L, s ? `TARGET ${s.goalMet ? 'MET' : 'MISSED'}${s.verdict ? ` - ${VERDICT_TEXT[s.verdict]}` : ''}`.slice(0, 50) : '', 66, s?.goalMet ? U()[0] : R);
    }
    // U19 M3: money + board strip, then the menu in two columns
    panel(L, 8, 87, 311, 108);
    const bal = cr.fin?.bal ?? 0, bill = wageBill(cr, w), bud = cr.fin?.budget?.wage || 0;
    drawText(L, 'BALANCE', 16, 91, G, { shadow: -1 });
    drawText(L, fmtMoney(bal), 64, 91, bal < 0 ? R : W);
    drawTextR(L, `${fmtMoney(bill)} / ${fmtMoney(bud)}`, 304, 91, bill > bud ? R : W);
    drawTextR(L, 'WAGES', 304 - textW(`${fmtMoney(bill)} / ${fmtMoney(bud)}`) - 6, 91, G, { shadow: -1 });
    const conf = Math.round(cr.board?.conf ?? 0);
    drawText(L, 'BOARD', 16, 100, G, { shadow: -1 });
    confBar(L, 50, 100, conf, 40);
    drawText(L, `${conf}%`, 94, 100, conf < 25 ? R : W);
    drawTextR(L, goalText(cr.user.goal, w.leagueById.get(cr.user.league)).slice(0, 28), 304, 100, U()[0]);
    panel(L, 8, 112, 311, 198);
    drawItems(L, items('mgrhub'));
    // news ticker
    panel(L, 8, 201, 311, 228);
    const news = cr.news.slice(0, 2);
    news.forEach((n, i) => drawTextC(L, n.t, 206 + 11 * i, i ? G : W));
    if (ms.note && m.t - ms.noteT < 180) { fillRect(L, 10, 215, 309, 225, IDX.PANEL); drawTextC(L, ms.note, 217, R); }
    const k = keysOf(); hintLine(L, `${k[0]}:OK  ${k[1]}:BACK`);
  }

  function drawTable(L) {
    const cr = c(), w = world(), l = cr.leagues[ms.tLeague], ld = w.leagueById.get(l.id);
    const t = leagueTable(cr, w, l.id), pages = Math.ceil(t.length / TABLE_ROWS);
    drawTextC(L, 'LEAGUE TABLE', 4, W, { scale: 2 });
    drawTextC(L, `${leagueTitle(l.id)}  ${cr.season}`, 22, U()[1]);
    const cols = [['P', 152], ['W', 170], ['D', 188], ['L', 206], ['GF', 228], ['GA', 250], ['GD', 276], ['PTS', 306]];
    const y0 = 36;
    panel(L, 1, y0 - 5, 318, y0 + 12 + 12 * TABLE_ROWS + 14);
    drawText(L, 'CLUB', 30, y0, G, { shadow: -1 });
    for (const [h, xr] of cols) drawTextR(L, h, xr, y0, G, { shadow: -1 });
    const up = ld.tier > 1 ? ld.promote || 0 : 0, down = ld.tier === 1 ? ld.relegate || 0 : 0;
    t.slice(ms.tPage * TABLE_ROWS, (ms.tPage + 1) * TABLE_ROWS).forEach((r, i) => {
      const k = ms.tPage * TABLE_ROWS + i, y = y0 + 12 + 12 * i;
      const ink = r.club === cr.user.club ? U()[0] : W;
      if (k === 0 || k < up) fillRect(L, 4, y, 6, y + 6, U()[0]);
      if (k >= t.length - down) fillRect(L, 4, y, 6, y + 6, R);
      drawTextR(L, String(k + 1), 24, y, ink);
      drawText(L, r.name.slice(0, 19), 30, y, ink);
      [r.p, r.w, r.d, r.l, r.gf, r.ga, r.gd > 0 ? `+${r.gd}` : r.gd, r.pts].forEach((v, j) => drawTextR(L, String(v), cols[j][1], y, ink));
    });
    const key = ld.tier > 1 ? `TOP ${up}: PROMOTED` : `1ST: CHAMPIONS  LAST ${down}: RELEGATED`;
    drawTextC(L, `${key}  ${ld.winPoints} PTS A WIN`, y0 + 12 + 12 * TABLE_ROWS + 2, G);
    drawItems(L, items('mgrtable'));
    hintLine(L, `◀▶ PAGE ${ms.tPage + 1}/${pages}  ▲▼ LEAGUE  ${keysOf()[1]}:BACK`);
  }

  function drawResults(L) {
    const cr = c(), w = world(), lid = cr.user.league, list = roundOf(cr, lid, ms.rRound);
    const l = leagueOf(cr, lid);
    drawTextC(L, 'RESULTS', 4, W, { scale: 2 });
    drawTextC(L, `${leagueTitle(lid)} - MATCHDAY ${ms.rRound + 1}/${l.rounds.length}`.slice(0, 52), 22, U()[1]);
    const dy = list.length > 10 ? 10 : 11;
    panel(L, 4, 31, 315, 36 + dy * list.length + 1);
    list.forEach((f, i) => {
      const y = 36 + dy * i, mine = f.home === cr.user.club || f.away === cr.user.club, ink = mine ? U()[0] : W;
      drawTextR(L, clubName(w, f.home).slice(0, 18), 142, y, ink);
      drawTextC(L, f.res ? `${f.res.s[0]}-${f.res.s[1]}` : 'V', y, ink, undefined, 160);
      drawText(L, clubName(w, f.away).slice(0, 18), 178, y, ink);
    });
    // the user's match: scorers
    const uf = list.find((f) => f.home === cr.user.club || f.away === cr.user.club);
    const y0 = 36 + dy * list.length + 6;
    if (uf?.res && y0 < 200) {
      const rows = Math.max(1, Math.min(Math.ceil(uf.res.g.length / 2), Math.floor((222 - y0 - 6) / 9)));
      panel(L, 10, y0 - 4, 309, y0 + 4 + 9 * rows);
      const sc = uf.res.g.slice(0, 2 * rows);
      if (!sc.length) drawTextC(L, 'NO GOALS', y0 + 2, G);
      sc.forEach((g, i) => {
        const p = g[1] ? w.playerById.get(g[1]) : null, side = g[0], club = side ? uf.away : uf.home;
        const nm = g[3] ? 'OWN GOAL' : asciiName(p?.shortAscii || p?.short || '?');
        drawText(L, `${g[2]}' ${cr.codes[club]} ${nm}`.slice(0, 24), 16 + 150 * (i % 2), y0 + 2 + 9 * (i >> 1), club === cr.user.club ? W : G);
      });
    }
    drawItems(L, items('mgrresults'));
    hintLine(L, `◀▶ MATCHDAY  ${keysOf()[0]}:CONTINUE`);
  }

  function drawScorers(L) {
    const cr = c(), w = world(), l = cr.leagues[ms.sLeague], list = topScorers(cr, w, l.id, 15);
    drawTextC(L, 'TOP SCORERS', 4, W, { scale: 2 });
    drawTextC(L, leagueTitle(l.id), 22, U()[1]);
    panel(L, 4, 29, 315, 46 + 11 * Math.max(list.length, 4));
    if (!list.length) drawTextC(L, 'NO GOALS YET', 60, G);
    drawText(L, 'PLAYER', 40, 34, G, { shadow: -1 }); drawText(L, 'CLUB', 170, 34, G, { shadow: -1 }); drawTextR(L, 'GOALS', 290, 34, G, { shadow: -1 });
    list.forEach((s, i) => {
      const y = 46 + 11 * i, ink = userInk(s.club);
      drawTextR(L, `${i + 1}.`, 34, y, G);
      drawText(L, s.name.slice(0, 20), 40, y, ink);
      drawText(L, clubName(w, s.club).slice(0, 15), 170, y, ink);
      drawTextR(L, String(s.goals), 290, y, ink);
    });
    drawItems(L, items('mgrscorers'));
    hintLine(L, `◀▶ LEAGUE  ${keysOf()[1]}:BACK`);
  }

  function drawSquad(L) {
    const cr = c(), team = userTeam(cr, world());
    const ps = team.players.slice().sort((a, b) => a.num - b.num), pages = Math.ceil(ps.length / SQUAD_ROWS);
    drawTextC(L, 'SQUAD STATUS', 4, W, { scale: 2 });
    drawTextC(L, `${team.code}  ${ps.length} PLAYERS  ${pages > 1 ? `PAGE ${ms.sqPage + 1}/${pages}` : ''}`, 22, U()[1]);
    const y0 = 32, cols = [['NO', 8], ['NAME', 28], ['POS', 134], ['AGE', 158], ['OVR', 184], ['FORM', 214], ['FIT', 250], ['', 276]];
    panel(L, 2, y0 - 5, 317, y0 + 12 + 9 * SQUAD_ROWS);
    for (const [h, x] of cols) drawText(L, h, x, y0, G, { shadow: -1 });
    ps.slice(ms.sqPage * SQUAD_ROWS, (ms.sqPage + 1) * SQUAD_ROWS).forEach((p, i) => {
      const y = y0 + 10 + 9 * i, inj = p.cupInj > 0, fit = Math.round(100 * (1 - (p.cupFat || 0)));
      const ink = inj ? G : p.starter ? W : G;
      drawTextR(L, String(p.num), 20, y, ink);
      drawText(L, asciiName(p.shortAscii || p.short || p.name).slice(0, 17), 28, y, ink);
      drawText(L, String(p.pos || ''), 134, y, G);
      drawText(L, p.age != null ? String(p.age) : '-', 160, y, G);
      const ovr = p.pos === 'GK' ? p.keeping : Math.round((p.speed + p.shooting + p.passing + p.tackling + p.dribbling + p.positioning) / 6);
      drawText(L, String(ovr), 188, y, ovr >= 7 ? U()[0] : W);
      const f = p.cupForm | 0;
      drawText(L, FORM_ARW[f], 218, y, f > 0 ? U()[0] : f < 0 ? R : G);
      drawTextR(L, `${fit}%`, 270, y, fit < 70 ? R : fit < 85 ? U()[0] : W);
      if (inj) drawText(L, `INJ ${p.cupInj}`, 276, y, R);
    });
    drawItems(L, items('mgrsquad'));
    hintLine(L, `◀▶ PAGE  ${keysOf()[1]}:BACK  WHITE = FIT XI`);
  }

  function drawNews(L) {
    const cr = c(), pages = Math.max(1, Math.ceil(cr.news.length / NEWS_ROWS));
    drawTextC(L, 'NEWS', 4, W, { scale: 2 });
    drawTextC(L, `${clubName(world(), cr.user.club)}  ${cr.season}`, 22, U()[1]);
    panel(L, 2, 31, 317, 36 + 10 * NEWS_ROWS + 2);
    cr.news.slice(ms.nPage * NEWS_ROWS, (ms.nPage + 1) * NEWS_ROWS).forEach((n, i) => {
      const y = 36 + 10 * i;
      drawTextR(L, n.md ? `MD${n.md}` : '-', 34, y, G);
      drawText(L, n.t, 40, y, i === 0 && ms.nPage === 0 ? W : G);
    });
    drawItems(L, items('mgrnews'));
    hintLine(L, `◀▶ PAGE ${ms.nPage + 1}/${pages}  ${keysOf()[1]}:BACK`);
  }

  function drawEnd(L) {
    const cr = c(), w = world(), s = cr.summary;
    if (!s) return;
    const me = s.user, ld = w.leagueById.get(cr.user.league);
    drawTextC(L, `SEASON ${cr.season} OVER`, 4, W, { scale: 2 });
    drawTextC(L, `${clubName(w, cr.user.club)}: ${ordinal(me.pos)} - ${me.pts} PTS (${me.row.w}-${me.row.d}-${me.row.l})`, 22, U()[0]);
    const verdict = me.champion ? 'CHAMPIONS!' : me.promoted ? 'PROMOTED!' : me.relegated ? 'RELEGATED' : '';
    drawTextC(L, `${verdict ? `${verdict}  ` : ''}TARGET: ${goalText(me.goal, ld)} - ${me.goalMet ? 'MET' : 'MISSED'}`.slice(0, 52), 31, me.goalMet ? W : R);
    // U19 M3: the board's verdict and the season's money
    if (me.verdict) {
      const bad = me.verdict === 'sacked' || me.verdict === 'disappointed';
      drawTextC(L, `${VERDICT_TEXT[me.verdict]}  CONFIDENCE ${Math.round(me.conf ?? cr.board?.conf ?? 0)}%`, 40, bad ? R : U()[0]);
    }
    if (s.fin) drawTextC(L, `IN ${fmtMoney(s.fin.in)}  OUT ${fmtMoney(s.fin.out)}  NET ${signed(s.fin.net)}  BALANCE ${fmtMoney(s.fin.bal)}`.slice(0, 52), 49, s.fin.net < 0 ? R : W);
    if (me.top) drawTextC(L, `YOUR TOP SCORER: ${me.top.name} ${me.top.goals}`.slice(0, 52), 58, G);
    const names = (ids) => ids.map((id) => cr.codes[id]).join(' ');
    let y = 71;
    panel(L, 2, 66, 317, 218);
    for (const cc of ['ENG', 'ESP', 'ITA', 'GER', 'FRA']) {
      const l1 = s.leagues.find((x) => x.country === cc && x.tier === 1), l2 = s.leagues.find((x) => x.country === cc && x.tier === 2);
      if (!l1) continue;
      const mine = cc === w.leagueById.get(cr.user.league).country;
      drawText(L, COUNTRY[cc], 10, y, mine ? U()[0] : W);
      drawText(L, `CHAMPIONS ${clubName(w, l1.champion)}`.slice(0, 32), 100, y, W);
      const dn = `DOWN ${names(l1.down)}`;
      drawText(L, dn, 22, y + 9, G);
      drawText(L, `UP ${names(l2?.up || [])}`, 22 + 6 * dn.length + 12, y + 9, G);
      if (l1.top) drawText(L, `TOP SCORER ${l1.top.name} ${l1.top.goals}`.slice(0, 30), 22, y + 18, G);
      y += 29;
    }
    drawItems(L, items('mgrend'));
  }

  // ---- U19 M3 screens ----
  function drawContracts(L) {
    const cr = c(), w = world(), list = conList(), n = list.length, pages = Math.max(1, Math.ceil(n / CON_ROWS));
    ms.cSel = Math.max(0, Math.min(n - 1, ms.cSel));
    const pg = Math.floor(ms.cSel / CON_ROWS);
    drawTextC(L, 'CONTRACTS', 4, W, { scale: 2 });
    drawTextC(L, `${n} PLAYERS  WAGES ${fmtMoney(wageBill(cr, w))} / ${fmtMoney(cr.fin?.budget?.wage || 0)} A MONTH${pages > 1 ? `  PAGE ${pg + 1}/${pages}` : ''}`, 22, U()[1]);
    const y0 = 35;
    panel(L, 2, y0 - 5, 317, y0 + 12 + 9 * CON_ROWS);
    [['NAME', 12], ['POS', 112]].forEach(([h, x]) => drawText(L, h, x, y0, G, { shadow: -1 }));
    [['AGE', 152], ['OVR', 180], ['WAGE', 222], ['UNTIL', 258], ['VALUE', 310]].forEach(([h, x]) => drawTextR(L, h, x, y0, G, { shadow: -1 }));
    list.slice(pg * CON_ROWS, (pg + 1) * CON_ROWS).forEach((p, i) => {
      const k = pg * CON_ROWS + i, y = y0 + 10 + 9 * i, sel = k === ms.cSel, st = contractStatus(cr, w, p.id);
      if (sel) strokeRect(L, 5, y - 2, 314, y + 7, (m.t % 30) < 20 ? R : W);
      const ink = sel ? W : G;
      drawText(L, pShort(p).slice(0, 16), 12, y, ink);
      drawText(L, p.pos, 112, y, G);
      const age = ageOn(p.birth, cr.year);
      drawTextR(L, age != null ? String(age) : '-', 152, y, ink);
      drawTextR(L, p.ovr.toFixed(1), 180, y, p.ovr >= 7 ? U()[0] : ink);
      drawTextR(L, fmtWage(st.wage), 222, y, ink);
      drawTextR(L, st.until != null ? String(st.until) : '-', 258, y, st.expiring ? R : ink);
      drawTextR(L, fmtMoney(st.value), 310, y, ink);
    });
    // the list owns the cursor: BACK is a plain label (tap it, or the back key)
    drawText(L, 'BACK', 140, 228, G);
    if (ms.note && m.t - ms.noteT < 180) drawTextC(L, ms.note, 214, U()[0]);
    else drawTextC(L, `RED: THE CONTRACT ENDS IN JUNE ${cr.year + 1}`, 214, G);
    hintLine(L, `▲▼ PLAYER  ◀▶ PAGE  ${keysOf()[0]}:TALK  ${keysOf()[1]}:BACK`);
  }

  function drawPlayer(L) {
    const cr = c(), w = world(), o = ms.offer, p = o && w.playerById.get(o.id);
    if (!p) return;
    const st = contractStatus(cr, w, p.id), age = ageOn(p.birth, cr.year) ?? 25;
    drawTextC(L, pShort(p).slice(0, 24), 4, W, { scale: 2 });
    drawTextC(L, `${p.pos}  AGE ${age}  OVR ${p.ovr.toFixed(1)}  POTENTIAL ${Math.max(p.potential ?? 0, Math.round(p.ovr))}  VALUE ${fmtMoney(st.value)}`.slice(0, 52), 22, U()[1]);
    panel(L, 8, 32, 311, 100);
    drawText(L, 'CONTRACT', 16, 38, G, { shadow: -1 });
    drawText(L, st.until != null ? `30 JUNE ${st.until}` : 'NONE', 90, 38, st.expiring ? R : W);
    if (st.expiring) drawTextR(L, 'EXPIRES THIS SUMMER', 304, 38, R);
    drawText(L, 'WAGE', 16, 48, G, { shadow: -1 });
    drawText(L, `${fmtWage(st.wage)} A MONTH`, 90, 48, W);
    drawText(L, 'HE ASKS', 16, 58, G, { shadow: -1 });
    const pref = preferredYears(p, age);
    drawText(L, `${fmtWage(st.demand)} A MONTH - ${pref} YEAR${pref > 1 ? 'S' : ''} PREFERRED`, 90, 58, W);
    drawText(L, 'TALKS', 16, 68, G, { shadow: -1 });
    drawText(L, `${st.talksLeft} OF ${MAX_TALKS} OFFERS LEFT THIS SEASON`, 90, 68, st.talksLeft ? W : R);
    const rc = releaseCost(cr, p);
    drawText(L, 'RELEASE', 16, 78, G, { shadow: -1 });
    drawText(L, `COSTS ${fmtMoney(rc.cost)} (${rc.months} MONTHS AT HALF PAY)`, 90, 78, W);
    drawText(L, 'BALANCE', 16, 88, G, { shadow: -1 });
    drawText(L, fmtMoney(cr.fin?.bal ?? 0), 90, 88, (cr.fin?.bal ?? 0) < 0 ? R : W);
    panel(L, 20, 106, 299, 182);
    const its = playerItems();
    drawItems(L, its);
    // values of the two option rows (◀ value ▶ centred on x 236)
    const val = (i, txt, on) => { drawTextC(L, `◀ ${txt} ▶`, its[i].y, on ? U()[0] : G, undefined, 240); };
    val(0, fmtWage(o.wage), m.sel === 0);
    val(1, `${o.years} YR - ${cr.year + 1 + o.years}`, m.sel === 1);
    if (o.confirm) drawText(L, `PAY ${fmtMoney(rc.cost)}?`, 160, its[3].y, R);
    panel(L, 8, 186, 311, 214);
    const need = Math.round(o.wage / Math.max(1, st.demand) * 100);
    drawTextC(L, o.confirm ? `RELEASE: ${fmtMoney(rc.cost)} IS PAID NOW` : o.msg || `OFFER = ${need}% OF WHAT HE ASKS`, 191, o.confirm ? R : o.msg ? o.ink : G);
    drawTextC(L, o.confirm ? 'HE LEAVES AS A FREE AGENT' : `WAGE BILL ${fmtMoney(wageBill(cr, w))} - BUDGET ${fmtMoney(cr.fin?.budget?.wage || 0)}`, 202, G);
    hintLine(L, `▲▼ CHOOSE  ◀▶ CHANGE  ${keysOf()[0]}:OK  ${keysOf()[1]}:BACK`);
  }

  function drawFin(L) {
    const cr = c(), w = world(), f = cr.fin;
    if (!f) return;
    const S = f.season;
    drawTextC(L, 'FINANCES', 4, W, { scale: 2 });
    drawTextC(L, `${clubName(w, cr.user.club)}  ${cr.season}`, 22, U()[1]);
    // this season
    panel(L, 2, 30, 158, 140);
    drawText(L, 'THIS SEASON', 8, 35, G, { shadow: -1 });
    const row = (lab, v, y, ink = W) => { drawText(L, lab, 8, y, G); drawTextR(L, v, 152, y, ink); };
    row('GATE', fmtMoney(S.gate), 45); row('TV', fmtMoney(S.tv), 54); row('COMMERCIAL', fmtMoney(S.comm), 63); row('PRIZES', fmtMoney(S.prize), 72);
    row('INCOME', fmtMoney(S.in), 83, U()[0]);
    row('WAGES', fmtMoney(-S.wages), 95); row('COSTS + OTHER', fmtMoney(-S.other), 104);
    row('EXPENSES', fmtMoney(S.out), 115, R);
    fillRect(L, 8, 124, 152, 124, G);
    row('NET', signed(S.in - S.out), 128, S.in - S.out < 0 ? R : U()[0]);
    // the club
    panel(L, 162, 30, 317, 140);
    drawText(L, 'BALANCE', 168, 35, G, { shadow: -1 });
    drawTextR(L, fmtMoney(f.bal), 311, 35, f.bal < 0 ? R : U()[0]);
    const bill = wageBill(cr, w), bud = f.budget?.wage || 0;
    const row2 = (lab, v, y, ink = W) => { drawText(L, lab, 168, y, G); drawTextR(L, v, 311, y, ink); };
    row2('WAGE BILL', `${fmtMoney(bill)}/MONTH`, 47, bill > bud ? R : W);
    row2('WAGE BUDGET', `${fmtMoney(bud)}/MONTH`, 56);
    row2('TRANSFERS', fmtMoney(f.budget?.transfer || 0), 65);
    const cap = stadium(w.clubById.get(cr.user.club), w).cap;
    row2('STADIUM', `${cap}`, 83);
    const la = f.lastAtt;
    row2('LAST CROWD', la ? `${la.att} (${Math.round(100 * la.att / cap)}%)` : '-', 92);
    if (la) row2('', `MD${la.md} V ${cr.codes[la.opp] || '?'}`, 101, G);
    const h = f.hist?.[f.hist.length - 1];
    if (h) { row2(`${h.season} NET`, signed(h.in - h.out), 115, h.in - h.out < 0 ? R : W); }
    if (bill > bud) drawTextC(L, 'OVER THE BUDGET', 128, R, undefined, 240);
    // the ledger
    panel(L, 2, 146, 317, 222);
    drawText(L, 'LATEST ENTRIES', 8, 151, G, { shadow: -1 });
    f.log.slice(0, 12).forEach((e, i) => {
      const x = i < 6 ? 0 : 158, y = 162 + 9 * (i % 6);
      drawTextR(L, `MD${e.md}`, x + 32, y, G);
      drawText(L, KIND[e.k] || e.k.toUpperCase(), x + 38, y, W);
      drawTextR(L, signed(e.amt), x + 152, y, e.amt < 0 ? R : U()[0]);
    });
    if (!f.log.length) drawTextC(L, 'NO MATCHES PLAYED YET', 170, G);
    drawItems(L, items('mgrfin'));
    hintLine(L, `${keysOf()[1]}:BACK`);
  }

  function drawBoard(L) {
    const cr = c(), w = world(), b = cr.board;
    if (!b) return;
    const ld = w.leagueById.get(cr.user.league), n = leagueOf(cr, cr.user.league).clubs.length;
    drawTextC(L, 'THE BOARD', 4, W, { scale: 2 });
    drawTextC(L, `${clubName(w, cr.user.club)}  ${cr.season}`, 22, U()[1]);
    panel(L, 8, 30, 311, 96);
    drawTextC(L, "THIS SEASON'S TARGET", 35, G, { shadow: -1 });
    drawTextC(L, goalText(b.goal, ld), 45, U()[0]);
    const conf = Math.round(b.conf);
    drawText(L, 'CONFIDENCE', 16, 58, G, { shadow: -1 });
    confBar(L, 80, 57, conf, 180, 6);
    drawTextR(L, `${conf}%`, 304, 58, conf < 25 ? R : W);
    const mood = b.warn >= 2 ? ['FINAL WARNING: RESULTS MUST IMPROVE', R] : b.warn === 1 || conf < 40 ? ['THE BOARD IS CONCERNED', R]
      : conf >= 65 ? ['YOU HAVE THE FULL BACKING OF THE BOARD', U()[0]] : ['THE BOARD IS WATCHING CLOSELY', W];
    drawTextC(L, mood[0], 70, mood[1]);
    const pos = leagueTable(cr, w, cr.user.league).findIndex((r) => r.club === cr.user.club) + 1;
    const line = goalLine(b.goal, n, ld);
    drawTextC(L, b.goal === 'up' ? `NOW ${ordinal(pos)} - THE TOP ${ld.promote || 3} GO UP` : line === 1 ? `NOW ${ordinal(pos)} - ONLY 1ST WILL DO`
      : `NOW ${ordinal(pos)} - THE TARGET IS ${ordinal(line)} OR BETTER`, 82, pos <= line ? W : R);
    panel(L, 8, 100, 311, 184);
    drawText(L, 'MESSAGES', 16, 105, G, { shadow: -1 });
    const msgs = b.msgs || [];
    if (!msgs.length) drawTextC(L, 'NO MESSAGES FROM THE BOARD', 125, G);
    msgs.slice(0, 7).forEach((x, i) => {
      const y = 115 + 10 * i;
      drawText(L, `${x.season.slice(2)} MD${x.md}`, 16, y, G);
      drawText(L, x.t.slice(0, 36), 82, y, i ? G : W);
    });
    panel(L, 8, 188, 311, 218);
    const last = b.last;
    drawTextC(L, last ? `${last.season}: ${VERDICT_TEXT[last.verdict]}` : 'YOUR FIRST SEASON IN CHARGE', 193, last ? W : G);
    drawTextC(L, `WAGE BUDGET ${fmtMoney(cr.fin?.budget?.wage || 0)}/MONTH  MATCHES IN CHARGE ${b.games | 0}`, 205, G);
    drawItems(L, items('mgrboard'));
    hintLine(L, `${keysOf()[1]}:BACK`);
  }

  function drawReport(L) {
    const cr = c(), w = world(), r = cr.report;
    if (!r) return;
    drawTextC(L, 'PRE-SEASON REPORT', 4, W, { scale: 2 });
    drawTextC(L, `${clubName(w, cr.user.club)}  ${cr.season}`, 22, U()[1]);
    const P = (id) => w.playerById.get(id);
    const ROWS = 9;
    const list = (ids, x, y0, fmt) => {
      ids.slice(0, ROWS).forEach((id, i) => fmt(P(id), id, x, y0 + 9 * i, i));
      if (ids.length > ROWS) drawText(L, `+${ids.length - ROWS} MORE`, x, y0 + 9 * ROWS, G);
    };
    panel(L, 2, 30, 158, 140);
    const leaving = [...r.retired.map((id) => [id, 'RETIRED']), ...r.left.map((id) => [id, 'FREE'])];
    drawText(L, `LEAVING (${leaving.length})`, 8, 35, G, { shadow: -1 });
    if (!leaving.length) drawText(L, 'NOBODY', 8, 46, G);
    list(leaving.map((x) => x[0]), 8, 46, (p, id, x, y, i) => {
      drawText(L, pShort(p).slice(0, 14), x, y, W);
      drawTextR(L, leaving[i][1], 152, y, leaving[i][1] === 'FREE' ? R : G);
    });
    panel(L, 162, 30, 317, 140);
    drawText(L, `YOUTH ARRIVALS (${r.youth.length})`, 168, 35, G, { shadow: -1 });
    if (!r.youth.length) drawText(L, 'NONE NEEDED', 168, 46, G);
    list(r.youth, 168, 46, (p, id, x, y) => {
      drawText(L, pShort(p).slice(0, 13), x, y, W);
      drawText(L, p?.pos || '', x + 84, y, G);
      drawTextR(L, String(ageOn(p?.birth, cr.year) ?? '-'), x + 114, y, G);
      drawTextR(L, (p?.ovr ?? 0).toFixed(1), x + 142, y, U()[0]);
    });
    panel(L, 2, 144, 158, 218);
    panel(L, 162, 144, 317, 218);
    drawText(L, 'BIGGEST RISERS', 8, 149, G, { shadow: -1 });
    drawText(L, 'BIGGEST FALLERS', 168, 149, G, { shadow: -1 });
    const dl = (arr, x, ink) => {
      if (!arr.length) drawText(L, 'NONE', x, 160, G);
      arr.slice(0, 5).forEach((e, i) => {
        const p = P(e.id), y = 160 + 9 * i;
        drawText(L, pShort(p).slice(0, 14), x, y, W);
        drawTextR(L, `${e.d > 0 ? '+' : ''}${e.d.toFixed(1)}`, x + 144, y, ink);
      });
    };
    dl(r.risers, 8, U()[0]); dl(r.fallers, 168, R);
    drawText(L, `RENEWED: ${r.renewed.length}`, 8, 207, G);
    drawText(L, `SQUAD NOW: ${w.squadOf(cr.user.club).length}`, 168, 207, G);
    drawItems(L, items('mgrreport'));
    hintLine(L, `${keysOf()[0]}:CONTINUE`);
  }

  function drawSacked(L) {
    const cr = c(), w = world(), b = cr.board, sk = b?.sacked;
    if (!sk) return;
    drawTextC(L, 'SACKED', 6, R, { scale: 3 });
    drawTextC(L, `${clubName(w, cr.user.club)} - ${sk.season}`, 34, U()[0]);
    drawTextC(L, sk.reason === 'results' ? `AFTER MATCHDAY ${sk.md} THE BOARD HAS LOST PATIENCE` : 'THE SEASON FELL FAR SHORT OF THE TARGET', 46, W);
    drawTextC(L, `TARGET: ${goalText(b.goal, w.leagueById.get(cr.user.league))} - CONFIDENCE ${Math.round(b.conf)}%`.slice(0, 52), 56, G);
    panel(L, 8, 66, 311, 218);
    drawText(L, 'CAREER', 16, 71, G, { shadow: -1 });
    [['SEASON', 16], ['LEAGUE', 64]].forEach(([h, x]) => drawText(L, h, x, 82, G, { shadow: -1 }));
    [['POS', 222], ['PTS', 250]].forEach(([h, x]) => drawTextR(L, h, x, 82, G, { shadow: -1 }));
    const at = cr.sackedAt || (cr.summary ? { pos: cr.summary.user.pos, pts: cr.summary.user.pts } : {});
    const rows = [...(cr.history || []).map((h) => ({ ...h })), { season: cr.season, league: cr.user.league, pos: at.pos, pts: at.pts, verdict: 'sacked' }];
    rows.slice(-9).forEach((h, i) => {
      const y = 93 + 10 * i, ld = w.leagueById.get(h.league), last = h.verdict === 'sacked';
      drawText(L, h.season, 16, y, last ? R : W);
      drawText(L, asciiName(ld?.name || h.league).slice(0, 22), 64, y, G);
      drawTextR(L, h.pos ? ordinal(h.pos) : '-', 222, y, W);
      drawTextR(L, h.pts != null ? String(h.pts) : '-', 250, y, W);
      drawText(L, (h.verdict || '').toUpperCase().slice(0, 9), 256, y, last || h.verdict === 'disappointed' ? R : G);
    });
    drawTextC(L, `MATCHES IN CHARGE ${b.games | 0}  -  BALANCE LEFT ${fmtMoney(cr.fin?.bal ?? 0)}`, 194, W);
    drawTextC(L, 'THE CAREER IS OVER - START A NEW ONE', 206, G);
    drawItems(L, items('mgrsacked'));
  }

  function draw(L) {
    if (m.screen !== 'mgr' && m.screen !== 'mgrleague' && m.screen !== 'mgrclub' && (!c() || !world())) return;
    if ((m.screen === 'mgrleague' || m.screen === 'mgrclub') && !world()) return;
    switch (m.screen) {
      case 'mgr': drawEntry(L); break;
      case 'mgrleague': drawLeague(L); break;
      case 'mgrclub': drawClub(L); break;
      case 'mgrhub': drawHub(L); break;
      case 'mgrtable': drawTable(L); break;
      case 'mgrresults': drawResults(L); break;
      case 'mgrscorers': drawScorers(L); break;
      case 'mgrsquad': drawSquad(L); break;
      case 'mgrnews': drawNews(L); break;
      case 'mgrend': drawEnd(L); break;
      case 'mgrcontracts': drawContracts(L); break;
      case 'mgrplayer': drawPlayer(L); break;
      case 'mgrfin': drawFin(L); break;
      case 'mgrboard': drawBoard(L); break;
      case 'mgrreport': drawReport(L); break;
      case 'mgrsacked': drawSacked(L); break;
      default: break;
    }
  }

  return Object.assign(ms, {
    has, items, handle, draw, open, hub, record, continueAfterMatch, ensureData, startCareer, simulate, openTable,
    nextSeason: goNextSeason, openPlayer, makeOffer, doRelease,   // U19 M3 (QA)
    /** QA: a career without the screens (headless scripts); U19 M3: its world is rebuilt too. */
    setCareer(cr) { useCareer(cr); },
  });
}
