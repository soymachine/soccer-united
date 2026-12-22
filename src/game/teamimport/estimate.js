// U6 (D-U6-game-7): attribute estimation for imported (real) squads. Wikipedia has no ratings,
// so the ten 0..10 attributes are estimated from what a squad list does carry: position, caps,
// goals, age at the tournament, club (a small strength table + strong-league bonus) and the
// team's overall strength (option). Deterministic: a name hash, never Math.random. The output
// is a starting point the user edits in the squad screen / CSV, not a claim about real players.

export const ATTRS = Object.freeze(['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling']);

/** FNV-1a 32-bit of a string (deterministic jitter / looks). */
export function hash32(s) {
  let h = 0x811c9dc5;
  const str = String(s);
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
const unit = (s) => hash32(s) / 4294967296;                 // [0, 1)

export function fold(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

// Club strength 0..1: a short list of historically big clubs (any era) + strong leagues.
const BIG = [
  [1.0, ['real madrid', 'barcelona', 'bayern', 'juventus', 'ac milan', 'milan', 'manchester united', 'liverpool', 'manchester city', 'internazionale', 'inter milan', 'inter']],
  [0.9, ['paris saint germain', 'psg', 'chelsea', 'arsenal', 'atletico madrid', 'borussia dortmund', 'ajax', 'napoli', 'roma', 'benfica', 'porto', 'boca juniors', 'river plate', 'flamengo', 'santos', 'sao paulo', 'tottenham', 'hamburger sv', 'hamburg', 'marseille', 'olympique de marseille']],
  [0.8, ['lazio', 'fiorentina', 'sampdoria', 'torino', 'valencia', 'sevilla', 'athletic bilbao', 'real sociedad', 'psv', 'psv eindhoven', 'feyenoord', 'anderlecht', 'sporting cp', 'sporting', 'celtic', 'rangers', 'dynamo kyiv', 'dynamo kiev', 'steaua bucuresti', 'red star belgrade', 'crvena zvezda', 'galatasaray', 'fenerbahce', 'bayer leverkusen', 'rb leipzig', 'werder bremen', 'cologne', 'koln', 'stuttgart', 'monaco', 'lyon', 'bordeaux', 'palmeiras', 'corinthians', 'gremio', 'internacional', 'independiente', 'penarol', 'nacional', 'everton', 'aston villa', 'newcastle united', 'nottingham forest', 'leeds united', 'atalanta', 'verona', 'zenit']],
];
const STRONG_LEAGUE = new Set(['ENG', 'ESP', 'ITA', 'GER', 'FRG', 'FRA', 'ENGLAND', 'SPAIN', 'ITALY', 'GERMANY', 'WEST GERMANY', 'FRANCE']);
const MID_LEAGUE = new Set(['NED', 'POR', 'BEL', 'BRA', 'ARG', 'TUR', 'SCO', 'NETHERLANDS', 'PORTUGAL', 'BELGIUM', 'BRAZIL', 'ARGENTINA', 'TURKEY', 'SCOTLAND', 'USA', 'MEX', 'MEXICO', 'KSA', 'SAU', 'RUS', 'URS', 'SOVIET UNION']);

/** Club strength 0..1 from the club name and its country (Wikipedia's clubnat). */
export function clubStrength(club, clubnat) {
  const c = fold(club);
  if (!c) return 0.45;
  for (const [v, list] of BIG) for (const n of list) if (c === n || c.startsWith(n + ' ') || c.endsWith(' ' + n) || (n.length > 6 && c.includes(n))) return v;
  const nat = String(clubnat ?? '').toUpperCase();
  if (STRONG_LEAGUE.has(nat)) return 0.68;
  if (MID_LEAGUE.has(nat)) return 0.55;
  return 0.45;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Age at the reference date, or null. */
export function ageAt(birth, year) {
  if (!birth?.y) return null;
  const ref = birth.ref ?? (year ? { y: year, m: 6, d: 1 } : null);
  if (!ref) return null;
  let a = ref.y - birth.y;
  if (ref.m < birth.m || (ref.m === birth.m && ref.d < birth.d)) a--;
  return a > 14 && a < 50 ? a : null;
}

// position profiles: offsets from the player's base level (≈ 3..9)
const PROFILE = {
  GK: { speed: -1.5, shooting: -5, passing: -2, tackling: -3, keeping: 1, endurance: -1, positioning: 0.5, vision: -1.5, heading: -3, dribbling: -4 },
  DF: { speed: -0.3, shooting: -2.2, passing: -0.8, tackling: 1, keeping: -99, endurance: 0, positioning: 0.6, vision: -1, heading: 0.8, dribbling: -1.5 },
  MF: { speed: 0, shooting: -0.7, passing: 1, tackling: -0.6, keeping: -99, endurance: 0.6, positioning: 0, vision: 0.8, heading: -1, dribbling: 0.3 },
  FW: { speed: 0.6, shooting: 1, passing: -0.4, tackling: -2.6, keeping: -99, endurance: -0.3, positioning: 0.3, vision: -0.2, heading: 0.3, dribbling: 0.6 },
};

/**
 * Ten attributes 1..10 (one decimal since U65; keeping 1 for outfield players) for one parsed player.
 * ctx: { year, team (0..1 overall strength, default 0.6), maxCaps (squad max, for scaling) }.
 * Returns { attrs, q } with q the player's 0..1 quality estimate.
 */
export function estimateAttrs(p, ctx = {}) {
  const pos = PROFILE[p.pos] ? p.pos : 'MF';
  const team = clamp(ctx.team ?? 0.6, 0, 1);
  const age = ageAt(p.birth, ctx.year);
  const capsRef = Math.max(30, (ctx.maxCaps ?? 60) * 0.7);
  const caps = clamp((p.caps ?? 10) / capsRef, 0, 1);
  const club = clubStrength(p.club, p.clubnat);
  const ageQ = age === null ? 0.7 : age < 21 ? 0.45 : age < 24 ? 0.7 : age <= 30 ? 1 : age <= 33 ? 0.8 : 0.55;
  const q = clamp(0.32 * caps + 0.28 * club + 0.28 * team + 0.12 * ageQ, 0, 1);
  const base = 2.8 + 6.2 * q;                                // 2.8 .. 9
  const out = {};
  const prof = PROFILE[pos];
  const gpc = (p.goals ?? 0) / Math.max(1, p.caps ?? 1);
  for (const k of ATTRS) {
    let v = base + prof[k] + (unit(`${p.name}|${k}`) - 0.5) * 1.6;
    if (k === 'speed' && age !== null) v -= clamp(age - 29, 0, 8) * 0.35 - clamp(25 - age, 0, 6) * 0.15;
    if (k === 'endurance' && age !== null) v -= clamp(age - 31, 0, 8) * 0.3;
    if ((k === 'positioning' || k === 'vision') && age !== null) v += clamp(age - 26, -4, 6) * 0.12;
    if (k === 'shooting' && pos !== 'GK' && p.goals !== null && p.goals !== undefined) v += clamp(gpc / 0.45, 0, 1) * 2 - 0.4;
    out[k] = k === 'keeping' && pos !== 'GK' ? 1 : clamp(Math.round(10 * v) / 10, 1, 10);
  }
  return { attrs: out, q };
}

/** Squad-level strength 0..1 (mean quality of the best 11 by caps) — sets the team tier. */
export function squadStrength(qs) {
  const s = qs.slice().sort((a, b) => b - a).slice(0, 11);
  return s.length ? s.reduce((a, b) => a + b, 0) / s.length : 0.5;
}

const FORM_ORDER_MODERN = ['4-2-3-1', '4-3-3', '4-4-2', '3-5-2', '5-3-2', '4-5-1'];
const FORM_ORDER_CLASSIC = ['4-4-2', '4-3-3', '3-5-2', '5-3-2', '4-5-1', '4-2-3-1'];

/**
 * A formation the squad can field: the first of an era-ordered list whose DF/MF/FW counts the
 * squad covers. formations: { name: { DF, MF, FW } } (from data/formations.json); year optional.
 */
export function guessFormation(players, formations, year) {
  const n = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const p of players) if (n[p.pos] !== undefined) n[p.pos]++;
  const order = year && year >= 2008 ? FORM_ORDER_MODERN : FORM_ORDER_CLASSIC;
  const names = [...order.filter((f) => formations[f]), ...Object.keys(formations).filter((f) => !order.includes(f))];
  for (const f of names) {
    const c = formations[f];
    if (n.GK >= 1 && n.DF >= c.DF && n.MF >= c.MF && n.FW >= c.FW) return f;
  }
  return '4-4-2';
}

const HAIR_C = ['black', 'black', 'darkbrown', 'darkbrown', 'brown', 'brown', 'blond', 'black', 'darkbrown', 'red'];
const HAIR_S = ['short', 'short', 'short', 'short', 'curly', 'long', 'long', 'bald', 'ponytail', 'afro'];
/** Procedural look (game rendering data, deterministic per name). */
export function lookFor(name) {
  const h = hash32(`look|${name}`);
  const skin = [0, 0, 0, 1, 1, 1, 2, 3, 4, 2][h % 10];
  const hairStyle = HAIR_S[(h >>> 4) % 10];
  return {
    skin,
    hairColor: hairStyle === 'bald' ? 'none' : skin >= 3 ? 'black' : HAIR_C[(h >>> 8) % 10],
    hairStyle: hairStyle === 'afro' && skin < 2 ? 'curly' : hairStyle,
    height: [0, 1, 1, 1, 2, 2][(h >>> 12) % 6],
    facialHair: ((h >>> 16) % 7) === 0,
  };
}
