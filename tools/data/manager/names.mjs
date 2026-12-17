// names.mjs — U17/M1: altered spellings of real player names (D-CUP-1) and invented names for generated players.
//
// alterName(real, seedKey) → { name, short, shortAscii }
//   • Shipped form is "<initial>. <altered surname>" ("I. Casiyas" style, as data/teams.json), or one altered word for
//     mononyms ("Raúl" → "Raül"-style but always with a real letter change).
//   • The surname gets 1 (short names) or 2 (≥ 8 letters) spelling edits picked deterministically (fnv1a seed) from a
//     phonetic rule list (c↔k, v↔b, z↔s, ll↔y, double/undouble a consonant, ph→f, th→t, final vowel added/dropped…).
//   • Guarantee: fold(altered surname) ≠ fold(real surname) and fold(altered full) ≠ fold(real full); diacritics alone
//     never count as a change. alterIsDifferent() is the check the build and the tool-side audit use.
// genName(nat, rng) → invented "<first> <surname>" from per-nationality banks (invented combinations, flagged src:"gen").
import { fold } from './wikitext.mjs';

export function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
/** mulberry32 seeded PRNG → () => [0,1). */
export function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const V = 'aeiouáéíóúàèìòùâêîôûäëïöüy';
const isV = (c) => V.includes(c.toLowerCase());

// each rule: [regex on the lower-case word, replacement fn or string]. Applied at one (random) match.
const LATIN = new Set(['ESP', 'ITA', 'POR', 'ARG', 'BRA', 'URU', 'CHI', 'PAR', 'MEX', 'COL', 'PER', 'ECU']);
// rules that only read naturally in some languages: index → predicate on nationality
const RULE_NAT = { es: (nat) => nat === 'ESP' || nat === 'ARG' || nat === 'URU' || nat === 'MEX', addO: (nat) => LATIN.has(nat), gn: (nat) => nat === 'ESP' || nat === 'FRA' || nat === 'ITA', umlaut: (nat) => nat === 'GER' || nat === 'AUT' || nat === 'SUI' };
const RULES = [
  [/c(?=[aou])/, 'k'], [/k/, 'c'], [/qu(?=[ei])/, 'k'], [/ck/, 'k'], [/ph/, 'f'], [/th/, 't'],
  [/v/, 'b'], [/b(?=[aeiou])/, 'v'], [/z/, 's'], [/s(?=[aeiou])/, 'z'], [/ll/, 'y', 'es'], [/y(?=[aeiou])/, 'll', 'es'],
  [/w/, 'v'], [/sch/, 'sh'], [/ei/, 'ai'], [/ie/, 'i'], [/ou/, 'u'], [/eau/, 'o'], [/x/, 'ks'], [/gn/, 'ñ', 'gn'],
  [/ss/, 's'], [/tt/, 't'], [/ll(?=[^aeiouy]|$)/, 'l'], [/nn/, 'n'], [/rr/, 'r'], [/mm/, 'm'], [/ff/, 'f'],
  [/(?<=[aeiou])([lnrtsmpf])(?=[aeiou])/, (m) => m + m], // double a single consonant between vowels
  [/i(?=[^aeiou]*$)/, 'y'], [/y$/, 'i'], [/(?<=[^aeiou])e$/, ''], [/(?<=[^aeiouy])$/, 'o', 'addO'], [/(?<=[^aeiouy][nlrtdk])$/, 'e', 'notLatin'], [/(?<=[aeiou])s$/, 'z'],
  [/dt$/, 't'], [/d$/, 't'], [/t$/, 'tt'], [/ue/, 'ü', 'umlaut'], [/ä/, 'e'], [/ö/, 'oe'], [/ü/, 'ue'], [/oe/, 'ö', 'umlaut'], [/ae/, 'ä', 'umlaut'],
  [/(?<=[^aeiou])o$/, 'a', 'notLatin'], [/a$/, 'ah'], [/o$/, 'oh', 'notLatin'], [/y$/, 'ey'], [/er$/, 'ar'], [/an$/, 'en'], [/on$/, 'en'], [/son$/, 'sen'], [/ez$/, 'es'], [/i$/, 'y'],
];

function applyRule(word, rule, r) {
  const [re, rep] = rule;
  const lower = word.toLowerCase();
  const g = new RegExp(re.source, 'g');
  const hits = [...lower.matchAll(g)];
  if (!hits.length) return null;
  const m = hits[Math.floor(r() * hits.length)];
  const repl = typeof rep === 'function' ? rep(m[0]) : rep;
  let out = word.slice(0, m.index) + repl + word.slice(m.index + m[0].length);
  // keep the capital letter of the original
  if (word[0] && word[0] === word[0].toUpperCase()) out = out[0] ? out[0].toUpperCase() + out.slice(1) : out;
  return out;
}

const ruleOk = (rule, nat) => {
  const tag = rule[2];
  if (!tag) return true;
  if (tag === 'notLatin') return !LATIN.has(nat);
  return RULE_NAT[tag]?.(nat) ?? true;
};

/** Alter one word with `edits` changes; always returns a word whose fold differs from the input's. */
export function alterWord(word, seed, edits = 1, nat = null) {
  const r = rng32(seed);
  let w = word;
  for (let e = 0; e < edits; e++) {
    const order = RULES.map((x, i) => [r(), i]).sort((a, b) => a[0] - b[0]).map(([, i]) => i).filter((i) => ruleOk(RULES[i], nat));
    for (const i of order) {
      const next = applyRule(w, RULES[i], r);
      if (next && next.length >= 2 && fold(next) !== fold(w) && fold(next) !== fold(word)) { w = next; break; }
    }
  }
  if (fold(w) === fold(word)) {
    // fallback: double the first consonant after a vowel ("Nalo" → "Nallo"), else add a letter
    const m = word.match(/[aeiouáéíóúàèìòùäëïöü]([b-df-hj-np-tv-zñç])/i);
    w = m ? word.slice(0, m.index + 2) + m[1] + word.slice(m.index + 2)
      : word.length > 3 ? word.slice(0, -1) + (isV(word.at(-1)) ? 'h' : 'e') : word + 'h';
  }
  return w;
}

const PARTICLE = /^(de|da|di|del|della|van|von|der|den|le|la|dos|das|du|el|al|mac|mc|ten|ter|zu|st\.?)$/i;

/** Split a real display name into { first, surname } — "Jean-Rémi Vautrain" → { 'Jean-Rémi', 'Vautrain' }; "van der Plas". */
export function splitName(real) {
  const parts = String(real).replace(SUFFIX, '').replace(/\s*\(.*?\)\s*/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  if (parts.length === 1) return { first: '', surname: parts[0] };
  let i = parts.length - 1;
  while (i > 1 && PARTICLE.test(parts[i - 1])) i--;
  return { first: parts.slice(0, i).join(' '), surname: parts.slice(i).join(' ') };
}

const asciiUpper = (s) => s.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'SS').replace(/[^A-Z .'-]/g, '');

/** Real name → shipped altered name. Deterministic in (real, seedKey). */
const SUFFIX = /\s+(I{1,3}|IV|Jr\.?|Sr\.?|Junior|hijo)$/i;

export function alterName(real, seedKey = '', nat = null) {
  const suffix = String(real).match(SUFFIX)?.[0] ?? '';
  const { first, surname } = splitName(String(real).replace(SUFFIX, ''));
  const seed = fnv1a(`alter:${seedKey}:${real}`);
  const words = surname.split(/(\s+|-)/);
  // alter the longest word of the surname (particles untouched)
  let li = -1;
  words.forEach((w, i) => { if (/\S/.test(w) && w !== '-' && !PARTICLE.test(w) && (li < 0 || w.length > words[li].length)) li = i; });
  const base = words[li];
  words[li] = alterWord(base, seed, base.length >= 8 ? 2 : 1, nat);
  const alt = words.join('') + suffix;
  const initial = first ? first.split(/[\s-]/).filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).slice(0, 2).join(first.includes('-') ? '-' : ' ') : '';
  const name = initial ? `${initial} ${alt}` : alt;
  const short = alt.toUpperCase().slice(0, 12);
  return { name, short, shortAscii: asciiUpper(short) };
}

/** True when the shipped name cannot be read as the real one (fold of surname and full name differ). */
export function alterIsDifferent(real, shipped) {
  const { surname } = splitName(real);
  const s = splitName(shipped).surname;
  return fold(s) !== fold(surname) && fold(shipped) !== fold(real);
}

// ---- invented names ------------------------------------------------------------------------------------------
// Banks are generic given names and common-pattern surnames; combinations are random (seeded).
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

/** Invented player name for nationality `nat` (three-letter code). */
export function genName(nat, r) {
  const bank = NAME_BANKS[nat] ?? NAME_BANKS[BANK_OF[nat]] ?? NAME_BANKS.ENG;
  const first = bank.first[Math.floor(r() * bank.first.length)];
  const sur = bank.sur[Math.floor(r() * bank.sur.length)];
  if (!sur) { const short = first.toUpperCase().slice(0, 12); return { name: first, short, shortAscii: asciiUpper(short) }; }
  const short = sur.toUpperCase().slice(0, 12);
  return { name: `${first[0]}. ${sur}`, short, shortAscii: asciiUpper(short) };
}
