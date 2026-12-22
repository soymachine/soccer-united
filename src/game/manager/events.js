// manager/events.js — U21 E-MGR: historical rule events by season (docs/design/MANAGER-EVENTS.md §1).
// One table of { id, year, leagues, set, news }: `year` = the first season the rule applies (1991 =
// 1991–92), `leagues` = the club countries it applies to ('all' or a list), `set` = the rule keys it
// changes. The rules of a season are the base (1990–91) folded with every event of that year or
// earlier, so a career started in any year gets the right rules (never "events seen").
//
//   EVENTS                      the frozen table
//   BASE_RULES                  the 1990–91 rules (winPoints null = the league's own leagues.json value)
//   rulesFor(year, country, { winPoints? }) → { foreignRule: 'limit'|'3+2'|'bosman', backPass, winPoints, bosman, maxSubs }
//   eventsAt(year)              → the events that start that year (news at NEXT SEASON)
//   newsFor(ev, country?)       → the news line of an event for a career in `country` (null when it does not apply)
//   bosmanYear()                → the first season of the Bosman ruling (1995)
//   EU_NATS / isEU(nat)         → the European Union of 1995 in the data's nationality codes
//
// Pure: imports nothing from the manager (contracts.js / transfer.js import it: no cycle).

const all = 'all';

/** The table (sorted by year). News lines: uppercase ASCII, ≤ 52 characters. */
export const EVENTS = Object.freeze([
  { id: 'uefa32', year: 1991, leagues: all, set: { foreignRule: '3+2' }, news: 'NEW RULE: 3 FOREIGNERS + 2 ASSIMILATED (UEFA 3+2)' },
  { id: 'eurogroups', year: 1991, leagues: all, set: { euro: 'g2' }, news: 'CONTINENTAL CUP: TWO GROUPS OF FOUR BEFORE THE FINAL' },   // U65 (cups.js FORMATS)
  { id: 'backpass', year: 1992, leagues: all, set: { backPass: true }, news: "NEW RULE: KEEPERS CAN'T HANDLE A BACK PASS" },
  { id: 'eurosemis', year: 1993, leagues: all, set: { euro: 'g2s' }, news: 'CONTINENTAL CUP: SEMI-FINALS AFTER THE TWO GROUPS' },
  { id: 'eurofour', year: 1994, leagues: all, set: { euro: 'g4' }, news: 'CONTINENTAL CUP: FOUR GROUPS, THEN QUARTER-FINALS' },
  { id: 'pts3-ita-fra', year: 1994, leagues: ['ITA', 'FRA'], set: { winPoints: 3 }, news: 'NEW RULE: 3 POINTS FOR A WIN' },
  { id: 'pts3-esp-ger', year: 1995, leagues: ['ESP', 'GER'], set: { winPoints: 3 }, news: 'NEW RULE: 3 POINTS FOR A WIN' },
  { id: 'bosman', year: 1995, leagues: all, set: { bosman: true, foreignRule: 'bosman' }, news: 'BOSMAN RULING: EU PLAYERS NOT FOREIGN, FREE MOVES' },
  { id: 'pts3-euro', year: 1995, leagues: all, set: { euroWin: 3 }, news: '3 POINTS FOR A WIN IN THE EUROPEAN GROUPS' },
  { id: 'subs3', year: 1995, leagues: all, set: { maxSubs: 3 }, news: 'NEW RULE: 3 SUBSTITUTES A MATCH' },
].map((e) => Object.freeze({ ...e, leagues: e.leagues === all ? all : Object.freeze(e.leagues.slice()), set: Object.freeze({ ...e.set }) })));

/** The 1990–91 rules. winPoints null = the league's leagues.json value (England 3, the others 2). */
export const BASE_RULES = Object.freeze({ foreignRule: 'limit', backPass: false, winPoints: null, bosman: false, maxSubs: 2, euro: 'ko2', euroWin: 2 });

/** Country names for a country-restricted news line ("ITALY AND FRANCE: …" when the career is elsewhere). */
const COUNTRY = { ENG: 'ENGLAND', ESP: 'SPAIN', ITA: 'ITALY', GER: 'GERMANY', FRA: 'FRANCE' };

/**
 * The European Union of 1995 (the 15 member states) in the data's `nat` codes: the United Kingdom is
 * ENG / SCO / WAL / NIR, Germany GER. FIN, GRE and LUX have no player in the 1990 data but are listed.
 */
export const EU_NATS = Object.freeze(['AUT', 'BEL', 'DEN', 'ENG', 'ESP', 'FIN', 'FRA', 'GER', 'GRE', 'IRL', 'ITA', 'LUX', 'NED', 'NIR', 'POR', 'SCO', 'SWE', 'WAL']);
const EU = new Set(EU_NATS);
export const isEU = (nat) => EU.has(nat);

const applies = (ev, country) => ev.leagues === all || (country != null && ev.leagues.includes(country));

/** The rules of season `year` for a club / league in `country`. `winPoints` = the league's base value. */
export function rulesFor(year, country, { winPoints = null } = {}) {
  const r = { ...BASE_RULES };
  for (const ev of EVENTS) {
    if (ev.year > (year | 0)) break;
    if (applies(ev, country)) Object.assign(r, ev.set);
  }
  if (r.winPoints == null) r.winPoints = winPoints ?? (country === 'ENG' ? 3 : 2);
  return r;
}

/** The events that start in `year`. */
export const eventsAt = (year) => EVENTS.filter((e) => e.year === (year | 0));

/**
 * The news line of `ev` for a career whose league is in `country`: the table's line when the event
 * applies there; a country-restricted event elsewhere names its countries ("ITALY AND FRANCE: 3
 * POINTS FOR A WIN"); null when `country` is not given and the event is restricted.
 */
export function newsFor(ev, country = null) {
  if (applies(ev, country)) return ev.news;
  if (country == null && ev.leagues !== all) return null;
  const names = ev.leagues.map((k) => COUNTRY[k] || k);
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} AND ${names[names.length - 1]}` : names[0];
  return `${who}: ${ev.news.replace(/^NEW RULE: /, '')}`.slice(0, 52);
}

/** The first season of the Bosman ruling. */
export function bosmanYear() {
  const e = EVENTS.find((x) => x.set.bosman);
  return e ? e.year : Infinity;
}

// ---------------------------------------------------------------- U62: TV money (careers with a business)
/** TV money by season: [first year, factor], the last one reached counts. */
export const TV_DEALS = Object.freeze({
  ENG: [[1992, 1.4], [1997, 1.8]], ITA: [[1993, 1.25], [1997, 1.5]], ESP: [[1993, 1.2], [1997, 1.6]],
  GER: [[1992, 1.2], [1997, 1.4]], FRA: [[1993, 1.15], [1997, 1.35]],
});
export function tvFactor(year, country) {
  let f = 1;
  for (const [y, k] of TV_DEALS[country] || []) if (year >= y) f = k;
  return f;
}
