// mgr-ui/model.js — U21 B-MKT: pure helpers of the v2 manager screens (UI-U21.md §5).
// No drawing, no DOM: plain data in, plain data out (tests/u21-mgr-ui.test.mjs).
//
//   frameModel(c, world, { offers, expiring })      → the frame.js top-bar / rail model
//   windowPill(c)                                    → { open, text, tip }
//   marketDefaults() / chipsOf(f, leagues) / searchFilters(f, { budget, per }) / sortOf(key, dir)
//   rowFlag(row, c, world?)                          → { code, ink, tip } | null (the flag column)
//   bidZones(stance, counter)                        → { min, max, step, zones } (the tricolour bid bar)
//   short*(c, …)                                     → the shortlist (c.short, an id array)
//   tableWindow(n, idx, rows) / lastResults(c, world, n) / newsRows(c) / trfRows(c, world, scope)
//   HUB_ROWS_MAP                                      → where each legacy hub row lives in the v2 UI

import { UI, nearestUI } from '../../ui/palette.js';
import { fmtMoney, wageBill } from '../../manager/finance.js';
import { windowAt, foreignText, MKT, MAX_SQUAD } from '../../manager/transfer.js';
import { leagueOf, leagueTable, nextUserFixture, playedRounds, ordinal, isSacked } from '../../manager/season.js';
import { asciiName } from '../../cup.js';
import { nationClub } from '../../manager/nations.js';
import { ABROAD, ABROAD_CODE } from '../../manager/prospects.js';   // U91

const C = UI;

// ---------------------------------------------------------------- frame
/** '#RRGGBB' → [r, g, b] (club kit colours). */
export function hexRGB(h) {
  const s = String(h || '').replace('#', '');
  if (s.length !== 6) return [240, 240, 240];
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
/** Two UI inks of a club's home kit (shirt, then shorts or the second shirt colour when equal). */
export function clubInks(world, clubId) {
  const k = (world?.clubById?.get(clubId) || nationClub(clubId))?.kits?.home;   // U77
  if (!k) return [C.W, C.W];
  const a = nearestUI(hexRGB(k.shirt));
  let b = nearestUI(hexRGB(k.shorts));
  if (b === a) b = nearestUI(hexRGB(k.shirt2 || k.socks || k.shorts));
  if (b === a) b = a === C.W ? C.K : C.W;
  return [a, b];
}

/** The transfer window as the top bar's pill (text ≤ 20 chars) and its tooltip. */
export function windowPill(c) {
  if (!c) return { open: false, text: 'WINDOW SHUT', tip: null };
  const win = windowAt(c);
  if (win.open) {
    const k = win.kind === 'winter' ? 'WINTER' : 'SUMMER';
    return { open: true, text: `${k} WINDOW ${win.weeksLeft} WK`, tip: [`${k} TRANSFER WINDOW`, { s: `${win.weeksLeft} WEEK${win.weeksLeft > 1 ? 'S' : ''} LEFT TO BUY AND SELL`, ink: C.BR }] };
  }
  let when = 'OPENS IN THE SUMMER';
  if (win.next?.kind === 'winter' && c.leagues) {
    const l = leagueOf(c, c.user.league), r = l ? l.weeks.findIndex((x) => x >= win.next.week) : -1;
    if (r >= 0) when = `WINTER WINDOW OPENS MD ${r + 1}`;
  }
  return { open: false, text: 'WINDOW SHUT', tip: ['TRANSFER WINDOW SHUT', { s: when, ink: C.BR }, { s: 'FREE AGENTS CAN SIGN ANY TIME', ink: C.BR }] };
}

/**
 * The frame model (frame.js drawFrame): club, season, MD, position, points, money, window, badges.
 * opts: { offers: n (inbox), expiring: n (the hub's red warning; > 0 → CONTRACTS '!'), news: unread n }.
 */
export function frameModel(c, world, opts = {}) {
  if (!c || !world) return { club: '', colours: [C.W, C.W], window: { open: false, text: 'WINDOW SHUT' }, badges: {} };
  const club = world.clubById.get(c.user.club);
  const t = leagueTable(c, world, c.user.league), pos = t.findIndex((r) => r.club === c.user.club), row = t[pos];
  const l = leagueOf(c, c.user.league), f = nextUserFixture(c);
  const bill = wageBill(c, world), bud = c.fin?.budget?.wage || 0, bal = c.fin?.bal ?? 0;
  const md = c.finished ? 'SEASON OVER' : f ? `MD ${f.round + 1}/${l.rounds.length}` : '';
  const badges = {};
  if (opts.offers) badges.offers = opts.offers;
  if (opts.talks) badges.staff = opts.talks;
  if (opts.boys) badges.scouts = opts.boys;
  if (opts.business) badges.business = '!';   // U62
  if (opts.expiring) badges.contracts = '!';
  if (world.squadOf(c.user.club).length > MAX_SQUAD) badges.squad = '!';   // U61: over the cap
  if (opts.news) badges.news = opts.news;
  return {
    club: String(club?.short || club?.name || c.user.club).toUpperCase().slice(0, 14),
    colours: clubInks(world, c.user.club),
    season: c.season, md, pos: pos >= 0 ? ordinal(pos + 1) : '', pts: row ? `${row.pts} PTS` : '',
    bal: fmtMoney(bal), trf: fmtMoney(c.fin?.budget?.transfer || 0), wages: `${fmtMoney(bill)}/${fmtMoney(bud)}`,
    window: windowPill(c), badges,
    badgeTip: [String(club?.name || '').toUpperCase(), { s: isSacked(c) ? 'SACKED' : `${c.season} - ${md}`, ink: C.BR }],
    tips: {
      bal: ['BALANCE', { s: bal < 0 ? 'IN THE RED: THE BOARD IS WATCHING' : 'CLUB MONEY IN THE BANK', ink: C.BR }],
      trf: ['TRANSFER BUDGET', { s: 'FEES AND SIGN-ON FEES COME OUT OF IT', ink: C.BR }],
      wages: ['WAGE BILL / BUDGET A MONTH', { s: bill > bud ? 'OVER THE BUDGET: NO NEW SIGNINGS' : `ROOM FOR ${fmtMoney(bud - bill)} A MONTH`, ink: bill > bud ? C.R : C.BR }],
    },
  };
}

// ---------------------------------------------------------------- market filters
export const POS_OPTS = Object.freeze(['GK', 'DF', 'MF', 'FW']);
export const AGE_OPTS = Object.freeze([
  { label: 'UNDER 21', min: null, max: 20 }, { label: 'UNDER 23', min: null, max: 22 }, { label: '24-29', min: 24, max: 29 }, { label: '30+', min: 30, max: null },
]);
export const OVR_OPTS = Object.freeze([5, 6, 7, 7.5, 8, 8.5]);
export const PRICE_OPTS = Object.freeze([
  { label: '100K', v: 1e5 }, { label: '250K', v: 2.5e5 }, { label: '500K', v: 5e5 }, { label: '1M', v: 1e6 }, { label: '2M', v: 2e6 }, { label: 'BUDGET', v: -1 },
]);
/** The v2 market's filter state (persisted in the screens' state, not in the career). */
export function marketDefaults() {
  return { pos: null, age: null, ovr: null, price: null, league: null, name: '', sort: { key: 'ovr', dir: -1 }, page: 0, sel: null, view: 'list' };
}
/**
 * League filter options: free agents, listed players, then the career's leagues.
 * leagues = [{ id, country, tier }] → [{ v, label }].
 */
export function leagueOpts(leagues) {
  return [{ v: 'free', label: 'FREE AGENTS' }, { v: 'listed', label: 'LISTED' },
    ...leagues.map((l) => ({ v: l.id, label: `${l.country} DIV ${l.tier}` })), { v: ABROAD, label: 'ABROAD' }];   // U91
}
/** Active filters as chips: [{ key, label, tip }] (removing one clears that key). */
export function chipsOf(f, leagues = []) {
  const out = [];
  if (f.pos) out.push({ key: 'pos', label: `POS ${f.pos}` });
  if (f.age != null && AGE_OPTS[f.age]) out.push({ key: 'age', label: `AGE ${AGE_OPTS[f.age].label}` });
  if (f.ovr != null) out.push({ key: 'ovr', label: `OVR ${10 * f.ovr}+` });
  if (f.price != null && PRICE_OPTS[f.price]) out.push({ key: 'price', label: PRICE_OPTS[f.price].v < 0 ? 'IN BUDGET' : `UP TO ${PRICE_OPTS[f.price].label}` });
  if (f.league) { const o = leagueOpts(leagues).find((x) => x.v === f.league); out.push({ key: 'league', label: o ? o.label : String(f.league).toUpperCase() }); }
  for (const ch of out) ch.tip = [`REMOVE FILTER ${ch.label}`];
  return out;
}

/**
 * Column sort → the search's own sort (market.js SORTS: ovr / pot / value desc, age / asking asc by
 * default; `desc` reverses). Columns the search cannot sort (name, pos, club, flag) → null: the
 * screen sorts its rows (widgets.js sortRows). dir: −1 = descending (▼), 1 = ascending (▲).
 */
const NATURAL = { ovr: -1, pot: -1, value: -1, age: 1, asking: 1, wage: -1 };
const SEARCH_KEY = { ovr: 'ovr', pot: 'pot', value: 'value', age: 'age', price: 'asking', asking: 'asking', wage: 'wage' };
export function sortOf(key, dir) {
  const k = SEARCH_KEY[key];
  if (!k) return null;
  return { sort: k, desc: (dir < 0 ? -1 : 1) !== NATURAL[k] };
}
/** market.js searchPlayers filters for the v2 state. budget = the transfer budget (PRICE "BUDGET"). */
export function searchFilters(f, { budget = 0, per = 500 } = {}) {
  const s = sortOf(f.sort?.key, f.sort?.dir) || { sort: 'ovr', desc: false };
  const out = { sort: s.sort, page: f.page | 0, per };
  if (s.desc) out.desc = true;
  if (f.pos) out.pos = f.pos;
  const a = f.age != null ? AGE_OPTS[f.age] : null;
  if (a && a.min != null) out.ageMin = a.min;
  if (a && a.max != null) out.ageMax = a.max;
  if (f.ovr != null) out.ovrMin = f.ovr;
  const pr = f.price != null ? PRICE_OPTS[f.price] : null;
  if (pr) out.priceMax = pr.v < 0 ? budget : pr.v;
  if (f.league === 'free') out.league = 'free';
  else if (f.league === 'listed') out.listedOnly = true;
  else if (f.league) out.league = f.league;
  if (f.name) out.name = String(f.name).toUpperCase();
  return out;
}

// ---------------------------------------------------------------- flags
const BLOCK_FLAG = { budget: 'BUDG', nfs: 'NFS', window: 'SHUT', full: 'FULL', gone: '-', own: '-' };
/** The foreign flag of a refused registration: FRGN (1990 limit), 3+2 (UEFA), NON-EU (Bosman). */
export function foreignFlag(reg) {
  if (!reg || reg.reason !== 'foreign') return 'FRGN';
  return reg.rule === '3+2' ? '3+2' : reg.rule === 'bosman' ? 'NON-EU' : 'FRGN';
}
const NFS_WHY = { key: 'A KEY PLAYER FOR THEM', new: 'HE ONLY JUST JOINED THEM', loan: 'HE IS OUT ON LOAN', squad: 'THEY CANNOT SPARE HIM', gk: 'THEY NEED HIM IN GOAL' };
/**
 * The flag of a search row (why he cannot be bought now, else what he is): { code, ink, tip } | null.
 * ctx = { budget, nfsWhy?(id) → sellerStance reason, ownerCode?(clubId) }.
 */
export function rowFlag(row, ctx = {}) {
  const budget = ctx.budget ?? 0;
  if (row.block) {
    if (row.block === 'foreign') {
      const t = foreignText(row.reg) || 'FOREIGN PLAYER LIMIT REACHED';
      return { code: foreignFlag(row.reg), ink: C.OR, tip: [t, { s: 'SELL A FOREIGNER TO MAKE ROOM', ink: C.BR }] };
    }
    // over budget AND not for sale: NFS is the real reason (raising the budget would not help)
    if (row.block === 'budget' && row.forSale === false) return rowFlag({ ...row, block: 'nfs' }, ctx);
    if (row.block === 'budget') return { code: 'BUDG', ink: C.R, tip: ['OVER BUDGET', { s: `ASKING ${fmtMoney(row.asking)} > BUDGET ${fmtMoney(budget)}`, ink: C.BR }, { s: 'RAISE IT: SELL OR ASK THE BOARD', ink: C.BR }] };
    if (row.block === 'nfs') { const why = ctx.nfsWhy ? ctx.nfsWhy(row.id) : null; return { code: 'NFS', ink: C.R, tip: ['NOT FOR SALE', { s: NFS_WHY[why] || 'HIS CLUB WILL NOT SELL', ink: C.BR }] }; }
    if (row.block === 'window') return { code: 'SHUT', ink: C.GR, tip: ['TRANSFER WINDOW SHUT', { s: 'FEE DEALS WAIT FOR THE NEXT WINDOW', ink: C.BR }] };
    if (row.block === 'full') return { code: 'FULL', ink: C.R, tip: [foreignText(row.reg || { ok: false, reason: 'full', max: 26 }) || 'YOUR SQUAD IS FULL', { s: 'RELEASE OR SELL A PLAYER FIRST', ink: C.BR }] };
    const code = BLOCK_FLAG[row.block];
    return code ? { code, ink: C.GR, tip: null } : null;
  }
  if (row.owner === ABROAD) return { code: ABROAD_CODE, ink: C.CY, tip: ['HE PLAYS ABROAD', { s: `HIS CLUB WANTS ${fmtMoney(row.asking)}`, ink: C.BR }, { s: 'A FIXED FEE: NO BIDDING, TERMS ONLY', ink: C.BR }] };   // U91
  if (row.retained) return { code: 'TRIB', ink: C.Y, tip: ['OUT OF CONTRACT - PRE-BOSMAN', { s: `HIS LAST CLUB ${ctx.ownerCode ? ctx.ownerCode(row.owner) : ''} GETS ${fmtMoney(row.asking)}`.replace('  ', ' '), ink: C.BR }, { s: 'A FIXED FEE: NO BIDDING, TERMS ONLY', ink: C.BR }] };
  if (row.listed === 1) return { code: 'LIST', ink: C.Y, tip: ['TRANSFER LISTED', { s: 'HIS CLUB WANTS TO SELL: LOWER PRICE', ink: C.BR }] };
  if (row.free) return { code: 'FREE', ink: C.CY, tip: ['FREE AGENT', { s: 'NO FEE: AGREE TERMS WITH HIM ANY TIME', ink: C.BR }] };
  if (row.loanable) return { code: 'LOAN', ink: C.CY, tip: ['AVAILABLE FOR LOAN', { s: 'BORROW HIM UNTIL THE SUMMER', ink: C.BR }] };
  if (row.fcls === 'assim') return { code: 'ASSIM', ink: C.GR, tip: ['ASSIMILATED FOREIGNER', { s: '5+ SEASONS IN THE COUNTRY (UEFA 3+2)', ink: C.BR }] };
  return null;
}

// ---------------------------------------------------------------- bid bar
const r5k = (x) => Math.max(MKT.priceMin, Math.round(x / MKT.priceRound) * MKT.priceRound);
/**
 * The tricolour bid bar of phase 1 from the seller's stance: red below `min` (refused), orange up to
 * the asking price (a counter), green from it (accepted; from their own counter when they made one).
 * → { min, max, step, zones: [{ to, ink, label }] } in money; the slider snaps to `step`.
 */
export function bidZones(stance, counter = null) {
  const ask = Math.max(MKT.priceMin, stance?.asking || MKT.priceMin);
  const lo = Math.max(MKT.priceMin, Math.min(stance?.min || ask, ask));
  const yes = counter ? Math.min(counter, ask) : ask;
  const step = Math.max(MKT.priceRound, r5k(ask / 40));
  const min = Math.max(MKT.priceMin, Math.floor((lo * 0.6) / step) * step);
  const max = Math.max(min + step * 4, Math.ceil((ask * 1.3) / step) * step);
  return { min, max, step, zones: [{ to: lo - 1, ink: C.R, label: 'NO' }, { to: yes - 1, ink: C.OR, label: 'COUNTER' }, { to: max, ink: C.GA, label: 'YES' }] };
}
/** Which zone a bid falls in: 'no' | 'counter' | 'yes'. */
export function bidZone(z, fee) { return fee <= z.zones[0].to ? 'no' : fee <= z.zones[1].to ? 'counter' : 'yes'; }

// ---------------------------------------------------------------- shortlist (c.short: player ids)
export const SHORT_MAX = 16;
export const shortList = (c) => (Array.isArray(c?.short) ? c.short : []);
export const shortHas = (c, id) => shortList(c).includes(id);
/** Add `id` (→ { ok, reason?: 'full'|'dup' }). */
export function shortAdd(c, id) {
  if (!c || id == null) return { ok: false, reason: 'none' };
  if (!Array.isArray(c.short)) c.short = [];
  if (c.short.includes(id)) return { ok: false, reason: 'dup' };
  if (c.short.length >= SHORT_MAX) return { ok: false, reason: 'full' };
  c.short.push(id);
  return { ok: true };
}
export function shortDel(c, id) {
  if (!Array.isArray(c?.short)) return false;
  const i = c.short.indexOf(id);
  if (i < 0) return false;
  c.short.splice(i, 1);
  if (!c.short.length) delete c.short;
  return true;
}
/** Drop the ids that are gone (retired) or now the user's (bought): returns the number dropped. */
export function shortClean(c, world) {
  const s = shortList(c);
  if (!s.length) return 0;
  const me = c.user?.club;
  const keep = s.filter((id) => { const p = world.playerById.get(id); return p && !p.retired && p.club !== me && p.loan?.from !== me; });
  const n = s.length - keep.length;
  if (n) { if (keep.length) c.short = keep; else delete c.short; }
  return n;
}

// ---------------------------------------------------------------- hub
/** First index of an `n`-row window of `total` rows that keeps row `idx` near the middle. */
export function tableWindow(total, idx, n) {
  if (total <= n) return 0;
  return Math.max(0, Math.min(total - n, idx - ((n - 1) >> 1)));
}
/** The user's last `n` league results, newest first: [{ round, opp, home, gf, ga, res: 'W'|'D'|'L' }]. */
export function lastResults(c, n = 5) {
  const l = leagueOf(c, c.user.league), me = c.user.club, out = [];
  const played = playedRounds(c);
  for (let r = Math.min(l.rounds.length, Math.max(played, 0) + 1) - 1; r >= 0 && out.length < n; r--) {
    const k = l.rounds[r].findIndex(([x, y]) => l.clubs[x] === me || l.clubs[y] === me);
    if (k < 0) continue;
    const res = l.res[r][k];
    if (!res) continue;
    const [x, y] = l.rounds[r][k], home = l.clubs[x] === me;
    const gf = res.s[home ? 0 : 1], ga = res.s[home ? 1 : 0];
    out.push({ round: r, opp: home ? l.clubs[y] : l.clubs[x], home, gf, ga, res: gf > ga ? 'W' : gf < ga ? 'L' : 'D' });
  }
  return out;
}
/** The news feed rows (newest first): [{ md, t }]. */
export function newsRows(c) { return (c?.news || []).map((n, i) => ({ i, md: n.md | 0, t: String(n.t || '') })); }

/**
 * Where every row of the legacy hub (manager-screens.js items('mgrhub')) lives in the v2 UI.
 * label → place (rail item / hub button / link). Tests check every legacy label is mapped.
 */
export const HUB_ROWS_MAP = Object.freeze({
  'PLAY MATCH': 'hub: NEXT MATCH - PLAY MATCH button',
  'WATCH MATCH': 'hub: NEXT MATCH - WATCH button',
  'SIMULATE MATCH': 'hub: NEXT MATCH - SIMULATE button',
  'SIM STYLE': 'hub: NEXT MATCH - SIM STYLE stepper',
  'SQUAD + TACTIC': 'hub: TACTIC button; rail TACTICS',
  'SEASON SUMMARY': 'hub: NEXT MATCH pane (season over) - SEASON SUMMARY button',
  'NEXT SEASON': 'hub: NEXT MATCH pane (season over) - NEXT SEASON button',
  'SQUAD STATUS': 'rail SQUAD',
  CONTRACTS: 'rail CONTRACTS (badge "!" when contracts expire); hub CONTRACTS ENDING strip',
  'TRANSFER MARKET': 'rail MARKET',
  OFFERS: 'rail OFFERS (badge = bids)',
  TRANSFERS: 'rail TRANSFERS',
  FINANCES: 'rail FINANCES; hub MONEY pane link',
  'THE BOARD': 'rail BOARD; hub THE BOARD pane link',
  'PRE-SEASON REPORT': 'hub: INBOX pane link (before the first match)',
  'LEAGUE TABLE': 'rail LEAGUE; hub league pane (click)',
  RESULTS: 'rail RESULTS; hub LAST RESULTS (click)',
  'TOP SCORERS': 'hub: league pane link SCORERS',
  NEWS: 'rail NEWS; hub INBOX pane',
  'EXPORT SAVE': 'rail SAVE - modal EXPORT',
  'SAVE AND QUIT': 'rail SAVE - modal SAVE AND QUIT',
  EXPIRE: 'hub: CONTRACTS ENDING strip RENEW button (red warning)',
});
/** The HUB_ROWS_MAP key of a legacy hub label ('OFFERS (2)' → 'OFFERS', '3 CONTRACTS EXPIRE' → 'EXPIRE'). */
export function hubRowKey(label) {
  const s = String(label);
  if (/CONTRACTS? EXPIRE/.test(s)) return 'EXPIRE';
  if (s.startsWith('SIM STYLE')) return 'SIM STYLE';
  return s.replace(/ \(\d+\)$/, '');
}

// ---------------------------------------------------------------- transfers
export const TRF_KIND = Object.freeze({ buy: 'BUY', free: 'FREE', loan: 'LOAN', sell: 'SALE', ret: 'BACK', trib: 'TRIB' });
/**
 * This season's moves for the TRANSFERS table (loan returns aside), latest first.
 * scope: 'league' (the user's league) | 'all' | 'club'.
 */
export function trfRows(c, world, scope = 'league') {
  const l = leagueOf(c, c.user.league), ul = new Set(l.clubs), u = c.user.club;
  const out = [];
  const tx = c.mkt?.tx || [];
  for (let i = 0; i < tx.length; i++) {
    const t = tx[i];
    if (t.t === 'ret') continue;
    const inL = ul.has(t.to) || ul.has(t.from), mine = t.to === u || t.from === u;
    if (scope === 'league' && !inL) continue;
    if (scope === 'club' && !mine) continue;
    const p = world.playerById.get(t.id);
    out.push({ i, id: t.id, name: p ? asciiName(p.shortAscii || p.short || p.name || '?') : '?', pos: p?.pos || '',
      from: t.from || null, to: t.to, fee: t.fee || 0, kind: TRF_KIND[t.t] || '', w: t.w | 0, mine, inL });
  }
  out.sort((a, b) => b.i - a.i);
  return out;
}
/** The user's matchday a calendar week falls in ('PRE' before the first match). */
export function mdOfWeek(c, week) {
  const l = leagueOf(c, c.user.league);
  const n = l.weeks.filter((x) => x < week).length;
  return n ? `MD${n}` : 'PRE';
}

// ---------------------------------------------------------------- U21 C: the rest of the manager
/** Short tab label of a career league: 'ENG 1'. */
export function leagueTabLabel(world, lid) {
  const ld = world?.leagueById?.get(lid);
  return ld ? `${ld.country} ${ld.tier}` : String(lid).toUpperCase();
}
/**
 * The table zone of row index `i` (0-based) of an `n`-club league: 'champ' (1st of a top flight),
 * 'up' (promotion place of a second division), 'down' (relegation place), else null.
 * ld = the league record ({ tier, promote, relegate }).
 */
export function zoneOf(i, n, ld) {
  if (!ld) return null;
  if (ld.tier === 1) {
    if (i === 0) return 'champ';
    if (i >= n - (ld.relegate || 0)) return 'down';
    return null;
  }
  if (i < (ld.promote || 0)) return 'up';
  if (ld.relegate && i >= n - ld.relegate) return 'down';
  return null;
}
/** The legend line under a league table. */
export function zoneLegend(ld) {
  if (!ld) return '';
  const wp = `${ld.winPoints ?? 2} PTS A WIN`;
  return ld.tier > 1 ? `TOP ${ld.promote || 0} GO UP - ${wp}` : `1ST: CHAMPIONS - LAST ${ld.relegate || 0} GO DOWN - ${wp}`;
}

/** FINANCES: this season's rows, signed (they add up to `net`). fin = c.fin. */
export const FIN_ROWS = Object.freeze([
  ['gate', 'GATE', 'TICKETS AT HOME MATCHES'], ['tv', 'TV', 'TV MONEY, PAID EVERY MATCHDAY'], ['comm', 'COMMERCIAL', 'SPONSORS AND SHIRTS, EVERY MATCHDAY'],
  ['prize', 'PRIZES', 'PRIZE MONEY, PROMOTION BONUS, PARACHUTE'], ['wages', 'WAGES', 'THE WAGE BILL, PAID EVERY MATCHDAY'],
  ['other', 'COSTS + OTHER', 'RUNNING COSTS, RELEASE PAY-OFFS'], ['trf', 'TRANSFERS', 'FEES IN AND OUT, SIGN-ON AND LOAN FEES'],
]);
export function finRows(fin) {
  const S = fin?.season || {};
  const rows = FIN_ROWS.map(([k, label, tip]) => ({ k, label, tip, v: Math.round(S[k] || 0) }));
  for (const [k, label, tip] of [['staff', 'STAFF', 'SCOUTS AND COACHES'], ['bank', 'BANK', 'LOANS IN, INSTALMENTS AND INTEREST OUT'], ['build', 'BUILDING', 'NEW STANDS']]) if (S[k]) rows.push({ k, label, tip, v: Math.round(S[k]) });   // U62
  return { rows, net: Math.round((S.in || 0) - (S.out || 0)), in: Math.round(S.in || 0), out: Math.round(S.out || 0) };
}
/** The finance ledger kinds in words. */
export const LEDGER_KIND = Object.freeze({ gate: 'GATE', tv: 'TV', comm: 'COMMERCIAL', wages: 'WAGES', costs: 'RUNNING COSTS', release: 'RELEASE', prize: 'PRIZE MONEY', bonus: 'PROMO BONUS', parachute: 'PARACHUTE',
  transfer: 'TRANSFER FEE', signon: 'SIGN-ON FEE', loanfee: 'LOAN FEE',
  sponsor: 'SPONSOR BONUS', loan: 'BANK LOAN', loanpay: 'LOAN PAYMENT', interest: 'INTEREST', build: 'BUILDING', owners: 'OWNERS SHARE', staff: 'STAFF' });

/**
 * The foreign players line of a squad (transfer.js foreignState + foreignLimits):
 * 1990 limit 'FOREIGN 2/3'; UEFA 3+2 'FOREIGN 2/3 - WITH ASSIM 3/5'; Bosman 'NON-EU 2/3'.
 * → { text, over }.
 */
export function foreignLine(state, lim) {
  if (!state || !lim) return { text: '', over: false };
  if (lim.rule === 'bosman') return { text: `NON-EU ${state.foreign}/${lim.foreign}`, over: state.foreign > lim.foreign };
  if (lim.rule === '3+2') {
    const tot = state.foreign + state.assim;
    return { text: `FOREIGN ${state.foreign}/${lim.foreign} - WITH ASSIM ${tot}/${lim.total}`, over: state.foreign > lim.foreign || tot > lim.total };
  }
  const n = state.foreign + state.assim;
  return { text: `FOREIGN ${n}/${lim.total}`, over: n > lim.total };
}

/** The board's mood line → [text, 'bad' | 'good' | 'ok']. */
export function boardMood(b) {
  const conf = Math.round(b?.conf ?? 0);
  if ((b?.warn | 0) >= 2) return ['FINAL WARNING: RESULTS MUST IMPROVE', 'bad'];
  if ((b?.warn | 0) === 1 || conf < 40) return ['THE BOARD IS CONCERNED', 'bad'];
  if (conf >= 65) return ['YOU HAVE THE FULL BACKING OF THE BOARD', 'good'];
  return ['THE BOARD IS WATCHING CLOSELY', 'ok'];
}
/** The career's past seasons + the current one (sacked or summary) for the BOARD / SACKED tables. */
export function careerRows(c) {
  const rows = (c?.history || []).map((h) => ({ ...h }));
  if (c?.board?.sacked) {
    const at = c.sackedAt || (c.summary ? { pos: c.summary.user.pos, pts: c.summary.user.pts } : {});
    if (!rows.length || rows[rows.length - 1].season !== c.season) rows.push({ season: c.season, league: c.user.league, pos: at.pos, pts: at.pts, verdict: 'sacked' });
  }
  return rows;
}

/** A renewal offer as a share of what he asks (%). */
export const offerPct = (wage, demand) => Math.round((wage / Math.max(1, demand)) * 100);

/** The legacy screens the v2 manager screens replace (U21 C) and where each legacy action lives. */
export const C_SCREENS_MAP = Object.freeze({
  mgr: { 'CONTINUE CAREER': 'entry: CONTINUE button (saved career card)', 'NEW CAREER': 'entry: NEW CAREER button', 'IMPORT SAVE': 'entry: IMPORT SAVE button', BACK: 'entry: BACK button / ESC' },
  mgrleave: { 'RENEW CONTRACTS': 'leave: RENEW CONTRACTS button; row click', 'LET THEM GO - NEXT SEASON': 'leave: LET THEM GO button (danger modal)', BACK: 'leave: BACK button / ESC' },
  mgrplayer: { 'WAGE OFFER': 'contracts pane: WAGE stepper', 'CONTRACT LENGTH': 'contracts pane: YEARS stepper', 'MAKE THE OFFER': 'contracts pane: MAKE OFFER button; row menu RENEW',
    'RELEASE PLAYER': 'contracts pane: RELEASE button (danger modal); row menu', 'CONFIRM RELEASE': 'release modal: RELEASE', CANCEL: 'release modal: CANCEL',
    'TRANSFER LIST': 'contracts pane: TRANSFER LIST toggle; row menu', 'LOAN LIST': 'contracts pane: LOAN LIST toggle; row menu', BACK: 'contracts: ESC / rail' },
  mgrresults: { CONTINUE: 'results: CONTINUE button' },
  mgrend: { 'NEXT SEASON': 'end: NEXT SEASON button', HUB: 'end: HUB button', CONTINUE: 'end (sacked): CONTINUE button' },
  mgrreport: { CONTINUE: 'report: CONTINUE button' },
  mgrsacked: { 'NEW CAREER': 'sacked: NEW CAREER button', 'MAIN MENU': 'sacked: MAIN MENU button' },
});
/** FINANCES chart: the ledger's net per matchday, oldest first: [{ md, net }] (log = c.fin.log, newest first). */
export function netByMd(log) {
  const m = new Map();
  for (let i = (log || []).length - 1; i >= 0; i--) { const e = log[i]; const k = e.md | 0; m.set(k, (m.get(k) || 0) + (Math.round(e.amt) || 0)); }
  return [...m.entries()].map(([md, net]) => ({ md, net })).sort((a, b) => a.md - b.md);
}
