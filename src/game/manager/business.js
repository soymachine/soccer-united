// manager/business.js — U62: the club's business, decided by the user (docs/design/MANAGER-DEPTH.md §1).
// Pure and deterministic: no DOM, no Math.random, no clock; seeded from the career seed, year and matchday.
//
// c.biz (absent = a career that never went through prepareCareer: finance.js keeps its flat income):
//   { y, auto: 0|1, shirt, kit, boards: [3], tv: 'share'|'match', ticket: 0|1|2, fans: 0..100,
//     seats (built), work: null|{ seats, left, n }, loans: [{ amt, left, n, k, pay, int }], red (matchdays in
//     the red in a row), frozen: 0|1, offers: { shirt: [], kit: [] } }
// A sponsor deal = { b (brand), kind, base (a season), until (last season's year), bonus?, goal?, sign? }.
//
// The board's budgets and the running costs keep using finance.js seasonIncome (the club's NEUTRAL income),
// so the choices here change the real cash, never the rules. Reputation lives in c.people.rep (tenths by
// club id; people.js applyPeople writes it into the career world's clubs).

import { derbyOf } from './rivals.js';   // U77
import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import {
  book, fmtMoney, seasonIncome, stadium, attendance, ticketPrice, tableBefore, seasonBudget,
} from './finance.js';
import { tvFactor } from './events.js';
import { boardBrand, boardAds as adsOf, euroOffers, standing, TIERS } from './boards.js';   // U67

export const BIZ = Object.freeze({
  share: { shirt: 0.6, kit: 0.15, board: 0.25 / 3 },        // parts of the neutral commercial income
  decideBy: 3, boardsBy: 8,                                 // matchdays after which the board signs / sells by itself
  relegated: 0.6,                                           // a contract's yearly money after going down
  shirt: { jit: 0.06, goalBase: 0.68, goalBonus: 0.75, longBase: 0.92, longSign: 0.25, longYears: 3 },
  kit: { shortYears: 2, longYears: 4, longBase: 0.9, longSign: 0.45 },
  boards: { posK: 0.04, lo: 0.7, hi: 1.35, jit: 0.15 },
  tv: { fixed: 0.35, p0: 0.28, pRep: 0.035, top: 0.1, low: -0.08, ref: 0.32, lo: 0.08, hi: 0.7, gate: 0.9 },
  ticket: { price: [0.8, 1, 1.25], crowd: [1.12, 1, 0.86], fans: [0.6, 0, -0.6] },   // LOW / NORMAL / HIGH
  fans: { start: 50, lo: 0.92, hi: 1.08, win: 0.8, loss: -0.6, drift: 0.02 },
  build: { sizes: [0.05, 0.1, 0.2], seat: 300, len: [8, 14, 22], closed: 0.12, demand: 0.6, max: 0.4, capMax: 110000 },
  bank: { limit0: 0.2, limitR: 0.03, rate: 0.08, rateK: 0.07, years: [1, 3, 5], parts: [0.25, 0.5, 1], toBudget: 0.7, payoff: 0.1,
    overdraft: 0.14, freeze: 5, sell: 10, sackRed: 30, sackDebt: 0.6, max: 3 },
  owners: { from: 0.5, share: 0.3 },                        // season end: part of an idle balance goes to the owners
  rep: { place: 0.05, champion: 0.3, up: 0.4, down: -0.4, back: 0.12, max: 1 },
});

// Invented brands only (CLAUDE.md: no real marks).
const SHIRT_BRANDS = ['VOLTARO', 'KOBALTIX', 'ORSINELLO PASTA', 'LUMENQUE', 'BRUMWELL TEA', 'MERIDUNA AIR', 'ZANTREX RADIO', 'TORVALLE TYRES',
  'QUILMORA BANK', 'FROSTELLE', 'DRAVONIC', 'PELMAR FERRIES', 'NORDUVA', 'HEXAVOLT', 'CASALUNGA', 'GRIMBLE PAINTS'];
const KIT_BRANDS = ['TRAXILO', 'VENTORRO SPORT', 'KELVARDO', 'STRYDELL', 'MARAZZIL', 'OLYMBRIO'];
const BOARD_BRANDS = ['BIZZELO COLA', 'RADNOR TOOLS', 'TAXI PLINTO', 'MOLINERVA', 'GAZZORO', 'FENWICKLE', 'DUBROLUX', 'SARDINETTA', 'PICKLOW PIES', 'AUTO GRANZO', 'TELVEXA', 'CAFE TURMAL'];
export const TICKET_TEXT = Object.freeze(['LOW', 'NORMAL', 'HIGH']);
export const KIND_TEXT = Object.freeze({ safe: 'FIXED', goal: 'BY RESULTS', rounds: 'BY ROUNDS', long: 'LONG DEAL', short: 'SHORT DEAL' });

const q = (x, k = 1000) => Math.round(x / k) * k;
const rnd = (c, tag) => ({ rngState: seedFrom(`${c.seed}:${c.year}:biz:${tag}`) });
const clubOf = (c, w) => w.clubById.get(c.user.club);
const repOf = (club) => clamp(club?.reputation ?? 3, 1, 10);
const leagueNow = (c) => c.leagues.find((l) => l.id === c.user.league);
const ldOf = (c, w) => w.leagueById.get(c.user.league);
const rounds = (c) => leagueNow(c)?.rounds.length || 38;
function pickBrands(list, n, h, not = []) {
  const pool = list.filter((b) => !not.includes(b)), out = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.min(pool.length - 1, Math.floor(rand(h) * pool.length)), 1)[0]);
  return out;
}

// ---------------------------------------------------------------- sponsors
/** The league position a results deal pays for: a bit better than where the club's reputation puts it. */
export function sponsorGoal(c, world) {
  const l = leagueNow(c), me = repOf(clubOf(c, world));
  const better = l.clubs.filter((id) => id !== c.user.club && repOf(world.clubById.get(id)) > me).length;
  const same = l.clubs.filter((id) => id !== c.user.club && repOf(world.clubById.get(id)) === me).length;
  return clamp(Math.round(better + 1 + same / 2), 1, l.clubs.length - 3);
}
function shirtOffers(c, world) {
  const K = BIZ.shirt, h = rnd(c, 'shirt'), V = seasonIncome(c, world).comm * BIZ.share.shirt;
  const j = () => 1 + K.jit * (2 * rand(h) - 1), [a, b, d] = pickBrands(SHIRT_BRANDS, 3, h);
  return [
    { b: a, kind: 'safe', base: q(V * j()), until: c.year },
    { b, kind: 'goal', base: q(V * K.goalBase * j()), bonus: q(V * K.goalBonus * j()), goal: sponsorGoal(c, world), until: c.year },
    { b: d, kind: 'long', base: q(V * K.longBase * j()), sign: q(V * K.longSign * j()), until: c.year + K.longYears - 1 },
  ];
}
function kitOffers(c, world) {
  const K = BIZ.kit, h = rnd(c, 'kit'), V = seasonIncome(c, world).comm * BIZ.share.kit, [a, b] = pickBrands(KIT_BRANDS, 2, h);
  return [
    { b: a, kind: 'short', base: q(V), until: c.year + K.shortYears - 1 },
    { b, kind: 'long', base: q(V * K.longBase), sign: q(V * K.longSign), until: c.year + K.longYears - 1 },
  ];
}
/** This matchday's price of perimeter board `i` for a whole season (paid for the matchdays left). */
export function boardOffer(c, world, i) {   // U67: the brand and its tier by the club's standing (boards.js)
  const K = BIZ.boards, h = rnd(c, `board:${i}:${c.md | 0}`), l = leagueNow(c);
  const pos = (c.md | 0) >= 2 ? tableBefore(c, world, l.id).findIndex((r) => r.club === c.user.club) + 1 : sponsorGoal(c, world);
  const f = clamp(1 + K.posK * (sponsorGoal(c, world) - pos), K.lo, K.hi) * (1 + K.jit * (2 * rand(h) - 1));
  const B = boardBrand(c, world, i);
  return { b: B?.b ?? pickBrands(BOARD_BRANDS, 12, rnd(c, 'boards'))[i * 4 + (c.md | 0) % 4], base: q(seasonIncome(c, world).comm * BIZ.share.board * f * (B?.k ?? 1)), until: c.year, ...(B ? { t: B.tier } : {}) };
}
function takeDeal(c, slot, o) {
  c.biz[slot] = { ...o };
  delete c.biz.offers[slot];
  if (o.sign && c.fin) book(c, [{ k: 'sponsor', amt: o.sign }]);
}
/** Sign offer `i` of 'shirt' | 'kit'. → { ok, deal } */
export function signSponsor(c, slot, i) {
  const o = c.biz?.offers?.[slot]?.[i];
  if (!o || c.finished) return { ok: false };
  takeDeal(c, slot, o);
  return { ok: true, deal: c.biz[slot] };
}
/** Sell perimeter board `i` at today's price until the season ends. */
export function sellBoard(c, world, i) {
  if (!c.biz || c.finished || i < 0 || i > 2 || c.biz.boards[i]) return { ok: false };
  c.biz.boards[i] = boardOffer(c, world, i);
  return { ok: true, deal: c.biz.boards[i] };
}
/** What still waits for the user's decision → ['shirt' | 'kit' | 'boards']. */
export function bizPending(c) {
  const b = c?.biz;
  if (!b || c.finished || b.auto) return [];
  return [...(b.offers?.shirt ? ['shirt'] : []), ...(b.offers?.kit ? ['kit'] : []), ...(b.offers?.euro ? ['euro'] : []), ...(b.boards.some((x) => !x) ? ['boards'] : [])];
}
function boardDecides(c, world, news, all = false) {
  const b = c.biz, md = c.md | 0;
  if (all || md >= BIZ.decideBy) for (const slot of ['shirt', 'kit', 'euro']) {
    const o = b.offers?.[slot]?.[0];
    if (o) { takeDeal(c, slot, o); news.push(`THE BOARD SIGNS ${o.b}: ${fmtMoney(o.base)} A SEASON`); }
  }
  if (all || md >= BIZ.boardsBy) for (let i = 0; i < 3; i++) if (!b.boards[i]) sellBoard(c, world, i);
}
/** LET THE BOARD DECIDE on / off. */
export function setAuto(c, world, on) {
  if (!c.biz) return;
  c.biz.auto = on ? 1 : 0;
  if (on && !c.finished) boardDecides(c, world, [], true);
}

// ---------------------------------------------------------------- TV
/** Is the fixture on TV? Big names and the top of the table are shown more. */
export function onTv(c, world, f) {
  const K = BIZ.tv, r = (repOf(world.clubById.get(f.home)) + repOf(world.clubById.get(f.away))) / 2;
  let p = K.p0 + K.pRep * (r - 5);
  if (f.round >= 4) {
    const t = tableBefore(c, world, f.league, f.round), at = (id) => t.findIndex((x) => x.club === id);
    const best = Math.min(at(f.home), at(f.away)), worst = Math.max(at(f.home), at(f.away));
    if (worst < 6) p += 2 * K.top; else if (best < 3) p += K.top; else if (best > t.length / 2) p += K.low;
  }
  return rand(rnd(c, `tv:${f.id}`)) < clamp(p, K.lo, K.hi);
}
/** The fee of one televised match under the PER MATCH deal. */
export function tvFee(c, world) { return q(seasonIncome(c, world).tv * (1 - BIZ.tv.fixed) / (rounds(c) * BIZ.tv.ref)); }
export function setTv(c, mode) {
  if (!c.biz || (c.md | 0) > 0 || !['share', 'match'].includes(mode)) return false;
  c.biz.tv = mode; return true;
}

// ---------------------------------------------------------------- tickets + stadium
export function setTicket(c, i) { if (!c.biz || !(i >= 0 && i <= 2)) return false; c.biz.ticket = i | 0; return true; }
/** The user's ground now → { cap (open seats), full (all seats), base, extra, work }. */
export function groundNow(c, world) {
  const base = stadium(clubOf(c, world), world).cap, extra = c.biz?.seats | 0, full = base + extra;
  return { base, extra, full, cap: c.biz?.work ? Math.round(full * (1 - BIZ.build.closed)) : full, work: c.biz?.work || null };
}
/** U84: the seats of the ground a match is played on (the user's own grows with what he builds). */
export const seatsOf = (c, world, f) => (f.home === c.user.club ? groundNow(c, world).full : stadium(world.clubById.get(f.home), world).cap);
/** Building projects → [{ seats, cost, len, ok, why? }]. */
export function buildOptions(c, world) {
  const K = BIZ.build, g = groundNow(c, world);
  return K.sizes.map((s, i) => {
    const seats = Math.max(500, q(g.base * s, 500)), cost = q(seats * K.seat, 10000);
    const why = c.finished ? 'season' : g.work ? 'work' : g.extra + seats > Math.max(K.max * g.base, 500) + 250 || g.full + seats > K.capMax ? 'max' : (c.fin?.bal ?? 0) < cost ? 'money' : null;
    return { seats, cost, len: K.len[i], ok: !why, ...(why ? { why } : {}) };
  });
}
export function buildStand(c, world, i) {
  const o = buildOptions(c, world)[i];
  if (!o?.ok) return { ok: false, reason: o?.why };
  c.biz.work = { seats: o.seats, left: o.len, n: o.len };
  book(c, [{ k: 'build', amt: -o.cost }]);
  c.fin.budget.transfer = Math.min(c.fin.budget.transfer, Math.max(0, c.fin.bal));
  return { ok: true, ...o };
}
/** The user's home crowd and gate with ticket price, supporters, new seats, building works and TV. */
export function homeGate(c, world, f) {
  const b = c.biz, K = BIZ.ticket, F = BIZ.fans, g = groundNow(c, world);
  const a = attendance(c, world, f), tv = b.tv === 'match' && onTv(c, world, f);
  let dem = a.att * K.crowd[b.ticket] * (F.lo + (F.hi - F.lo) * b.fans / 100) * (1 + BIZ.build.demand * g.extra / g.base);
  if (tv) dem *= BIZ.tv.gate;
  if (derbyOf(f.home, f.away)) dem *= 1.12;   // U77: everybody wants to see a derby
  const att = Math.round(Math.min(g.cap, dem) / 10) * 10;
  return { att, amt: Math.round(att * ticketPrice(ldOf(c, world), clubOf(c, world)) * K.price[b.ticket]), cap: g.cap };
}

// ---------------------------------------------------------------- bank
export const debtOf = (c) => (c?.biz?.loans || []).reduce((s, l) => s + l.left, 0);
/** { limit, free, rate (a year, for `amt` more) }. */
export function bankTerms(c, world, amt = 0) {
  const K = BIZ.bank, r = repOf(clubOf(c, world)), limit = q(seasonIncome(c, world).total * (K.limit0 + K.limitR * r), 10000), debt = debtOf(c);
  return { limit, debt, free: Math.max(0, q(limit - debt, 10000)), rate: K.rate + K.rateK * clamp((debt + amt) / Math.max(1, limit), 0, 1) };
}
/** A loan of part `pi` of what is still free over term `ti` → { amt, years, n, pay, int, rate, ok }. */
export function loanQuote(c, world, pi, ti) {
  const K = BIZ.bank, t0 = bankTerms(c, world), amt = q(t0.free * K.parts[pi], 10000), years = K.years[ti];
  const rate = bankTerms(c, world, amt).rate, n = rounds(c) * years, int = Math.round(amt * rate * (years + 1) / 2);
  return { amt, years, n, int, rate, pay: Math.ceil((amt + int) / n), ok: amt >= 50000 && (c.biz?.loans.length ?? 9) < K.max && !c.biz.frozen && !c.finished };
}
export function takeLoan(c, world, pi, ti) {
  const o = loanQuote(c, world, pi, ti);
  if (!o.ok) return { ok: false };
  c.biz.loans.push({ amt: o.amt, left: o.amt, n: o.n, k: o.n, pay: o.pay, int: o.int });
  book(c, [{ k: 'loan', amt: o.amt }]);
  c.fin.budget.transfer += q(o.amt * BIZ.bank.toBudget, 1000);
  return { ok: true, ...o };
}
/** What it costs to close loan `i` today: the principal left and a tenth of the interest not yet paid. */
export function payoffOf(l) { return Math.round(l.left + BIZ.bank.payoff * l.int * l.k / l.n); }
export function payOffLoan(c, i) {
  const l = c.biz?.loans[i];
  if (!l) return { ok: false };
  const cost = payoffOf(l);
  if ((c.fin?.bal ?? 0) < cost) return { ok: false, reason: 'money' };
  book(c, [{ k: 'loanpay', amt: -cost }]);
  c.biz.loans.splice(i, 1);
  c.fin.budget.transfer = Math.min(c.fin.budget.transfer, Math.max(0, c.fin.bal));
  return { ok: true, cost };
}

// ---------------------------------------------------------------- matchday + season
/** The user's matchday entries with the business on (finance.js matchdayLedger gives wages and costs). */
export function bizLedger(c, world, f, base) {
  const b = c.biz, R = rounds(c), out = base.filter((e) => e.k === 'wages' || e.k === 'costs'), inc = seasonIncome(c, world);
  if (f.home === c.user.club) { const g = homeGate(c, world, f); out.unshift({ k: 'gate', amt: g.amt, att: g.att }); }
  const tv = b.tv === 'match' ? inc.tv * BIZ.tv.fixed / R + (onTv(c, world, f) ? tvFee(c, world) : 0) : inc.tv / R;
  out.push({ k: 'tv', amt: Math.round(tv) });
  const comm = [b.shirt, b.kit, b.euro, ...b.boards].reduce((s, d) => s + (d ? d.base : 0), 0);
  if (comm) out.push({ k: 'comm', amt: Math.round(comm / R) });
  const due = b.loans.reduce((s, l) => s + Math.min(l.pay, l.left + l.int), 0);
  if (due) out.push({ k: 'loanpay', amt: -due });
  if (c.fin.bal < 0) out.push({ k: 'interest', amt: -Math.round(-c.fin.bal * BIZ.bank.overdraft / R) });
  return out;
}
/**
 * After the matchday's money is booked: loans, building works, supporters, overdraft measures, the board's
 * own signatures. → { news, sell?: true (the board wants players sold), sack?: true }
 */
export function bizAfterMatch(c, world, { f, res }) {
  const b = c.biz, news = [], K = BIZ.bank, out = { news };
  for (const l of b.loans) { l.k--; l.left = Math.max(0, Math.round(l.amt * l.k / l.n)); }
  const done = b.loans.filter((l) => l.k <= 0).length;
  if (done) { b.loans = b.loans.filter((l) => l.k > 0); news.push('BANK LOAN PAID BACK'); }
  if (b.work && --b.work.left <= 0) { b.seats += b.work.seats; news.push(`NEW STAND OPEN: ${b.work.seats} MORE SEATS`); b.work = null; }
  const gd = res.s[f.userSide] - res.s[1 - f.userSide], F = BIZ.fans;
  b.fans = Math.round(10 * clamp(b.fans + (gd > 0 ? F.win : gd < 0 ? F.loss : 0) + BIZ.ticket.fans[b.ticket] + F.drift * (F.start - b.fans), 0, 100)) / 10;
  if (c.fin.bal < 0) {
    b.red++;
    if (b.red === 1) news.push('IN THE RED: THE BANK CHARGES INTEREST');
    if (b.red >= K.freeze) {
      if (!b.frozen) news.push('THE BOARD FREEZES TRANSFERS UNTIL THE DEBT IS PAID');
      b.frozen = 1; c.fin.budget.transfer = 0;
    }
    if (b.red === K.sell) { news.push('THE BOARD PUTS PLAYERS UP FOR SALE TO PAY DEBTS'); out.sell = true; }
    if (b.red === K.sackRed - 10) news.push('THE BOARD WARNS YOU: PAY THE DEBT OR LOSE YOUR JOB');
    if (b.red >= K.sackRed && -c.fin.bal > K.sackDebt * seasonIncome(c, world).total) out.sack = true;
  } else {
    if (b.frozen) { c.fin.budget.transfer = Math.max(c.fin.budget.transfer, seasonBudget(c, world, c.fin.bal).transfer); news.push('OUT OF THE RED: TRANSFERS ALLOWED AGAIN'); }
    b.red = 0; b.frozen = 0;
  }
  // U67: the advertisers' view of the ground
  const t = standing(c, world).tier;
  if (b.tier != null && t !== b.tier) news.push(t > b.tier ? `YOUR GROUND NOW DRAWS ${TIERS[t]} ADVERTISERS` : `ONLY ${TIERS[t]} ADVERTISERS ASK FOR YOUR BOARDS NOW`);
  b.tier = t;
  openEuro(c, world);
  boardDecides(c, world, news, !!b.auto);
  return out;
}
/** Season end: results bonus, then the owners' part of an idle balance. → entries */
export function bizSeasonEnd(c, world, summary) {
  const b = c.biz, out = [], u = summary.user;
  if (b.shirt?.bonus && u.pos <= b.shirt.goal) out.push({ k: 'sponsor', amt: b.shirt.bonus });
  return out;
}
export function ownersShare(c, world) {
  const K = BIZ.owners, over = (c.fin?.bal ?? 0) - K.from * seasonIncome(c, world).total;
  return over > 0 ? q(over * K.share, 10000) : 0;
}

/** U67: the European partner's offers, once a season when the club is in Europe and has the prestige. */
export function openEuro(c, world) {
  const b = c.biz; if (!b || b.euro || b.eu === c.year || c.finished || !c.cups) return false;
  b.eu = c.year;
  const o = euroOffers(c, world); if (!o) return false;
  b.offers.euro = o;
  return true;
}
function openOffers(c, world) {
  const b = c.biz;
  b.offers = {};
  if (!b.shirt) b.offers.shirt = shirtOffers(c, world);
  if (!b.kit) b.offers.kit = kitOffers(c, world);
  b.boards = [null, null, null];
}
/** A first business state (a new career, or an older save: mid-season the board signs at once). */
export function ensureBiz(c, world) {
  if (c.biz || !c.fin || c.board?.sacked) return c.biz || null;
  c.biz = { y: c.year, auto: 0, shirt: null, kit: null, boards: [null, null, null], tv: 'share', ticket: 1, fans: BIZ.fans.start, seats: 0, work: null, loans: [], red: 0, frozen: 0, offers: {} };
  if (c.finished) return c.biz;
  openOffers(c, world);
  if ((c.md | 0) > 0) boardDecides(c, world, [], true);
  return c.biz;
}
/** The business carried into season `c` (called with last season's c.biz). → news lines */
export function newSeasonBiz(c, world, prev, { relegated = false } = {}) {
  const live = (d) => (d && d.until >= c.year ? { ...d, ...(relegated ? { base: q(d.base * BIZ.relegated) } : {}) } : null);
  c.biz = { ...prev, y: c.year, euro: null, tier: null, shirt: live(prev.shirt), kit: live(prev.kit), boards: [null, null, null], loans: prev.loans.map((l) => ({ ...l })), work: prev.work ? { ...prev.work } : null, offers: {} };
  if (c.biz.frozen) c.fin.budget.transfer = 0;
  const news = [], cc = ldOf(c, world)?.country, a = tvFactor(c.year - 1, cc), z = tvFactor(c.year, cc);
  if (z > a) news.push(`NEW TV DEAL: ${Math.round(100 * (z / a - 1))}% MORE TV MONEY FROM NOW ON`);
  openOffers(c, world);
  if (c.biz.auto) boardDecides(c, world, news, true);
  else if (c.biz.offers.shirt || c.biz.offers.kit) news.push('SPONSORS WAIT FOR YOUR ANSWER - SEE BUSINESS');
  return news;
}

// ---------------------------------------------------------------- living reputation
/**
 * Every club's reputation after a season: places above / below its reputation rank, titles, promotions
 * and relegations, and a slow pull back to its historical level. → { clubId: tenths } (changed ones only)
 */
export function nextReputation(c, world, summary, tableOf) {
  const K = BIZ.rep, out = {};
  for (const l of c.leagues) {
    const s = summary.leagues.find((x) => x.id === l.id), t = tableOf(l.id);
    const rank = l.clubs.map((id, i) => [id, repOf(world.clubById.get(id)), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((x) => x[0]);
    t.forEach((row, i) => {
      const cl = world.clubById.get(row.club), r = repOf(cl), r0 = repOf({ reputation: cl.rep0 ?? cl.reputation });
      let d = K.place * clamp(rank.indexOf(row.club) - i, -8, 8) + K.back * (r0 - r);
      if (s.champion === row.club) d += K.champion;
      if (s.up.includes(row.club)) d += K.up;
      if (s.down.includes(row.club)) d += K.down;
      const v = Math.round(10 * clamp(r + clamp(d, -K.max, K.max), 1, 10));
      if (v !== Math.round(10 * r0)) out[row.club] = v;
    });
  }
  return out;
}

/** U65/U67: the boards around the pitch of fixture f (boards.js; a country without its own advertisers: the international ones). */
export function boardAds(c, f, world) {
  const a = world && adsOf(c, world, f);
  if (a) return a;
  const rest = pickBrands(BOARD_BRANDS, 12, rnd(c, `ads:${f.id}`)), b = c.biz;
  const own = b && f.home === c.user.club ? [b.shirt?.b, b.kit?.b, ...(b.boards || []).map((x) => x?.b)].filter(Boolean) : [];
  const mix = (o, r) => r.flatMap((x, i) => (o.length ? [o[i % o.length], x] : [x]));
  const free = rest.filter((x) => !own.includes(x));
  return { top: mix(own, free.slice(0, 3)), bottom: mix(own.slice().reverse(), free.slice(3, 6)) };
}
