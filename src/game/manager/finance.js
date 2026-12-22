// manager/finance.js — U19 M3 (stream F): the club's money (docs/design/MANAGER-M3.md §1, §5).
// Pure and deterministic: no DOM, no Math.random, no clock. Seeded noise from prng.js keyed by
// strings (stadium per club id; crowd per career seed + fixture id).
//
// One neutral currency (no symbol), amounts are whole units. players.json `contract.wage` is a
// MONTHLY wage; a season's wage bill = 12 × Σ monthly wages, paid in equal instalments, one per
// user league matchday (R = the user's league rounds).
//
//   initFinance(c, world, { carryFrom? })   → c.fin (new; carryFrom = the previous season's fin)
//   stadium(club, world?)                   → { cap }          stable per club (data reputation + data tier)
//   attendance(c, world, fixture, ctx?)     → { att, cap, fill } crowd of a fixture's HOME club
//   ticketPrice(league, club)               → price per spectator
//   seasonIncome(c, world, clubId?)         → { tv, comm, costs, gate, prize, total } expected season figures
//   matchdayLedger(c, world, fixture, res)  → [{ k, amt, att? }]  gate (home), tv, comm, wages, costs
//   seasonEndLedger(c, world, summary)      → [{ k, amt }]   prize, bonus (promotion), parachute (relegation)
//   book(c, entries)                        → c.fin            (bal, season totals, log)
//   wageBill(c, world, clubId?)             → monthly wage bill of the squad
//   seasonBudget(c, world)                  → { wage, transfer } the board's budgets (board.js uses it)
//   fmtMoney(x)                             → '850K' | '1.25M' | '-40K'
//
// c.fin = { bal, budget:{ wage, transfer }, season:{ start, gate, tv, prize, comm, wages, trf, other, in, out },
//           log:[{ md, k, amt }] (last 60, newest first), hist:[{ season, in, out, bal }] }
// season fields are SIGNED sums (wages and costs negative); in / out are the positive totals, so
// bal = season.start + season.in − season.out at any time.

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp, pow } from '../../engine/math/dmath.js';
import { tvFactor } from './events.js';   // U62

/**
 * Every money constant (D-U19-F-1..4). r = club reputation 1..10 (clubs.json), t = tier of the
 * league the club plays in THIS season (TV, commercial, costs, prizes), dt = the tier of the
 * club's data league (stadium: a relegated big club keeps its ground).
 */
export const FIN = Object.freeze({
  // stadium capacity: tier-1 clubs cap = base + sq·r² (rep 10 ≈ 92K, rep 5 ≈ 32K, rep 1 ≈ 13K);
  // generated second-division clubs base2 + lin2·r (rep 2 ≈ 12K, rep 3 ≈ 15K); seeded ±jit per club.
  cap: { base: 12000, sq: 800, base2: 6000, lin2: 3000, jit: 0.08, jit2: 0.28, min: 6000, max: 100000, round: 500 },
  // crowd: base fill by reputation and tier, × form, × table vs expectation, × visitor, × tension, × noise
  fill: {
    t1: 0.52, t1r: 0.012, t2: 0.42, t2r: 0.04,           // base fill = t + tr·r
    formLo: 0.88, formHi: 1.1,                            // last 5 results: 0 pts → ×0.88, all won → ×1.10
    posK: 0.012, posLo: 0.88, posHi: 1.12,                // per place above (+) / below (−) the strength rank
    visK: 0.025, visLo: 0.92, visHi: 1.2,                 // visitor: ×(1 + visK·(rep − 5)), clamped
    tension: 1.08,                                        // last quarter, in the title or relegation fight
    noise: 0.05,                                          // ± per fixture (seeded)
    min: 0.15, max: 1,
  },
  // ticket price: tier base × country × (pr0 + pr1·r)
  price: { t1: 7, t2: 6, pr0: 0.85, pr1: 0.03, country: { ENG: 1, ESP: 1, ITA: 1.1, GER: 0.95, FRA: 0.92 } },
  // season TV (tier share, flat, plus a little for the big names) and commercial income
  tv: { t1: 1700000, t1r: 40000, t2: 1200000, t2r: 20000 },
  comm: { t1: 300000, t1r: 120000, t1q: 12000, t2: 300000, t2r: 80000, t2q: 0 },
  // running costs (staff, travel, ground upkeep): fixed + share of the expected income
  costs: { t1: 600000, t2: 100000, share: 0.31, resShare: 0.06 },   // U61 resShare: a tier-1 club's reserve team (careers on data revision ≥ 2, whose first teams are smaller)
  // prize money by final position: floor + top·((n − pos)/(n − 1))^exp; promotion bonus, relegation parachute
  prize: { t1Top: 1200000, t1Floor: 100000, t2Top: 350000, t2Floor: 30000, exp: 1.5, promo: 500000, parachute: 800000 },
  // starting balance: base + sq·r² (tier 1: rep 10 ≈ 3.7M, rep 5 ≈ 1.1M, rep 1 ≈ 0.24M; tier 2 rep 3 ≈ 0.46M)
  start: { t1: 200000, t1sq: 35000, t2: 100000, t2sq: 40000, round: 10000 },
  // board budgets: monthly wage cap = share(r)·expected income / 12, never under 1.05 × the current bill;
  // transfer budget (M4) = part of a positive balance
  budget: { share0: 0.63, shareR: 0.01, floorK: 1.05, round: 10000, transfer: 0.4 },
  logMax: 60,
});

const r10 = (x, q) => Math.round(x / q) * q;
const repOf = (club) => clamp(club?.reputation ?? 3, 1, 10);
const dataTier = (club, world) => world?.leagueById?.get(club?.league)?.tier ?? (club?.synthetic ? 2 : 1);
/** The league (runtime record) the club plays in this season. */
function leagueNow(c, world, clubId) {
  const l = c.leagues.find((x) => x.clubs.includes(clubId));
  return l ? world.leagueById.get(l.id) : world.leagueById.get(world.clubById.get(clubId)?.league);
}
const tierNow = (c, world, clubId) => leagueNow(c, world, clubId)?.tier ?? 1;

// ---------------------------------------------------------------------------
// Stadium, crowd, tickets
// ---------------------------------------------------------------------------
/** Capacity from the data reputation and data tier, seeded per club id (stable for a career). */
export function stadium(club, world = null) {
  const K = FIN.cap, r = repOf(club?.rep0 ? { reputation: club.rep0 } : club), t = dataTier(club, world);   // U62: the ground does not follow the living reputation
  const h = { rngState: seedFrom(`stadium:${club?.id || '?'}`) };
  const j = 2 * rand(h) - 1;
  const cap = t > 1 ? (K.base2 + K.lin2 * r) * (1 + K.jit2 * j) : (K.base + K.sq * r * r) * (1 + K.jit * j);
  return { cap: clamp(r10(cap, K.round), K.min, K.max) };
}

export function ticketPrice(league, club) {
  const K = FIN.price, t = league?.tier ?? 1;
  const cf = K.country[league?.country || club?.country] ?? 1;
  return Math.round(100 * (t > 1 ? K.t2 : K.t1) * cf * (K.pr0 + K.pr1 * repOf(club))) / 100;
}

/** Table of a league from the rounds before `upTo` (exclusive). */
export function tableBefore(c, world, lid, upTo = Infinity) {
  const l = c.leagues.find((x) => x.id === lid), wp = world.leagueById.get(lid)?.winPoints ?? 2;
  const rows = l.clubs.map((id) => ({ club: id, p: 0, w: 0, gf: 0, ga: 0, pts: 0, last: [] }));
  for (let r = 0; r < Math.min(upTo, l.rounds.length); r++) for (let k = 0; k < l.rounds[r].length; k++) {
    const res = l.res[r][k];
    if (!res) continue;
    const [x, y] = l.rounds[r][k], a = rows[x], b = rows[y], [hg, ag] = res.s;
    a.p++; b.p++; a.gf += hg; a.ga += ag; b.gf += ag; b.ga += hg;
    const pa = hg > ag ? wp : hg === ag ? 1 : 0, pb = hg < ag ? wp : hg === ag ? 1 : 0;
    a.pts += pa; b.pts += pb; if (pa === wp) a.w++; if (pb === wp) b.w++;
    a.last.push(pa / wp); b.last.push(pb / wp);
  }
  return rows.sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || b.w - a.w || (a.club < b.club ? -1 : 1));
}
/** Clubs of a league ordered by data reputation (the crowd's expectation; ties: data order). */
function repRank(c, world, lid) {
  const l = c.leagues.find((x) => x.id === lid);
  return l.clubs.map((id, i) => [id, repOf(world.clubById.get(id)), i]).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((x) => x[0]);
}

/**
 * Crowd for a fixture at its home club. State comes from the rounds BEFORE the fixture's round
 * (same number before or after the match is played). `ctx` may override any factor's input:
 * { form: 0..1 (points share of the last 5), posDiff: places above (+) the expectation,
 *   visitorRep, tension: bool, noise: false }.
 */
export function attendance(c, world, fixture, ctx = {}) {
  const K = FIN.fill;
  const home = world.clubById.get(fixture.home), away = world.clubById.get(fixture.away);
  const { cap } = stadium(home, world);
  const lid = fixture.league, t = world.leagueById.get(lid)?.tier ?? 1, r = repOf(home);
  let fill = t > 1 ? K.t2 + K.t2r * r : K.t1 + K.t1r * r;
  const l = c.leagues.find((x) => x.id === lid), R = l?.rounds.length || 38;
  let form = ctx.form, posDiff = ctx.posDiff, tension = ctx.tension;
  if (form == null || posDiff == null || tension == null) {
    const tab = l ? tableBefore(c, world, lid, fixture.round) : [];
    const i = tab.findIndex((x) => x.club === fixture.home), row = tab[i];
    if (form == null) { const last = row ? row.last.slice(-5) : []; form = last.length ? last.reduce((s, x) => s + x, 0) / last.length : 0.5; }
    const enough = (fixture.round ?? 0) >= 4;
    if (posDiff == null) posDiff = enough && row ? repRank(c, world, lid).indexOf(fixture.home) - i : 0;
    if (tension == null) {
      const ld = world.leagueById.get(lid), n = tab.length, wp = ld?.winPoints ?? 2;
      const left = R - (fixture.round ?? 0);
      tension = false;
      if (row && left <= R / 4) {
        const gap = left / 2 * wp;   // points still available to this club, roughly
        const topLine = ld?.tier > 1 ? Math.max(0, (ld.promote || 3) - 1) : 0;
        const dropLine = n - (ld?.relegate || 0);
        if (tab[topLine] && tab[topLine].pts - row.pts <= gap && i >= topLine - 2) tension = true;
        if (ld?.relegate && i >= dropLine - 4 && tab[dropLine - 1] && row.pts - tab[dropLine].pts <= gap) tension = true;
      }
    }
  }
  fill *= K.formLo + (K.formHi - K.formLo) * clamp(form, 0, 1);
  fill *= clamp(1 + K.posK * posDiff, K.posLo, K.posHi);
  fill *= clamp(1 + K.visK * ((ctx.visitorRep ?? repOf(away)) - 5), K.visLo, K.visHi);
  if (tension) fill *= K.tension;
  if (ctx.noise !== false) {
    const h = { rngState: seedFrom(`${c.seed}:${c.year}:${fixture.id}:att`) };
    fill *= 1 + K.noise * (2 * rand(h) - 1);
  }
  fill = clamp(fill, K.min, K.max);
  const att = Math.round(cap * fill / 10) * 10;
  return { att, cap, fill: att / cap };
}

// ---------------------------------------------------------------------------
// Income model
// ---------------------------------------------------------------------------
/** Monthly wage bill of a club's squad (contract.wage, players.json scale). */
export function wageBill(c, world, clubId = c.user.club) {
  let s = 0;
  for (const p of world.squadOf(clubId)) if (!p.free && !p.retired) s += p.contract?.wage || 0;
  return s;
}
function tvOf(t, r) { const K = FIN.tv; return t > 1 ? K.t2 + K.t2r * r : K.t1 + K.t1r * r; }
function commOf(t, r) { const K = FIN.comm; return t > 1 ? K.t2 + K.t2r * r + K.t2q * r * r : K.t1 + K.t1r * r + K.t1q * r * r; }
/** Prize money for finishing `pos` of `n` in a league of tier `t`. */
export function prizeFor(pos, n, t) {
  const K = FIN.prize, top = t > 1 ? K.t2Top : K.t1Top, fl = t > 1 ? K.t2Floor : K.t1Floor;
  const x = n > 1 ? (n - pos) / (n - 1) : 1;
  return r10(fl + top * pow(clamp(x, 0, 1), K.exp), 1000);
}
/**
 * Expected season figures for a club in its current league: TV, commercial, running costs, an
 * expected gate (neutral crowd: base fill × visitors of average reputation) and a mid-table prize.
 */
export function seasonIncome(c, world, clubId = c.user.club) {
  const club = world.clubById.get(clubId), ld = leagueNow(c, world, clubId);
  const t = ld?.tier ?? 1, r = repOf(club), n = ld?.clubs?.length || c.leagues.find((x) => x.clubs.includes(clubId))?.clubs.length || 20;
  const l = c.leagues.find((x) => x.clubs.includes(clubId));
  const homes = l ? l.rounds.reduce((s, rd) => s + rd.filter(([x]) => l.clubs[x] === clubId).length, 0) : n - 1;
  const K = FIN.fill;
  const fill = clamp(t > 1 ? K.t2 + K.t2r * r : K.t1 + K.t1r * r, K.min, K.max);
  const gate = Math.round(homes * stadium(club, world).cap * fill * ticketPrice(ld, club));
  const tv = Math.round(tvOf(t, r) * (c.biz && clubId === c.user.club ? tvFactor(c.year, ld?.country) : 1)), comm = commOf(t, r), prize = prizeFor(Math.ceil(n / 2), n, t);
  const costs = Math.round((t > 1 ? FIN.costs.t2 : FIN.costs.t1) + (FIN.costs.share + (t === 1 && (c.dv ?? 1) >= 2 ? FIN.costs.resShare : 0)) * (gate + tv + comm + prize));
  return { tv, comm, gate, prize, costs, total: tv + comm + gate + prize };
}

/** The board's budgets for this season (monthly wage cap, transfer budget for M4). */
export function seasonBudget(c, world, bal = c.fin?.bal ?? startBalance(c, world)) {
  const K = FIN.budget, inc = seasonIncome(c, world), r = repOf(world.clubById.get(c.user.club));
  const bill = wageBill(c, world);
  const wage = Math.max(r10(Math.ceil((K.share0 + K.shareR * r) * inc.total / 12 / K.round) * K.round, K.round),
    Math.ceil(bill * K.floorK / K.round) * K.round);
  return { wage, transfer: Math.max(0, r10(K.transfer * bal, K.round)) };
}
export function startBalance(c, world, clubId = c.user.club) {
  const K = FIN.start, club = world.clubById.get(clubId), r = repOf(club), t = dataTier(club, world);
  return r10(t > 1 ? K.t2 + K.t2sq * r * r : K.t1 + K.t1sq * r * r, K.round);
}

// ---------------------------------------------------------------------------
// State + ledgers
// ---------------------------------------------------------------------------
const zeroSeason = (start) => ({ start, gate: 0, tv: 0, prize: 0, comm: 0, wages: 0, trf: 0, other: 0, in: 0, out: 0 });
/**
 * New c.fin for the career's current season. `carryFrom` = the previous season's c.fin (the
 * balance carries over; its season closes into hist).
 */
export function initFinance(c, world, { carryFrom = null } = {}) {
  const bal = carryFrom ? carryFrom.bal : startBalance(c, world);
  const hist = carryFrom ? [...(carryFrom.hist || [])] : [];
  if (carryFrom?.season && carryFrom.seasonName) hist.push({ season: carryFrom.seasonName, in: carryFrom.season.in, out: carryFrom.season.out, bal: carryFrom.bal });
  c.fin = { bal, seasonName: c.season, budget: null, season: zeroSeason(bal), log: [], hist };
  c.fin.budget = seasonBudget(c, world, bal);
  return c.fin;
}

/** Season wage + running-cost instalment count: the user's league rounds. */
function userRounds(c) { const l = c.leagues.find((x) => x.id === c.user.league); return l?.rounds.length || 38; }

/**
 * The user's matchday: gate (home matches only), TV and commercial instalments, wages and running
 * costs. `res` (the fixture's result) is accepted for later bonuses; M3 income does not depend on it.
 */
export function matchdayLedger(c, world, fixture, res = null) {
  void res;
  const R = userRounds(c), id = c.user.club, inc = seasonIncome(c, world, id), out = [];
  if (fixture.home === id) {
    const a = attendance(c, world, fixture);
    const ld = world.leagueById.get(fixture.league);
    out.push({ k: 'gate', amt: Math.round(a.att * ticketPrice(ld, world.clubById.get(id))), att: a.att });
  }
  out.push({ k: 'tv', amt: Math.round(inc.tv / R) });
  out.push({ k: 'comm', amt: Math.round(inc.comm / R) });
  out.push({ k: 'wages', amt: -Math.round(12 * wageBill(c, world) / R) });
  out.push({ k: 'costs', amt: -Math.round(inc.costs / R) });
  return out;
}

/** Season end: prize by final position, promotion bonus, relegation parachute. */
export function seasonEndLedger(c, world, summary) {
  const u = summary.user, ld = world.leagueById.get(c.user.league);
  const n = c.leagues.find((x) => x.id === c.user.league)?.clubs.length || 20;
  const out = [{ k: 'prize', amt: prizeFor(u.pos, n, ld?.tier ?? 1) }];
  if (u.promoted) out.push({ k: 'bonus', amt: FIN.prize.promo });
  if (u.relegated) out.push({ k: 'parachute', amt: FIN.prize.parachute });
  return out;
}

// U20 M4: transfer fees (in / out), signing-on fees and loan fees → season.trf
const FIELD = { staff: 'staff', sponsor: 'comm', loan: 'bank', loanpay: 'bank', interest: 'bank', build: 'build', gate: 'gate', tv: 'tv', prize: 'prize', bonus: 'prize', parachute: 'prize', comm: 'comm', wages: 'wages', transfer: 'trf', signon: 'trf', loanfee: 'trf' };
/** Apply ledger entries ({ k, amt } signed; md defaults to c.md) to c.fin. */
export function book(c, entries) {
  const f = c.fin;
  for (const e of entries || []) {
    const amt = Math.round(e.amt) || 0;
    if (!amt) continue;
    f.bal += amt;
    const fd = FIELD[e.k] || 'other';
    f.season[fd] = (f.season[fd] || 0) + amt;   // a pre-M4 season has no trf

    if (amt > 0) f.season.in += amt; else f.season.out -= amt;
    f.log.unshift({ md: e.md ?? (c.md | 0), k: e.k, amt });
  }
  if (f.log.length > FIN.logMax) f.log.length = FIN.logMax;
  return f;
}

export function fmtMoney(x) {
  const v = Math.round(x || 0), s = v < 0 ? '-' : '', a = Math.abs(v);
  if (a >= 999500) return `${s}${(a / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (a >= 1000) return `${s}${Math.round(a / 1000)}K`;
  return `${s}${a}`;
}
