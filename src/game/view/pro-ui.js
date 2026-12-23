// view/pro-ui.js — U81: the screens of the PLAYER CAREER (manager/pro.js), v2 UI only (no 320×256 version).
//   prostart   continue / new        pronew    who he is and his first club     prohub   the week: next match, training, trust
//   proreport  after a match         prooffers offers of the winter and the summer (with the season behind him)
//   protable   the league            procareer the seasons, honours, his story  proend   the last day
// The career is saved apart from the manager's (store.js, key 'pro').

import { traitTag } from '../traits.js';   // U83
import { ICON } from '../ui/icons.js';
import { T, TR, TC, tw, fit, fillRect, strokeRect, pane, meter, badge, icon, figure, POS_INK } from '../ui/kit.js';
import { button, table, textBox, stepper } from '../ui/widgets.js';
import { UI, nearestUI } from '../ui/palette.js';
import { HOLE } from '../../engine/render/font.js';
import { chrome, menuHints, wrap, hexRGB, C } from './menus-ui/common.js';
import { r100, potOf } from '../r100.js';
import { asciiName } from '../cup.js';
import { rateClass } from '../ratings.js';
import { clubInks } from './mgr-ui/model.js';
import { ATTRS, lookOf } from '../manager/names.js';
import { ageOn } from '../manager/squad.js';
import { NATIONS } from '../manager/nations.js';
import { fmtMoney } from '../manager/finance.js';
import { clubName, leagueTable, clubTeam, ordinal, topScorers } from '../manager/season.js';
import { createStore } from '../manager/store.js';
import { boardAds, seatsOf } from '../manager/business.js';
import { derbyOf } from '../manager/rivals.js';
import { earn, proFeats, featName } from '../feats.js';
import {
  proNews, PRO, KEYS, trainingFor, HELP, createPro, preparePro, me, proAge, proNext, selection, startPro, endPro, simulatePro, setTraining, helpCost, hireHelp,
  eventNow, answerEvent, refuseOffers, acceptOffer, advancePro, retirePro, canRetire, mustRetire, careerTotals, targetText, targetNow, summerText, growthRoom,
} from '../manager/pro.js';

const SCREENS = ['prostart', 'pronew', 'prohub', 'proreport', 'prooffers', 'protable', 'procareer', 'prohelp', 'proend'];
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'GERMANY', FRA: 'FRANCE' };
const POS_NAME = { GK: 'GOALKEEPER', DF: 'DEFENDER', MF: 'MIDFIELDER', FW: 'FORWARD' };
const ST = { start: ['IN THE STARTING ELEVEN', UI.Y], bench: ['ON THE BENCH: YOU COME ON LATER', UI.CY], out: ['NOT IN THE SQUAD', UI.GR], inj: ['INJURED', UI.R], ban: ['SUSPENDED', UI.R], none: ['', UI.GR] };
const HAIR = ['short', 'long', 'curly', 'afro', 'ponytail', 'bald'], HCOL = ['black', 'darkbrown', 'brown', 'blond', 'red'], FOOT = { R: 'RIGHT', L: 'LEFT', B: 'BOTH' };
const HEIGHTS = [170, 175, 180, 185, 190, 195];
const rInk = (r) => ({ 2: C.Y, 1: C.GA, 0: C.W, '-1': C.R })[rateClass(r)];
const KIND = { stay: 'STAY', renew: 'NEW CONTRACT', move: 'TRANSFER', loan: 'ON LOAN' };

export function createProScreens({ m, env, go, ensureData, dataNow, playMatch }) {
  const S = { career: null, world: null, saved: null, store: null, err: '', ready: false, ui: null, tab: 0, pick: 0, play: null, ask: null, N: null, busy: false };
  const c = () => S.career, w = () => S.world;
  const store = () => S.store || (S.store = env.proStore?.() || createStore(null, 'pro'));
  const poke = () => { if (S.ui) S.ui.dirty = true; };
  function to(screen) { go(screen, { replace: true }); m.prev.length = 0; m.prev.push('play'); m.sel = 0; if (S.ui) S.ui.dirty = true; }
  const save = () => { if (c()) for (const id of earn(proFeats(c(), w()))) { proNews(c(), `ACHIEVEMENT: ${featName(id)}`); S.ui?.toast?.({ kind: 'done', lines: ['ACHIEVEMENT', featName(id)] }); } if (c()) store().save(c()).catch((e) => { console.warn('career save', e); S.ui?.toast?.({ kind: 'warn', lines: ['SAVE FAILED'] }); }); };

  function open() {
    to('prostart'); S.saved = null; S.err = ''; S.ready = false;
    ensureData().then(() => store().load()).then((s) => { S.saved = s?.pro && dataNow() ? s : null; S.ready = true; poke(); }).catch((e) => { console.warn('player career', e); S.err = 'COULD NOT LOAD THE DATA'; poke(); });
  }
  function use(career) { S.career = career; S.world = preparePro(career, dataNow()); S.ask = null; }
  function hub() { env.actions('figures', []); if (!c()) { open(); return; } to(c().pro.end ? 'proend' : c().finished && !proNext(c()) ? 'prooffers' : 'prohub'); }

  // ---- the match
  function play() {
    const cr = c(), P = cr && startPro(cr, w()); if (!P) return;
    S.play = P; const f = P.f, a = env.tactics?.();
    playMatch({ ...f, ...(f.nat ? {} : { ads: boardAds(cr, f, w()), derby: !!derbyOf(f.home, f.away), seats: seatsOf(cr, w(), f) }), teams: P.teams, rules: P.rules, pro: true, direct: true, solo: P.k, ...(P.start ? { start: P.start } : {}),
      pick: a ? { rec: a.makeTacRec(0), duty: null, form: '4-4-2', lineup: P.lineup } : null });
  }
  function record(result, id) {
    const P = S.play; if (!c() || !P || (id && P.f.id !== id)) return false;
    S.play = null; endPro(c(), w(), P, result); save();
    return true;
  }
  function continueAfterMatch() { env.actions('figures', []); if (!c()) { open(); return; } to('proreport'); }
  function simulate(n = 1) {
    let r = null;
    for (let i = 0; i < n; i++) { if (!proNext(c()) || (i && (eventNow(c()) || c().pro.offers.length || selection(c(), w()).st === 'inj'))) break; r = simulatePro(c(), w()); }
    save();
    if (r) to('proreport');
  }

  // ---------------------------------------------------------------- shared drawing
  const frame = (ui, uctx, crumb, back = null, right = null) => {
    S.ui = ui;
    return chrome(ui, uctx, { crumbs: ['PLAYER CAREER', ...(crumb ? [crumb] : [])], back: back || (() => m.handle({ type: 'back' })), hints: menuHints({ key: [['ARROWS', 'MOVE']], pad: [] }), right });
  };
  const keep = (ui, prefix, id) => { if (!(ui.focusId && ui.focusId.startsWith(prefix))) ui.focus(id); };
  const pName = (id) => { const p = w().playerById.get(id); return asciiName(p?.shortAscii || p?.short || '?'); };
  function crest(L, id, x, y, code) { const [a, b] = clubInks(w(), id); badge(L, x, y, code ?? c().codes?.[id] ?? String(id).slice(3), a, b, 1); }

  function himPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cr = c(), p = me(cr, w()), P = cr.pro;
    pane(L, x0, y0, x1, y1, { title: asciiName(p.name) + traitTag(p), right: `${proAge(cr, w())} YEARS` });
    T(L, POS_NAME[p.pos], x0 + 6, y0 + 15, POS_INK[p.pos] ?? C.W);
    T(L, fit(`${clubName(w(), cr.user.club)}${P.cap ? ' (CAPTAIN)' : P.loan ? ' (LOAN)' : ''}`, x1 - x0 - 50), x0 + 6, y0 + 25, C.W);
    TR(L, r100(p.ovr), x1 - 6, y0 + 15, C.Y, { scale: 2 });
    const room = y1 - y0 - 42, h = Math.min(13, (room / 10) | 0), keys = new Set(KEYS[p.pos]), up = P.last?.up || [], bx = x0 + 78;
    ATTRS.forEach((k, i) => {
      const y = y0 + 38 + i * h; if (y + 7 > y1) return;
      T(L, k.toUpperCase().slice(0, 11), x0 + 6, y, keys.has(k) ? C.W : C.GR);
      const e = cr.people.p[P.id].a[i]; meter(L, bx, y + 1, x1 - bx - 32, e / 100, keys.has(k) ? C.Y : C.GR, 5);
      TR(L, String(e), x1 - 14, y, keys.has(k) ? C.Y : C.W); if (up.includes(k)) T(L, '+', x1 - 11, y, C.GA);
    });
  }
  function resultLine(R) { return `${R.nat ? clubName(w(), R.h) : clubName(w(), R.h)} ${R.s[0]}-${R.s[1]} ${clubName(w(), R.a)}${R.p ? ` (${R.p[0]}-${R.p[1]} PENS)` : ''}`; }

  // ---------------------------------------------------------------- start
  const start = { id: 'prostart', event: () => false, draw(ui, uctx) {
    const rect = frame(ui, uctx, null, () => to('play')), L = ui.layer, compact = uctx.mode === 'compact', cx = (rect.x0 + rect.x1) >> 1; let y = rect.y0 + (compact ? 60 : 110);
    TC(L, 'PLAYER CAREER', cx, y, C.Y, { scale: compact ? 2 : 3 }); y += compact ? 22 : 34;
    for (const t of ['YOU ARE 17 AND HAVE A FIRST CONTRACT.', 'WIN YOUR PLACE, MOVE TO A BIGGER CLUB, PLAY FOR YOUR COUNTRY.']) { TC(L, t, cx, y, C.GR); y += 10; }
    y += 10;
    if (!S.ready) { TC(L, S.err || 'LOADING...', cx, y + 16, S.err ? C.R : C.W); button(ui, 'ps:back', cx - 30, rect.y1 - 24, 'BACK', { w: 60, fire: () => to('play') }); keep(ui, 'ps:', 'ps:back'); return; }
    const s = S.saved, pw = Math.min(320, rect.x1 - rect.x0 - 20), x0 = cx - (pw >> 1), x1 = x0 + pw;
    if (s) {
      const rec = s.people.add.find((q) => q.id === s.pro.id), cl = dataNow().clubs.clubs.find((q) => q.id === s.user.club);
      pane(L, x0, y, x1, y + 52, { title: asciiName(rec?.name || 'YOUR MAN'), right: s.season, rightInk: C.CY });
      T(L, fit(`${asciiName(cl?.name || '')} - ${ageOn(rec.birth, s.year)} YEARS - ${s.pro.tot[0]} GAMES, ${s.pro.tot[1]} GOALS`, pw - 16), x0 + 8, y + 16, C.W);
      button(ui, 'ps:go', x0 + 8, y + 32, s.pro.end ? 'SEE HIS CAREER' : 'CONTINUE', { kind: 'primary', w: 110, fire: () => { use(s); hub(); }, help: 'CARRY ON WITH THE SAVED CAREER' });
      y += 62;
    }
    button(ui, 'ps:new', cx - 55, y, 'NEW CAREER', { w: 110, kind: s ? 'normal' : 'primary', fire: () => {
      if (!s || s.pro.end) { fresh(); return; }
      ui.modal({ title: 'NEW CAREER', lines: ['YOUR SAVED CAREER WILL BE REPLACED', 'WHEN YOU SIGN THE FIRST CONTRACT.'], danger: true, buttons: [{ label: 'NEW CAREER', kind: 'danger', run: fresh }, { label: 'CANCEL', cancel: true }] });
    }, help: 'A NEW FOOTBALLER FROM THE YOUTH TEAM' });
    keep(ui, 'ps:', s ? 'ps:go' : 'ps:new');
  } };

  // ---------------------------------------------------------------- who he is
  function fresh() {
    const seed = (env.mgrSeed?.() ?? (Math.imul(m.t + 91, 2654435761) >>> 0)) >>> 0, lk = lookOf('ENG', `${seed}:look`, 180);
    S.N = { seed, name: '', nat: 0, pos: 3, foot: 0, h: 2, skin: lk.skin, hair: Math.max(0, HAIR.indexOf(lk.hairStyle)), col: Math.max(0, HCOL.indexOf(lk.hairColor)), beard: lk.facialHair ? 1 : 0, lg: 1, cl: 0 };
    to('pronew'); figures();
  }
  const NATS = Object.keys(NATIONS), POS = ['GK', 'DF', 'MF', 'FW'], FEET = ['R', 'L', 'B'];
  const lookNow = (N) => ({ skin: N.skin, hairColor: HAIR[N.hair] === 'bald' ? 'none' : HCOL[N.col], hairStyle: HAIR[N.hair], height: HEIGHTS[N.h] < 175 ? 0 : HEIGHTS[N.h] < 185 ? 1 : 2, facialHair: !!N.beard });
  const baseW = () => m.mgr.baseWorld;
  const leaguesNow = () => baseW().leagues;
  const clubsOf = (l) => l.clubs.map((id) => baseW().clubById.get(id)).sort((a, b) => a.reputation - b.reputation || (a.id < b.id ? -1 : 1));
  function figures() {
    const N = S.N, look = lookNow(N), lg = leaguesNow()[N.lg], club = clubsOf(lg)[N.cl];
    const team = { code: `PRO${club.id}${Object.values(look).join('')}`, kits: { home: club.kits.home }, players: [{ pos: 'FW', starter: true, look }] };
    env.actions('figures', [{ side: 0, team, kit: 'home' }]);
  }
  /** How hard it is to get in there: his line-up against a boy of PRO.level. */
  function chance(id, pos) {
    const men = baseW().squadOf(id).filter((p) => p.pos === pos).sort((a, b) => b.ovr - a.ovr), d = PRO.level - 0.3 - (men[PRO.spots[pos] - 1]?.ovr ?? 4), b = PRO.level - 0.3 - (men[Math.min(men.length - 1, PRO.spots[pos] + PRO.bench[pos] - 1)]?.ovr ?? 4);
    return d >= 0 ? ['YOU WOULD PLAY FROM THE FIRST DAY', C.GA] : b >= 0 ? ['A PLACE ON THE BENCH TO BEGIN WITH', C.Y] : d > -1.6 ? ['HARD: MONTHS OF WAITING', C.CY] : ['VERY HARD: STARS IN FRONT OF YOU', C.R];
  }
  const create = { id: 'pronew', event: () => false, draw(ui, uctx) {
    const rect = frame(ui, uctx, 'NEW', () => open()), L = ui.layer, N = S.N, compact = uctx.mode === 'compact';
    if (!N || !baseW()) return;
    const mid = Math.min((rect.x0 + rect.x1) >> 1, rect.x0 + 320), X0 = rect.x0 + 6, X1 = rect.x1 - 6, Y0 = rect.y0 + 5, Y1 = rect.y1 - 5, rh = compact ? 17 : 22;
    pane(L, X0, Y0, mid - 4, Y1, { title: 'YOU' });
    let y = Y0 + 16;
    const set = (k, n) => (d) => { N[k] = (N[k] + d + n) % n; figures(); ui.dirty = true; };
    textBox(ui, 'pn:name', [X0 + 7, y, mid - 11, y + 12], N.name, { label: 'NAME', placeholder: 'TYPE IT, OR ONE IS INVENTED', max: 14, onChar: (ch) => { if (/^[\p{L} .'-]$/u.test(ch)) { N.name = (N.name + ch).slice(0, 14); ui.dirty = true; } }, onBack: () => { N.name = N.name.slice(0, -1); ui.dirty = true; }, help: 'YOUR NAME ON THE SHIRT' });
    y += rh + 1;
    const step = (id, lab, val, k, n) => { T(L, lab, X0 + 7, y + 3, C.GR); const f = set(k, n); stepper(ui, `pn:${id}`, mid - 11 - 122, y, fit(val, 84), { w: 89, onDec: () => f(-1), onInc: () => f(1) }); y += rh; };
    step('nat', 'COUNTRY', NATIONS[NATS[N.nat]][0].toUpperCase(), 'nat', NATS.length);
    step('pos', 'POSITION', POS_NAME[POS[N.pos]], 'pos', 4);
    step('foot', 'FOOT', FOOT[FEET[N.foot]], 'foot', 3);
    step('h', 'HEIGHT', `${HEIGHTS[N.h]} CM`, 'h', HEIGHTS.length);
    step('skin', 'SKIN', `TONE ${N.skin + 1}`, 'skin', 5);
    step('hair', 'HAIR', HAIR[N.hair].toUpperCase(), 'hair', HAIR.length);
    step('col', 'HAIR COLOUR', HCOL[N.col].toUpperCase(), 'col', HCOL.length);
    step('beard', 'BEARD', N.beard ? 'YES' : 'NO', 'beard', 2);
    // the first club
    const lgs = leaguesNow(), l = lgs[N.lg], cl = clubsOf(l), club = cl[N.cl = Math.min(N.cl, cl.length - 1)];
    pane(L, mid + 2, Y0, X1, Y1, { title: 'YOUR FIRST CLUB' });
    y = Y0 + 16; const bx = mid + 9, sw = Math.min(150, X1 - bx - 90);
    T(L, 'LEAGUE', bx, y + 3, C.GR); { const f = (d) => { N.lg = (N.lg + d + lgs.length) % lgs.length; N.cl = 0; figures(); ui.dirty = true; }; stepper(ui, 'pn:lg', X1 - 40 - sw, y, `${COUNTRY[l.country] || l.country} ${l.tier}`, { w: sw, onDec: () => f(-1), onInc: () => f(1) }); } y += rh;
    T(L, 'CLUB', bx, y + 3, C.GR); { const f = set('cl', cl.length); stepper(ui, 'pn:cl', X1 - 40 - sw, y, fit(asciiName(club.name), sw - 6), { w: sw, onDec: () => f(-1), onInc: () => f(1) }); } y += rh + 2;
    const fw = compact ? 62 : 100, fh = compact ? 66 : 100, fx = bx, fy = y;
    fillRect(L, fx, fy, fx + fw - 1, fy + fh - 1, C.LO); strokeRect(L, fx - 1, fy - 1, fx + fw, fy + fh, C.K);
    const hole = uctx.figWin ? uctx.figWin(0, fx, fy, fx + fw - 1, fy + fh - 1) : null, k0 = club.kits.home;
    if (hole) fillRect(L, hole[0], hole[1], hole[2], hole[3], HOLE); else figure(L, fx + (fw >> 1) - 10, fy + 8, 3, { shirt: nearestUI(hexRGB(k0.shirt)), shorts: nearestUI(hexRGB(k0.shorts)), socks: nearestUI(hexRGB(k0.socks || k0.shirt)) });
    const tx = fx + fw + 8, tl = X1 - tx - 6; let ty = fy + 1; const [ch, ink] = chance(club.id, POS[N.pos]);
    T(L, 'SIZE OF THE CLUB', tx, ty, C.GR); ty += 10; for (let i = 0; i < 10; i++) fillRect(L, tx + i * 7, ty, tx + i * 7 + 4, ty + 5, i < Math.round(club.reputation) ? C.Y : C.HI); ty += 12;
    for (const s of wrap(ch, tl)) { T(L, s, tx, ty, ink); ty += 9; }
    if (!compact) { ty += 4; for (const s of wrap('A SMALL CLUB GIVES YOU MINUTES; A BIG ONE TRAINS YOU BETTER.', tl)) { T(L, s, tx, ty, C.GR); ty += 9; } }
    button(ui, 'pn:go', X1 - 128, Y1 - 19, 'SIGN THE CONTRACT', { w: 120, kind: 'primary', fire: () => {
      const r = createPro(dataNow(), { name: N.name.trim(), nat: NATS[N.nat], pos: POS[N.pos], foot: FEET[N.foot], look: lookNow(N), heightCm: HEIGHTS[N.h], clubId: club.id, seed: N.seed });
      S.career = r.career; S.world = r.world; S.ask = null; save(); hub();
    }, help: 'BEGIN THE CAREER' });
    keep(ui, 'pn:', 'pn:pos:inc');
  } };

  // ---------------------------------------------------------------- the hub
  function ask(ui) {   // something happens off the pitch
    const cr = c(), e = eventNow(cr); if (!e || S.ask === e.k) return;
    S.ask = e.k;
    ui.modal({ title: 'OFF THE PITCH', lines: wrap(e.q, 250), w: Math.max(250, e.a.reduce((n, t) => n + tw(t) + 24, 20)), buttons: e.a.map((label, i) => ({ label, kind: i ? 'normal' : 'primary', run: () => {
      const r = answerEvent(cr, w(), i); S.ask = null; save(); if (r) ui.toast({ kind: r.ok ? 'done' : 'warn', lines: [r.s] }); ui.dirty = true;
    } })) });
  }
  function matchPane(ui, x0, y0, x1, y1, compact) {
    const L = ui.layer, cr = c(), f = proNext(cr);
    pane(L, x0, y0, x1, y1, { title: 'NEXT MATCH', right: f ? (f.nat || f.cup ? '' : `MATCHDAY ${f.round + 1}/${f.rounds}`) : '' });
    if (!f) return;
    const mid = (x0 + x1) >> 1, sel = selection(cr, w(), f), [s, ink] = ST[sel.st];
    TC(L, fit(f.nat || f.cup ? f.title : f.userSide ? 'AWAY' : 'AT HOME', x1 - x0 - 12), mid, y0 + 14, C.CY);
    crest(L, f.home, x0 + 8, y0 + 25, f.homeCode); crest(L, f.away, x1 - 28, y0 + 25, f.awayCode);
    TC(L, fit(clubName(w(), f.home), x1 - x0 - 66), mid, y0 + 25, f.userSide ? C.W : C.Y); TC(L, fit(clubName(w(), f.away), x1 - x0 - 66), mid, y0 + 35, f.userSide ? C.Y : C.W);
    fillRect(L, x0 + 5, y0 + 49, x1 - 5, y0 + 60, C.K); TC(L, fit(s, x1 - x0 - 14), mid, y0 + 52, ink);
    TC(L, fit(sel.st === 'out' && sel.rival ? `${sel.why}. THE COACH PREFERS ${asciiName(sel.rival.name)}` : sel.why, x1 - x0 - 12), mid, y0 + 64, C.GR);
    const on = (sel.st === 'start' || sel.st === 'bench') && !(sel.st === 'bench' && me(cr, w()).pos === 'GK'), by = y1 - 18, bw = Math.min(90, ((x1 - x0 - 20) / 3) | 0);
    button(ui, 'ph:play', x0 + 6, by, 'PLAY', { w: bw, kind: on ? 'primary' : 'normal', disabled: !on, fire: play, help: sel.st === 'bench' ? 'YOU COME ON IN THE SECOND HALF, WITH THE SCORE AS IT IS' : 'PLAY THE MATCH: YOU ARE THIS ONE MAN FOR 90 MINUTES' });
    button(ui, 'ph:sim', x0 + 10 + bw, by, on ? 'SIMULATE' : 'NEXT WEEK', { w: bw, kind: on ? 'normal' : 'primary', fire: () => simulate(1), help: 'THE RESULT AT ONCE; IT COUNTS THE SAME' });
    button(ui, 'ph:sim4', x0 + 14 + 2 * bw, by, compact ? '4 MORE' : 'NEXT 4', { w: bw, fire: () => simulate(4), help: 'FOUR MATCHES IN A ROW; STOPS WHEN YOU HAVE TO DECIDE SOMETHING' });
  }
  function coachPane(ui, x0, y0, x1, y1, story = false) {
    const L = ui.layer, cr = c(), P = cr.pro, t = P.tgt, num = clubTeam(cr, w(), cr.user.club).players.find((p) => p.id === P.id)?.num, fat = cr.cond[num]?.fat || 0, bx = x0 + 70, row = (y, k, v, ink, text) => { T(L, k, x0 + 6, y, C.GR); meter(L, bx, y + 1, x1 - bx - 34, v, ink, 5); TR(L, text, x1 - 5, y, C.W); };
    pane(L, x0, y0, x1, y1, { title: 'HOW YOU STAND' });
    row(y0 + 15, 'COACH', P.trust / 100, P.trust < 30 ? C.R : P.trust < 55 ? C.W : C.Y, `${Math.round(P.trust)}%`);
    row(y0 + 26, 'FANS', P.fans / 100, C.CY, `${Math.round(P.fans)}%`);
    row(y0 + 37, 'FRESH LEGS', 1 - fat, fat > 0.35 ? C.R : C.GA, `${Math.round(100 * (1 - fat))}%`);
    if (y1 - y0 < 72) return;
    T(L, 'THE COACH ASKS:', x0 + 6, y0 + 51, C.CY);
    T(L, fit(`${targetText(t)}`, x1 - x0 - 12), x0 + 6, y0 + 61, C.W);
    if (y1 - y0 >= 82) T(L, fit(`${targetNow(t) === '-' ? 'NOT PLAYED YET' : `SO FAR ${targetNow(t)}`}, ${t.left} MATCH${t.left === 1 ? '' : 'ES'} LEFT`, x1 - x0 - 12), x0 + 6, y0 + 71, C.GR);
    let y = y0 + 86; if (story) for (const [yr, md, s] of P.log) { if (y + 8 > y1 || yr !== cr.year || md < cr.md - 3) break; T(L, fit(s, x1 - x0 - 12), x0 + 6, y, C.CY); y += 10; }
  }
  function trainPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cr = c(), p = me(cr, w()), list = trainingFor(p.pos), cur = cr.pro.train;
    pane(L, x0, y0, x1, y1, { title: 'TRAINING THIS WEEK', right: cr.pro.help.coach ? 'TRAINER +33%' : '' });
    const h = Math.min(15, ((y1 - y0 - 14) / list.length) | 0);
    list.forEach(([k, lab, at, what], i) => {
      const y = y0 + 13 + i * h, on = k === cur, st = ui.region(`ph:tr:${k}`, x0 + 2, y, x1 - 2, y + h - 1, { fire: () => { setTraining(cr, k); save(); ui.dirty = true; }, help: at.length ? `${what}. ROOM TO GROW: ${at.map((q) => `${q.toUpperCase()} ${Math.round(100 * Math.min(1, growthRoom(p, q)))}%`).join(', ')}` : what, group: 'train', ring: 'row' });
      if (on) { fillRect(L, x0 + 2, y, x1 - 2, y + h - 1, C.HI); fillRect(L, x0 + 2, y, x0 + 3, y + h - 1, C.Y); } else if (st.hover) fillRect(L, x0 + 2, y, x1 - 2, y + h - 1, C.LO);
      const ty = y + ((h - 7) >> 1); T(L, lab, x0 + 8, ty, on ? C.Y : C.W);
      const wd = x1 - x0 - 24 - tw(lab); if (wd > 60) TR(L, fit(what, wd), x1 - 6, ty, C.GR);
    });
  }
  function logPane(ui, x0, y0, x1, y1) {
    const L = ui.layer, cr = c();
    pane(L, x0, y0, x1, y1, { title: 'YOUR STORY', right: `${cr.season}` });
    let y = y0 + 14; for (const [yr, md, t] of cr.pro.log) { if (y + 8 > y1) break; T(L, yr === cr.year ? String(md) : `'${String(yr).slice(2)}`, x0 + 6, y, C.CY); T(L, fit(t, x1 - x0 - 34), x0 + 26, y, yr === cr.year && md === cr.md ? C.W : C.GR); y += 10; }
  }
  const links = (ui, x0, x1, y) => {
    const cr = c(), n = cr.pro.offers.length, L = [['table', 'LEAGUE', () => to('protable'), 'THE TABLE AND THE SCORERS'], ['career', 'CAREER', () => to('procareer'), 'EVERY SEASON, YOUR HONOURS, YOUR CAPS'], ['help', 'MONEY', () => to('prohelp'), 'WHAT YOU EARN AND WHO WORKS FOR YOU'],
      [n ? 'offers' : 'quit', n ? `OFFERS (${n})` : 'SAVE AND QUIT', n ? () => to('prooffers') : () => { save(); to('play'); }, n ? 'CLUBS THAT WANT YOU' : 'THE CAREER IS SAVED AFTER EVERY MATCH']], bw = ((x1 - x0 - 9) / 4) | 0;
    L.forEach(([k, lab, fire, help], i) => button(ui, `ph:${k}`, x0 + i * (bw + 3), y, fit(lab, bw - 6), { w: bw, kind: k === 'offers' ? 'primary' : 'normal', fire, help, group: 'links' }));
  };
  const hubS = { id: 'prohub', event: () => false, draw(ui, uctx) {
    if (!c()) return;
    const cr = c(), t = leagueTable(cr, w(), cr.user.league), pos = t.findIndex((r) => r.club === cr.user.club) + 1;
    const rect = frame(ui, uctx, null, () => { save(); to('play'); }, { s: `${cr.season}  ${ordinal(pos)}  MONEY ${fmtMoney(cr.pro.money)}`, ink: C.CY }), compact = uctx.mode === 'compact';
    const X0 = rect.x0 + 4, X1 = rect.x1 - 5, Y0 = rect.y0 + 4, Y1 = rect.y1 - 5, by = Y1 - 14;
    if (compact) {
      const mid = X0 + Math.round((X1 - X0) * 0.55);
      matchPane(ui, X0, Y0, mid - 3, Y0 + 96, true);
      coachPane(ui, X0, Y0 + 100, mid - 3, by - 5, true);
      trainPane(ui, mid + 1, Y0, X1, Y0 + 96);
      himPane(ui, mid + 1, Y0 + 100, X1, by - 5);
    } else {
      const a = X0 + 182, b = a + Math.round((X1 - a) * 0.5);
      himPane(ui, X0, Y0, a - 4, Y0 + 176);
      coachPane(ui, X0, Y0 + 181, a - 4, by - 6);
      matchPane(ui, a, Y0, X1, Y0 + 98, false);
      trainPane(ui, a, Y0 + 103, b - 2, by - 6);
      logPane(ui, b + 3, Y0 + 103, X1, by - 6);
    }
    links(ui, X0, X1, by);
    keep(ui, 'ph:', 'ph:play');
    ask(ui);
  } };

  // ---------------------------------------------------------------- after a match
  const report = { id: 'proreport', event: (ev) => { if (ev.type === 'back') { hub(); return true; } return false; }, draw(ui, uctx) {
    const cr = c(), R = cr?.pro.last; if (!R) return;
    const rect = frame(ui, uctx, R.t.length > 30 && uctx.mode === 'compact' ? 'MATCH' : R.t, hub), L = ui.layer, compact = uctx.mode === 'compact', X0 = rect.x0 + 8, X1 = rect.x1 - 8, cx = (X0 + X1) >> 1; let y = rect.y0 + (compact ? 6 : 14);
    crest(L, R.h, X0 + 6, y, null); crest(L, R.a, X1 - 26, y, null);
    TC(L, fit(resultLine(R), X1 - X0 - 70), cx, y + 4, C.W); y += 24;
    const pw = Math.min(420, X1 - X0), x0 = cx - (pw >> 1), x1 = x0 + pw, ph = compact ? 58 : 66;
    pane(L, x0, y, x1, y + ph, { title: 'YOUR MATCH', right: R.m ? 'MAN OF THE MATCH' : '', rightInk: C.Y });
    if (R.min) {
      TC(L, R.r.toFixed(1), x0 + 46, y + 18, rInk(R.r), { scale: 3 }); TC(L, 'RATING', x0 + 46, y + ph - 12, C.GR);
      const f = (k, v, i) => { T(L, k, x0 + 100, y + 16 + i * 11, C.GR); T(L, v, x0 + 178, y + 16 + i * 11, C.W); };
      f('PLAYED', `${R.min} MINUTES${R.st === 'bench' ? ' (FROM THE BENCH)' : ''}`, 0); f('GOALS', String(R.g), 1); f('ASSISTS', String(R.as), 2);
      if (!R.nat) f('COACH', `${R.d > 0 ? '+' : ''}${R.d.toFixed(1)}  (${Math.round(cr.pro.trust)}%)`, 3);
    } else TC(L, { inj: 'YOU WATCHED IT FROM THE STAND, INJURED', ban: 'SUSPENDED: YOU WATCHED IT FROM THE STAND', bench: 'NINETY MINUTES ON THE BENCH' }[R.st] || 'YOU WERE NOT IN THE SQUAD', cx, y + 30, C.GR);
    y += ph + 6;
    const lines = [...(R.up.length ? [`TRAINING: ${R.up.map((k) => k.toUpperCase()).join(', ')} UP`] : []), ...R.n], y1 = rect.y1 - 24;
    pane(L, x0, y, x1, y1, { title: 'THE WEEK' });
    let yy = y + 14; if (!lines.length) T(L, 'A QUIET WEEK', x0 + 8, yy, C.GR);
    for (const s of lines) { if (yy + 8 > y1) break; icon(L, ICON.star, x0 + 6, yy, C.Y); T(L, fit(s, pw - 28), x0 + 18, yy, C.W); yy += 11; }
    button(ui, 'pr:go', cx - 50, rect.y1 - 18, 'CONTINUE', { w: 100, kind: 'primary', fire: hub, help: 'TO THE NEXT WEEK' }); keep(ui, 'pr:', 'pr:go');
  } };

  // ---------------------------------------------------------------- offers (winter) and the summer
  const offers = { id: 'prooffers', event: (ev) => { if (ev.type === 'back' && !(c()?.finished)) { hub(); return true; } return false; }, draw(ui, uctx) {
    const cr = c(); if (!cr) return;
    const P = cr.pro, sum = cr.finished ? P.sum : null, last = sum && mustRetire(cr, w());
    const rect = frame(ui, uctx, sum ? `SUMMER ${cr.year + 1}` : 'OFFERS', sum ? () => { save(); to('play'); } : hub, { s: fmtMoney(P.money), ink: C.CY }), L = ui.layer, compact = uctx.mode === 'compact', X0 = rect.x0 + 6, X1 = rect.x1 - 6; let y = rect.y0 + 5;
    if (sum) {
      const h = compact ? 62 : 76, st = summerText(cr);
      pane(L, X0, y, X1, y + h, { title: `YOUR SEASON AT ${clubName(w(), sum.club)}`, right: `${ordinal(sum.pos)} OF ${sum.n}` });
      const cells = [['GAMES', sum.ap], ['GOALS', sum.g], ['ASSISTS', sum.a], ['RATING', sum.ap ? (sum.r / sum.ap / 10).toFixed(1) : '-'], ['BEST MAN', sum.m], ['LEVEL', sum.ovr], ['CAPS', P.caps[0]]], cw = ((X1 - X0) / cells.length) | 0;
      cells.forEach(([k, v], i) => { const cx = X0 + cw * i + (cw >> 1); TC(L, String(v), cx, y + 16, C.Y, { scale: 2 }); TC(L, k, cx, y + 33, C.GR); });
      const hon = [...sum.hon, ...P.hon.filter(([yr, t]) => yr === cr.year && !sum.hon.includes(t)).map((x) => x[1]), ...(st ? [st] : [])];
      T(L, fit(hon.length ? hon.join(' - ') : 'NO HONOURS THIS TIME', X1 - X0 - 12), X0 + 6, y + 46, hon.length ? C.CY : C.GR);
      if (!compact) T(L, fit(`CONTRACT UNTIL JUNE ${me(cr, w()).contract?.until ?? '-'} - ${proAge(cr, w())} YEARS OLD`, X1 - X0 - 12), X0 + 6, y + 59, C.GR);
      y += h + 6;
    }
    if (last) { TC(L, 'YOUR LEGS SAY IT IS OVER. FORTY IS ENOUGH.', (X0 + X1) >> 1, y + 20, C.W); }
    const list = last ? [] : P.offers, y1 = rect.y1 - 24, rh = Math.min(compact ? 27 : 34, ((y1 - y) / Math.max(1, list.length)) | 0);
    S.pick = Math.min(S.pick, Math.max(0, list.length - 1));
    list.forEach((o, i) => {
      const yy = y + i * rh, on = S.pick === i, rep = w().clubById.get(o.club)?.reputation ?? 4, lg = w().leagues.find((l) => (cr.summary?.comp?.[l.id] || l.clubs).includes(o.club));
      const s = ui.region(`po:${i}`, X0, yy, X1, yy + rh - 4, { fire: () => { S.pick = i; ui.dirty = true; }, group: 'offers', ring: 'row', help: `${clubName(w(), o.club)}: ${KIND[o.kind]}` });
      pane(L, X0, yy, X1, yy + rh - 4, { fill: on ? C.HI : s.hover ? C.LO : C.P, border: on ? C.Y : C.HI, drop: false });
      crest(L, o.club, X0 + 5, yy + 2);
      T(L, fit(clubName(w(), o.club), 150), X0 + 32, yy + 4, on ? C.Y : C.W); T(L, `${lg ? `${COUNTRY[lg.country] || lg.country} ${lg.tier}` : ''}`, X0 + 32, yy + 14, C.GR);
      const x2 = X0 + Math.round((X1 - X0) * 0.42);
      T(L, KIND[o.kind], x2, yy + 4, C.CY); T(L, { STARTER: 'FOR THE FIRST TEAM', ROTATION: 'TO FIGHT FOR A PLACE', RESERVE: 'AS A RESERVE' }[o.role], x2, yy + 14, o.role === 'STARTER' ? C.GA : o.role === 'RESERVE' ? C.R : C.W);
      TR(L, `${fmtMoney(o.wage)} A MONTH`, X1 - 8, yy + 4, C.Y); TR(L, o.kind === 'loan' ? 'UNTIL JUNE' : o.years > 0 ? `${o.years} YEAR${o.years > 1 ? 'S' : ''}` : 'LAST YEAR', X1 - 8, yy + 14, C.GR);
      if (!compact) for (let k = 0; k < 10; k++) fillRect(L, x2 - 78 + k * 7, yy + 9, x2 - 78 + k * 7 + 4, yy + 14, k < Math.round(rep) ? C.Y : C.LO);
    });
    const by = rect.y1 - 18, o = list[S.pick];
    if (sum) {
      if (!last) button(ui, 'po:go', X1 - 180, by, fit(o.kind === 'stay' ? 'NEXT SEASON' : `SIGN: ${clubName(w(), o.club)}`, 168), { w: 176, kind: 'primary', fire: () => summer(S.pick), help: 'THE NEW SEASON BEGINS' });
      button(ui, 'po:career', X0, by, 'CAREER', { w: 80, fire: () => to('procareer') });
      if (canRetire(cr, w()) || last) button(ui, 'po:end', X0 + 86, by, 'RETIRE', { w: 80, kind: last ? 'primary' : 'danger', fire: () => ui.modal({ title: 'RETIRE', lines: ['THE CAREER ENDS HERE.'], danger: true, buttons: [{ label: 'RETIRE', kind: 'danger', run: () => { retirePro(cr, w()); save(); to('proend'); } }, { label: 'NOT YET', cancel: true }] }) });
      keep(ui, 'po:', last ? 'po:end' : 'po:go');
    } else {
      if (o) button(ui, 'po:go', X1 - 180, by, fit(`SIGN: ${clubName(w(), o.club)}`, 168), { w: 176, kind: 'primary', fire: () => { acceptOffer(cr, w(), S.pick); save(); ui.toast({ kind: 'done', lines: [`${clubName(w(), cr.user.club)} IS YOUR NEW CLUB`] }); hub(); }, help: 'YOU LEAVE NOW, IN THE MIDDLE OF THE SEASON' });
      button(ui, 'po:no', X0, by, 'I STAY', { w: 80, fire: () => { refuseOffers(cr); save(); hub(); }, help: 'THE COACH WILL LIKE IT' });
      keep(ui, 'po:', 'po:no');
    }
  } };
  function summer(i) {
    const cr = c(); if (S.busy) return; S.busy = true;
    try { acceptOffer(cr, w(), i); const r = advancePro(cr, w(), dataNow()); if (r) { S.career = r.career; S.world = r.world; S.pick = 0; S.ask = null; save(); hub(); } } finally { S.busy = false; }
  }

  // ---------------------------------------------------------------- league, career, money
  const backTo = () => (c().pro.end ? to('proend') : hub());
  const evBack = (ev) => { if (ev.type === 'back') { backTo(); return true; } return false; };
  const tableS = { id: 'protable', event: evBack, draw(ui, uctx) {
    const cr = c(); if (!cr) return;
    const l = w().leagueById.get(cr.user.league), rect = frame(ui, uctx, `${COUNTRY[l.country] || l.country} ${l.tier}`, backTo), L = ui.layer, X0 = rect.x0 + 5, X1 = rect.x1 - 6, Y0 = rect.y0 + 5, Y1 = rect.y1 - 24, mid = X0 + Math.round((X1 - X0) * 0.58), t = leagueTable(cr, w(), l.id).map((r, i) => ({ ...r, n: i + 1 }));
    const ink = (r) => (r.club === cr.user.club ? C.Y : C.W), num = (k, lab, wd = 24) => ({ key: k, label: lab, w: wd, align: 'r', ink });
    table(ui, 'pt:t', [X0, Y0, mid - 3, Y1], { columns: [num('n', '#', 20), { key: 'name', label: 'CLUB', w: Math.max(90, mid - X0 - 180), ink }, num('p', 'P'), num('w', 'W'), num('d', 'D'), num('l', 'L'), num('pts', 'PTS', 30)], rows: t, rowKey: (r) => r.club, selected: t.findIndex((r) => r.club === cr.user.club), selectOnFocus: false, onSelect: () => {}, onFire: () => {} });
    const sc = topScorers(cr, w(), l.id, 20).map((s, i) => ({ ...s, n: i + 1 })), mine = (r) => (r.id === cr.pro.id ? C.Y : C.W);
    table(ui, 'pt:s', [mid + 2, Y0, X1, Y1], { columns: [{ key: 'n', label: '#', w: 20, align: 'r', ink: mine }, { key: 'name', label: 'SCORERS', w: Math.max(60, X1 - mid - 84), fmt: (r) => pName(r.id), ink: mine }, { key: 'goals', label: 'G', w: 26, align: 'r', ink: mine }], rows: sc, rowKey: (r) => r.id, selectOnFocus: false, onSelect: () => {}, onFire: () => {}, empty: 'NO GOALS YET' });
    button(ui, 'pt:back', ((X0 + X1) >> 1) - 40, rect.y1 - 18, 'BACK', { w: 80, kind: 'primary', fire: backTo, help: 'BACK TO YOUR CAREER' }); keep(ui, 'pt:', 'pt:back');
  } };
  function seasonsTable(ui, id, x0, y0, x1, y1) {
    const cr = c(), P = cr.pro, rows = [...P.hist, ...(P.sum ? [] : [{ ...P.s, y: cr.year, club: cr.user.club, lg: cr.user.league, pos: 0, ovr: Math.round(10 * me(cr, w()).ovr), now: 1 }])].reverse(), ink = (r) => (r.now ? C.Y : C.W), n = (key, label, wd, fmt) => ({ key, label, w: wd, align: 'r', ink, ...(fmt ? { fmt } : {}) });
    table(ui, id, [x0, y0, x1, y1], { columns: [{ key: 'y', label: 'SEASON', w: 46, fmt: (r) => `${r.y}-${String((r.y + 1) % 100).padStart(2, '0')}`, ink: C.GR }, { key: 'club', label: 'CLUB', w: Math.max(80, x1 - x0 - 256), fmt: (r) => `${clubName(w(), r.club)}${r.loan ? ' (L)' : ''}`, ink },
      n('ap', 'GAMES', 36), n('g', 'GOALS', 36), n('a', 'AST', 28), n('r', 'RATE', 32, (r) => (r.ap ? (r.r / r.ap / 10).toFixed(1) : '-')), n('ovr', 'LVL', 28), n('pos', 'POS', 30, (r) => (r.pos && !r.part ? ordinal(r.pos) : '-'))],
    rows, rowKey: (r, i) => `${r.y}:${r.club}:${i}`, selectOnFocus: false, onSelect: () => {}, onFire: () => {}, empty: 'YOUR FIRST SEASON' });
  }
  function totalsLine(L, x0, x1, y) {
    const cr = c(), t = careerTotals(cr), cells = [['GAMES', t.ap], ['GOALS', t.g], ['ASSISTS', t.a], ['RATING', t.avg ? t.avg.toFixed(1) : '-'], ['CLUBS', t.clubs], ['CAPS', cr.pro.caps[0]], ['HONOURS', cr.pro.hon.length]], cw = ((x1 - x0) / cells.length) | 0;
    cells.forEach(([k, v], i) => { const cx = x0 + cw * i + (cw >> 1); TC(L, String(v), cx, y, C.Y, { scale: 2 }); TC(L, k, cx, y + 17, C.GR); });
  }
  function honours(L, x0, y0, x1, y1) {
    const P = c().pro, by = new Map(); for (const [y, t] of P.hon) by.set(t, [...(by.get(t) || []), y + 1]);
    pane(L, x0, y0, x1, y1, { title: 'HONOURS', right: String(P.hon.length), rightInk: C.Y });
    let y = y0 + 14; if (!by.size) T(L, 'THE SHELF IS EMPTY. FOR NOW', x0 + 7, y, C.GR);
    for (const [t, ys] of by) { if (y + 8 > y1) break; icon(L, ICON.cup, x0 + 6, y, C.Y); T(L, fit(`${ys.length > 1 ? `${ys.length} ` : ''}${t} (${ys.slice().reverse().map((q) => `'${String(q).slice(2)}`).join(' ')})`, x1 - x0 - 26), x0 + 18, y, C.W); y += 11; }
  }
  const career = { id: 'procareer', event: evBack, draw(ui, uctx) {
    if (!c()) return;
    const rect = frame(ui, uctx, asciiName(me(c(), w()).name), backTo), L = ui.layer, X0 = rect.x0 + 5, X1 = rect.x1 - 6, Y0 = rect.y0 + 6, y0 = Y0 + 32, y1 = rect.y1 - 24, mid = X0 + Math.round((X1 - X0) * 0.62);
    totalsLine(L, X0, X1, Y0); seasonsTable(ui, 'pc:t', X0, y0, mid - 3, y1);
    if (y1 - y0 > 170) { honours(L, mid + 2, y0, X1, (y0 + y1) >> 1); logPane(ui, mid + 2, ((y0 + y1) >> 1) + 5, X1, y1); } else honours(L, mid + 2, y0, X1, y1);
    button(ui, 'pc:back', ((X0 + X1) >> 1) - 40, rect.y1 - 18, 'BACK', { w: 80, kind: 'primary', fire: backTo, help: 'BACK TO YOUR CAREER' }); keep(ui, 'pc:', 'pc:back');
  } };
  const help = { id: 'prohelp', event: evBack, draw(ui, uctx) {
    const cr = c(); if (!cr) return;
    const P = cr.pro, p = me(cr, w()), rect = frame(ui, uctx, 'MONEY', hub, { s: fmtMoney(P.money), ink: C.CY }), L = ui.layer, cx = (rect.x0 + rect.x1) >> 1, pw = Math.min(440, rect.x1 - rect.x0 - 16), x0 = cx - (pw >> 1), x1 = x0 + pw; let y = rect.y0 + 8;
    pane(L, x0, y, x1, y + 40, { title: 'YOUR CONTRACT', right: clubName(w(), P.loan?.from || cr.user.club) });
    T(L, `${fmtMoney(p.contract?.wage || 0)} A MONTH UNTIL JUNE ${p.contract?.until ?? '-'}`, x0 + 8, y + 16, C.W); T(L, `MARKET VALUE ${fmtMoney(p.value || 0)}   POTENTIAL ${r100(potOf(p))}`, x0 + 8, y + 27, C.GR); y += 48;
    T(L, 'PEOPLE WHO WORK FOR YOU UNTIL THE END OF THE SEASON', x0, y, C.CY); y += 12;
    const rh = 34; HELP.forEach(([k, name, , what]) => {
      const cost = helpCost(cr, w(), k), have = !!P.help[k]; pane(L, x0, y, x1, y + rh - 5, { drop: false, border: have ? C.Y : C.HI });
      T(L, name, x0 + 8, y + 5, have ? C.Y : C.W); T(L, fit(what, pw - 120), x0 + 8, y + 16, C.GR);
      button(ui, `pm:${k}`, x1 - 98, y + 8, have ? 'HIRED' : fmtMoney(cost), { w: 90, disabled: have || P.money < cost, fire: () => { if (hireHelp(cr, w(), k)) { save(); ui.toast({ kind: 'done', lines: [`${name} HIRED`] }); } ui.dirty = true; }, help: P.money < cost ? 'NOT ENOUGH MONEY' : `HIRE HIM FOR ${fmtMoney(cost)}` }); y += rh;
    });
    button(ui, 'pm:back', cx - 40, rect.y1 - 18, 'BACK', { w: 80, kind: 'primary', fire: hub, help: 'BACK TO YOUR CAREER' }); keep(ui, 'pm:', 'pm:back');
  } };
  const end = { id: 'proend', event: () => false, draw(ui, uctx) {
    if (!c()) return;
    const cr = c(), P = cr.pro, rect = frame(ui, uctx, 'THE LAST DAY', () => to('play')), L = ui.layer, X0 = rect.x0 + 5, X1 = rect.x1 - 6, cx = (X0 + X1) >> 1, t = careerTotals(cr); let y = rect.y0 + 7;
    TC(L, asciiName(me(cr, w()).name), cx, y, C.Y, { scale: 2 }); y += 19;
    TC(L, `${P.since}-${P.end?.y ?? ''}: ${t.seasons} SEASONS, FROM ${PRO.age} TO ${P.end?.age ?? ''}`, cx, y, C.GR); y += 14;
    totalsLine(L, X0, X1, y); y += 32; const y1 = rect.y1 - 24, mid = X0 + Math.round((X1 - X0) * 0.6);
    seasonsTable(ui, 'pe:t', X0, y, mid - 3, y1); honours(L, mid + 2, y, X1, y1);
    button(ui, 'pe:new', cx - 124, rect.y1 - 18, 'NEW CAREER', { w: 120, fire: fresh }); button(ui, 'pe:quit', cx + 4, rect.y1 - 18, 'BACK TO THE MENU', { w: 120, kind: 'primary', fire: () => to('play') });
    keep(ui, 'pe:', 'pe:quit');
  } };

  const V = { prostart: start, pronew: create, prohub: hubS, proreport: report, prooffers: offers, protable: tableS, procareer: career, prohelp: help, proend: end };
  /** BACK from a pad or the keyboard, as the arrow of the top bar. */
  function handle(ev) {
    if (ev.type !== 'back') return true;
    const s = m.screen;
    if (s === 'prostart') to('play'); else if (s === 'pronew') { env.actions('figures', []); open(); } else if (s === 'prohub' || s === 'proend') { save(); to('play'); } else if (s === 'prooffers' && c()?.finished) { save(); to('play'); } else hub();
    return true;
  }
  return {
    screens: SCREENS, has: (s) => SCREENS.includes(s), v2Screen: () => ((m.screen === 'prostart' || m.screen === 'pronew' || (c() && w())) ? V[m.screen] || null : V.prostart),
    open, hub, handle, record, continueAfterMatch, play, simulate, use, fresh, get career() { return S.career; }, get world() { return S.world; }, get ready() { return S.ready; }, get draft() { return S.N; },
  };
}
