// manager/names.js — U19 M3: invented names and generated players at runtime (youth intake).
// Port of tools/data/manager/names.mjs (NAME_BANKS / genName), squad.mjs (lookOf, genHeight,
// genFoot, fillPlan) and ratings.mjs (attrsFrom): the same banks and formulas, seeded with
// src/engine/math/prng.js (rand + seedFrom on string keys). Names are invented combinations
// of generic given names and common-pattern surnames (never real players). Pure: no DOM,
// no Math.random, no clock.
//
//   genName(nat, h)                     → { name, short, shortAscii }   (h = PRNG holder { rngState })
//   lookOf(nat, seedKey, heightCm)      → look record (data/teams.json shape)
//   attrsFrom(O, pos, seedKey, opts)    → { speed, …, dribbling } ints 1..10 (ratings.mjs formula)
//   fillPlan(players, target?)          → positions to add so a squad meets TARGET
//   genPlayer({ seedKey, pos, nat, level, age, year, potential? }) → players.json-shaped record
//                                         (no id / club / contract / value: the caller adds them)
//   ATTRS, TARGET, attrMean(a, pos), POS_OFFSET

import { rand, seedFrom } from '../../engine/math/prng.js';

export const ATTRS = Object.freeze(['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling']);
/** The M1 fill rule (tools/data/manager/squad.mjs TARGET). */
export const TARGET = Object.freeze({ total: 22, GK: 2, DF: 7, MF: 7, FW: 4 });
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rng = (key) => { const h = { rngState: seedFrom(key) }; return () => rand(h); };

// ---- invented names (tools/data/manager/names.mjs) -------------------------------------------
export const NAME_BANKS = {
  ENG: { first: ['Gary', 'Steve', 'Paul', 'Mark', 'Lee', 'Dean', 'Tony', 'Kevin', 'Neil', 'Darren', 'Ian', 'Carl', 'Wayne', 'Craig', 'Russell', 'Jason', 'Andy', 'Nigel', 'Trevor', 'Barry'],
    sur: ['Hollins', 'Pattley', 'Burridge', 'Thwaite', 'Cotterell', 'Ashby', 'Mellor', 'Pickering', 'Rudge', 'Hulme', 'Fenwick', 'Stobart', 'Kettley', 'Brannigan', 'Wardle', 'Cuthbert', 'Pilling', 'Sowerby', 'Tranter', 'Dobbs', 'Harker', 'Lightfoot', 'Bramall', 'Oldroyd', 'Copley', 'Mossop', 'Tunstall', 'Greaves', 'Ruddock', 'Plumley'] },
  FRA: { first: ['Thierry', 'Pascal', 'Laurent', 'Philippe', 'Didier', 'Éric', 'Franck', 'Stéphane', 'Olivier', 'Jean-Luc', 'Bruno', 'Patrick', 'Christophe', 'Yannick', 'Sylvain', 'Fabrice', 'Gilles', 'Hervé', 'Lionel', 'Serge'],
    sur: ['Dubreuil', 'Marchand', 'Lefébure', 'Castagne', 'Rouvière', 'Delattre', 'Monier', 'Barthélemy', 'Pujade', 'Guérard', 'Lacombe', 'Fournel', 'Chabrol', 'Vauclin', 'Tessier', 'Ducasse', 'Brisson', 'Lemarié', 'Peyrol', 'Gaudin', 'Rivière', 'Cazenave', 'Hamelin', 'Jourdan', 'Morvan', 'Sabatier', 'Vidalie', 'Courtois', 'Laborde', 'Mérel'] },
  ESP: { first: ['José', 'Juan', 'Francisco', 'Miguel', 'Luis', 'Carlos', 'Javier', 'Manuel', 'Antonio', 'Jesús', 'Rafael', 'Andrés', 'Alberto', 'Fernando', 'Iñaki', 'Jordi', 'Pedro', 'Ángel', 'Julio', 'Óscar'],
    sur: ['Garrido', 'Montoya', 'Lozano', 'Arrieta', 'Cuevas', 'Salcedo', 'Barrera', 'Mendívil', 'Ibarra', 'Quintana', 'Robledo', 'Valverde', 'Olmedo', 'Aranda', 'Echeverri', 'Casares', 'Bermejo', 'Rubio', 'Zubeldia', 'Herrero', 'Pastor', 'Morales', 'Ugarte', 'Vidal', 'Toral', 'Nieto', 'Lasarte', 'Ocaña', 'Pineda', 'Segura'] },
  ITA: { first: ['Marco', 'Luca', 'Giuseppe', 'Roberto', 'Massimo', 'Stefano', 'Paolo', 'Fabio', 'Andrea', 'Giovanni', 'Alessandro', 'Davide', 'Salvatore', 'Antonio', 'Franco', 'Daniele', 'Mauro', 'Sergio', 'Claudio', 'Pietro'],
    sur: ['Bellotti', 'Carrara', 'Ferrandi', 'Lombardo', 'Marchetti', 'Pagliuca', 'Rinaldi', 'Sartori', 'Testoni', 'Vianello', 'Zanetti', 'Fumagalli', 'Brambilla', 'Colombo', 'Donati', 'Galimberti', 'Morandi', 'Orlandini', 'Pellegrino', 'Ruggeri', 'Santoro', 'Tavella', 'Ugolini', 'Valsecchi', 'Barone', 'Caruso', 'De Santis', 'Esposito', 'Gentile', 'Mancuso'] },
  GER: { first: ['Thomas', 'Michael', 'Andreas', 'Stefan', 'Frank', 'Jürgen', 'Uwe', 'Ralf', 'Dirk', 'Holger', 'Markus', 'Jörg', 'Matthias', 'Olaf', 'Bernd', 'Klaus', 'Peter', 'Torsten', 'Rainer', 'Sven'],
    sur: ['Brückner', 'Dietz', 'Engelhardt', 'Fröhlich', 'Gerlach', 'Hagedorn', 'Kessler', 'Lindner', 'Mertens', 'Nowak', 'Oberle', 'Pfeiffer', 'Reinhardt', 'Schäfer', 'Thiele', 'Ullmann', 'Vogt', 'Wendland', 'Zimmer', 'Albrecht', 'Bäumer', 'Dreher', 'Fiedler', 'Hartung', 'Kranz', 'Lorenz', 'Möller', 'Rademacher', 'Sauer', 'Wolters'] },
  SCO: { first: ['Alan', 'Stuart', 'Gordon', 'Murray', 'Ally', 'Graeme', 'Derek', 'Euan'], sur: ['McAllan', 'Strachan', 'Baird', 'Rennie', 'McKinlay', 'Dunbar', 'Galbraith', 'Ross'] },
  IRL: { first: ['Liam', 'Seán', 'Ronan', 'Declan', 'Niall', 'Ciarán', 'Brendan', 'Eamon'], sur: ['Brennan', 'Quinlan', 'Doherty', 'Moran', 'Gallagher', 'Kinsella', 'Hegarty', 'Nolan'] },
  NED: { first: ['Erik', 'Johan', 'Pieter', 'Ruud', 'Wim', 'Jan', 'Marco', 'Dennis'], sur: ['Van Dalen', 'Bosman', 'De Vries', 'Kooiman', 'Verhoef', 'Smits', 'Brouwer', 'Hoekstra'] },
  YUG: { first: ['Dragan', 'Zoran', 'Goran', 'Milan', 'Dejan', 'Slaviša', 'Predrag', 'Nenad'], sur: ['Marković', 'Ilić', 'Stanković', 'Jovanović', 'Petrović', 'Kovačević', 'Lukić', 'Radić'] },
  BRA: { first: ['Marcinho', 'Paulão', 'Tiaguinho', 'Robertão', 'Edinho', 'Juninho', 'Serginho', 'Claudinho'], sur: [''] },
  ARG: { first: ['Diego', 'Gustavo', 'Claudio', 'Ramón', 'Néstor', 'Hernán', 'Sergio', 'Pablo'], sur: ['Gorosito', 'Ferreyra', 'Bustos', 'Ledesma', 'Acuña', 'Sosa', 'Correa', 'Villalba'] },
  SWE: { first: ['Anders', 'Lars', 'Magnus', 'Patrik', 'Jonas', 'Mats', 'Peter', 'Tomas'], sur: ['Lindqvist', 'Bergström', 'Åkesson', 'Nyberg', 'Sundin', 'Holmgren', 'Ekström', 'Dahl'] },
  DEN: { first: ['Henrik', 'Jesper', 'Søren', 'Morten', 'Kim', 'Brian', 'Flemming', 'Jens'], sur: ['Kjær', 'Mortensen', 'Thygesen', 'Holm', 'Dalgaard', 'Bach', 'Lund', 'Juhl'] },
  POR: { first: ['João', 'Paulo', 'Rui', 'Nuno', 'Jorge', 'Vítor', 'Fernando', 'Carlos'], sur: ['Tavares', 'Pinheiro', 'Lourenço', 'Gouveia', 'Mendes', 'Antunes', 'Correia', 'Pacheco'] },
  BEL: { first: ['Marc', 'Luc', 'Filip', 'Patrick', 'Dirk', 'Philippe', 'Bart', 'Koen'], sur: ['Claessens', 'Wouters', 'Peeters', 'Lambrecht', 'Dumont', 'Verbeke', 'Maes', 'Goossens'] },
  AFR: { first: ['Abdoulaye', 'Joseph', 'Samuel', 'Emmanuel', 'Moussa', 'Ibrahima', 'François', 'Victor'], sur: ['Diarra', 'Mbeki', 'Traoré', 'Kouassi', 'Ndiaye', 'Okafor', 'Mensah', 'Camara'] },
};
const BANK_OF = { WAL: 'ENG', NIR: 'IRL', AUT: 'GER', SUI: 'GER', URU: 'ARG', CRO: 'YUG', SRB: 'YUG', SVN: 'YUG', BIH: 'YUG', MKD: 'YUG',
  NOR: 'SWE', FIN: 'SWE', ISL: 'SWE', CMR: 'AFR', SEN: 'AFR', CIV: 'AFR', NGA: 'AFR', GHA: 'AFR', MLI: 'AFR', ZAI: 'AFR', ALG: 'FRA', MAR: 'FRA', TUN: 'FRA' };


const asciiUpper = (s) => s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'SS').replace(/[^A-Z .'-]/g, '');

/** Invented player name for nationality `nat`; `r` = () => [0,1). */
export function genName(nat, r) {
  const bank = NAME_BANKS[nat] ?? NAME_BANKS[BANK_OF[nat]] ?? NAME_BANKS.ENG;
  const first = bank.first[Math.floor(r() * bank.first.length)];
  const sur = bank.sur[Math.floor(r() * bank.sur.length)];
  if (!sur) { const short = first.toUpperCase().slice(0, 12); return { name: first, short, shortAscii: asciiUpper(short) }; }
  const short = sur.toUpperCase().slice(0, 12);
  return { name: `${first[0]}. ${sur}`, short, shortAscii: asciiUpper(short) };
}

// ---- looks, height, foot (tools/data/manager/squad.mjs) -------------------------------------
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
/** Look record (same shape as data/teams.json players[].look). */
export function lookOf(nat, seedKey, heightCm) {
  const r = rng(`look:${seedKey}`);
  const fam = famOf(nat);
  const skin = +pick(r(), SKIN_W[fam]);
  let hairColor = skin >= 3 || fam === 'asian' || fam === 'mena' || fam === 'african' ? 'black' : pick(r(), HAIR_W[fam] ?? HAIR_W.light);
  const hairStyle = skin >= 3 ? pick(r(), { short: 4, bald: 1.5, afro: 2, curly: 2.5 }) : pick(r(), { short: 5, long: 2.5, curly: 1.5, bald: 0.5, ponytail: 0.3 });
  if (hairStyle === 'bald') hairColor = 'none';
  const height = heightCm == null ? 1 : heightCm < 175 ? 0 : heightCm < 185 ? 1 : 2;
  const facialHair = r() < (fam === 'mena' || fam === 'latin' ? 0.35 : 0.22);
  return { skin, hairColor, hairStyle, height, facialHair };
}
const HEIGHT_MEAN = { GK: 186, DF: 182, MF: 177, FW: 179 };
export function genHeight(pos, r) { return Math.round(HEIGHT_MEAN[pos] + (r() + r() + r() - 1.5) * 7); }
export function genFoot(r) { const x = r(); return x < 0.78 ? 'R' : x < 0.96 ? 'L' : 'B'; }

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

// ---- attributes (tools/data/manager/ratings.mjs) ---------------------------------------------
const PROFILE = {
  GK: { speed: -1.5, shooting: -3, passing: -2, tackling: -3, keeping: 1, endurance: -0.5, positioning: 0.5, vision: -2.5, heading: -3, dribbling: -3 },
  DF: { speed: 0, shooting: -2, passing: -0.5, tackling: 1.5, keeping: -9, endurance: 0.5, positioning: 1, vision: -1, heading: 1, dribbling: -1.5 },
  MF: { speed: 0, shooting: -0.3, passing: 1.2, tackling: 0, keeping: -9, endurance: 1, positioning: 0, vision: 1, heading: -1, dribbling: 0.3 },
  FW: { speed: 1, shooting: 1.5, passing: -0.5, tackling: -2.5, keeping: -9, endurance: -0.3, positioning: 1, vision: -0.5, heading: 0.3, dribbling: 0.8 },
};
/**
 * playerOvr (squad.js) of attrsFrom(O) is about O + POS_OFFSET[pos] (the profile's weighted
 * offsets): use level − offset as O to generate a player of position-weighted overall `level`.
 */
export const POS_OFFSET = Object.freeze({ GK: 0.85, DF: 1.05, MF: 0.87, FW: 1.05 });

/** Ten attributes (1..10, one decimal since U65) from overall O and position; ratings.mjs attrsFrom. */
export function attrsFrom(O, pos, seedKey, { goalsPerGame = null, heightCm = null, age = null } = {}) {
  const r = rng(`attrs:${seedKey}`);
  const prof = PROFILE[pos] ?? PROFILE.MF;
  const out = {};
  for (const k of ATTRS) {
    let v = O + prof[k] + (r() - 0.5) * 1.6;
    if (k === 'shooting' && goalsPerGame != null && (pos === 'FW' || pos === 'MF')) v += clamp((goalsPerGame - (pos === 'FW' ? 0.3 : 0.12)) * 4, -1.5, 1.5);
    if (k === 'heading' && heightCm) v += clamp((heightCm - 180) / 6, -1.5, 1.5);
    if (k === 'speed' && age != null) v += age > 28 ? -0.2 * (age - 28) : age < 23 ? 0.3 : 0;
    if (k === 'endurance' && age != null && age > 30) v -= 0.25 * (age - 30);
    out[k] = Math.round(10 * clamp(v, 1, 10)) / 10;   // U65: one decimal (shown x10: 1-100)
  }
  if (pos === 'GK') {
    out.shooting = Math.min(out.shooting, 4); out.tackling = Math.min(out.tackling, 5);
    out.heading = 3; out.dribbling = 3;
  } else out.keeping = 1;
  return out;
}

/** Mean of the attributes that matter for the position (build.mjs wage / value level). `a` = named attrs. */
export function attrMean(a, pos) {
  const keys = pos === 'GK' ? ['keeping', 'positioning', 'speed', 'endurance'] : ATTRS.filter((k) => k !== 'keeping');
  let s = 0;
  for (const k of keys) s += a[k];
  return s / keys.length;
}

/**
 * One generated player (youth intake). `level` = target position-weighted overall (float),
 * `age` on 1 Sep of `year`. Returns the players.json record shape without id / club /
 * contract / value: { name, short, shortAscii?, nat, birth, pos, foot, heightCm, attrs:[10 ints], potential, look, src:'gen', youth:1 }.
 */
export function genPlayer({ seedKey, pos, nat, level, age = 18, year = 1990, potential = null }) {
  const r = rng(`gen:${seedKey}`);
  const nm = genName(nat, r);
  const heightCm = genHeight(pos, r);
  const O = clamp(level - POS_OFFSET[pos], 1, 9);
  const at = attrsFrom(O, pos, seedKey, { heightCm, age });
  // born between 2 Sep of (year − age − 1) and 1 Sep of (year − age): age on 1 Sep of `year` = age
  const m = 1 + Math.floor(r() * 12), d = 1 + Math.floor(r() * 28);
  const by = m >= 9 ? year - age - 1 : year - age;
  const rec = {
    name: nm.name, short: nm.short, nat, birth: `${by}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
    pos, foot: genFoot(r), heightCm, attrs: ATTRS.map((k) => at[k]),
    potential: potential ?? Math.round(10 * clamp(level + 0.35 * Math.max(0, 24 - age), 1, 10)) / 10,
    look: lookOf(nat, seedKey, heightCm), src: 'gen', youth: 1,
  };
  if (nm.shortAscii !== nm.short) rec.shortAscii = nm.shortAscii;
  return rec;
}
