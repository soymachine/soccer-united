// manager-screens.js — U18 M2: MANAGER mode front end (menus.js delegates the 'mgr*' screens
// here, as it does the 'cup*' screens to cup-screens.js): entry (continue / new / import), league
// pick, club pick (kit figures, rating), the season hub (next fixture: PLAY / SIMULATE), league
// table (paged), matchday results, top scorers, squad status (form / fitness / injuries), news,
// season summary. U19 M3: CONTRACTS (renew / release), FINANCES, BOARD, the PRE-SEASON REPORT after
// NEXT SEASON and the SACKED screen; the hub shows the balance and the board's confidence.
// U20 M4: TRANSFER MARKET (filters, paged list), the market PLAYER CARD (fee → personal terms, loan),
// OFFERS (CPU bids for the user's players), TRANSFERS (this season's moves), TRANSFER / LOAN LIST in
// the CONTRACTS player panel, the window strip and the expiring-contracts warning on the hub, and the
// NEXT SEASON confirmation (CONTRACTS ENDING) when unrenewed players would leave.
// Pixel UI on the 320×256 HUD layer. The season is game/manager/season.js (pure);
// this module owns UI state, the lazy data load and the saves (manager/store.js, IndexedDB).
//
//   const ms = createManagerScreens({ m, env, go, drawItems, hintLine, keysOf, U, playMatch, editTactic, norms = null });
//   ms.has(screen)  ms.items(screen)  ms.handle(ev) → consumed?  ms.draw(L)
//   ms.open()                      PLAY → MANAGER
//   ms.record(result, fixtureId)   full time of a manager match (scene) → result in, autosaved
//   ms.hub() / ms.continueAfterMatch()
//   ms.career / ms.world           (QA, tests)

import { earn, careerFeats, featName } from '../feats.js';   // U80
import { startDugout, dugResult, joinStart, joinResult, JOIN } from '../manager/dugout.js';   // U76
import { startingLineup } from '../teams.js';
import { r100, potOf } from '../r100.js';   // U65: ratings shown 1-100
import { drawText, drawTextC, drawTextR, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { condLabel } from '../conditions.js';
import { IDX } from '../hud.js';
import { asciiName, outText } from '../cup.js';
import { indexWorld, buildTeam, clubCodes, teamOvr, ageOn } from '../manager/squad.js';
import { strengthOf, TACTICS, TACTIC_NAMES } from '../manager/quicksim.js';
import {
  createCareer, nextUserFixture, recordUserResult, simulateUserMatch, leagueTable, topScorers, roundOf, playedRounds,
  userTeam, clubTeam, clubName, leagueOf, setTactic, goalText, ordinal, serializeCareer, loadCareer,
  advanceSeason, prepareCareer, isSacked, releaseUserPlayer, renewUserPlayer, remapLineup,
  promoteUserPlayer, demoteUserPlayer,   // U61
  bidUserFee, signUserTerms, loanUserIn, answerUserBid, listUserPlayer, userLoanedOut, expiringPlayers, hasMarket, matchRules,   // U20 M4
} from '../manager/season.js';
import { searchPlayers, talkState } from '../manager/market.js';
import { MKT, MAX_SQUAD, windowAt, termsNeed, signOnAsk, sellerStance, preBosman, canRegister, foreignText } from '../manager/transfer.js';
import { contractStatus, releaseCost, preferredYears, MAX_TALKS } from '../manager/contracts.js';
import { boardAds, seatsOf } from '../manager/business.js';   // U65
import { derbyOf } from '../manager/rivals.js';   // U77
import { planOf } from '../manager/plan.js';
import { rivalDossier } from '../manager/report.js';   // U86   // U67
import { natFixture, natTeam, natUserTeam, recordNat, simulateNat } from '../manager/nations.js';   // U77
import { fmtMoney, wageBill, stadium } from '../manager/finance.js';
import { goalLine, VERDICT_TEXT } from '../manager/board.js';
import { loadManagerData, createSlots, SLOTS, exportName, pickFile } from '../manager/store.js';
import { loadSavedTactic } from './squad.js';
import { createMgrUi } from './mgr-ui/index.js';   // U21 B-MKT: the v2 screens (hub, market, offers, transfers)

const SCREENS = new Set(['mgr', 'mgrleague', 'mgrclub', 'mgrhub', 'mgrtable', 'mgrresults', 'mgrscorers', 'mgrsquad', 'mgrnews', 'mgrend',
  'mgrcontracts', 'mgrplayer', 'mgrfin', 'mgrboard', 'mgrreport', 'mgrsacked',   // U19 M3
  'mgrbiz', 'mgrscouts', 'mgrstaff', 'mgrcups', 'mgrjobs', 'mgrratings', 'mgrcareer', 'mgrdug', 'mgrhist', 'mgrrival',   // U62, U63, U64, U65, U76 (v2 UI only)
  'mgrmarket', 'mgrcard', 'mgroffers', 'mgrtrf', 'mgrleave']);   // U20 M4
const W = IDX.WHITE, G = IDX.GREY, R = IDX.RED;
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'WEST GERMANY', FRA: 'FRANCE' };
const TABLE_ROWS = 12, CLUB_ROWS = 10, SQUAD_ROWS = 20, NEWS_ROWS = 17;
const FORM_ARW = { '-2': '▼▼', '-1': '▼', 0: '-', 1: '▲', 2: '▲▲' };
// U19 M3
const HUB_ROWS = 10, CON_ROWS = 18, LINE_ORDER = { GK: 0, DF: 1, MF: 2, FW: 3 };   // U20 M4: the hub has two columns of 10
const KIND = { gate: 'GATE', tv: 'TV', comm: 'COMMERCIAL', wages: 'WAGES', costs: 'RUNNING COSTS', release: 'RELEASE', prize: 'PRIZE MONEY', bonus: 'PROMO BONUS', parachute: 'PARACHUTE',
  transfer: 'TRANSFER FEE', signon: 'SIGN-ON FEE', loanfee: 'LOAN FEE',
  sponsor: 'SPONSOR BONUS', loan: 'BANK LOAN', loanpay: 'LOAN PAYMENT', interest: 'INTEREST', build: 'BUILDING', owners: 'OWNERS SHARE', staff: 'STAFF' };   // U20 M4
// U20 M4: TRANSFER MARKET filters (label, values) and list size
const MK_POS = ['ALL', 'GK', 'DF', 'MF', 'FW'];
const MK_AGE = [['ANY'], ['21-', null, 21], ['23-', null, 23], ['24-29', 24, 29], ['30+', 30, null]];
const MK_OVR = [['ANY'], ['50+', 5], ['60+', 6], ['70+', 7], ['80+', 8]];
const MK_PRICE = [['ANY'], ['100K', 1e5], ['250K', 2.5e5], ['500K', 5e5], ['1M', 1e6], ['2M', 2e6], ['BUDGET', -1]];
const MK_SORT = [['OVR', 'ovr'], ['POT', 'pot'], ['VALUE', 'value'], ['AGE', 'age'], ['PRICE', 'asking']];
const MK_KEYS = ['pos', 'age', 'league', 'ovr', 'price', 'sort'];   // cell order: two rows of three
const MK_CELL = { x: [8, 104, 200], y: [33, 42] };
const MK_ROWS = 15, MK_Y = 66, OFF_ROWS = 8, TRF_ROWS = 17, LEAVE_ROWS = 13;
const MK_FLAG = { window: 'SHUT', budget: 'BUDG', foreign: 'FRGN', full: 'FULL', nfs: 'NFS', gone: '-', own: '-' };
const TX_WORD = { buy: 'BUY', free: 'FREE', loan: 'LOAN', sell: 'SALE', ret: 'BACK', trib: 'TRIB' };   // trib: U20 M4-R pre-Bosman compensation
const round5k = (x) => Math.max(MKT.priceMin, Math.round(x / MKT.priceRound) * MKT.priceRound);
/** A monthly wage with one decimal under 100K ('12.4K'); fmtMoney above. */
export function fmtWage(x) {
  const v = Math.round(x || 0);
  if (Math.abs(v) >= 100000 || Math.abs(v) < 1000) return fmtMoney(v);
  return `${(v / 1000).toFixed(1).replace(/\.0$/, '')}K`;
}
const signed = (x) => `${x > 0 ? '+' : ''}${fmtMoney(x)}`;
const pShort = (p) => asciiName(p?.shortAscii || p?.short || p?.name || '?');

export function createManagerScreens({ m, env, go, drawItems, hintLine, keysOf, U, playMatch, editTactic, norms = null }) {
  const ms = {
    world: null, data: null, loadErr: '', loading: null,
    dataBy: {},   // U61: the data files by revision (a career keeps the one it began with)
    career: null, saved: null, store: null,
    slots: null, slot: 0, pick: 0,               // U85: the places' records, the one in play, the one chosen in the entry screen
    league: 0, club: 0, clubScroll: 0,          // NEW CAREER picks
    tLeague: 0, tPage: 0,                        // table: league index, page
    rRound: 0, rNext: 'mgrhub',                  // results: round shown, where CONTINUE goes
    sLeague: 0, sqPage: 0, nPage: 0,
    note: null, noteT: -1e9, busy: false,
    baseWorld: null,                             // U19 M3: the data world (club pick); ms.world = the career's
    cSel: 0, offer: null,                        // CONTRACTS: selected row; the player panel's offer state
    // U20 M4: market filters / focus (0..5 filter cells, 6+ list rows) / page, the search memo, the
    // market PLAYER CARD state, OFFERS row, TRANSFERS page / scope
    mk: { pos: 0, age: 0, league: 0, ovr: 0, price: 0, sort: 0, page: 0, sel: 6 }, mkMemo: null,
    card: null, oSel: 0, oMsg: null, tPageT: 0, tScope: 0,
  };
  const has = (sc) => SCREENS.has(sc);
  const c = () => ms.career;
  const world = () => ms.world;
  function note(s) { ms.note = s; ms.noteT = m.t; }
  function to(screen) { go(screen, { replace: true }); m.prev.length = 0; m.prev.push('play'); }
  function to0(screen) { to(screen); m.sel = 0; }   // U19 M3: a screen whose only item is BACK / CONTINUE
  // U85 (D-U85-1): several careers. env.mgrStore (tests) = one place { save, load }
  const store = () => ms.store || (ms.store = env.mgrStore ? oneSlot(env.mgrStore()) : createSlots(env.mgrBackend?.() || null, careerSum));
  function oneSlot(st) { return { list: async () => { const s = await st.load(); ms.pre = s; const rows = new Array(SLOTS).fill(null); if (s) rows[0] = careerSum(s); return { last: s ? 1 : 0, rows }; }, load: async () => ms.pre ?? st.load(), save: (i, x) => st.save(x), del: async () => st.clear?.() }; }
  /** What the entry screen shows of a career without opening it. */
  function careerSum(cr) {
    const w = ms.dataBy[cr.dv ?? 1] && ms.world ? (cr === c() ? ms.world : worldOf(cr)) : null, club = w?.clubById?.get(cr.user.club), ld = w?.leagueById?.get(cr.user.league), f = isSacked(cr) || cr.finished ? null : nextUserFixture(cr);
    let pos = 0; try { pos = w && cr === c() ? leagueTable(cr, w, cr.user.league).findIndex((r) => r.club === cr.user.club) + 1 : 0; } catch { pos = 0; }
    return { club: cr.user.club, name: club ? clubName(w, cr.user.club) : cr.user.club.toUpperCase(), code: cr.codes?.[cr.user.club] || '', season: cr.season, league: ld ? `${ld.country} DIV ${ld.tier}` : '', pos,
      st: isSacked(cr) ? 'SACKED' : cr.finished ? 'SEASON OVER' : f ? `MATCHDAY ${f.round + 1}/${f.rounds}` : '', kit: club ? [club.kits.home.shirt, club.kits.home.shirt2 || club.kits.home.shorts] : null };
  }
  function worldOf(cr) {
    const rev = cr?.dv ?? 1, d = ms.dataBy[rev];
    if (!d || !ms.baseWorld || ms.baseWorld.rev === rev) return ms.baseWorld || ms.world;
    if (ms.savedW?.rev !== rev) ms.savedW = indexWorld(d);
    return ms.savedW;
  }
  /** The first empty place; none = the one picked in the entry screen (the screen asks first). */
  const freeSlot = () => { const i = (ms.slots || []).indexOf(null); return i >= 0 ? i + 1 : ms.pick || 1; };
  const slotsFull = () => !!ms.slots && !ms.slots.includes(null);
  // the saved tactics live under the club's code (view/squad.js): each career keeps its own copy
  const tacStore = () => env.tacticStorage?.() ?? globalThis.localStorage;
  const tacKeys = (cr) => [`su.tac.${cr.codes?.[cr.user.club]}`, ...(cr.nat?.team ? [`su.tac.nt.${cr.nat.team}`] : [])];
  function stashTactics(cr, slot) {
    if (!cr || !slot) return;
    try { const st = tacStore(), o = {}; for (const k of tacKeys(cr)) { const v = st?.getItem(k); if (v) o[k] = v; } st?.setItem(`su.mgrtac.${slot}`, JSON.stringify(o)); } catch { /* no storage */ }
  }
  function fetchTactics(cr, slot) {
    try { const st = tacStore(), o = JSON.parse(st?.getItem(`su.mgrtac.${slot}`) || 'null'); if (o) for (const k of tacKeys(cr)) { if (o[k]) st.setItem(k, o[k]); else st.removeItem(k); } } catch { /* no storage */ }
  }
  /** Leave the career on the table (its tactics are kept) and take another one, or none. */
  function changeSlot(slot) { stashTactics(c(), ms.slot); ms.slot = slot; }
  const reserved = () => (env.nationalCodes?.() || []);

  // ---- data + saves (lazy: players.json is 2 MB, loaded only here) ----
  function ensureData() {
    if (ms.world) return Promise.resolve(ms.world);
    if (!ms.loading) {
      ms.loadErr = '';
      ms.loading = (env.mgrData?.() || loadManagerData(1990)).then((d) => {
        ms.data = d; ms.baseWorld = ms.world = indexWorld(d); ms.dataBy[ms.baseWorld.rev] = d; return ms.world;
      }).catch((e) => { ms.loadErr = 'COULD NOT LOAD THE DATA'; ms.loading = null; console.warn('manager data', e); throw e; });
    }
    return ms.loading;
  }
  /**
   * U61: the data revision a saved career began with (c.dv; older saves have none = 1). Player and club ids
   * differ between revisions, so an older save keeps its own files (data/manager/1990-r1). → true when it fits
   */
  async function dataFor(cr) {
    const rev = cr?.dv ?? 1;
    if (!ms.dataBy[rev]) {
      if (rev !== 1) return false;
      ms.dataBy[1] = await (env.mgrDataOld?.() || loadManagerData('1990-r1'));
    }
    return !!ms.dataBy[rev]?.clubs?.clubs?.some((x) => x.id === cr.user.club);
  }
  /** The clubs of the saved career's own data revision (the entry screen names its club). */
  const savedWorld = () => worldOf(ms.saved);
  function save() {
    const cr = c();
    if (!cr) return;
    if (world()?.leagueById) for (const id of earn(careerFeats(cr, world()))) {   // U80
      cr.news.unshift({ md: cr.md | 0, t: `ACHIEVEMENT: ${featName(id)}` });
      ms.v2rt?.toast?.({ kind: 'done', lines: ['ACHIEVEMENT', featName(id)] });
    }
    // a career without a place yet (new, imported) takes the first empty one
    if (!ms.slot && !ms.slots) { store().list().catch(() => ({ rows: new Array(SLOTS).fill(null) })).then((r) => { ms.slots = ms.slots || r.rows; if (c() === cr) save(); }); return; }
    if (!ms.slot) ms.slot = freeSlot();
    const slot = ms.slot; ms.pick = slot; if (ms.slots) ms.slots[slot - 1] = careerSum(cr);
    stashTactics(cr, slot);
    store().save(slot, cr).catch((e) => { console.warn('manager save', e); note('SAVE FAILED'); });
  }

  // ---- entry ----
  function open() {
    to('mgr');
    ms.saved = null;
    // U21 C: the v2 entry redraws on events only; poke it when the data / the save arrive
    const poke = () => { if (m.screen === 'mgr') ms.v2rt?.closeOverlays?.(); };
    ensureData().then(() => { poke(); return store().list(); }).then(async (r) => {
      ms.slots = r.rows; ms.pick = r.last || r.rows.findIndex(Boolean) + 1;
      if (ms.pick) await loadPick();
      if (m.screen === 'mgr') m.sel = 0;
      poke();
    }).catch(() => { if (ms.world && !ms.loadErr) ms.loadErr = 'COULD NOT LOAD YOUR SAVE'; poke(); });
  }
  /** U85: read the career of the chosen place. */
  async function loadPick() {
    const i = ms.pick; ms.saved = null;
    const s = await store().load(i);
    if (i === ms.pick && s && await dataFor(s)) { ms.saved = s; ms.slots[i - 1] = { ...careerSum(s), pos: ms.slots[i - 1]?.pos || 0 }; }
    ms.v2rt?.closeOverlays?.();
  }
  function pickSlot(i) { if (!ms.slots?.[i - 1] || i === ms.pick) return; ms.pick = i; loadPick().catch(() => note('COULD NOT LOAD YOUR SAVE')); }
  async function deleteSlot(i) {
    await store().del(i).catch(() => {});
    ms.slots[i - 1] = null; if (ms.slot === i) { ms.slot = 0; ms.career = null; }
    try { tacStore()?.removeItem(`su.mgrtac.${i}`); } catch { /* no storage */ }
    ms.pick = ms.slots.findIndex(Boolean) + 1; ms.saved = null;
    if (ms.pick) await loadPick(); else ms.v2rt?.closeOverlays?.();
  }
  function continueSaved() { if (!ms.saved) return; changeSlot(ms.pick || 1); fetchTactics(ms.saved, ms.slot); useCareer(ms.saved); save(); hub(); }   // saved: this is now the last one played
  function hub() {
    if (!c()) { to('mgr'); return; }
    env.actions('figures', []);
    if (isSacked(c())) { to0('mgrsacked'); return; }   // U19 M3: the career is over
    to('mgrhub');
  }
  /** U19 M3: take a career (new, loaded, imported) and build its world (player overlay; v1 saves upgraded). */
  function useCareer(cr) {
    ms.career = cr;
    if (cr) ms.data = ms.dataBy[cr.dv ?? 1] || ms.data;   // U61
    if (cr && ms.data) ms.world = prepareCareer(cr, ms.data);
    ms.cSel = 0; ms.offer = null; ms.endShown = false; ms.note = null;
    ms.card = null; ms.mkMemo = null; ms.oSel = 0; ms.oMsg = null; ms.tPageT = 0; ms.mk.page = 0;   // U20 M4
  }
  function startCareer(clubId) {
    const seed = (env.mgrSeed?.() ?? (Math.imul(m.t + 77, 2654435761) >>> 0)) >>> 0;
    changeSlot(0);
    ms.world = ms.baseWorld || ms.world;
    useCareer(createCareer(world(), { clubId, seed, reserved: reserved() }));
    save();
    hub();
  }
  /**
   * U19 M3: NEXT SEASON — the player pass, the new season's world, then the pre-season report.
   * U20 M4: unrenewed players would leave → the CONTRACTS ENDING confirmation first (`force` = LET THEM GO).
   */
  function goNextSeason(force = false) {
    const cr = c();
    if (!cr || !cr.finished || isSacked(cr)) return;
    if (!force && expiringPlayers(cr, world()).length) { to0('mgrleave'); return; }
    const oldTeam = clubTeam(cr, world(), cr.user.club);
    const r = advanceSeason(cr, world(), ms.data);
    if (!r) return;
    ms.career = r.career; ms.world = r.world; ms.endShown = false; ms.cSel = 0; ms.note = null;
    remapSavedTactic(oldTeam, clubTeam(r.career, r.world, r.career.user.club));
    save();
    env.actions('figures', []);
    to0(r.career.report ? 'mgrreport' : 'mgrhub');
  }
  /** U64: another club for next season (jobs.js jobOffers), also after a sacking. */
  function takeJob(clubId) {
    const cr = c(), r = cr && advanceSeason(cr, world(), ms.data, { job: clubId });
    if (!r) return false;
    ms.career = r.career; ms.world = r.world; ms.endShown = false; ms.cSel = 0; ms.note = null; ms.card = null; ms.mkMemo = null; ms.oSel = 0; ms.offer = null;
    save();
    env.actions('figures', []);
    to0('mgrhub');
    return true;
  }
  /** U19 M3: the saved tactic (localStorage su.tac.<code>, shirt numbers) follows the players by id after a squad change. */
  function remapSavedTactic(oldTeam, newTeam) {
    const st = env.tacticStorage?.() ?? globalThis.localStorage;
    try {
      const key = `su.tac.${newTeam.tacKey || newTeam.code}`, s = JSON.parse(st?.getItem(key) || 'null');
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
    if (!cr || !(await dataFor(cr).catch(() => false))) { note('NOT A MANAGER SAVE'); return; }
    changeSlot(0); useCareer(cr); save(); hub();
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
    const ut = f.nat ? natUserTeam(cr, w) : userTeam(cr, w), ot = f.nat ? natTeam(cr, w, f.userSide ? f.homeCode : f.awayCode) : clubTeam(cr, w, f.userSide ? f.home : f.away);   // U77
    return f.userSide ? [ot, ut] : [ut, ot];
  }
  /** U77: the match to play now: the club's, or in the summer the national team's. */
  const nx = (cr) => nextUserFixture(cr) || natFixture(cr);
  const adsOf = (cr, f) => (f.nat ? {} : { ads: boardAds(cr, f, world()), derby: !!derbyOf(f.home, f.away), seats: seatsOf(cr, world(), f) });   // U84: seats = the size of the ground
  function play(watch = false) {
    const cr = c(), f = cr && nx(cr);
    if (!f) return;
    playMatch({ ...f, ...adsOf(cr, f), teams: fixtureTeams(f), rules: matchRules(cr, world()), ...(watch === true ? { watch: true } : {}) });   // U88: watch = nobody plays; U21: the season's match rules (subs, back pass)
  }
  // ---- U76: the match from the bench (manager/dugout.js) ----
  function newDug() { ms.dug = startDugout(c(), world(), { lineup: savedTactic()?.lineup || null, plan: simPlan() }); return ms.dug; }
  function openDug() {
    const cr = c(), f = cr && nx(cr);
    if (!f) return;
    if (ms.dug?.id !== f.id || ms.dug.done || ms.dugYear !== cr.year) { newDug(); ms.dugYear = cr.year; }
    ms.dug.joined = false;
    to0('mgrdug');
  }
  /** Full time from the bench: the season takes the result. */
  function endDug() {
    const L = ms.dug, cr = c();
    if (!L?.done || nx(cr)?.id !== L.id) { ms.dug = null; hub(); return; }
    if (L.f.nat) { ms.dug = null; natDone(recordNat(cr, world(), dugResult(L))); return; }   // U77
    recordUserResult(cr, world(), dugResult(L));
    ms.dug = null;
    if (L.f.cup) afterCupTie(L.f.cup); else afterMatchday(L.f.round);
  }
  /** From the bench to the pitch: the same men, score, legs and orders. */
  /** U77: after a match of the national team. */
  function natDone(r) {
    for (const t of r?.news || []) c().news.unshift({ md: c().md | 0, t: t.slice(0, 52) });
    save(); env.actions('figures', []); openHistory(3);
  }
  function openHistory(tab) { ms.histTab = tab; ms.histFocus = true; if (ms.v2rt) ms.v2rt.dirty = true; to0('mgrhist'); }
  function joinDug() {
    const L = ms.dug, cr = c(), f = L && nx(cr), a = env.tactics?.();
    if (!f || f.id !== L.id || L.min < JOIN.at || L.done) return;
    L.joined = true;
    const flag = (t, s) => ({ ...t, players: [...s.xi.map((n) => ({ ...t.players.find((p) => p.num === n), starter: true })), ...t.players.filter((p) => !s.xi.includes(p.num)).map((p) => ({ ...p, starter: false }))] });
    const teams = fixtureTeams(f).map((t, i) => flag(t, L.sides[i])), sv = savedTactic(), U = f.userSide, form = sv?.form || teams[U].formation || '4-4-2';
    let pick = null;
    if (a) {
      const rec = { ...(sv?.rec || a.makeTacRec(0)) };
      if (L.style === 'ATT') rec.block = Math.max(rec.block, 3); else if (L.style === 'DEF') rec.block = Math.min(rec.block, 1);
      if (L.press === 2) rec.press = Math.max(rec.press, 3); else if (L.press === 0) rec.press = Math.min(rec.press, 1);
      pick = { rec, duty: sv?.duty || null, form, lineup: sv ? L.sides[U].xi.slice() : startingLineup(teams[U], form, env.T()), ...(sv?.inst ? { inst: sv.inst } : {}), ...(sv?.zones ? { zones: sv.zones } : {}) };
    }
    playMatch({ ...f, ...adsOf(cr, f), teams, rules: matchRules(cr, world()), start: joinStart(L), pick });
  }
  function savedTactic() {
    const a = env.tactics?.(), cr = c();
    if (!a || !cr) return null;
    try { return loadSavedTactic(a, natFixture(cr) ? natTeam(cr, world(), cr.nat.team) : clubTeam(cr, world(), cr.user.club)); } catch { return null; }
  }
  /** U67 (D-U67-3): what the saved tactic is worth in the next match when it is simulated (manager/plan.js), or null. */
  let planKey = '', planNow = null;
  function simPlan() {
    const cr = c(), f = cr && nx(cr), s = f && savedTactic();
    if (!s) return null;
    const key = JSON.stringify([f.id, cr.year, s]);
    if (key === planKey) return planNow;
    planKey = key; planNow = null;
    try { planNow = planOf(env.tactics().T, { ...s, team: f.nat ? natTeam(cr, world(), cr.nat.team) : clubTeam(cr, world(), cr.user.club), opp: f.nat ? natTeam(cr, world(), f.userSide ? f.homeCode : f.awayCode) : clubTeam(cr, world(), f.userSide ? f.home : f.away) }); } catch (e) { console.warn('plan', e); }
    return planNow;
  }
  /** U86: the report on the next rival (manager/report.js), kept until the match, the squad or the tactic change. */
  let dosKey = '', dos = null;
  function dossier() {
    const cr = c(), f = cr && nextUserFixture(cr);
    if (!f) return null;
    const mine = savedTactic(), key = JSON.stringify([cr.seed, cr.year, f.id, cr.md, cr.squadRev | 0, (cr.scout?.staff || []).length, clubTeam(cr, world(), cr.user.club).players.map((p) => [p.num, p.id]), mine]);
    if (key !== dosKey) { dosKey = key; dos = rivalDossier(env.tactics?.()?.T || null, cr, world(), f, { norms: norms?.() || null, mine }); }
    return dos;
  }
  function simulate() {
    const cr = c(), f = cr && nx(cr);
    if (!f) return;
    if (f.nat) { natDone(simulateNat(cr, world(), { lineup: savedTactic()?.lineup || null, plan: simPlan() })); return; }   // U77
    simulateUserMatch(cr, world(), { lineup: savedTactic()?.lineup || null, plan: simPlan() });   // U67: the tactic counts
    if (f.cup) { afterCupTie(f.cup); return; }   // U64
    afterMatchday(f.round);
  }
  /** U64: after a cup tie the CUPS screen shows the round. */
  function afterCupTie(k) { save(); ms.cupTab = k; ms.cupFocus = true; env.actions('figures', []); to0('mgrcups'); }
  function afterMatchday(round) {
    save();
    ms.rRound = round; ms.rNext = 'mgrhub';
    to('mgrresults');
  }
  function record(result, id) {
    const cr = c(), f = cr && nx(cr);
    if (!f || (id && f.id !== id)) return false;
    ms.lastNat = !!f.nat;
    if (f.nat) {   // U77
      const r = recordNat(cr, world(), ms.dug?.joined && ms.dug.id === f.id ? joinResult(ms.dug, result) : result);
      ms.dug = null;
      for (const t of r.news) cr.news.unshift({ md: cr.md | 0, t: t.slice(0, 52) });
      save();
      return true;
    }
    recordUserResult(cr, world(), ms.dug?.joined && ms.dug.id === f.id ? joinResult(ms.dug, result) : result);   // U76
    ms.dug = null;
    ms.lastRound = f.round; ms.lastCup = f.cup || null;
    save();
    return true;
  }
  function continueAfterMatch() {
    if (!c()) { to('play'); return; }
    if (ms.lastNat) { env.actions('figures', []); openHistory(3); return; }   // U77
    if (ms.lastCup) { afterCupTie(ms.lastCup); return; }   // U64
    ms.rRound = ms.lastRound ?? Math.max(0, playedRounds(c()) - 1); ms.rNext = 'mgrhub';
    env.actions('figures', []);
    to('mgrresults');
  }
  function tactics() {
    const cr = c(), f = cr && nx(cr);
    if (!cr || !editTactic) return;
    if (f?.nat) { const [h, a] = fixtureTeams(f); editTactic({ team: f.userSide ? a : h, opp: f.userSide ? h : a, userSide: f.userSide, onExit: () => openHistory(3) }); return; }   // U77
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
    const sq = w.squadOf(cr.user.club).slice().sort((a, b) => LINE_ORDER[a.pos] - LINE_ORDER[b.pos] || b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
    return [...sq, ...userLoanedOut(cr, w)];   // U20 M4: the players out on loan last (they can be renewed)
  }
  /** U20 M4: the CONTRACTS list from the hub (cursor on the first expiring contract when the warning shows). */
  function openContracts() {
    ms.offer = null;
    const cr = c(), exp = new Set(expiringPlayers(cr, world()).map((p) => p.id));
    if (expiryWarning()) { const i = conList().findIndex((p) => exp.has(p.id)); if (i >= 0) ms.cSel = i; }
    to0('mgrcontracts');
  }
  /** U20 M4: the hub's red warning — the number of expiring contracts from 2/3 of the league season until NEXT SEASON. */
  function expiryWarning() {
    const cr = c();
    if (!cr || isSacked(cr)) return 0;
    const R = leagueOf(cr, cr.user.league).rounds.length;
    if (!cr.finished && playedRounds(cr) < Math.ceil((2 * R) / 3)) return 0;
    return expiringPlayers(cr, world()).length;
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
  /** U21 C: the player panel's offer state of `id` without leaving the screen (the v2 CONTRACTS pane). */
  function offerInit(id) {
    const cr = c(), w = world(), p = w.playerById.get(id), st = contractStatus(cr, w, id);
    if (!p || !st) return null;
    const age = ageOn(p.birth, cr.year) ?? 25;
    const years = Math.max(1, Math.min(5, preferredYears(p, age)));
    ms.offer = { id, wage: Math.ceil(st.demand / 10) * 10, years, msg: '', ink: W, confirm: false };
    return ms.offer;
  }
  function openPlayer(id) {
    if (!offerInit(id)) return;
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
  /** U61: a reserve into the first team / a young player to the reserves (season.js); the saved tactic follows. */
  function reserveMove(fn, id) {
    const r = fn(c(), world(), id);
    if (r.ok) { ms.world = r.world; ms.offer = null; ms.mkMemo = null; remapSavedTactic(r.oldTeam, r.newTeam); save(); }
    return r;
  }
  /** U20 M4: how the CONTRACTS panel's player stands: 'own' (at the club), 'out' (loaned out by the user), 'in' (borrowed). */
  function playerKind(p) {
    const u = c().user.club;
    if (p?.loan?.from === u) return 'out';
    if (p?.loan) return 'in';
    return 'own';
  }
  function playerItems() {
    const o = ms.offer, p = o && world().playerById.get(o.id), kind = playerKind(p);
    if (!o || kind === 'in') return [{ label: 'BACK', x: 40, y: 116, fire: () => closePlayer() }];
    const yr = (d) => () => { o.years = Math.max(1, Math.min(5, o.years + d)); };
    const out = [
      { label: 'WAGE OFFER', fire: () => stepWage(1), left: () => stepWage(-1), right: () => stepWage(1) },
      { label: 'CONTRACT LENGTH', fire: yr(1), left: yr(-1), right: yr(1) },
      { label: 'MAKE THE OFFER', fire: () => makeOffer() },
    ];
    if (o.confirm) {
      out.push({ label: 'CONFIRM RELEASE', fire: () => doRelease() });
      out.push({ label: 'CANCEL', fire: () => { o.confirm = false; m.sel = 3; } });
    } else if (kind === 'out') out.push({ label: 'BACK', fire: () => closePlayer() });
    else {
      out.push({ label: 'RELEASE PLAYER', fire: () => { o.confirm = true; o.msg = ''; m.sel = 3; } });
      // U20 M4: the transfer list / the loan list (CPU clubs bid more often; a loan bid for a loan-listed player)
      const mkt = hasMarket(c(), world());
      out.push({ label: 'TRANSFER LIST', disabled: !mkt, fire: () => toggleList(1) });
      out.push({ label: 'LOAN LIST', disabled: !mkt, fire: () => toggleList(2) });
      out.push({ label: 'BACK', fire: () => closePlayer() });
    }
    out.forEach((it, i) => { it.x = 40; it.y = 114 + 11 * i; });
    return out;
  }
  /** U20 M4: put the panel's player on (or off) the transfer list (1) / the loan list (2). */
  function toggleList(mode) {
    const cr = c(), o = ms.offer, now = cr.mkt?.listed?.[o.id] | 0;
    const r = listUserPlayer(cr, world(), o.id, now === mode ? 0 : mode);
    o.ink = r.ok ? U()[0] : R;
    o.msg = !r.ok ? 'NOT POSSIBLE' : r.listed === 1 ? 'ON THE TRANSFER LIST - CLUBS WILL BID' : r.listed === 2 ? 'AVAILABLE FOR LOAN - CLUBS MAY ASK' : 'TAKEN OFF THE LIST';
    ms.mkMemo = null;
    save();
  }

  // ---- U20 M4: the transfer market ----
  /** LEAGUE filter options: all, free agents, listed players, then the career's leagues. */
  function mkLeagues() {
    const w = world();
    return [{ l: 'ALL', v: null }, { l: 'FREE AGENTS', v: 'free' }, { l: 'LISTED', v: 'listed' },
      ...c().leagues.map((l) => { const ld = w.leagueById.get(l.id); return { l: `${ld.country} DIV ${ld.tier}`, v: l.id }; })];
  }
  const mkLen = (k) => (k === 'pos' ? MK_POS : k === 'age' ? MK_AGE : k === 'ovr' ? MK_OVR : k === 'price' ? MK_PRICE : k === 'sort' ? MK_SORT : mkLeagues()).length;
  function mkValue(k) {
    const f = ms.mk;
    if (k === 'pos') return MK_POS[f.pos];
    if (k === 'age') return MK_AGE[f.age][0];
    if (k === 'ovr') return MK_OVR[f.ovr][0];
    if (k === 'price') return MK_PRICE[f.price][0];
    if (k === 'sort') return MK_SORT[f.sort][0];
    return mkLeagues()[f.league]?.l || 'ALL';
  }
  /** The market.js searchPlayers filters of the screen's state. */
  function mkFilters() {
    const f = ms.mk, cr = c(), lo = mkLeagues()[f.league] || { v: null };
    const out = { sort: MK_SORT[f.sort][1], page: f.page, per: MK_ROWS };
    if (f.pos) out.pos = MK_POS[f.pos];
    const a = MK_AGE[f.age];
    if (a[1] != null) out.ageMin = a[1];
    if (a[2] != null) out.ageMax = a[2];
    if (MK_OVR[f.ovr][1] != null) out.ovrMin = MK_OVR[f.ovr][1];
    const pr = MK_PRICE[f.price][1];
    if (pr != null) out.priceMax = pr < 0 ? cr.fin?.budget?.transfer ?? 0 : pr;
    if (lo.v === 'free') out.league = 'free';
    else if (lo.v === 'listed') out.listedOnly = true;
    else if (lo.v) out.league = lo.v;
    return out;
  }
  /** The search, memoised per frame state (the filters, the week, the season's moves, the lists, the budget). */
  function mkSearch() {
    const cr = c(), w = world(), f = mkFilters(), m2 = cr.mkt || {};
    const key = `${JSON.stringify(f)}|${cr.year}|${cr.week}|${cr.md}|${m2.tx?.length}|${Object.keys(m2.listed || {}).length}|${cr.fin?.budget?.transfer}`;
    if (ms.mkMemo?.key === key && ms.mkMemo.w === w) return ms.mkMemo.r;
    const r = searchPlayers(cr, w, f);
    ms.mk.page = r.page;
    ms.mkMemo = { key, w, r };
    return r;
  }
  function openMarket() {
    if (!hasMarket(c(), world())) return;
    ms.card = null; ms.mkMemo = null;
    to0('mgrmarket');
  }
  function cycleFilter(i, d) {
    const k = MK_KEYS[i], n = mkLen(k);
    ms.mk[k] = (ms.mk[k] + d + n) % n;
    ms.mk.page = 0;
  }
  function turnPage(d) {
    const r = mkSearch();
    ms.mk.page = (r.page + d + r.pages) % r.pages;
    const r2 = mkSearch();
    if (ms.mk.sel >= 6) ms.mk.sel = 6 + Math.min(ms.mk.sel - 6, Math.max(0, r2.rows.length - 1));
  }
  function marketInput(ev) {
    const t = ev.type, r = mkSearch(), mk = ms.mk, NF = MK_KEYS.length, total = NF + r.rows.length;
    mk.sel = Math.min(mk.sel, total - 1);
    if (t === 'up') mk.sel = (mk.sel - 1 + total) % total;
    else if (t === 'down') mk.sel = (mk.sel + 1) % total;
    else if (t === 'left' || t === 'right') { const d = t === 'left' ? -1 : 1; if (mk.sel < NF) cycleFilter(mk.sel, d); else turnPage(d); }
    else if (t === 'fire' || t === 'pause') { if (mk.sel < NF) cycleFilter(mk.sel, 1); else if (r.rows[mk.sel - NF]) openCard(r.rows[mk.sel - NF].id); }
    else if (t === 'tap') {
      if (ev.y >= 224) { hub(); return; }
      // filter cells: two rows of three; a tap selects the cell and steps its value
      const row = MK_CELL.y.findIndex((y) => ev.y >= y - 2 && ev.y < y + 7);
      if (row >= 0) {
        const col = ev.x < MK_CELL.x[1] - 4 ? 0 : ev.x < MK_CELL.x[2] - 4 ? 1 : 2, i = 3 * row + col;
        mk.sel = i; cycleFilter(i, 1);
        return;
      }
      if (ev.y >= 205 && ev.y < 214) { turnPage(ev.x < 160 ? -1 : 1); return; }
      const k = Math.floor((ev.y - MK_Y + 2) / 9);
      if (k >= 0 && k < r.rows.length) { if (mk.sel === NF + k) openCard(r.rows[k].id); else mk.sel = NF + k; }
    }
  }

  // ---- U20 M4: the market PLAYER CARD (phase 1 the fee, phase 2 the player's terms; loans) ----
  /** U21: the card state of `id` without leaving the screen (the v2 market's right pane). */
  function cardInit(id, back = 'mgrmarket') {
    const cr = c(), w = world(), p = w.playerById.get(id);
    if (!p) return null;
    const ts = talkState(cr, w, id);
    ms.card = {
      id, back, done: false, msg: '', ink: W,
      fee: ts.counter ?? ts.fee ?? round5k(p.value || 0), loanFee: ts.loanFee ?? 0,
      wage: ts.terms?.wage ?? 0, years: ts.terms?.years ?? 3, bonus: ts.terms?.bonus ?? 0,
      how: ts.how ? { ...ts.how } : { pay: 0, extra: 0 },   // U79: how it is paid
    };
    return ms.card;
  }
  function openCard(id, back = 'mgrmarket') {
    if (!cardInit(id, back)) return;
    go('mgrcard', { replace: true }); m.prev.length = 0; m.prev.push('play');
    m.sel = 0;
  }
  function closeCard() {
    const back = ms.card?.back || 'mgrmarket';
    ms.card = null; ms.mkMemo = null;
    if (back === 'mgroffers') openOffers(); else if (back === 'hub') hub(); else { to('mgrmarket'); }
  }
  const cardPlayer = () => (ms.card ? world().playerById.get(ms.card.id) : null);
  /** What the player asks for `years` at the user's club: { wage, bonus } (transfer.js). */
  function cardNeed(years) {
    const cr = c(), w = world(), id = ms.card.id;
    return { wage: termsNeed(cr, w, id, cr.user.club, years), bonus: signOnAsk(cr, w, id, cr.user.club, years) };
  }
  function stepCard(k, d) {
    const o = ms.card, p = cardPlayer();
    if (k === 'fee') { const st = Math.max(MKT.priceMin, round5k(0.05 * Math.max(o.fee, p?.value || 0))); o.fee = Math.max(MKT.priceMin, o.fee + d * st); }
    else if (k === 'loanFee') o.loanFee = Math.max(0, o.loanFee + d * Math.max(1000, Math.round((0.1 * (o.loanFee || 10000)) / 1000) * 1000));
    else if (k === 'years') o.years = Math.max(1, Math.min(5, o.years + d));
    else if (k === 'wage') { const nd = cardNeed(o.years).wage, st = Math.max(100, Math.round((0.05 * nd) / 10) * 10); o.wage = Math.max(st, Math.min(3 * nd, o.wage + d * st)); }
    else if (k === 'bonus') { const ask = cardNeed(o.years).bonus, st = Math.max(1000, Math.round((0.1 * ask) / 1000) * 1000); o.bonus = Math.max(0, o.bonus + d * st); }
  }
  /** A refusal's reason as a short line (market.js / season.js reasons). */
  function reasonText(r, who = 'THEY') {
    const cr = c(), w = world();
    // U21: which registration rule refused him (1990 limit, UEFA 3+2, non-EU after Bosman; the squad cap)
    const reg = () => r.reg || (r.id ?? ms.card?.id ? canRegister(cr, w, cr.user.club, w.playerById.get(r.id ?? ms.card?.id)) : null);
    switch (r.reason) {
      case 'window': return 'THE TRANSFER WINDOW IS CLOSED';
      case 'budget': return `OVER YOUR TRANSFER BUDGET (${fmtMoney(cr.fin?.budget?.transfer || 0)})`;
      case 'wages': return "OVER THE BOARD'S WAGE BUDGET";
      case 'foreign': return foreignText(reg()) || 'FOREIGN PLAYER LIMIT REACHED';
      case 'full': return foreignText(reg()) || `YOUR SQUAD IS FULL (${MAX_SQUAD} PLAYERS)`;
      case 'talks': return `${who} WON'T TALK AGAIN THIS WINDOW`;
      case 'nfs': return r.why === 'key' ? 'NOT FOR SALE - A KEY PLAYER' : r.why === 'new' ? 'HE ONLY JUST JOINED THEM' : r.why === 'loan' ? 'HE IS OUT ON LOAN' : r.why === 'squad' || r.why === 'gk' ? 'THEY CANNOT SPARE HIM' : 'NOT FOR SALE';
      case 'noloan': return "THEY WON'T LOAN HIM OUT";
      case 'fee': return 'AGREE A FEE WITH HIS CLUB FIRST';
      case 'gone': return 'HE IS NO LONGER AVAILABLE';
      case 'own': return 'HE IS YOUR PLAYER';
      default: return 'NOT POSSIBLE';
    }
  }
  function cardBid() {
    const cr = c(), o = ms.card;
    const r = bidUserFee(cr, world(), o.id, o.fee, o.how);
    if (r.ok) {
      const ts = talkState(cr, world(), o.id);
      Object.assign(o, { wage: ts.terms.wage, years: ts.terms.years, bonus: ts.terms.bonus });
      o.msg = `FEE AGREED: ${fmtMoney(r.fee)} - NOW TALK TERMS WITH HIM`; o.ink = U()[0];
      m.sel = 0;
    } else if (r.reason === 'counter') { o.fee = r.counter; o.msg = `THEY WANT ${fmtMoney(r.counter)} - BID AGAIN?`; o.ink = W; }
    else if (r.reason === 'low') { o.msg = 'BID REFUSED - FAR TOO LOW'; o.ink = R; }
    else { o.msg = reasonText(r); o.ink = R; }
    save();
  }
  function cardTerms() {
    const cr = c(), o = ms.card, p = cardPlayer(), name = pShort(p);
    const r = signUserTerms(cr, world(), o.id, { wage: o.wage, years: o.years, bonus: o.bonus });
    if (r.ok) {
      remapSavedTactic(r.oldTeam, r.newTeam);
      o.done = true; o.msg = `DEAL DONE! ${name} SIGNS UNTIL JUNE ${r.until}`; o.ink = U()[0];
      m.sel = 0; ms.mkMemo = null;
    } else if (r.reason === 'counter') {
      Object.assign(o, { wage: r.counter.wage, years: r.counter.years, bonus: r.counter.bonus });
      o.msg = `CLOSE - HE WANTS ${fmtWage(r.counter.wage)} + ${fmtMoney(r.counter.bonus)} TO SIGN`; o.ink = W;
    } else if (r.reason === 'low') { o.msg = `REFUSED - HE ASKS ${fmtWage(r.counter.wage)} + ${fmtMoney(r.counter.bonus)} TO SIGN`; o.ink = R; }
    else { o.msg = reasonText(r, 'HE'); o.ink = R; }
    save();
  }
  function cardLoan() {
    const cr = c(), o = ms.card, p = cardPlayer(), name = pShort(p);
    const r = loanUserIn(cr, world(), o.id, o.loanFee);
    if (r.ok) {
      remapSavedTactic(r.oldTeam, r.newTeam);
      o.done = true; o.msg = `LOAN AGREED: ${name} JOINS UNTIL THE SUMMER`; o.ink = U()[0];
      m.sel = 0; ms.mkMemo = null;
    } else if (r.reason === 'low') { o.loanFee = r.asked; o.msg = `THEY ASK ${fmtMoney(r.asked)} FOR THE LOAN`; o.ink = W; }
    else { o.msg = reasonText(r); o.ink = R; }
    save();
  }
  function cardItems() {
    const o = ms.card, cr = c();
    const back = { label: 'BACK', fire: () => closeCard() };
    let out;
    const ts = o && talkState(cr, world(), o.id);
    if (!o || !ts) out = [back];
    else if (o.done || ts.phase === 'gone' || ts.own) {
      out = [{ label: o.back === 'mgroffers' ? 'BACK TO THE OFFERS' : 'BACK TO THE MARKET', fire: () => closeCard() }, { label: 'HUB', fire: () => { ms.card = null; hub(); } }];
    } else if (ts.phase === 'fee') {
      const st = (k, d) => () => stepCard(k, d);
      out = [
        { label: 'BID FEE', fire: st('fee', 1), left: st('fee', -1), right: st('fee', 1) },
        { label: 'MAKE THE BID', fire: () => cardBid() },
      ];
      if (ts.stance?.loanable) {
        out.push({ label: 'LOAN FEE', fire: st('loanFee', 1), left: st('loanFee', -1), right: st('loanFee', 1) });
        out.push({ label: 'ASK FOR A LOAN', fire: () => cardLoan() });
      }
      out.push(back);
    } else {
      const st = (k, d) => () => stepCard(k, d);
      out = [
        { label: 'WAGE', fire: st('wage', 1), left: st('wage', -1), right: st('wage', 1) },
        { label: 'YEARS', fire: st('years', 1), left: st('years', -1), right: st('years', 1) },
        { label: 'SIGN-ON FEE', fire: st('bonus', 1), left: st('bonus', -1), right: st('bonus', 1) },
        { label: 'OFFER TERMS', fire: () => cardTerms() },
        back,
      ];
    }
    out.forEach((it, i) => { it.x = 40; it.y = 112 + 11 * i; });
    return out;
  }

  // ---- U20 M4: OFFERS (CPU bids for the user's players) ----
  function openOffers() {
    const n = c().mkt?.inbox?.length || 0;
    ms.oSel = Math.max(0, Math.min(n - 1, ms.oSel));
    ms.oMsg = null;
    to0('mgroffers');
  }
  function doBid(action, how = 0) {   // U79: how a sale is paid (deals.js SELL_HOW)
    const cr = c(), inbox = cr.mkt?.inbox || [], b = inbox[ms.oSel];
    if (!b) return;
    const name = pShort(world().playerById.get(b.id)), club = clubName(world(), b.from);
    const r = answerUserBid(cr, world(), ms.oSel, action, how);
    if (r.ok && action === 'accept') { remapSavedTactic(r.oldTeam, r.newTeam); ms.oMsg = [b.loan ? `${name} GOES ON LOAN TO ${club}` : `${name} SOLD TO ${club} FOR ${fmtMoney(r.fee)}`, U()[0]]; }
    else if (r.ok && r.raised) ms.oMsg = [`${club} RAISE THEIR OFFER TO ${fmtMoney(r.bid.fee)}`, W];
    else if (r.ok) ms.oMsg = [`OFFER FOR ${name} REJECTED`, G];
    else ms.oMsg = [r.reason === 'walked' ? `${club} WALK AWAY` : r.reason === 'expired' ? 'THE OFFER HAS EXPIRED' : r.reason === 'squad' ? 'THE SQUAD CANNOT DROP BELOW 16' : r.reason === 'gk' ? 'YOU NEED TWO GOALKEEPERS' : r.reason === 'money' || r.reason === 'register' ? `${club} CAN NO LONGER DO THE DEAL` : 'NOT POSSIBLE', R];
    const n = cr.mkt?.inbox?.length || 0;
    ms.oSel = Math.max(0, Math.min(n - 1, ms.oSel));
    m.sel = Math.min(m.sel, offerItems().length - 1);
    ms.mkMemo = null;
    save();
  }
  function offerItems() {
    const cr = c(), b = (cr?.mkt?.inbox || [])[ms.oSel];
    const out = [];
    if (b) {
      out.push({ label: b.loan ? 'ACCEPT THE LOAN' : 'ACCEPT THE OFFER', fire: () => doBid('accept') });
      out.push({ label: 'REJECT', fire: () => doBid('reject') });
      if (!b.loan && !b.r) out.push({ label: 'ASK FOR MORE', fire: () => doBid('counter') });
    }
    out.push({ label: 'BACK', fire: () => hub() });
    out.forEach((it, i) => { it.x = 40; it.y = 160 + 11 * i; });
    return out;
  }
  function offersInput(ev) {
    const n = c().mkt?.inbox?.length || 0;
    if (ev.type === 'left' || ev.type === 'right') { if (n) { ms.oSel = (ms.oSel + (ev.type === 'left' ? -1 : 1) + n) % n; ms.oMsg = null; m.sel = 0; } return; }
    // tap: a bid row selects it; the action rows as items
    const r = Math.floor((ev.y - 45 + 2) / 10);
    if (ev.y >= 43 && r >= 0 && r < Math.min(n, OFF_ROWS)) { if (ms.oSel !== r) { ms.oSel = r; ms.oMsg = null; m.sel = 0; } return; }
    const its = offerItems(), i = its.findIndex((it) => ev.y >= it.y - 2 && ev.y < it.y + 10 && ev.x >= 20 && ev.x <= 299);
    if (i < 0) return;
    if (m.sel === i) its[i].fire?.(); else m.sel = i;
  }

  // ---- U20 M4: TRANSFERS (this season's moves) ----
  const TRF_SCOPE = ['ALL CLUBS', 'YOUR LEAGUE', 'YOUR CLUB'];
  /** This season's moves (loan returns aside): the user's league first, the latest first. */
  function trfList() {
    const cr = c(), ul = new Set(leagueOf(cr, cr.user.league).clubs), u = cr.user.club;
    const all = (cr.mkt?.tx || []).map((t, i) => ({ ...t, i })).filter((t) => t.t !== 'ret');
    const mineL = (t) => ul.has(t.to) || ul.has(t.from);
    const mineC = (t) => t.to === u || t.from === u;
    const list = ms.tScope === 2 ? all.filter(mineC) : ms.tScope === 1 ? all.filter(mineL) : all;
    return list.sort((a, b) => (mineL(b) - mineL(a)) || b.i - a.i);
  }
  function trfInput(ev) {
    const t = ev.type, n = trfList().length, pages = Math.max(1, Math.ceil(n / TRF_ROWS));
    if (t === 'left' || t === 'right') ms.tPageT = (ms.tPageT + (t === 'left' ? -1 : 1) + pages) % pages;
    else if (t === 'up' || t === 'down' || t === 'fire') { ms.tScope = (ms.tScope + (t === 'up' ? -1 : 1) + 3) % 3; ms.tPageT = 0; }
    else if (t === 'tap') {
      if (ev.y >= 224) hub();
      else if (ev.y >= 20 && ev.y < 30) { ms.tScope = (ms.tScope + 1) % 3; ms.tPageT = 0; }
      else if (ev.y >= 205 && ev.y < 216) ms.tPageT = (ms.tPageT + (ev.x < 160 ? -1 : 1) + pages) % pages;
    }
  }
  /** The user's matchday a calendar week falls in ('PRE' before the first match). */
  function mdOfWeek(week) {
    const l = leagueOf(c(), c().user.league);
    const n = l.weeks.filter((x) => x < week).length;
    return n ? `MD${n}` : 'PRE';
  }

  // ---- items ----
  function items(screen) {
    const cr = c();
    switch (screen) {
      case 'mgr': {
        if (!ms.world) return [{ label: 'BACK', x: 140, y: 200, fire: () => to('play') }];
        const out = [];
        if (ms.saved) out.push({ label: 'CONTINUE CAREER', fire: () => continueSaved() });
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
          out.push({ label: 'WATCH MATCH', fire: () => play(true) });   // U88
          const flip = (d) => () => cycleTactic(d);
          out.push({ label: `SIM STYLE: ${TACTIC_NAMES[cr.user.tactic]}`, fire: flip(1), left: flip(-1), right: flip(1) });
          if (editTactic) out.push({ label: 'SQUAD + TACTIC', fire: () => tactics() });
        } else {
          out.push({ label: 'SEASON SUMMARY', fire: () => to('mgrend') });
          out.push({ label: 'NEXT SEASON', fire: () => goNextSeason() });
        }
        out.push({ label: 'SQUAD STATUS', fire: () => { ms.sqPage = 0; to('mgrsquad'); } });
        // U19 M3: contracts, money, the board (and the pre-season report until the first match)
        out.push({ label: 'CONTRACTS', fire: () => openContracts() });
        // U20 M4: the transfer market
        const mkt = hasMarket(cr, world());
        out.push({ label: 'TRANSFER MARKET', disabled: !mkt, fire: () => openMarket() });
        const nOff = cr.mkt?.inbox?.length || 0;
        out.push({ label: nOff ? `OFFERS (${nOff})` : 'OFFERS', disabled: !mkt, fire: () => openOffers() });
        out.push({ label: 'TRANSFERS', disabled: !mkt, fire: () => { ms.tPageT = 0; to0('mgrtrf'); } });
        out.push({ label: 'FINANCES', fire: () => to0('mgrfin') });
        out.push({ label: 'THE BOARD', fire: () => to0('mgrboard') });
        if (cr.report && !cr.md && !cr.finished) out.push({ label: 'PRE-SEASON REPORT', fire: () => to0('mgrreport') });
        out.push({ label: 'LEAGUE TABLE', fire: () => openTable() });
        out.push({ label: 'RESULTS', disabled: playedRounds(cr) === 0, fire: () => { ms.rRound = Math.max(0, playedRounds(cr) - 1); ms.rNext = 'mgrhub'; to('mgrresults'); } });
        out.push({ label: 'TOP SCORERS', fire: () => { ms.sLeague = Math.max(0, cr.leagues.findIndex((l) => l.id === cr.user.league)); to('mgrscorers'); } });
        out.push({ label: 'NEWS', fire: () => { ms.nPage = 0; to('mgrnews'); } });
        out.push({ label: 'EXPORT SAVE', fire: () => exportSave() });
        out.push({ label: 'SAVE AND QUIT', fire: () => { save(); env.actions('mainMenu'); } });
        // U20 M4: expiring contracts from 2/3 of the league season until NEXT SEASON (red, last: nothing shifts)
        const nExp = expiryWarning();
        if (nExp) out.push({ label: `${nExp} CONTRACT${nExp > 1 ? 'S' : ''} EXPIRE${nExp > 1 ? '' : 'S'}`, warn: true, fire: () => openContracts() });
        // U19 M3: two columns of HUB_ROWS (left / right jump between them); U20 M4: 10 rows of 9 px
        out.forEach((it, i) => { it.x = i < HUB_ROWS ? 24 : 172; it.y = 121 + 9 * (i % HUB_ROWS); });
        return out;
      }
      case 'mgrtable': case 'mgrscorers': case 'mgrsquad': case 'mgrnews': case 'mgrfin': case 'mgrboard': case 'mgrbiz': case 'mgrscouts': case 'mgrstaff': case 'mgrcups': case 'mgrjobs': case 'mgrratings': case 'mgrcareer': case 'mgrrival':
        return [{ label: 'BACK', x: 140, y: 228, fire: () => hub() }];
      case 'mgrcontracts':
        return [{ label: 'BACK', x: 140, y: 228, fire: () => hub() }];
      case 'mgrplayer': return playerItems();
      // U20 M4
      case 'mgrmarket': return [{ label: 'BACK', x: 140, y: 228, fire: () => hub() }];
      case 'mgrcard': return cardItems();
      case 'mgroffers': return offerItems();
      case 'mgrtrf': return [{ label: 'BACK', x: 140, y: 228, fire: () => hub() }];
      case 'mgrleave': return [
        { label: 'RENEW CONTRACTS', x: 40, y: 196, fire: () => openContracts() },
        { label: 'LET THEM GO - NEXT SEASON', x: 40, y: 207, fire: () => goNextSeason(true) },
        { label: 'BACK', x: 40, y: 218, fire: () => hub() },
      ];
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
          { label: 'NEXT SEASON', x: 60, y: 228, fire: () => goNextSeason() },   // U20 M4: may ask first (mgrleave)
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
      else if (s === 'mgrcard') closeCard();   // U20 M4: back to the market (or the offers)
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
    // U20 M4
    if (s === 'mgrmarket') { marketInput(ev); return true; }
    if (s === 'mgrtrf') { trfInput(ev); return true; }
    if (s === 'mgroffers' && (t === 'left' || t === 'right' || t === 'tap')) { offersInput(ev); return true; }
    if ((s === 'mgrcard' || s === 'mgrleave') && t === 'tap') {
      const its = items(s), i = its.findIndex((it) => ev.y >= it.y - 2 && ev.y < it.y + 10 && ev.x >= 20 && ev.x <= 299);
      if (i < 0 || its[i].disabled) return true;
      if (its[i].left && ev.x >= 190) { m.sel = i; (ev.x < 240 ? its[i].left : its[i].right)(); return true; }
      if (m.sel === i) its[i].fire?.(); else m.sel = i;
      return true;
    }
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
  /** U20 M4: the transfer window in a few words (hub strip, market header). */
  function windowText(win) {
    if (win.open) return `${win.kind === 'winter' ? 'WINTER' : 'SUMMER'} - ${win.weeksLeft} WEEK${win.weeksLeft > 1 ? 'S' : ''} LEFT`;
    if (win.next?.kind === 'winter') {
      const l = leagueOf(c(), c().user.league), r = l.weeks.findIndex((x) => x >= win.next.week);
      return r >= 0 ? `CLOSED - OPENS MD ${r + 1}` : 'CLOSED';
    }
    return 'CLOSED UNTIL SUMMER';
  }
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
      drawTextC(L, clubName(savedWorld(), s.user.club).slice(0, 30), 94, U()[0]);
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
        drawText(L, lab, 168, y, G); bar(L, 194, y, v, 70); drawTextR(L, r100(v), 308, y, W);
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
    // next fixture (U20 M4: 4 px shorter, room for the window strip)
    panel(L, 8, 41, 311, 81);
    if (f) {
      const hc = cr.codes[f.home], ac = cr.codes[f.away];
      drawText(L, hc, 160 - 30 - 36, 46, userInk(f.home), { scale: 2 });
      drawTextC(L, 'VS', 50, R);
      drawText(L, ac, 160 + 30, 46, userInk(f.away), { scale: 2 });
      const ph = t.findIndex((r) => r.club === f.home) + 1, pa = t.findIndex((r) => r.club === f.away) + 1;
      drawTextC(L, `${clubName(w, f.home)} (${ordinal(ph)}) - ${clubName(w, f.away)} (${ordinal(pa)})`.slice(0, 50), 62, G);
      const cl = condLabel(f.cond);
      drawTextC(L, cl ? cl.slice(0, 50) : f.userSide ? 'AWAY MATCH' : 'HOME MATCH', 71, cl ? G : W);
    } else {
      const s = cr.summary?.user;
      drawTextC(L, s ? `FINAL POSITION: ${ordinal(s.pos)} - ${s.pts} PTS` : 'SEASON OVER', 50, W);
      drawTextC(L, s ? `TARGET ${s.goalMet ? 'MET' : 'MISSED'}${s.verdict ? ` - ${VERDICT_TEXT[s.verdict]}` : ''}`.slice(0, 50) : '', 64, s?.goalMet ? U()[0] : R);
    }
    // U19 M3: money + board strip (U20 M4: + the transfer window), then the menu in two columns
    panel(L, 8, 84, 311, 114);
    const bal = cr.fin?.bal ?? 0, bill = wageBill(cr, w), bud = cr.fin?.budget?.wage || 0;
    drawText(L, 'BALANCE', 16, 87, G, { shadow: -1 });
    drawText(L, fmtMoney(bal), 64, 87, bal < 0 ? R : W);
    drawTextR(L, `${fmtMoney(bill)} / ${fmtMoney(bud)}`, 304, 87, bill > bud ? R : W);
    drawTextR(L, 'WAGES', 304 - textW(`${fmtMoney(bill)} / ${fmtMoney(bud)}`) - 6, 87, G, { shadow: -1 });
    const conf = Math.round(cr.board?.conf ?? 0);
    drawText(L, 'BOARD', 16, 96, G, { shadow: -1 });
    confBar(L, 50, 96, conf, 40);
    drawText(L, `${conf}%`, 94, 96, conf < 25 ? R : W);
    drawTextR(L, goalText(cr.user.goal, w.leagueById.get(cr.user.league)).slice(0, 28), 304, 96, U()[0]);
    const win = windowAt(cr);
    drawText(L, 'WINDOW', 16, 105, G, { shadow: -1 });
    drawText(L, windowText(win), 64, 105, win.open ? U()[0] : G);
    const tb = fmtMoney(cr.fin?.budget?.transfer || 0);
    drawTextR(L, tb, 304, 105, W);
    drawTextR(L, 'TRANSFERS', 304 - textW(tb) - 6, 105, G, { shadow: -1 });
    panel(L, 8, 117, 311, 211);
    const its = items('mgrhub');
    drawItems(L, its);
    its.forEach((it, i) => { if (it.warn && i !== m.sel) drawText(L, it.label, it.x, it.y, R); });   // U20 M4: the red warning
    // news ticker
    panel(L, 8, 214, 311, 237);
    const news = cr.news.slice(0, 2);
    news.forEach((n, i) => drawTextC(L, n.t, 218 + 10 * i, i ? G : W));
    if (ms.note && m.t - ms.noteT < 180) { fillRect(L, 10, 226, 309, 236, IDX.PANEL); drawTextC(L, ms.note, 228, R); }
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
      if (inj) drawText(L, outText(p.cupInj, p.cupSus), 276, y, R);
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
      const ink = sel ? W : G, kind = playerKind(p);
      drawText(L, pShort(p).slice(0, 14), 12, y, ink);
      // U20 M4: T transfer list, L loan list, > out on loan, < borrowed
      const lst = cr.mkt?.listed?.[p.id] | 0, tag = kind === 'out' ? '>' : kind === 'in' ? '<' : lst === 1 ? 'T' : lst === 2 ? 'L' : '';
      if (tag) drawText(L, tag, 100, y, U()[0]);
      drawText(L, p.pos, 112, y, G);
      const age = ageOn(p.birth, cr.year);
      drawTextR(L, age != null ? String(age) : '-', 152, y, ink);
      drawTextR(L, r100(p.ovr), 180, y, p.ovr >= 7 ? U()[0] : ink);
      drawTextR(L, fmtWage(st.wage), 222, y, ink);
      if (kind === 'in') drawTextR(L, 'LOAN', 258, y, G);
      else drawTextR(L, st.until != null ? String(st.until) : '-', 258, y, st.expiring ? R : ink);
      drawTextR(L, fmtMoney(st.value), 310, y, ink);
    });
    // the list owns the cursor: BACK is a plain label (tap it, or the back key)
    drawText(L, 'BACK', 140, 228, G);
    if (ms.note && m.t - ms.noteT < 180) drawTextC(L, ms.note, 214, U()[0]);
    else drawTextC(L, `RED: ENDS ${cr.year + 1}   T: LISTED   L: LOAN LIST   >: LENT`, 214, G);
    hintLine(L, `▲▼ PLAYER  ◀▶ PAGE  ${keysOf()[0]}:TALK  ${keysOf()[1]}:BACK`);
  }

  function drawPlayer(L) {
    const cr = c(), w = world(), o = ms.offer, p = o && w.playerById.get(o.id);
    if (!p) return;
    const st = contractStatus(cr, w, p.id), age = ageOn(p.birth, cr.year) ?? 25;
    drawTextC(L, pShort(p).slice(0, 24), 4, W, { scale: 2 });
    drawTextC(L, `${p.pos}  AGE ${age}  OVR ${r100(p.ovr)}  POTENTIAL ${r100(potOf(p))}  VALUE ${fmtMoney(st.value)}`.slice(0, 52), 22, U()[1]);
    const kind = playerKind(p), loanClub = kind === 'out' ? p.club : kind === 'in' ? p.loan.from : null;
    panel(L, 8, 32, 311, 100);
    drawText(L, 'CONTRACT', 16, 38, G, { shadow: -1 });
    drawText(L, kind === 'in' ? `HIS CLUB'S, TO JUNE ${st.until}` : st.until != null ? `30 JUNE ${st.until}` : 'NONE', 90, 38, st.expiring && kind !== 'in' ? R : W);
    if (st.expiring && kind !== 'in') drawTextR(L, 'EXPIRES THIS SUMMER', 304, 38, R);
    drawText(L, 'WAGE', 16, 48, G, { shadow: -1 });
    drawText(L, `${fmtWage(st.wage)} A MONTH`, 90, 48, W);
    drawText(L, 'HE ASKS', 16, 58, G, { shadow: -1 });
    const pref = preferredYears(p, age);
    drawText(L, kind === 'in' ? '-' : `${fmtWage(st.demand)} A MONTH - ${pref} YEAR${pref > 1 ? 'S' : ''} PREFERRED`, 90, 58, W);
    drawText(L, 'TALKS', 16, 68, G, { shadow: -1 });
    drawText(L, kind === 'in' ? 'HIS OWN CLUB RENEWS HIM' : `${st.talksLeft} OF ${MAX_TALKS} OFFERS LEFT THIS SEASON`, 90, 68, st.talksLeft || kind === 'in' ? W : R);
    const rc = releaseCost(cr, p);
    if (loanClub) {   // U20 M4: on loan (out or in) instead of the release cost
      drawText(L, 'ON LOAN', 16, 78, G, { shadow: -1 });
      drawText(L, `${kind === 'out' ? 'AT' : 'FROM'} ${clubName(w, loanClub)}`.slice(0, 35), 90, 78, U()[0]);
    } else {
      drawText(L, 'RELEASE', 16, 78, G, { shadow: -1 });
      drawText(L, `COSTS ${fmtMoney(rc.cost)} (${rc.months} MONTHS AT HALF PAY)`, 90, 78, W);
    }
    drawText(L, 'BALANCE', 16, 88, G, { shadow: -1 });
    drawText(L, fmtMoney(cr.fin?.bal ?? 0), 90, 88, (cr.fin?.bal ?? 0) < 0 ? R : W);
    panel(L, 20, 106, 299, 190);
    const its = playerItems();
    drawItems(L, its);
    // values of the option rows (◀ value ▶ centred on x 240); U20 M4: list toggles
    const val = (i, txt, on) => { drawTextC(L, `◀ ${txt} ▶`, its[i].y, on ? U()[0] : G, undefined, 240); };
    if (kind !== 'in') {
      val(0, fmtWage(o.wage), m.sel === 0);
      val(1, `${o.years} YR - ${cr.year + 1 + o.years}`, m.sel === 1);
    }
    const lst = cr.mkt?.listed?.[p.id] | 0;
    its.forEach((it) => {
      if (it.label === 'TRANSFER LIST') drawTextC(L, lst === 1 ? 'ON' : 'OFF', it.y, lst === 1 ? U()[0] : G, undefined, 240);
      if (it.label === 'LOAN LIST') drawTextC(L, lst === 2 ? 'ON' : 'OFF', it.y, lst === 2 ? U()[0] : G, undefined, 240);
    });
    if (o.confirm) drawText(L, `PAY ${fmtMoney(rc.cost)}?`, 160, its[3].y, R);
    panel(L, 8, 194, 311, 222);
    const need = Math.round(o.wage / Math.max(1, st.demand) * 100);
    const msg = kind === 'in' ? `ON LOAN UNTIL THE SUMMER, THEN BACK TO ${pShort({ name: clubName(w, loanClub) })}`.slice(0, 52) : o.msg || `OFFER = ${need}% OF WHAT HE ASKS`;
    drawTextC(L, o.confirm ? `RELEASE: ${fmtMoney(rc.cost)} IS PAID NOW` : msg, 199, o.confirm ? R : o.msg ? o.ink : G);
    drawTextC(L, o.confirm ? 'HE LEAVES AS A FREE AGENT' : `WAGE BILL ${fmtMoney(wageBill(cr, w))} - BUDGET ${fmtMoney(cr.fin?.budget?.wage || 0)}`, 210, G);
    hintLine(L, `▲▼ CHOOSE  ◀▶ CHANGE  ${keysOf()[0]}:OK  ${keysOf()[1]}:BACK`);
  }

  function drawFin(L) {
    const cr = c(), w = world(), f = cr.fin;
    if (!f) return;
    const S = f.season;
    drawTextC(L, 'FINANCES', 4, W, { scale: 2 });
    drawTextC(L, `${clubName(w, cr.user.club)}  ${cr.season}`, 22, U()[1]);
    // this season (U20 M4: every row signed, transfers included — the rows add up to NET)
    panel(L, 2, 30, 158, 140);
    drawText(L, 'THIS SEASON', 8, 35, G, { shadow: -1 });
    const row = (lab, v, y, ink = W) => { drawText(L, lab, 8, y, G); drawTextR(L, v, 152, y, ink); };
    const rs = (lab, v, y) => row(lab, signed(v), y, v < 0 ? R : W);
    rs('GATE', S.gate, 45); rs('TV', S.tv, 54); rs('COMMERCIAL', S.comm, 63); rs('PRIZES', S.prize, 72);
    rs('WAGES', S.wages, 81); rs('COSTS + OTHER', S.other, 90);
    rs('TRANSFERS', S.trf || 0, 99);
    fillRect(L, 8, 109, 152, 109, G);
    row('NET', signed(S.in - S.out), 113, S.in - S.out < 0 ? R : U()[0]);
    drawText(L, `IN ${fmtMoney(S.in)}  OUT ${fmtMoney(S.out)}`, 8, 126, G);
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
    // U20 M4-R: a leaver already signed elsewhere shows his club; pre-Bosman one still free is RETAINED (a fee is due)
    const leftWord = (id) => { const p = P(id); return p?.club ? `TO ${cr.codes[p.club] || '?'}` : p?.retained ? 'RETAINED' : 'FREE'; };
    const leaving = [...r.retired.map((id) => [id, 'RETIRED']), ...r.left.map((id) => [id, leftWord(id)])];
    drawText(L, `LEAVING (${leaving.length})`, 8, 35, G, { shadow: -1 });
    if (!leaving.length) drawText(L, 'NOBODY', 8, 46, G);
    list(leaving.map((x) => x[0]), 8, 46, (p, id, x, y, i) => {
      drawText(L, pShort(p).slice(0, 14), x, y, W);
      drawTextR(L, leaving[i][1], 152, y, leaving[i][1] === 'FREE' ? R : leaving[i][1] === 'RETIRED' ? G : U()[0]);
    });
    panel(L, 162, 30, 317, 140);
    drawText(L, `YOUTH ARRIVALS (${r.youth.length})`, 168, 35, G, { shadow: -1 });
    if (!r.youth.length) drawText(L, 'NONE NEEDED', 168, 46, G);
    list(r.youth, 168, 46, (p, id, x, y) => {
      drawText(L, pShort(p).slice(0, 13), x, y, W);
      drawText(L, p?.pos || '', x + 84, y, G);
      drawTextR(L, String(ageOn(p?.birth, cr.year) ?? '-'), x + 114, y, G);
      drawTextR(L, r100(p?.ovr ?? 0), x + 142, y, U()[0]);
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
        drawTextR(L, `${e.d > 0 ? '+' : ''}${r100(e.d)}`, x + 144, y, ink);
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

  // ---- U20 M4 screens ----
  /** The window + budget line under a market screen's title. */
  function marketLine(L, y) {
    const cr = c(), win = windowAt(cr);
    drawTextC(L, `WINDOW ${windowText(win)}  BUDGET ${fmtMoney(cr.fin?.budget?.transfer || 0)}`.slice(0, 52), y, win.open ? U()[1] : G);
  }
  function drawMarket(L) {
    const cr = c(), r = mkSearch(), mk = ms.mk, NF = MK_KEYS.length;
    drawTextC(L, 'TRANSFER MARKET', 4, W, { scale: 2 });
    marketLine(L, 21);
    // filters: two rows of three cells (label, value)
    panel(L, 2, 29, 317, 50);
    const LAB = { pos: 'POS', age: 'AGE', league: 'LEAGUE', ovr: 'OVR', price: 'PRICE', sort: 'SORT' };
    MK_KEYS.forEach((k, i) => {
      const x = MK_CELL.x[i % 3], y = MK_CELL.y[Math.floor(i / 3)], sel = mk.sel === i;
      if (sel) strokeRect(L, x - 3, y - 2, x + 97 + (i % 3 === 2 ? 14 : 0), y + 7, (m.t % 30) < 20 ? R : W);
      drawText(L, LAB[k], x, y, G, { shadow: -1 });
      drawText(L, mkValue(k), x + 42, y, sel ? W : U()[0]);
    });
    // the list
    panel(L, 2, 53, 317, 203);
    const y0 = 56;
    [['NAME', 8], ['POS', 98], ['CLUB', 172]].forEach(([h, x]) => drawText(L, h, x, y0, G, { shadow: -1 }));
    [['AGE', 140], ['OVR', 166], ['PRICE', 236], ['VALUE', 276]].forEach(([h, x]) => drawTextR(L, h, x, y0, G, { shadow: -1 }));
    if (!r.rows.length) drawTextC(L, 'NO PLAYERS MATCH THESE FILTERS', 110, G);
    r.rows.forEach((row, i) => {
      const y = MK_Y + 9 * i, sel = mk.sel === NF + i, blocked = row.block != null;
      if (sel) strokeRect(L, 5, y - 2, 314, y + 7, (m.t % 30) < 20 ? R : W);
      const ink = sel ? W : blocked ? G : W;
      drawText(L, row.name.slice(0, 14), 8, y, ink);
      drawText(L, row.pos, 98, y, G);
      drawTextR(L, String(row.age), 140, y, ink);
      drawTextR(L, r100(row.ovr), 166, y, row.ovr >= 7 ? U()[0] : ink);
      drawText(L, row.retained ? cr.codes[row.owner] || '?' : row.free ? '---' : cr.codes[row.club] || '?', 172, y, row.retained ? G : ink);
      drawTextR(L, row.free && !row.retained ? 'FREE' : fmtMoney(row.asking), 236, y, row.free && !row.retained ? U()[0] : ink);
      drawTextR(L, fmtMoney(row.value), 276, y, G);
      const flag = row.block ? MK_FLAG[row.block] || '' : row.retained ? 'TRIB' : row.listed === 1 ? 'LIST' : row.loanable ? 'LOAN' : '';
      if (flag) drawText(L, flag, 284, y, row.block ? R : U()[0]);
    });
    drawTextC(L, `◀ PAGE ${r.page + 1}/${r.pages} ▶   ${r.total} PLAYERS`, 207, G);
    drawText(L, 'BACK', 140, 228, G);
    // the selected row's flag in words (why he cannot be bought now, or what LIST / LOAN mean)
    const cur = mk.sel >= NF ? r.rows[mk.sel - NF] : null;
    if (ms.note && m.t - ms.noteT < 180) drawTextC(L, ms.note, 217, R);
    else if (cur?.block) drawTextC(L, reasonText({ reason: cur.block, id: cur.id, reg: cur.reg, why: cur.block === 'nfs' ? sellerStance(cr, world(), cur.id).reason : null }).slice(0, 52), 217, R);
    else if (cur?.retained) drawTextC(L, `OUT OF CONTRACT: COMPENSATION ${fmtMoney(cur.asking)} TO ${cr.codes[cur.owner] || '?'}`.slice(0, 52), 217, U()[0]);
    else drawTextC(L, 'RED FLAG: CANNOT BUY NOW   LOAN: CAN BE BORROWED', 217, G);
    hintLine(L, mk.sel < NF ? `▲▼ MOVE  ◀▶ CHANGE FILTER  ${keysOf()[1]}:BACK` : `▲▼ PLAYER  ◀▶ PAGE  ${keysOf()[0]}:TALK  ${keysOf()[1]}:BACK`);
  }

  function drawCard(L) {
    const cr = c(), w = world(), o = ms.card, p = cardPlayer();
    if (!o || !p) return;
    const ts = talkState(cr, w, o.id), age = ageOn(p.birth, cr.year) ?? 25;
    drawTextC(L, pShort(p).slice(0, 24), 4, W, { scale: 2 });
    drawTextC(L, `${p.pos}  AGE ${age}  OVR ${r100(p.ovr)}  POT ${r100(potOf(p))}  ${p.nat || ''}  VALUE ${fmtMoney(p.value || 0)}`.slice(0, 52), 21, U()[1]);
    // facts
    panel(L, 8, 30, 311, 92);
    const fact = (lab, txt, y, ink = W) => { drawText(L, lab, 16, y, G, { shadow: -1 }); drawText(L, String(txt).slice(0, 35), 82, y, ink); };
    const free = !!(p.free || !p.club);
    if (ts.own) fact('CLUB', `${clubName(w, cr.user.club)} - YOUR PLAYER`, 35, U()[0]);
    else fact('CLUB', free ? `FREE AGENT${p.lc ? ` - LAST ${clubName(w, p.lc)}` : ''}` : `${clubName(w, p.club)} (${cr.codes[p.club] || ''})${p.loan ? ' ON LOAN' : ''}`, 35, free ? U()[0] : W);
    fact('CONTRACT', p.contract ? `TO JUNE ${p.contract.until} - ${fmtWage(p.contract.wage)} A MONTH` : 'NONE', 44);
    const stc = ts.stance || {};
    if (free && ts.retained) fact('FEE', `COMPENSATION ${fmtMoney(stc.asking)} TO ${clubName(w, ts.owner)}`, 53, W);   // U20 M4-R
    else if (free) fact('FEE', 'NONE - TERMS WITH THE PLAYER ONLY', 53, U()[0]);
    else if (ts.phase === 'gone' || ts.own) fact('FEE', '-', 53, G);
    else if (!stc.forSale) fact('ASKING', reasonText({ reason: 'nfs', why: stc.reason }), 53, R);
    else fact('ASKING', `${fmtMoney(stc.asking)}${stc.listed ? ' - TRANSFER LISTED' : ''}${ts.counter ? ` - THEY SAID ${fmtMoney(ts.counter)}` : ''}`, 53);
    fact('LOAN', free || ts.own ? '-' : stc.loanable ? `AVAILABLE - THEY ASK ${fmtMoney(ts.loanFee)}` : 'NOT AVAILABLE', 62, stc.loanable ? W : G);
    const b = ts.budget || {};
    fact('BUDGET', `TRANSFERS ${fmtMoney(b.transfer || 0)} - WAGES ${fmtMoney(b.bill || 0)}/${fmtMoney(b.wage || 0)}`, 71, (b.bill || 0) > (b.wage || 0) ? R : W);
    const tl = ts.phase === 'fee' ? `${ts.feeLeft} BIDS${stc.loanable ? ` + ${ts.loanLeft} LOAN BIDS LEFT` : ' LEFT THIS WINDOW'}` : `${ts.termsLeft ?? 0} OFFERS LEFT${free ? '' : ' THIS WINDOW'}`;
    const noTalks = ts.phase === 'gone' || ts.own;
    fact('TALKS', noTalks ? '-' : tl, 80, noTalks ? G : (ts.phase === 'fee' ? ts.feeLeft : ts.termsLeft) ? W : R);
    // the options
    panel(L, 20, 96, 299, 170);
    const its = cardItems();
    const head = o.done ? 'THE DEAL IS DONE' : ts.own ? 'HE IS IN YOUR SQUAD' : ts.phase === 'gone' ? 'NO LONGER AVAILABLE'
      : ts.phase === 'fee' ? `PHASE 1: THE FEE WITH ${cr.codes[p.club] || 'HIS CLUB'}` : free && ts.retained ? `OUT OF CONTRACT: TERMS + ${fmtMoney(ts.fee)} TO ${cr.codes[ts.owner] || 'HIS CLUB'}`
        : free ? 'A FREE AGENT: TERMS ONLY' : `PHASE 2: TERMS - FEE AGREED ${fmtMoney(ts.fee)}`;
    drawTextC(L, head, 100, o.done ? U()[0] : G, { shadow: -1 });
    drawItems(L, its);
    const val = (i, txt) => { if (its[i]?.left) drawTextC(L, `◀ ${txt} ▶`, its[i].y, m.sel === i ? U()[0] : G, undefined, 240); };
    if (!o.done && ts.phase === 'fee') { val(0, fmtMoney(o.fee)); if (stc.loanable) val(2, fmtMoney(o.loanFee)); }
    else if (!o.done && ts.phase === 'terms') { val(0, fmtWage(o.wage)); val(1, `${o.years} - JUNE ${cr.year + o.years}`); val(2, fmtMoney(o.bonus)); }
    // the answer / what he asks
    panel(L, 8, 174, 311, 214);
    let l2 = '', l3 = '', l3red = false;
    if (!o.done && ts.phase === 'terms') {
      const nd = cardNeed(o.years);
      l2 = o.msg?.startsWith?.('REFUSED') ? `YOUR OFFER: ${fmtWage(o.wage)} A MONTH + ${fmtMoney(o.bonus)} TO SIGN` : `HE ASKS ${fmtWage(nd.wage)} A MONTH + ${fmtMoney(nd.bonus)} TO SIGN`;
      l3 = `UNTIL JUNE ${cr.year + o.years} - WAGES ${fmtMoney((b.bill || 0) + o.wage)}/${fmtMoney(b.wage || 0)}`;
      if (ts.retained && ts.block?.terms) { l3 = reasonText({ reason: ts.block.terms }); l3red = true; }   // U20 M4-R: shut window / budget
    } else if (!o.done && ts.phase === 'fee') {
      const blk = ts.block?.buy;
      l2 = blk && blk !== 'agreed' ? reasonText({ reason: blk, why: stc.reason }) : `A BID BETWEEN ${fmtMoney(stc.min)} AND ${fmtMoney(stc.asking)} GETS A COUNTER`;
      l3 = 'THEN HIS WAGE, YEARS AND SIGN-ON FEE';
    }
    drawTextC(L, (o.msg || (o.done ? '' : 'MAKE YOUR OFFER')).slice(0, 52), 179, o.msg ? o.ink : G);
    if (l2) drawTextC(L, l2.slice(0, 52), 190, ts.block?.buy && ts.phase === 'fee' && ts.block.buy !== 'agreed' ? R : W);
    if (l3) drawTextC(L, l3.slice(0, 52), 201, l3red ? R : G);
    hintLine(L, `▲▼ CHOOSE  ◀▶ CHANGE  ${keysOf()[0]}:OK  ${keysOf()[1]}:BACK`);
  }

  function drawOffers(L) {
    const cr = c(), w = world(), inbox = cr.mkt?.inbox || [], b = inbox[ms.oSel];
    drawTextC(L, 'OFFERS', 4, W, { scale: 2 });
    marketLine(L, 21);
    panel(L, 2, 29, 317, 44 + 10 * OFF_ROWS);
    [['PLAYER', 8], ['POS', 100], ['FROM', 126]].forEach(([h, x]) => drawText(L, h, x, 34, G, { shadow: -1 }));
    [['FEE', 268], ['ENDS', 310]].forEach(([h, x]) => drawTextR(L, h, x, 34, G, { shadow: -1 }));
    if (!inbox.length) drawTextC(L, windowAt(cr).open ? 'NO OFFERS FOR YOUR PLAYERS' : 'NO OFFERS - THE WINDOW IS CLOSED', 70, G);
    inbox.slice(0, OFF_ROWS).forEach((x, i) => {
      const y = 45 + 10 * i, sel = i === ms.oSel, p = w.playerById.get(x.id), ink = sel ? W : G;
      if (sel) strokeRect(L, 5, y - 2, 314, y + 7, (m.t % 30) < 20 ? R : W);
      drawText(L, pShort(p).slice(0, 15), 8, y, ink);
      drawText(L, p?.pos || '', 100, y, G);
      drawText(L, clubName(w, x.from).slice(0, 18), 126, y, ink);
      drawTextR(L, x.loan ? 'LOAN' : fmtMoney(x.fee), 268, y, x.loan ? U()[0] : ink);
      const wk = Math.max(0, x.until - (cr.week | 0));
      drawTextR(L, `${wk} WK`, 310, y, wk <= 1 ? R : G);
    });
    // the selected offer
    panel(L, 8, 128, 311, 152);
    if (b) {
      const p = w.playerById.get(b.id), st = sellerStance(cr, w, b.id);
      drawTextC(L, (b.loan ? `${clubName(w, b.from)} WANT ${pShort(p)} ON LOAN` : `${clubName(w, b.from)} BID ${fmtMoney(b.fee)} FOR ${pShort(p)}`).slice(0, 50), 132, W);
      drawTextC(L, `VALUE ${fmtMoney(p?.value || 0)}  ASKING ${fmtMoney(st.asking)}  WAGE ${fmtWage(p?.contract?.wage || 0)}${b.r ? '  FINAL' : ''}`.slice(0, 50), 142, G);
    } else drawTextC(L, 'LIST PLAYERS IN CONTRACTS TO ATTRACT BIDS', 137, G);
    drawItems(L, offerItems());
    if (ms.oMsg) drawTextC(L, ms.oMsg[0].slice(0, 52), 216, ms.oMsg[1]);
    hintLine(L, `◀▶ OFFER  ▲▼ CHOOSE  ${keysOf()[0]}:OK  ${keysOf()[1]}:BACK`);
  }

  function drawTrf(L) {
    const cr = c(), w = world(), list = trfList(), pages = Math.max(1, Math.ceil(list.length / TRF_ROWS));
    ms.tPageT = Math.min(ms.tPageT, pages - 1);
    const ul = new Set(leagueOf(cr, cr.user.league).clubs);
    drawTextC(L, 'TRANSFERS', 4, W, { scale: 2 });
    drawTextC(L, `▲ ${TRF_SCOPE[ms.tScope]} ▼  ${list.length} MOVES IN ${cr.season}`, 21, U()[1]);
    panel(L, 2, 29, 317, 44 + 9 * TRF_ROWS + 3);
    [['PLAYER', 8], ['POS', 98], ['FROM', 122], ['TO', 152], ['', 224]].forEach(([h, x]) => drawText(L, h, x, 34, G, { shadow: -1 }));
    [['FEE', 218], ['WHEN', 310]].forEach(([h, x]) => drawTextR(L, h, x, 34, G, { shadow: -1 }));
    if (!list.length) drawTextC(L, 'NO MOVES YET', 80, G);
    list.slice(ms.tPageT * TRF_ROWS, (ms.tPageT + 1) * TRF_ROWS).forEach((t, i) => {
      const y = 44 + 9 * i, p = w.playerById.get(t.id);
      const mine = t.to === cr.user.club || t.from === cr.user.club, inL = ul.has(t.to) || ul.has(t.from);
      const ink = mine ? U()[0] : inL ? W : G;
      drawText(L, pShort(p).slice(0, 15), 8, y, ink);
      drawText(L, p?.pos || '', 98, y, G);
      drawText(L, t.from ? cr.codes[t.from] || '?' : '---', 122, y, ink);
      drawText(L, '>', 142, y, G);
      drawText(L, cr.codes[t.to] || '?', 152, y, ink);
      drawTextR(L, t.fee ? fmtMoney(t.fee) : '-', 218, y, ink);
      drawText(L, TX_WORD[t.t] || '', 224, y, t.t === 'loan' ? U()[0] : G);
      drawTextR(L, mdOfWeek(t.w), 310, y, G);
    });
    drawTextC(L, `◀ PAGE ${ms.tPageT + 1}/${pages} ▶   WHITE: YOUR LEAGUE`, 206, G);
    drawText(L, 'BACK', 140, 228, G);
    hintLine(L, `◀▶ PAGE  ▲▼ CLUBS  ${keysOf()[1]}:BACK`);
  }

  function drawLeave(L) {
    const cr = c(), w = world(), list = expiringPlayers(cr, w);
    drawTextC(L, 'CONTRACTS ENDING', 4, W, { scale: 2 });
    // U20 M4-R: before the Bosman ruling the club keeps their registration: a buyer pays a fee
    drawTextC(L, preBosman(cr.year + 1) ? `${list.length} OUT OF CONTRACT - CLUBS MUST PAY YOU A FEE`
      : `${list.length} PLAYER${list.length === 1 ? '' : 'S'} LEAVE AS FREE AGENTS IF NOT RENEWED`, 20, R);
    panel(L, 2, 31, 317, 42 + 10 * LEAVE_ROWS + 6);
    [['PLAYER', 12], ['POS', 112]].forEach(([h, x]) => drawText(L, h, x, 36, G, { shadow: -1 }));
    [['AGE', 158], ['OVR', 190], ['WAGE', 236], ['VALUE', 300]].forEach(([h, x]) => drawTextR(L, h, x, 36, G, { shadow: -1 }));
    list.slice(0, LEAVE_ROWS).forEach((p, i) => {
      const y = 47 + 10 * i;
      drawText(L, pShort(p).slice(0, 16), 12, y, W);
      drawText(L, p.pos, 112, y, G);
      drawTextR(L, String(ageOn(p.birth, cr.year) ?? '-'), 158, y, W);
      drawTextR(L, r100(p.ovr), 190, y, p.ovr >= 7 ? U()[0] : W);
      drawTextR(L, fmtWage(p.contract?.wage || 0), 236, y, W);
      drawTextR(L, fmtMoney(p.value || 0), 300, y, G);
    });
    if (list.length > LEAVE_ROWS) drawText(L, `+${list.length - LEAVE_ROWS} MORE`, 12, 45 + 10 * LEAVE_ROWS, G);
    drawItems(L, items('mgrleave'));
    hintLine(L, `▲▼ CHOOSE  ${keysOf()[0]}:OK  ${keysOf()[1]}:BACK`);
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
      case 'mgrmarket': drawMarket(L); break;   // U20 M4
      case 'mgrcard': drawCard(L); break;
      case 'mgroffers': drawOffers(L); break;
      case 'mgrtrf': drawTrf(L); break;
      case 'mgrleave': drawLeave(L); break;
      default: break;
    }
  }

  // ---- U21 B-MKT: the v2 screens (src/game/view/mgr-ui/) over the same state and actions ----
  // menus.v2Screen() → ms.v2Screen(): the v2 module of mgrhub / mgrmarket (+ mgrcard: the market with
  // the card's player selected) / mgroffers / mgrtrf, or null (?ui=legacy, the other screens, no career).
  const V2_OF = { mgrhub: 'hub', mgrmarket: 'market', mgrcard: 'market', mgroffers: 'offers', mgrtrf: 'trf',
    // U21 C: the rest of the manager (blocks 2-4)
    mgr: 'entry', mgrleague: 'leaguePick', mgrclub: 'clubPick',
    mgrcontracts: 'contracts', mgrplayer: 'contracts', mgrleave: 'leave', mgrfin: 'fin', mgrboard: 'board', mgrbiz: 'biz', mgrscouts: 'scouts', mgrstaff: 'staff', mgrcups: 'cups', mgrjobs: 'jobs', mgrrival: 'rival', mgrratings: 'ratings', mgrcareer: 'career', mgrdug: 'dugout', mgrhist: 'history',
    mgrtable: 'table', mgrresults: 'results', mgrscorers: 'scorers', mgrsquad: 'squad', mgrnews: 'news',
    mgrreport: 'report', mgrend: 'end', mgrsacked: 'sacked' };
  const V2_PRE = new Set(['entry', 'leaguePick', 'clubPick']);              // no career needed
  const V2_SACKED = new Set(['sacked', 'end', 'results', 'table', 'scorers', 'news', 'jobs']);   // a sacked career's screens
  ms.uiLegacy = /[?&]ui=legacy\b/.test(globalThis.location?.search || '');
  let v2ui = null;
  const v2api = {
    m, env, c, world, U, go, to, to0,
    hub, play, simulate, openDug, endDug, joinDug, reDug: newDug, openHistory, natFixture: () => natFixture(c()), natUser: () => natTeam(c(), world(), c().nat.team), natChanged: (t0) => { remapSavedTactic(t0, natTeam(c(), world(), c().nat.team)); save(); },   // U77
    dugOpen: () => { const f = nx(c()); return !!ms.dug && ms.dug.id === f?.id && ms.dugYear === c().year && ms.dug.min > 0; }, simPlan, tactics, hasTactics: () => !!editTactic, cycleTactic, nextSeason: (force) => goNextSeason(force), openTable,
    openContracts, expiryWarning, openMarket, openOffers, save, exportSave,
    saveAndQuit: () => { save(); env.actions('mainMenu'); },
    openTrf: () => { ms.tPageT = 0; to0('mgrtrf'); },
    openSquadStatus: () => { ms.sqPage = 0; to('mgrsquad'); },
    openFinances: () => to0('mgrfin'), openBoard: () => to0('mgrboard'), openBusiness: () => to0('mgrbiz'), openScouts: () => to0('mgrscouts'), openStaff: () => to0('mgrstaff'), openCups: () => to0('mgrcups'), openJobs: () => to0('mgrjobs'), takeJob, openReport: () => to0('mgrreport'),
    openSummary: () => to('mgrend'),
    // U65: the last match's ratings, a player's career curve; back() = the screen they were opened from
    openRival: () => to0('mgrrival'), dossier, tacticsApi: () => env.tactics?.() || null,   // U86
    openRatings: () => { ms.from65 = m.screen; to('mgrratings'); },
    openCareer: (id) => { ms.cvId = id; ms.from65 = m.screen; to('mgrcareer'); },
    back: () => { const s = ms.from65; ms.from65 = null; if (s && s !== m.screen) to0(s); else hub(); },
    openResults: () => { const cr = c(); if (!cr || playedRounds(cr) === 0) return false; ms.rRound = Math.max(0, playedRounds(cr) - 1); ms.rNext = 'mgrhub'; to('mgrresults'); return true; },
    openScorers: () => { const cr = c(); ms.sLeague = Math.max(0, cr.leagues.findIndex((l) => l.id === cr.user.league)); to('mgrscorers'); },
    openNews: () => { ms.nPage = 0; to('mgrnews'); },
    openControls: () => go('controls'),   // U24 (D-U24-6): menus' CONTROLS (keys + pad); its BACK pops back to this screen
    cardInit, cardBid, cardTerms, cardLoan, stepCard, cardNeed, reasonText, doBid, windowText, fmtWage, pShort,
    legacyHubItems: () => items('mgrhub'),
    invalidate: () => { ms.mkMemo = null; },
    // U21 C: entry / league + club pick / contracts / results / season end / sacked
    items: (s) => items(s) || [],
    saved: () => ms.saved, savedWorld, loadErr: () => ms.loadErr, loading: () => !ms.world,
    noteNow: () => (ms.note && m.t - ms.noteT < 180 ? ms.note : null),
    continueCareer: () => continueSaved(),
    slots: () => ms.slots, slotNow: () => ms.pick, pickSlot, deleteSlot, slotsFull,   // U85
    newCareer: () => { ms.world = ms.baseWorld || ms.world; to('mgrleague'); },
    importSave: () => importSave(), toPlay: () => to('play'), toEntry: () => to('mgr'), mainMenu: () => { env.actions('mainMenu'); },
    leagues, pickLeague, pickClubs, pickTeam, openClubs, startCareer, clearFigures: () => env.actions('figures', []),
    rating10, isSacked: () => !!(c() && isSacked(c())), userTeam: () => userTeam(c(), world()),
    conList, offerInit, closePlayer, stepWage, makeOffer, doRelease, toggleList, playerKind,
    stepYears: (d) => { const o = ms.offer; if (o) o.years = Math.max(1, Math.min(5, o.years + d)); },
    openPlayerPanel: (id) => { offerInit(id); to0('mgrcontracts'); },
    promote: (id) => reserveMove(promoteUserPlayer, id), demote: (id) => reserveMove(demoteUserPlayer, id),   // U61
    openSquadStatus2: () => { ms.sqPage = 0; to('mgrsquad'); },
    resultsContinue: () => { const it = items('mgrresults')[0]; if (it) it.fire(); },
    openResultsAt: (r) => { const cr = c(); if (!cr) return; ms.rRound = Math.max(0, Math.min(Math.max(0, playedRounds(cr) - 1), r)); ms.rNext = 'mgrhub'; to('mgrresults'); },
    openScorersOf: (lid) => { const cr = c(); ms.sLeague = Math.max(0, cr.leagues.findIndex((l) => l.id === (lid || cr.user.league))); to('mgrscorers'); },
    marketCard: (id) => { openMarket(); if (m.screen !== 'mgrmarket') return false; const mk = v2ui?.screens.market; if (mk) mk.select(id, { view: 'card' }); else cardInit(id); return true; },
  };
  function v2Screen() {
    if (ms.uiLegacy) return null;
    const k = V2_OF[m.screen];
    if (!k) return null;
    if (V2_PRE.has(k)) {
      if (k !== 'entry' && !world()) return null;
      if (!v2ui) v2ui = createMgrUi(ms, v2api);
      return v2ui.screens[k] || null;
    }
    if (!c() || !world()) return null;
    if (isSacked(c()) && !V2_SACKED.has(k)) return null;
    if ((k === 'market' || k === 'offers' || k === 'trf') && !hasMarket(c(), world())) return null;
    if (!v2ui) v2ui = createMgrUi(ms, v2api);
    return v2ui.screens[k] || null;
  }

  return Object.assign(ms, {
    has, items, handle, draw, open, hub, record, continueAfterMatch, ensureData, startCareer, simulate, openTable, openDug, openHistory, openCups: () => to0('mgrcups'),
    v2Screen, v2ui: () => v2ui, cardInit, offerInit,   // U21 B-MKT, C
    nextSeason: goNextSeason, openPlayer, makeOffer, doRelease,   // U19 M3 (QA)
    openMarket, openCard, openOffers, openContracts, cardBid, cardTerms, cardLoan, doBid, mkSearch, expiryWarning,   // U20 M4 (QA)
    /** QA: a career without the screens (headless scripts); U19 M3: its world is rebuilt too. */
    setCareer(cr) { useCareer(cr); },
  });
}
