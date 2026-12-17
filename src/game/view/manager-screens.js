// manager-screens.js — U18 M2: MANAGER mode front end (menus.js delegates the 'mgr*' screens
// here, as it does the 'cup*' screens to cup-screens.js): entry (continue / new / import), league
// pick, club pick (kit figures, rating), the season hub (next fixture: PLAY / SIMULATE), league
// table (paged), matchday results, top scorers, squad status (form / fitness / injuries), news,
// season summary. Pixel UI on the 320×256 HUD layer. The season is game/manager/season.js (pure);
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
import { indexWorld, buildTeam, clubCodes, teamOvr } from '../manager/squad.js';
import { strengthOf, TACTICS, TACTIC_NAMES } from '../manager/quicksim.js';
import {
  createCareer, nextUserFixture, recordUserResult, simulateUserMatch, leagueTable, topScorers, roundOf, playedRounds,
  userTeam, clubTeam, clubName, leagueOf, nextSeason, setTactic, goalText, ordinal, serializeCareer, loadCareer,
} from '../manager/season.js';
import { loadManagerData, createStore, exportName, pickFile } from '../manager/store.js';
import { loadSavedTactic } from './squad.js';

const SCREENS = new Set(['mgr', 'mgrleague', 'mgrclub', 'mgrhub', 'mgrtable', 'mgrresults', 'mgrscorers', 'mgrsquad', 'mgrnews', 'mgrend']);
const W = IDX.WHITE, G = IDX.GREY, R = IDX.RED;
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'WEST GERMANY', FRA: 'FRANCE' };
const TABLE_ROWS = 12, CLUB_ROWS = 10, SQUAD_ROWS = 20, NEWS_ROWS = 17;
const FORM_ARW = { '-2': '▼▼', '-1': '▼', 0: '-', 1: '▲', 2: '▲▲' };

export function createManagerScreens({ m, env, go, drawItems, hintLine, keysOf, U, playMatch, editTactic }) {
  const ms = {
    world: null, data: null, loading: null, loadErr: '',
    career: null, saved: null, store: null,
    league: 0, club: 0, clubScroll: 0,          // NEW CAREER picks
    tLeague: 0, tPage: 0,                        // table: league index, page
    rRound: 0, rNext: 'mgrhub',                  // results: round shown, where CONTINUE goes
    sLeague: 0, sqPage: 0, nPage: 0,
    note: null, noteT: -1e9, busy: false,
  };
  const has = (sc) => SCREENS.has(sc);
  const c = () => ms.career;
  const world = () => ms.world;
  function note(s) { ms.note = s; ms.noteT = m.t; }
  function to(screen) { go(screen, { replace: true }); m.prev.length = 0; m.prev.push('play'); }
  const store = () => ms.store || (ms.store = env.mgrStore?.() || createStore());
  const reserved = () => (env.nationalCodes?.() || []);

  // ---- data + saves (lazy: players.json is 2 MB, loaded only here) ----
  function ensureData() {
    if (ms.world) return Promise.resolve(ms.world);
    if (!ms.loading) {
      ms.loadErr = '';
      ms.loading = (env.mgrData?.() || loadManagerData(1990)).then((d) => {
        ms.data = d; ms.world = indexWorld(d); return ms.world;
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
    to('mgrhub');
  }
  function startCareer(clubId) {
    const seed = (env.mgrSeed?.() ?? (Math.imul(m.t + 77, 2654435761) >>> 0)) >>> 0;
    ms.career = createCareer(world(), { clubId, seed, reserved: reserved() });
    save();
    hub();
  }
  async function importSave() {
    const txt = await (env.mgrPickFile?.() || pickFile());
    if (!txt) return;
    await ensureData().catch(() => null);
    const cr = loadCareer(txt);
    if (!cr || !ms.world?.clubById.has(cr.user.club)) { note('NOT A MANAGER SAVE'); return; }
    ms.career = cr; save(); hub();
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

  // ---- items ----
  function items(screen) {
    const cr = c();
    switch (screen) {
      case 'mgr': {
        if (!ms.world) return [{ label: 'BACK', x: 140, y: 200, fire: () => to('play') }];
        const out = [];
        if (ms.saved) out.push({ label: 'CONTINUE CAREER', fire: () => { ms.career = ms.saved; hub(); } });
        out.push({ label: 'NEW CAREER', fire: () => { to('mgrleague'); } });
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
          out.push({ label: 'NEXT SEASON', fire: () => { ms.career = nextSeason(cr, world()); save(); hub(); } });
        }
        out.push({ label: 'SQUAD STATUS', fire: () => { ms.sqPage = 0; to('mgrsquad'); } });
        out.push({ label: 'LEAGUE TABLE', fire: () => openTable() });
        out.push({ label: 'RESULTS', disabled: playedRounds(cr) === 0, fire: () => { ms.rRound = Math.max(0, playedRounds(cr) - 1); ms.rNext = 'mgrhub'; to('mgrresults'); } });
        out.push({ label: 'TOP SCORERS', fire: () => { ms.sLeague = Math.max(0, cr.leagues.findIndex((l) => l.id === cr.user.league)); to('mgrscorers'); } });
        out.push({ label: 'NEWS', fire: () => { ms.nPage = 0; to('mgrnews'); } });
        out.push({ label: 'EXPORT SAVE', fire: () => exportSave() });
        out.push({ label: 'SAVE AND QUIT', fire: () => { save(); env.actions('mainMenu'); } });
        out.forEach((it, i) => { it.x = 56; it.y = 92 + 10 * i; });
        return out;
      }
      case 'mgrtable': case 'mgrscorers': case 'mgrsquad': case 'mgrnews':
        return [{ label: 'BACK', x: 140, y: 228, fire: () => hub() }];
      case 'mgrresults':
        return [{ label: 'CONTINUE', x: 136, y: 228, fire: () => (ms.rNext === 'mgrhub' && cr?.finished && !ms.endShown ? (ms.endShown = true, to('mgrend')) : to(ms.rNext)) }];
      case 'mgrend':
        return [
          { label: 'NEXT SEASON', x: 60, y: 228, fire: () => { ms.career = nextSeason(cr, world()); ms.endShown = false; save(); hub(); } },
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
      else hub();
      return true;
    }
    if (!cr && s !== 'mgr' && s !== 'mgrleague') return false;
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
      drawTextC(L, `${s.season}  ${s.finished ? 'SEASON OVER' : f ? `MATCHDAY ${f.round + 1}/${f.rounds}` : ''}`, 106, G);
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
      drawTextC(L, s ? `BOARD: ${goalText(s.goal)} - ${s.goalMet ? 'TARGET MET' : 'TARGET MISSED'}` : '', 66, s?.goalMet ? U()[0] : R);
    }
    panel(L, 40, 87, 206, 198);
    panel(L, 210, 87, 311, 198);
    drawItems(L, items('mgrhub'));
    // right column: board target + mini table around the user
    const x0 = 216;
    drawText(L, 'TARGET', x0, 92, G, { shadow: -1 });
    drawText(L, goalText(cr.user.goal).slice(0, 17), x0, 101, W);
    const from = Math.max(0, Math.min(t.length - 7, pos - 3));
    t.slice(from, from + 7).forEach((r, i) => {
      const y = 116 + 10 * i, ink = r.club === cr.user.club ? U()[0] : G;
      drawTextR(L, String(from + i + 1), x0 + 10, y, ink);
      drawText(L, r.code, x0 + 16, y, ink);
      drawTextR(L, String(r.pts), x0 + 70, y, ink);
    });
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
    const me = s.user;
    drawTextC(L, `SEASON ${cr.season} OVER`, 4, W, { scale: 2 });
    drawTextC(L, `${clubName(w, cr.user.club)}: ${ordinal(me.pos)} - ${me.pts} PTS (${me.row.w}-${me.row.d}-${me.row.l})`, 24, U()[0]);
    const verdict = me.champion ? 'CHAMPIONS!' : me.promoted ? 'PROMOTED!' : me.relegated ? 'RELEGATED' : '';
    drawTextC(L, `${verdict ? `${verdict}  ` : ''}BOARD: ${goalText(me.goal)} - ${me.goalMet ? 'MET' : 'MISSED'}`.slice(0, 52), 34, me.goalMet ? W : R);
    if (me.top) drawTextC(L, `YOUR TOP SCORER: ${me.top.name} ${me.top.goals}`, 44, G);
    const names = (ids) => ids.map((id) => cr.codes[id]).join(' ');
    let y = 58;
    panel(L, 2, 53, 317, 216);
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
      y += 31;
    }
    drawItems(L, items('mgrend'));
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
      default: break;
    }
  }

  return Object.assign(ms, {
    has, items, handle, draw, open, hub, record, continueAfterMatch, ensureData, startCareer, simulate, openTable,
    /** QA: a career without the screens (headless scripts). */
    setCareer(cr) { ms.career = cr; },
  });
}
