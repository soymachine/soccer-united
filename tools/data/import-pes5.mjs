#!/usr/bin/env node
// import-pes5.mjs — International Cup round: rebuild data/teams.json from the
// PES-5-era (2005/06) national squads in tools/data/pes5-squads.json.
//
// Source format (one record per nation): { id, name (es), region EUR|SAM|NCA|AFR|ASI,
// formation, kit: { home|away: { shirt, shorts, socks, trim } }, players: 23 ×
// [name, pos, num, spd, sht, pas, dri, def, sta, gk] } on a 40..99 scale; the first 11
// are the starters in slot order LEFT → RIGHT per line (GK, back line, midfield, attack),
// then 12 subs (the original 5 + 7 more from the real 2004–08 squads, appended so the
// first 16 and their looks stay as they were).
// Player names are deliberately altered spellings of the real 2005/06 players
// (user decision, see DECISIONS.md D-CUP-1); ratings follow their real level.
//
// Output: the teams.json v2 schema (docs/research/teams.md) plus `region` per team.
//   • Teams already shipped (24 codes) keep their researched kits, gk, wiki and tier is recomputed.
//   • Starters are re-ordered RIGHT → LEFT per line (formation slot order) and get the
//     slot's role (vocabulary GK RB CB LB RM CM LM ST); 4-3-1-2 maps to 4-4-2.
//   • Stats: s(v) = clamp(round(1 + 9·((v − 30)/69)^1.2), 1, 10) (40→2, 60→4, 75→6, 85→8, 99→10). Outfield keeping = 1.
//     positioning / vision / heading are derived (formulas below); looks are sampled
//     deterministically from per-nation weights (fnv1a + mulberry32).
//
//   node tools/data/import-pes5.mjs           write data/teams.json
//   node tools/data/import-pes5.mjs --check   exit 1 if data/teams.json differs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const imp = (p) => import(pathToFileURL(path.join(ROOT, p)).href);
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const { fnv1aString } = await imp('src/engine/math/hash.js');
const { rand } = await imp('src/engine/math/prng.js');

const SRC = readJson('tools/data/pes5-squads.json');
const OLD = readJson('data/teams.json');
const FORMS = readJson('data/formations.json').formations;

const NAMES = {
  ESP: ['Spain', 'SPAIN'], ITA: ['Italy', 'ITALY'], FRA: ['France', 'FRANCE'], ENG: ['England', 'ENGLAND'],
  GER: ['Germany', 'GERMANY'], NED: ['Holland', 'HOLLAND'], POR: ['Portugal', 'PORTUGAL'],
  CZE: ['Czech Republic', 'CZECH REP'], SWE: ['Sweden', 'SWEDEN'], DEN: ['Denmark', 'DENMARK'],
  GRE: ['Greece', 'GREECE'], CRO: ['Croatia', 'CROATIA'], TUR: ['Turkey', 'TURKEY'], UKR: ['Ukraine', 'UKRAINE'],
  RUS: ['Russia', 'RUSSIA'], SCG: ['Serbia & Montenegro', 'SERBIA'], SUI: ['Switzerland', 'SWISS'],
  POL: ['Poland', 'POLAND'], IRL: ['Ireland', 'IRELAND'], NOR: ['Norway', 'NORWAY'], BEL: ['Belgium', 'BELGIUM'],
  SCO: ['Scotland', 'SCOTLAND'], ROU: ['Romania', 'ROMANIA'], AUT: ['Austria', 'AUSTRIA'],
  BUL: ['Bulgaria', 'BULGARIA'], WAL: ['Wales', 'WALES'], SVK: ['Slovakia', 'SLOVAKIA'],
  NIR: ['Northern Ireland', 'N.IRELAND'], FIN: ['Finland', 'FINLAND'], SVN: ['Slovenia', 'SLOVENIA'],
  BRA: ['Brazil', 'BRAZIL'], ARG: ['Argentina', 'ARGENTINA'], MEX: ['Mexico', 'MEXICO'], USA: ['USA', 'USA'],
  ECU: ['Ecuador', 'ECUADOR'], PAR: ['Paraguay', 'PARAGUAY'], URU: ['Uruguay', 'URUGUAY'],
  CRC: ['Costa Rica', 'C. RICA'], COL: ['Colombia', 'COLOMBIA'], CHI: ['Chile', 'CHILE'], PER: ['Peru', 'PERU'],
  CMR: ['Cameroon', 'CAMEROON'], CIV: ['Ivory Coast', 'IVORY C.'], NGA: ['Nigeria', 'NIGERIA'],
  SEN: ['Senegal', 'SENEGAL'], TUN: ['Tunisia', 'TUNISIA'], GHA: ['Ghana', 'GHANA'], JPN: ['Japan', 'JAPAN'],
  KOR: ['South Korea', 'S.KOREA'], IRN: ['Iran', 'IRAN'], KSA: ['Saudi Arabia', 'SAUDI'],
  AUS: ['Australia', 'AUSTRALIA'], CHN: ['China', 'CHINA'],
};
const WIKI = (name) => `https://en.wikipedia.org/wiki/${name.replace(/ & /g, '_and_').replace(/ /g, '_')}_national_football_team`;

// ---- looks: per-nation families ------------------------------------------------------------
const FAMILY = {
  nordic: ['SWE', 'DEN', 'NOR', 'FIN'], celtic: ['SCO', 'IRL', 'WAL', 'NIR'],
  light: ['GER', 'CZE', 'SUI', 'POL', 'AUT', 'RUS', 'UKR', 'SVK', 'SVN', 'BEL', 'CRO', 'SCG', 'ROU', 'BUL', 'AUS'],
  mixedLight: ['ENG', 'NED', 'USA'], mixedFr: ['FRA'],
  latin: ['ESP', 'ITA', 'POR', 'GRE', 'TUR', 'ARG', 'URU', 'CHI', 'MEX', 'PAR'],
  latinDark: ['ECU', 'COL', 'PER', 'CRC'], brazil: ['BRA'],
  african: ['CMR', 'CIV', 'NGA', 'SEN', 'GHA'], mena: ['TUN', 'IRN', 'KSA'], asian: ['JPN', 'KOR', 'CHN'],
};
const famOf = (code) => Object.keys(FAMILY).find((f) => FAMILY[f].includes(code)) ?? 'light';
const SKIN_W = {
  nordic: [9, 1, 0, 0, 0.3], celtic: [9, 1, 0, 0, 0.2], light: [7, 2, 0.5, 0.3, 0.4], mixedLight: [5, 1, 0.5, 1, 1.5],
  mixedFr: [3, 1, 1, 2, 3], latin: [3, 5, 1.5, 0.4, 0.2], latinDark: [1, 3, 3, 2, 1.5], brazil: [1, 3, 2, 2, 2],
  african: [0, 0, 0.5, 3, 6], mena: [1, 4, 3, 0.5, 0], asian: [1, 6, 1, 0, 0],
};
const HAIR_W = {
  nordic: { blond: 5, brown: 3, darkbrown: 1, red: 0.5 }, celtic: { brown: 3, darkbrown: 2, red: 2, blond: 1, black: 1 },
  light: { brown: 4, darkbrown: 3, blond: 2, black: 1.5 }, mixedLight: { brown: 3, darkbrown: 3, blond: 2, black: 2 },
  latin: { black: 5, darkbrown: 4, brown: 1 },
};
// a few well-known looks (by altered name): bald heads and long hair
const LOOK_OVERRIDE = [
  [/Zidan|Barthe|Collin|Gallardo|Roberto Carl|Cafú|Ronaldo$|Ronaldou|Huth|Stam|Makel|Bergkam|Lampar|Juninho|Kahn|Seedor/i, { hairStyle: 'bald' }],
  [/Puyol|Pirl|Sorí|Del Pier|Ibrahimovi|Larss|Totti|Camoranes|Nedvedd|Davidz|Ljungb|Jank|Kluiv/i, { hairStyle: 'long' }],
];

function pick(r, weights) {
  const ent = Array.isArray(weights) ? weights.map((w, i) => [i, w]) : Object.entries(weights);
  const tot = ent.reduce((a, [, w]) => a + w, 0);
  let x = r * tot;
  for (const [k, w] of ent) { if ((x -= w) < 0) return k; }
  return ent[ent.length - 1][0];
}

function lookOf(code, name, role) {
  const st = { rngState: fnv1aString(`look:${code}:${name}`) }, r = () => rand(st);
  const fam = famOf(code);
  const skin = +pick(r(), SKIN_W[fam]);
  let hairColor = skin >= 3 || fam === 'asian' || fam === 'mena' || fam === 'african' ? 'black'
    : pick(r(), HAIR_W[fam] ?? HAIR_W.light);
  let hairStyle = skin >= 3 ? pick(r(), { short: 4, bald: 2, afro: 1.5, curly: 2.5 })
    : pick(r(), { short: 6.5, long: 1.6, curly: 1, bald: 0.5, ponytail: 0.3 });
  for (const [re, o] of LOOK_OVERRIDE) if (re.test(name)) hairStyle = o.hairStyle;
  if (hairStyle === 'bald') hairColor = 'none';
  else if (hairColor === 'none') hairColor = 'black';
  const hr = r(), tall = role === 'GK' || role === 'CB' ? 0.65 : role === 'ST' ? 0.35 : role === 'CM' ? 0.2 : 0.1;
  const height = hr < tall ? 2 : hr < tall + 0.25 + (role === 'RM' || role === 'LM' ? 0.2 : 0) ? 0 : 1;
  const facialHair = r() < (fam === 'mena' || fam === 'latin' ? 0.3 : 0.15);
  return { skin, hairColor, hairStyle, height, facialHair };
}

// ---- roles, slots ---------------------------------------------------------------------------
const ROLE_OF_TAG = { GK: 'GK', RB: 'RB', RWB: 'RB', LB: 'LB', LWB: 'LB', CB: 'CB', RCB: 'CB', LCB: 'CB',
  RM: 'RM', RW: 'RM', LM: 'LM', LW: 'LM', CM: 'CM', RCM: 'CM', LCM: 'CM', DM: 'CM', AM: 'CM', ST: 'ST', CF: 'ST' };
const POS_OF_SRC = { GK: 'GK', LB: 'DF', RB: 'DF', CB: 'DF', LM: 'MF', RM: 'MF', CM: 'MF', DM: 'MF', AM: 'MF', LW: 'FW', RW: 'FW', ST: 'FW' };
const ROLE_OF_SRC = { GK: 'GK', LB: 'LB', RB: 'RB', CB: 'CB', LM: 'LM', RM: 'RM', CM: 'CM', DM: 'CM', AM: 'CM', LW: 'LM', RW: 'RM', ST: 'ST' };

/** Source starters (left → right) → 11 in formation slot order (right → left per line). */
function slotOrder(form, xi) {
  const gk = xi[0], rest = xi.slice(1);
  if (form === '4-3-1-2') { // diamond → flat 4-4-2: RM = right CM, CM = DM, CM = AM, LM = left CM
    const [lcm, dm, rcm, am] = rest.slice(4, 8);
    return { form: '4-4-2', xi: [gk, ...rest.slice(0, 4).reverse(), rcm, dm, am, lcm, ...rest.slice(8).reverse()] };
  }
  const lines = { '4-4-2': [4, 4, 2], '4-3-3': [4, 3, 3], '4-5-1': [4, 5, 1], '3-5-2': [3, 5, 2], '4-2-3-1': [4, 2, 3, 1] }[form];
  if (!lines) throw new Error(`formation ${form}`);
  const out = [gk];
  let i = 0;
  for (const n of lines) { out.push(...rest.slice(i, i + n).reverse()); i += n; }
  return { form, xi: out };
}

// ---- stats ------------------------------------------------------------------------------------
const s10 = (v) => Math.max(1, Math.min(10, Math.round(10 * (1 + 9 * Math.max(0, (v - 30) / 69) ** 1.2)) / 10));
const c10 = (v) => Math.max(1, Math.min(10, Math.round(10 * v) / 10));

function playerOf(code, src, role, pos, starter, look) {
  const [name, , num, spd, sht, pas, dri, def, sta, gk] = src;
  const S = { speed: s10(spd), shooting: s10(sht), passing: s10(pas), tackling: s10(def), dribbling: s10(dri), endurance: s10(sta) };
  const isGK = pos === 'GK';
  const keeping = isGK ? s10(gk) : 1;
  const hAdj = (look.height - 1) * 1.2;
  const positioning = isGK ? c10(keeping - 0.5)
    : pos === 'DF' ? c10(0.75 * S.tackling + 0.15 * S.passing + 1)
      : pos === 'MF' ? c10(0.35 * S.tackling + 0.4 * S.passing + 0.25 * S.shooting + 0.6)
        : c10(0.65 * S.shooting + 0.2 * S.speed + 1.2);
  const vision = isGK ? c10(0.6 * S.passing + 1) : c10(0.75 * S.passing + 0.25 * S.dribbling + (pos === 'MF' ? 0.6 : 0.1));
  const heading = isGK ? 3 : c10((role === 'CB' ? 0.55 * S.tackling + 3 : role === 'ST' ? 0.5 * S.shooting + 2.5 : 0.35 * (S.tackling + S.shooting) / 2 + 3) + hAdj);
  const surname = name.replace(/^[A-ZÁÉÍÓÚÑ]\.\s*/, '').trim();
  const short = surname.toUpperCase().slice(0, 12);
  const shortAscii = short.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z .'-]/g, '');
  return {
    num, name, short, shortAscii, pos, role, starter,
    speed: S.speed, shooting: isGK ? Math.min(S.shooting, 4) : S.shooting, passing: S.passing, tackling: isGK ? Math.min(S.tackling, 5) : S.tackling,
    keeping, endurance: S.endurance, positioning, vision, heading, dribbling: isGK ? 3 : S.dribbling, look,
  };
}

// ---- kits -------------------------------------------------------------------------------------
const q12hex = (h) => '#' + [1, 3, 5].map((i) => { const n = Math.round(parseInt(h.slice(i, i + 2), 16) / 16); return (16 * Math.min(15, n)).toString(16).padStart(2, '0'); }).join('').toUpperCase();
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const nearestName = (h) => {
  const c = rgb(h);
  let best = null, bd = Infinity;
  for (const p of OLD.kitPalette) { const d = rgb(p.hex).reduce((a, v, i) => a + (v - c[i]) ** 2, 0); if (d < bd) { bd = d; best = p.name; } }
  return best;
};
function kitOf(k, note) {
  const shirt = k.shirt.toUpperCase(), shirt2 = k.trim.toUpperCase(), shorts = k.shorts.toUpperCase(), socks = k.socks.toUpperCase();
  const q12 = { shirt: q12hex(shirt), shirt2: q12hex(shirt2), shorts: q12hex(shorts), socks: q12hex(socks) };
  const kit16 = Object.fromEntries(Object.entries(q12).map(([f, h]) => [f, nearestName(h)]));
  return { pattern: 'plain', shirt, shirt2, shorts, socks, src: 'pes5-era', note, q12, kit16 };
}
function gkOf(home) {
  const greenish = (h) => { const [r, g, b] = rgb(h); return g > r + 40 && g > b + 20; };
  const shirt = greenish(home.shirt) || greenish(home.shorts) ? '#E0D020' : '#30A030';
  return { shirt, q12: shirt, kit16: nearestName(shirt), shorts: '#000000', socks: shirt, alt: '#909090', src: 'game-choice' };
}

// ---- build ------------------------------------------------------------------------------------
const strength = (t) => { const s = t.players.slice(0, 11).filter((p) => p[1] !== 'GK'); return s.reduce((a, p) => a + (p[3] + p[4] + p[5] + p[6] + p[7] + p[8]) / 6, 0) / s.length * 0.9 + t.players[0][9] * 0.1; };
const ranked = [...SRC].sort((a, b) => strength(b) - strength(a)).map((t) => t.id);
const tierOf = (id) => { const r = ranked.indexOf(id); return r < 10 ? 1 : r < 30 ? 2 : 3; };
const oldBy = new Map(OLD.teams.map((t) => [t.code, t]));

const teams = SRC.map((t) => {
  const [name, short] = NAMES[t.id];
  const { form, xi } = slotOrder(t.formation, t.players.slice(0, 11));
  const slots = FORMS[form].slots;
  const starters = xi.map((p, k) => {
    const role = ROLE_OF_TAG[slots[k].tag], pos = slots[k].role;
    return playerOf(t.id, p, role, pos, true, lookOf(t.id, p[0], role));
  });
  const subs = t.players.slice(11).map((p) => {
    const role = ROLE_OF_SRC[p[1]], pos = POS_OF_SRC[p[1]];
    return playerOf(t.id, p, role, pos, false, lookOf(t.id, p[0], role));
  });
  const old = oldBy.get(t.id);
  const kits = old ? old.kits : { home: kitOf(t.kit.home, 'home, PES5-era colours'), away: kitOf(t.kit.away, 'away, PES5-era colours') };
  return {
    code: t.id, name, short, tier: tierOf(t.id), region: t.region, wiki: old?.wiki ?? WIKI(name),
    kits, gk: old ? old.gk : gkOf(t.kit.home), formation: form, players: [...starters, ...subs],
  };
});
// shipped teams first (keeps their order in pickers), then the new ones by strength
const order = (t) => (oldBy.has(t.code) ? OLD.teams.findIndex((o) => o.code === t.code) : 100 + ranked.indexOf(t.code));
teams.sort((a, b) => order(a) - order(b));

const out = {
  version: 3, // v2 = invented squads; v3 = PES-5-era squads (cup round)
  generated: 'tools/data/import-pes5.mjs',
  notes: 'See docs/research/teams.md for schema. International Cup round: PES-5-era (2005/06) national squads with altered player names and ratings scaled from their real level (tools/data/import-pes5.mjs, source tools/data/pes5-squads.json). `region` (EUR SAM NCA AFR ASI) drives the cup draw.',
  gkCandidates: OLD.gkCandidates, kitPalette: OLD.kitPalette, teams,
};
const text = JSON.stringify(out, null, 1) + '\n';
const file = path.join(ROOT, 'data/teams.json');
if (process.argv.includes('--check')) {
  const cur = fs.readFileSync(file, 'utf8');
  const same = JSON.stringify({ ...JSON.parse(cur), version: 0 }) === JSON.stringify({ ...out, version: 0 });
  console.log(same ? 'teams.json up to date' : 'teams.json differs');
  process.exit(same ? 0 : 1);
}
fs.writeFileSync(file, text);
console.log(`wrote ${teams.length} teams`);
for (const tier of [1, 2, 3]) {
  const of = teams.filter((t) => t.tier === tier).flatMap((t) => t.players.filter((p) => p.pos !== 'GK'));
  const keys = ['speed', 'shooting', 'passing', 'tackling', 'endurance', 'positioning', 'vision', 'heading', 'dribbling'];
  console.log(`tier ${tier} (${teams.filter((t) => t.tier === tier).map((t) => t.code).join(' ')})`, keys.map((k) => `${k.slice(0, 3)} ${(of.reduce((a, p) => a + p[k], 0) / of.length).toFixed(1)}`).join(' '));
}
