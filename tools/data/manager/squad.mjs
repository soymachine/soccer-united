// squad.mjs — U17/M1 squad validation, gap filling with generated players, synthetic second divisions,
// and the small deterministic helpers (foot, height, looks, nationality codes) the build shares.
// Pure functions: every random choice comes from a mulberry32 stream seeded by fnv1a of a stable key.
import { rng32, fnv1a, genName } from './names.mjs';
import { attrsFrom, potentialOf, potentialShown } from './ratings.mjs';
import { fold } from './wikitext.mjs';

export const RULES = { min: 18, max: 26, minGK: 2, minDF: 5, minMF: 5, minFW: 3 };
/** Fill target: a playable 90s squad (3 GK when the squad reaches 24). */
export const TARGET = { total: 22, GK: 2, DF: 7, MF: 7, FW: 4 };

/** → { ok, issues[], counts } for a squad [{ pos }]. */
export function validateSquad(players, rules = RULES) {
  const counts = { GK: 0, DF: 0, MF: 0, FW: 0, total: players.length };
  for (const p of players) if (counts[p.pos] != null) counts[p.pos]++;
  const issues = [];
  if (counts.total < rules.min) issues.push(`players ${counts.total} < ${rules.min}`);
  if (counts.total > rules.max) issues.push(`players ${counts.total} > ${rules.max}`);
  if (counts.GK < rules.minGK) issues.push(`GK ${counts.GK} < ${rules.minGK}`);
  if (counts.DF < rules.minDF) issues.push(`DF ${counts.DF} < ${rules.minDF}`);
  if (counts.MF < rules.minMF) issues.push(`MF ${counts.MF} < ${rules.minMF}`);
  if (counts.FW < rules.minFW) issues.push(`FW ${counts.FW} < ${rules.minFW}`);
  if (players.some((p) => !['GK', 'DF', 'MF', 'FW'].includes(p.pos))) issues.push('player without position');
  return { ok: issues.length === 0, issues, counts };
}

/** Positions to generate so the squad meets TARGET: per-position minimums first, then the largest relative deficit. */
export function fillPlan(players, target = TARGET) {
  const c = { GK: 0, DF: 0, MF: 0, FW: 0 };
  for (const p of players) if (c[p.pos] != null) c[p.pos]++;
  const plan = [];
  for (const pos of ['GK', 'DF', 'MF', 'FW']) while (c[pos] < target[pos]) { plan.push(pos); c[pos]++; }
  let total = players.length + plan.length;
  while (total < target.total) {
    const pos = ['DF', 'MF', 'FW', 'GK'].sort((a, b) => c[a] / target[a] - c[b] / target[b])[0];
    plan.push(pos); c[pos]++; total++;
  }
  return plan;
}

const HEIGHT_MEAN = { GK: 186, DF: 182, MF: 177, FW: 179 };
export function genHeight(pos, r) { return Math.round(HEIGHT_MEAN[pos] + (r() + r() + r() - 1.5) * 7); }
export function genFoot(r) { const x = r(); return x < 0.78 ? 'R' : x < 0.96 ? 'L' : 'B'; }

// ---- looks (same families and weights as tools/data/import-pes5.mjs) -------------------------------------------
const FAMILY = {
  nordic: ['SWE', 'DEN', 'NOR', 'FIN', 'ISL'], celtic: ['SCO', 'IRL', 'WAL', 'NIR'],
  light: ['GER', 'CZE', 'TCH', 'SUI', 'POL', 'AUT', 'URS', 'RUS', 'UKR', 'SVK', 'SVN', 'BEL', 'CRO', 'YUG', 'SRB', 'ROU', 'BUL', 'HUN', 'AUS', 'GDR'],
  mixedLight: ['ENG', 'NED', 'USA'], mixedFr: ['FRA'],
  latin: ['ESP', 'ITA', 'POR', 'GRE', 'TUR', 'ARG', 'URU', 'CHI', 'MEX', 'PAR', 'ISR'],
  latinDark: ['ECU', 'COL', 'PER', 'CRC'], brazil: ['BRA'],
  african: ['CMR', 'CIV', 'NGA', 'SEN', 'GHA', 'ZAI', 'MLI', 'ZIM', 'JAM', 'TRI', 'SKN', 'MSR', 'GUI', 'TOG', 'ZAM', 'LBR'], mena: ['TUN', 'ALG', 'MAR', 'IRN', 'KSA', 'EGY'], asian: ['JPN', 'KOR', 'CHN'],
};
const famOf = (code) => Object.keys(FAMILY).find((f) => FAMILY[f].includes(code)) ?? 'light';
const SKIN_W = {
  nordic: [9, 1, 0, 0, 0.3], celtic: [9, 1, 0, 0, 0.2], light: [7, 2, 0.5, 0.3, 0.4], mixedLight: [6, 1, 0.5, 0.8, 1.2],
  mixedFr: [4, 1.5, 1, 1.5, 2], latin: [3, 5, 1.5, 0.4, 0.2], latinDark: [1, 3, 3, 2, 1.5], brazil: [1, 3, 2, 2, 2],
  african: [0, 0, 0.5, 3, 6], mena: [1, 4, 3, 0.5, 0], asian: [1, 6, 1, 0, 0],
};
const HAIR_W = {
  nordic: { blond: 5, brown: 3, darkbrown: 1, red: 0.5 }, celtic: { brown: 3, darkbrown: 2, red: 2, blond: 1, black: 1 },
  light: { brown: 4, darkbrown: 3, blond: 2, black: 1.5 }, mixedLight: { brown: 3, darkbrown: 3, blond: 2, black: 2 },
  latin: { black: 5, darkbrown: 4, brown: 1 },
};
function pick(r, weights) {
  const ent = Array.isArray(weights) ? weights.map((w, i) => [i, w]) : Object.entries(weights);
  const tot = ent.reduce((a, [, w]) => a + w, 0);
  let x = r * tot;
  for (const [k, w] of ent) { if ((x -= w) < 0) return k; }
  return ent[ent.length - 1][0];
}
/** Look record (same shape as data/teams.json players[].look). 90s: more long hair and moustaches. */
export function lookOf(nat, seedKey, heightCm) {
  const r = rng32(fnv1a(`look:${seedKey}`));
  const fam = famOf(nat);
  const skin = +pick(r(), SKIN_W[fam]);
  let hairColor = skin >= 3 || fam === 'asian' || fam === 'mena' || fam === 'african' ? 'black' : pick(r(), HAIR_W[fam] ?? HAIR_W.light);
  const hairStyle = skin >= 3 ? pick(r(), { short: 4, bald: 1.5, afro: 2, curly: 2.5 }) : pick(r(), { short: 5, long: 2.5, curly: 1.5, bald: 0.5, ponytail: 0.3 });
  if (hairStyle === 'bald') hairColor = 'none';
  const height = heightCm == null ? 1 : heightCm < 175 ? 0 : heightCm < 185 ? 1 : 2;
  const facialHair = r() < (fam === 'mena' || fam === 'latin' ? 0.35 : 0.22);
  return { skin, hairColor, hairStyle, height, facialHair };
}

// ---- nationality ---------------------------------------------------------------------------------------------
const NAT_LABEL = {
  england: 'ENG', scotland: 'SCO', wales: 'WAL', 'northern ireland': 'NIR', 'republic of ireland': 'IRL', ireland: 'IRL',
  'united kingdom': 'ENG', france: 'FRA', spain: 'ESP', italy: 'ITA', germany: 'GER', 'west germany': 'GER', 'east germany': 'GDR',
  netherlands: 'NED', holland: 'NED', belgium: 'BEL', portugal: 'POR', denmark: 'DEN', sweden: 'SWE', norway: 'NOR', finland: 'FIN',
  iceland: 'ISL', austria: 'AUT', switzerland: 'SUI', poland: 'POL', czechoslovakia: 'TCH', 'czech republic': 'CZE', czechia: 'CZE',
  slovakia: 'SVK', hungary: 'HUN', romania: 'ROU', bulgaria: 'BUL', yugoslavia: 'YUG', 'sfr yugoslavia': 'YUG', serbia: 'SRB',
  croatia: 'CRO', slovenia: 'SVN', 'bosnia and herzegovina': 'BIH', 'north macedonia': 'MKD', montenegro: 'MNE', greece: 'GRE',
  turkey: 'TUR', 'soviet union': 'URS', russia: 'RUS', ukraine: 'UKR', georgia: 'GEO', israel: 'ISR', malta: 'MLT', cyprus: 'CYP',
  brazil: 'BRA', argentina: 'ARG', uruguay: 'URU', paraguay: 'PAR', chile: 'CHI', colombia: 'COL', peru: 'PER', ecuador: 'ECU',
  mexico: 'MEX', 'united states': 'USA', 'united states of america': 'USA', canada: 'CAN', 'costa rica': 'CRC', jamaica: 'JAM',
  'trinidad and tobago': 'TRI', 'saint kitts and nevis': 'SKN', montserrat: 'MSR', australia: 'AUS', 'new zealand': 'NZL',
  cameroon: 'CMR', nigeria: 'NGA', ghana: 'GHA', senegal: 'SEN', 'ivory coast': 'CIV', "côte d'ivoire": 'CIV', mali: 'MLI', zaire: 'ZAI',
  'dr congo': 'ZAI', 'democratic republic of the congo': 'ZAI', zimbabwe: 'ZIM', zambia: 'ZAM', algeria: 'ALG', morocco: 'MAR', tunisia: 'TUN',
  egypt: 'EGY', guinea: 'GUI', togo: 'TOG', liberia: 'LBR', 'south africa': 'RSA', japan: 'JPN', 'south korea': 'KOR', china: 'CHN', iran: 'IRN',
  'cape verde': 'CPV', angola: 'ANG', 'burkina faso': 'BFA', gabon: 'GAB', martinique: 'FRA', guadeloupe: 'FRA', reunion: 'FRA', 'french guiana': 'FRA',
};
const NAT_CODE_ALIAS = { IRE: 'IRL', FRG: 'GER', RFT: 'GER', SOV: 'URS', SUN: 'URS', HOL: 'NED', OLA: 'NED', SPA: 'ESP', JUG: 'YUG', CEC: 'TCH', DAN: 'DEN', SVE: 'SWE', SVI: 'SUI', GBR: 'ENG', RDT: 'GDR', BUL: 'BUL' };
/** 'ENG' | 'England' | 'England national football team' | 'Republic of Ireland' → 3-letter code | null. */
export function natCode(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (/^[A-Z]{3}$/.test(s)) return NAT_CODE_ALIAS[s] ?? s;
  const k = fold(s.replace(/national (football|under|association).*$/i, '').replace(/\bteam\b/i, '')).trim();
  return NAT_LABEL[k] ?? NAT_LABEL[fold(s)] ?? null;
}

// ---- generated players -----------------------------------------------------------------------------------------
/**
 * One generated player. `level` = target overall (float), `nat` code, `avoid` (Set of folded real surnames).
 * Returns the shipped record (without id/club, which the build assigns).
 */
export function genPlayer({ seedKey, pos, nat, level, year = 1990, avoid = null, taken = null }) {
  const r = rng32(fnv1a(`gen:${seedKey}`));
  let nm = genName(nat, r);
  for (let k = 0; avoid && k < 20 && avoid.has(fold(nm.short)); k++) nm = genName(nat, r);
  // U61: nobody twice in a club (a stream of its own: the other facts of the player do not move)
  if (taken) {
    const q = rng32(fnv1a(`name:${seedKey}`));
    for (let k = 0; k < 60 && (taken.has(fold(nm.name)) || (k && avoid?.has(fold(nm.short)))); k++) nm = genName(nat, q);
    taken.add(fold(nm.name));
  }
  const age = 18 + Math.floor((r() + r()) * 8.5); // 18..34, peak ~26
  const heightCm = genHeight(pos, r);
  const O = Math.max(2, Math.min(9, level + (r() - 0.5) * 1.6));
  const attrs = attrsFrom(O, pos, seedKey, { heightCm, age });
  const m = 1 + Math.floor(r() * 12), d = 1 + Math.floor(r() * 28);
  return {
    name: nm.name, short: nm.short, shortAscii: nm.shortAscii, nat, birth: `${year - age}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    pos, foot: genFoot(r), heightCm, attrs, potential: potentialShown(attrs, pos, potentialOf(O, age, 0) - O),   // U65: on the scale of the overall
    look: lookOf(nat, seedKey, heightCm),
    src: { member: 'gen', birth: 'gen', pos: 'gen', height: 'gen', apps: 'none', nat: 'gen', foot: 'gen' }, synthetic: true,
  };
}

// ---- synthetic clubs ------------------------------------------------------------------------------------------
// classic two/three-colour club combinations (12-bit friendly hex), picked per synthetic club
export const KIT_COMBOS = [
  ['#F00000', '#FFFFFF', '#F00000', 'plain'], ['#2050C0', '#FFFFFF', '#2050C0', 'plain'], ['#FFFFFF', '#000000', '#FFFFFF', 'plain'],
  ['#F0E000', '#000000', '#F0E000', 'plain'], ['#00A040', '#FFFFFF', '#00A040', 'plain'], ['#901020', '#70B0F0', '#70B0F0', 'plain'],
  ['#102050', '#FFFFFF', '#102050', 'plain'], ['#F06020', '#000000', '#F06020', 'plain'], ['#70B0F0', '#FFFFFF', '#70B0F0', 'plain'],
  ['#F00000', '#000000', '#000000', 'vstripes'], ['#2050C0', '#2050C0', '#2050C0', 'vstripes'], ['#FFFFFF', '#000000', '#000000', 'vstripes'],
  ['#F0B000', '#102050', '#F0B000', 'plain'], ['#6030A0', '#FFFFFF', '#6030A0', 'plain'], ['#000000', '#000000', '#000000', 'plain'],
  ['#F00000', '#F00000', '#FFFFFF', 'sleeves'], ['#2050C0', '#FFFFFF', '#FFFFFF', 'hoops'], ['#006030', '#FFFFFF', '#006030', 'hoops'],
  ['#FFFFFF', '#2050C0', '#2050C0', 'plain'], ['#F00000', '#2050C0', '#F00000', 'halves'], ['#90E070', '#000000', '#000000', 'plain'],
  ['#FFFFFF', '#F00000', '#F00000', 'sash'], ['#000000', '#FFFFFF', '#000000', 'vstripes'], ['#F0E000', '#2050C0', '#2050C0', 'plain'],
];
const SECOND = { '#F00000': '#FFFFFF', '#2050C0': '#FFFFFF', '#FFFFFF': '#000000', '#F0E000': '#000000', '#00A040': '#FFFFFF', '#901020': '#70B0F0',
  '#102050': '#FFFFFF', '#F06020': '#000000', '#70B0F0': '#FFFFFF', '#F0B000': '#000000', '#6030A0': '#FFFFFF', '#000000': '#FFFFFF', '#90E070': '#000000', '#006030': '#FFFFFF' };
const AWAY = [['#FFFFFF', '#000000', '#FFFFFF'], ['#000000', '#000000', '#000000'], ['#F0E000', '#2050C0', '#F0E000'], ['#2050C0', '#2050C0', '#2050C0'], ['#F00000', '#F00000', '#F00000']];

export function kitFromCombo([shirt, shorts, socks, pattern], second) {
  return { pattern, shirt, shirt2: second ?? SECOND[shirt] ?? '#FFFFFF', shorts, socks };
}
/** Home + away kits for a synthetic club (away chosen to differ from home shirt). */
export function synthKits(r) {
  const home = kitFromCombo(KIT_COMBOS[Math.floor(r() * KIT_COMBOS.length)]);
  const aw = AWAY.filter((a) => a[0] !== home.shirt);
  const a = aw[Math.floor(r() * aw.length)];
  return { home, away: kitFromCombo([a[0], a[1], a[2], 'plain']) };
}

/**
 * Synthetic second division: one club per city (in the given order, after a seeded shuffle), 22-man squads
 * with lower ratings (club level 3.4..4.4 by a seeded strength order).
 */
export function genSecondDivision({ country, leagueId, cities, count, year = 1990, avoid = null }) {
  const r = rng32(fnv1a(`div2:${leagueId}:${year}`));
  const pool = [...cities];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const chosen = pool.slice(0, count);
  const clubs = chosen.map((city, i) => {
    const level = 4.4 - (1.0 * i) / Math.max(1, count - 1);
    const id = `${country.toLowerCase()}-${slug(city)}`;
    const kr = rng32(fnv1a(`kit:${id}`));
    const plan = fillPlan([], TARGET), taken = new Set();
    const players = plan.map((pos, k) => genPlayer({ seedKey: `${id}:${k}`, pos, nat: foreignPick(country, kr), level, year, avoid, taken }));
    return { id, league: leagueId, name: city, short: shortOf(city), nameSource: 'synthetic', country, kits: synthKits(kr),
      reputation: Math.max(1, Math.round(level - 1.5)), synthetic: true, level, players };
  });
  return clubs;
}
/** Mostly home nationality; ~6 % foreigners in a synthetic second division squad. */
function foreignPick(country, r) {
  const x = r();
  if (x > 0.06) return country;
  const F = { ENG: ['SCO', 'IRL', 'WAL'], FRA: ['CMR', 'SEN', 'YUG'], ESP: ['ARG', 'URU', 'POR'], ITA: ['BRA', 'ARG', 'YUG'], GER: ['AUT', 'POL', 'YUG'] }[country] ?? ['ENG'];
  return F[Math.floor(r() * F.length)];
}

export const slug = (s) => fold(s).replace(/\s+/g, '-');
export const shortOf = (s) => s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z .'-]/g, '').slice(0, 10).trim();
