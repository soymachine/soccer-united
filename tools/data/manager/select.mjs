// select.mjs — U61: who is in a club's first team, who is in its reserves, who is left out (pure functions).
//
// The M1 build shipped everybody a source linked to the club that season (up to 35 a club): reserve-team
// players with 0 league games were in the first team, and one man could be there twice (once from the English
// season page without a link or a birth date, once from the native page). Now:
//   mergeDuplicates(records)            → one record per person inside a club
//   selectSquad(records, { year })      → { first, reserves, out } with
//     first     every player with ≥ 1 league game that season (no more than SELECT.max = 26: the fewest games
//               go first, never below 2 keepers and the line minimums), then, only up to SELECT.fill = 22,
//               the others by evidence: career table (games a season at the club), season squad list with
//               0 games, undated spells, Wikidata alone
//     reserves  the players without a game (and the cut ones) who are young enough, ≤ SELECT.reserves
import { fold } from './wikitext.mjs';
import { splitName } from './names.mjs';

export const SELECT = Object.freeze({ max: 26, fill: 22, rate: 4, reserves: 8, reserveAge: 22, min: Object.freeze({ GK: 2, DF: 5, MF: 5, FW: 3 }) });

const yearOf = (d) => (d ? parseInt(String(d).slice(0, 4), 10) || null : null);
const cleanName = (r) => (r.name ?? r.title ?? '').replace(/^(fr|de|it|es|wd):/, '').replace(/\s*\(.*\)$/, '').trim();
/** { first, sur } folded; a one-word name is a surname. */
export function nameParts(r) {
  const { first, surname } = splitName(cleanName(r));
  return { first: fold(first ?? '').replace(/\./g, '').trim(), sur: fold(surname ?? '').trim() };
}
/** Could two first names be the same man's ('' = unknown, 'm' = an initial, 'gio' ~ 'giovanni')? */
function firstFits(a, b) {
  if (!a || !b || a === b) return true;
  const x = a.split(' ')[0], y = b.split(' ')[0];
  return x.startsWith(y) || y.startsWith(x);
}
const known = (r) => !!(r.birthDate || r.qid);
/** Same person? (two records of ONE club and season) */
export function samePerson(a, b) {
  if (a.qid && b.qid) return a.qid === b.qid;
  const x = nameParts(a), y = nameParts(b);
  if (!x.sur || !y.sur) return false;
  if (a.birthDate && b.birthDate) {
    if (a.birthDate !== b.birthDate) return false;
    // the same birthday at one club: the same man unless both full names differ (twins)
    return firstFits(x.first, y.first) || x.sur !== y.sur;
  }
  if (known(a) && known(b) && a.title && b.title && a.title !== b.title) return false;
  if (a.pos && b.pos && (a.pos === 'GK') !== (b.pos === 'GK')) return false;
  if (x.sur === y.sur) return firstFits(x.first, y.first);
  // 'Ruben Sosa' (surname Sosa) vs 'Sosa Ardaiz'; a one-word nickname equal to a word of the other name
  const wx = `${x.first} ${x.sur}`.trim().split(' '), wy = `${y.first} ${y.sur}`.trim().split(' ');
  if (wx.length === 1 && wx[0].length > 3) return wy.includes(wx[0]);
  if (wy.length === 1 && wy[0].length > 3) return wx.includes(wy[0]);
  return false;
}
/** How much is known about a record (the better one keeps its name and key). */
const weight = (r) => (r.qid ? 4 : 0) + (r.birthDate ? 4 : 0) + (r.title ? 2 : 0) + (r.member === 'season' ? 1 : 0) + (r.spell ? 1 : 0);
function mergeTwo(a, b) {
  const [m, o] = weight(a) >= weight(b) ? [a, b] : [b, a];
  const out = { ...m, src: { ...m.src } };
  for (const k of ['birthDate', 'pos', 'heightCm', 'foot', 'nat', 'national', 'qid', 'title', 'spell']) if (out[k] == null && o[k] != null) { out[k] = o[k]; if (o.src?.[k]) out.src[k] = o.src[k]; }
  if (o.apps != null && (out.apps == null || o.apps > out.apps)) { out.apps = o.apps; out.goals = o.goals ?? out.goals; out.src.apps = o.src?.apps ?? 'season'; }
  if (o.sure) out.sure = true;
  if (o.member === 'season') out.member = 'season';
  return out;
}
/**
 * A birth date that no player of the season can have (older than 43 or younger than 15) = the source linked another
 * person's article (a father, a namesake). A man of the season's list keeps his list facts and loses the article's;
 * a man known only from that article never was in the squad.
 */
export function sanitize(records, year) {
  return records.flatMap((r) => {
    const y = yearOf(r.birthDate);
    if (!y || (year - y >= 15 && year - y <= 43)) return [r];
    if (r.member !== 'season') return [];
    return [{ ...r, birthDate: null, qid: null, national: null, heightCm: null, spell: null, foot: null, title: null, name: r.name ?? r.title }];
  });
}
/**
 * One record per person: a record without birth date and id is merged into the known one of the same name
 * (exactly one candidate; with several, the one with the same number of games, else it stays apart).
 */
export function mergeDuplicates(records, year = null) {
  const out = [];
  const sorted = (year ? sanitize(records, year) : records).map((r, i) => [r, i]).sort((A, B) => weight(B[0]) - weight(A[0]) || A[1] - B[1]);
  for (const [r, i] of sorted) {
    const hits = out.filter((q) => samePerson(q.r, r));
    const h = hits.length > 1 ? hits.find((q) => q.r.apps != null && q.r.apps === r.apps) ?? null : hits[0] ?? null;
    if (h) { h.r = mergeTwo(h.r, r); h.i = Math.min(h.i, i); } else out.push({ r, i });
  }
  return out.sort((a, b) => a.i - b.i).map((q) => q.r);
}

/** League games a season at the club from the career table (null without one). */
export function spellRate(r) {
  const s = r.spell;
  if (!s || s.caps == null) return null;
  const from = s.years?.from ?? null, to = s.years?.to ?? null;
  const seasons = from == null ? 1 : Math.max(1, (to ?? from + 1) - from);
  return s.caps / seasons;
}

export function selectSquad(records, { year = 1990 } = {}) {
  const S = SELECT;
  // a source that gives games to most of its players is trusted for the ones without a number too
  const onPage = records.filter((r) => r.member === 'season');
  const counted = onPage.some((r) => r.apps > 0) && onPage.filter((r) => r.apps != null).length >= 0.6 * onPage.length;
  const ageOf = (r) => { const y = yearOf(r.birthDate); return y ? year - y : null; };
  /** evidence 0..: the order in which players without a counted game fill the squad */
  const evid = (r) => {
    const rate = spellRate(r);
    if (r.sure && rate != null) return 20 + Math.min(40, rate) + (r.member === 'season' ? 1 : 0);   // career table over the whole season
    if (r.member === 'season') return 18 + Math.min(1, (ageOf(r) ?? 20) / 40);
    if (r.sure) return r.member === 'wikidata' ? 8 : 12;
    return (r.member === 'wikidata' ? 0 : 3) + Math.min(2, (rate ?? 0) / 20);
  };
  const played = records.filter((r) => r.apps > 0).sort((a, b) => b.apps - a.apps || evid(b) - evid(a) || (a.key < b.key ? -1 : 1));
  // without counts on the page: its list, but only who played for the club by his career table (≥ SELECT.rate league
  // games a season); the rest of the list only fills
  const rest = records.filter((r) => !(r.apps > 0)).sort((a, b) => evid(b) - evid(a) || (a.key < b.key ? -1 : 1));
  const listed = counted ? [] : rest.filter((r) => r.member === 'season' && (spellRate(r) ?? 0) >= S.rate);
  let first = [...played, ...listed];
  const n = (pos) => first.filter((r) => r.pos === pos).length;
  const cut = [];
  while (first.length > S.max) {
    // the last one (fewest games) whose line stays over the minimum
    let k = first.length - 1;
    while (k > 0 && first[k].pos && n(first[k].pos) <= S.min[first[k].pos]) k--;
    cut.push(first.splice(k, 1)[0]);
  }
  const pool = [...rest.filter((r) => !first.includes(r) && !cut.includes(r))];
  const take = (test) => { const i = pool.findIndex(test); if (i < 0) return false; first.push(pool.splice(i, 1)[0]); return true; };
  // line minimums first (a second keeper seldom played), then up to 22
  for (const pos of ['GK', 'DF', 'MF', 'FW']) {
    while (n(pos) < S.min[pos] && (first.length < S.max) && take((r) => r.pos === pos)) { /* one more */ }
    // a full squad short in a line: the least used man of a line with players to spare makes room
    while (n(pos) < S.min[pos] && first.length >= S.max) {
      let k = first.length - 1;
      while (k >= 0 && first[k].pos && n(first[k].pos) <= S.min[first[k].pos] + 1) k--;
      if (k < 0) break;
      cut.push(first.splice(k, 1)[0]);
      if (!take((r) => r.pos === pos)) break;   // nobody known: the build fills the line
    }
  }
  while (first.length < S.fill && take((r) => !(counted && r.member === 'season' && r.apps == null && !r.birthDate && !r.qid))) { /* one more */ }
  // reserves: on the season page without a game, or cut, and young (an unknown age counts as young)
  const reserves = [];
  for (const r of [...cut, ...pool]) {
    if (reserves.length >= S.reserves) break;
    const age = ageOf(r);
    if (age != null ? age > S.reserveAge || age < 15 : !(r.member === 'season')) continue;
    // off the season's list only his own football article counts (the other sources mixed in the club's handball section and namesake clubs)
    if (r.member !== 'season' && !(r.sure && r.member === 'article')) continue;
    reserves.push(r);
  }
  const inR = new Set(reserves);
  return { first, reserves, out: [...cut, ...pool].filter((r) => !inR.has(r)), counted };
}
