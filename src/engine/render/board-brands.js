// board-brands.js — U66 (D-U66-3, owner: "give the advertising boards a small visual mark: stripes, a pseudo-logo,
// another typeface"): the look of each invented brand on the pitch boards. Pure data, no real marks.
//   BRANDS[name] = { g, t, a, c?, logo?, face?, pat? }
//     g ground · t text · a accent · c third colour (names of COLOURS) · logo a key of LOGOS
//     (U67: pat 'gold' = a thin double frame, the exclusive European boards)
//     face 'plain' | 'bold' | 'tall' | 'slant' | 'big' | 'drop'  · pat 'bars' | 'stripes' | 'checks' | 'block' | 'ends' | 'dots'
//   brandStyle(name) → the brand's look (an unknown text gets one of its own, always the same)

import { WORLD_BRANDS } from './board-brands-world.js';   // U67: advertisers by country

/** Board colours: base palette names, or [r, g, b] added to the match palette (12-bit grid). */
export const COLOURS = Object.freeze({
  white: 'white', black: 'black', red: 'red', green: 'shadow', grey: 'grey', orange: 'skinLit', brown: 'skinShade', wine: 'skinDark',
  blue: [16, 64, 176], yellow: [240, 208, 0], teal: [0, 144, 128], sky: [112, 192, 240],
});

/** Marks: '.' nothing, t text colour, a accent, c third colour, g ground. */
export const LOGOS = Object.freeze({
  bubble: ['...ttttt...', '..ttttttt..', '.ttaattttt.', 'ttaattttttt', 'ttattttaatt', 'tttttttaatt', 'ttttttttttt', 'ttaattttttt', '.taatttttt.', '..ttttttt..', '...ttttt...'],
  bolt: ['.....aaaa', '....aaaa.', '...aaaa..', '..aaaa...', '.aaaaaaa.', 'aaaaaaa..', '...aaaa..', '..aaaa...', '..aaa....', '.aaa.....', '.aa......', 'aa.......'],
  spanner: ['..aa...aa..', '.aa.....aa.', '.aa.....aa.', '.aaa...aaa.', '..aaaaaaa..', '....aaa....', '....aaa....', '....aaa....', '....aaa....', '....aaa....', '....aaa....', '....aaa....'],
  taxi: ['....aaaa....', '....aggaa...', '..tttttttt..', '.ttcctccctt.', '.tccctccctt.', 'tttttttttttt', 'tgtgtgtgtgtg', 'gtgtgtgtgtgt', 'tttttttttttt', '.cc......cc.', '.cc......cc.'],
  cup: ['...a..a....', '..a..a.....', '...a..a....', '...........', 'ttttttttt..', 'tttttttttt.', 'ttttttttt.t', 'ttttttttt.t', 'tttttttttt.', '.ttttttt...', '...........', 'aaaaaaaaaa.'],
  fish: ['.....aaa......', '...tttttt...t.', '..tttttttt.tt.', '.tgttttttttttt', 'tttttttatttttt', '.ttttatttttttt', '..tttttttt.tt.', '...tttttt...t.', '.....aa.......'],
  pie: ['....c.c....', '...c.c.....', '....c.c....', '...........', '...aaaaa...', '..aataataa.', '.aaaaaaaaa.', 'ttttttttttt', '.tatatatat.', '.tatatatat.', '..ttttttt..'],
  wheel: ['...ttttt...', '..tcccccct.', '.tcctacctt.', 'tcctaaatcct', 'tctaaaaatct', 'taaaagaaaat', 'tctaaaaatct', 'tcctaaatcct', '.tcctacctt.', '..tcccccct.', '...ttttt...'],
  mill: ['a.........a', 'aa.......aa', '.aaa...aaa.', '..aaa.aaa..', '....aaa....', '....aga....', '....aaa....', '..aaa.aaa..', '.aaattt.aaa', 'aa.ttttt.aa', 'a..ttttt..a', '...tt.tt...'],
  waves: ['.aaaaaaaaa.', 'aa.......aa', '...ttttt...', '..tt...tt..', '.....a.....', '....aaa....', '.....a.....', '.....t.....', '....ttt....', '....t.t....', '...tt.tt...'],
  sun: ['.....a.....', '.a...a...a.', '..a.ttt.a..', '...ttttt...', '..ttttttt..', 'aatttttttaa', '..ttttttt..', '...ttttt...', '..a.ttt.a..', '.a...a...a.', '.....a.....'],
  chevrons: ['aa...tt....', 'aaa..ttt...', '.aaa..ttt..', '..aaa..ttt.', '...aaa..ttt', '..aaa..ttt.', '.aaa..ttt..', 'aaa..ttt...', 'aa...tt....'],
  diamond: ['.....a.....', '....aaa....', '...aa.aa...', '..aa.t.aa..', '.aa.ttt.aa.', 'aa.ttttt.aa', '.aa.ttt.aa.', '..aa.t.aa..', '...aa.aa...', '....aaa....', '.....a.....'],
  hex: ['...aaaaa...', '..aaaaaaa..', '.aaa...aaa.', 'aaa..t..aaa', 'aa..ttt..aa', 'aa.ttttt.aa', 'aa..ttt..aa', 'aaa..t..aaa', '.aaa...aaa.', '..aaaaaaa..', '...aaaaa...'],
  leaf: ['.......aaaa', '.....aaaaaa', '...aaaataaa', '..aaaataaa.', '.aaaataaaa.', '.aaataaaa..', 'aaataaaaa..', 'aataaaaa...', 'ataaaa.....', 't..........', 't..........'],
  plane: ['.....t.....', '....ttt....', '....ttt....', '....ttt....', '..ttttttt..', 'ttttttttttt', 'ttt.ttt.ttt', '....ttt....', '....ttt....', '...aaaaa...', '..aa.t.aa..'],
  bank: ['.....a.....', '...aaaaa...', '.aaaaaaaaa.', 'aaaaaaaaaaa', '...........', '.tt.tt.tt..', '.tt.tt.tt..', '.tt.tt.tt..', '.tt.tt.tt..', '...........', 'ttttttttttt'],
  flake: ['.....t.....', '..a..t..a..', '.a.t.t.t.a.', '..t.ttt.t..', '...ttttt...', 'ttttt.ttttt', '...ttttt...', '..t.ttt.t..', '.a.t.t.t.a.', '..a..t..a..', '.....t.....'],
  flame: ['.....a.....', '....aa.....', '....aaa....', '..a.aaaa...', '..aaaaaaa..', '.aaaacaaaa.', '.aaaccaaaa.', 'aaacccccaaa', 'aaacccccaaa', '.aaccccaaa.', '..aacccaa..', '...aaaaa...'],
  ship: ['......t....', '......tt...', '...a..ttt..', '..aa..tttt.', '.aaa..ttttt', 'aaaa..t....', '......t....', 'ttttttttttt', '.ttttttttt.', '..ttttttt..', 'c.cc.cc.cc.'],
  house: ['.....a.....', '....aaa....', '...aaaaa...', '..aaaaaaa..', '.aaaaaaaaa.', 'aaaaaaaaaaa', '.ttttttttt.', '.tt.ttt.tt.', '.tt.ttt.tt.', '.ttttt..tt.', '.ttttt..tt.'],
  brush: ['ttttttttt..', 'ttttttttttt', 'ttttttttt.t', 'aaaaaaaaa.t', 'aa.aaa.aa.t', '.a..a...a.t', '....a.ttttt', '......t....', '......t....', '.....ttt...', '.....ttt...'],
  wheat: ['.....a.....', '....aaa....', '.a..aaa..a.', '.aa..a..aa.', '.aaa.a.aaa.', '...a.a.a...', '.a...a...a.', '.aa..a..aa.', '.aaa.a.aaa.', '...a.a.a...', '.....t.....', '.....t.....'],
  star: ['.....a.....', '.....a.....', '....aaa....', '....aaa....', 'aaaaaaaaaaa', '.aaaaaaaaa.', '..aaaaaaa..', '...aaaaa...', '..aaaaaaa..', '..aaa.aaa..', '.aa.....aa.'],
  watch: ['....aaa....', '....aaa....', '...ttttt...', '..tgggggt..', '.tgggaggt..', '.tgggaggtt.', '.tgggaaat..', '.tggggggt..', '..tgggggt..', '...ttttt...', '....aaa....', '....aaa....'],
  crown: ['a....a....a', 'a...aaa...a', 'aa..aaa..aa', 'aaaaaaaaaaa', 'aaaaaaaaaaa', '.aaaaaaaaa.', '.aaaaaaaaa.', '...........', '.ttttttttt.'],
  gem: ['..aaaaaaa..', '.attattatta', 'aaaaaaaaaaa', 'atatttttata', '.atattttaa.', '..atattaa..', '...atata...', '....ata....', '.....a.....'],
  key: ['...aaa.....', '..aa.aa....', '..aa.aa....', '...aaa.....', '....a......', '....a......', '....a......', '....aaa....', '....a......', '....aa.....', '....aaa....'],
  ring: ['...aaaaa...', '..aaaaaaa..', '.aaa...aaa.', 'aaa.....aaa', 'aa...tttttt', 'aa...tttttt', 'aaa.....aaa', '.aaa...aaa.', '..aaaaaaa..', '...aaaaa...'],
});

const B = (g, t, a, logo, face, pat, c) => Object.freeze({ g, t, a, c: c || t, logo, face, pat });
export const BRANDS = Object.freeze({
  'BIZZELO COLA': B('red', 'white', 'red', 'bubble', 'slant', 'bars'),
  'RADNOR TOOLS': B('yellow', 'black', 'black', 'spanner', 'tall', 'stripes'),
  'TAXI PLINTO': B('black', 'yellow', 'white', 'taxi', 'bold', 'checks', 'white'),
  MOLINERVA: B('white', 'brown', 'orange', 'mill', 'bold', null),
  GAZZORO: B('blue', 'yellow', 'white', 'flame', 'big', null, 'red'),
  FENWICKLE: B('green', 'white', 'yellow', 'diamond', 'tall', 'ends'),
  DUBROLUX: B('black', 'white', 'yellow', 'sun', 'big', null),
  SARDINETTA: B('sky', 'blue', 'white', 'fish', 'bold', 'bars'),
  'PICKLOW PIES': B('white', 'red', 'brown', 'pie', 'bold', 'dots', 'grey'),
  'AUTO GRANZO': B('grey', 'black', 'white', 'wheel', 'slant', 'stripes', 'grey'),
  TELVEXA: B('white', 'blue', 'red', 'waves', 'big', null),
  'CAFE TURMAL': B('brown', 'white', 'orange', 'cup', 'drop', 'bars'),
  // shirt sponsors
  VOLTARO: B('blue', 'white', 'yellow', 'bolt', 'big', 'ends'),
  KOBALTIX: B('white', 'blue', 'sky', 'hex', 'bold', 'block'),
  'ORSINELLO PASTA': B('green', 'white', 'yellow', 'wheat', 'drop', 'bars'),
  LUMENQUE: B('yellow', 'red', 'orange', 'sun', 'tall', null),
  'BRUMWELL TEA': B('teal', 'white', 'yellow', 'leaf', 'drop', null),
  'MERIDUNA AIR': B('white', 'blue', 'red', 'plane', 'slant', 'stripes'),
  'ZANTREX RADIO': B('black', 'red', 'white', 'waves', 'bold', 'dots'),
  'TORVALLE TYRES': B('yellow', 'black', 'white', 'wheel', 'bold', 'checks', 'grey'),
  'QUILMORA BANK': B('white', 'green', 'teal', 'bank', 'plain', 'block'),
  FROSTELLE: B('sky', 'white', 'blue', 'flake', 'big', null),
  DRAVONIC: B('black', 'orange', 'red', 'flame', 'big', null, 'yellow'),
  'PELMAR FERRIES': B('blue', 'white', 'red', 'ship', 'tall', 'bars', 'sky'),
  NORDUVA: B('white', 'black', 'blue', 'star', 'big', 'ends'),
  HEXAVOLT: B('teal', 'white', 'yellow', 'hex', 'bold', 'stripes'),
  CASALUNGA: B('orange', 'white', 'wine', 'house', 'bold', null),
  'GRIMBLE PAINTS': B('white', 'red', 'blue', 'brush', 'bold', 'dots'),
  // kit makers
  TRAXILO: B('black', 'white', 'red', 'chevrons', 'slant', null),
  'VENTORRO SPORT': B('red', 'white', 'yellow', 'star', 'slant', 'ends'),
  KELVARDO: B('wine', 'white', 'orange', 'diamond', 'bold', 'bars'),
  STRYDELL: B('white', 'black', 'orange', 'chevrons', 'big', null),
  MARAZZIL: B('teal', 'yellow', 'white', 'ring', 'big', null),
  OLYMBRIO: B('blue', 'white', 'orange', 'ring', 'tall', 'stripes'),
});

const POOL = Object.freeze([['white', 'red', 'blue'], ['blue', 'white', 'yellow'], ['black', 'white', 'red'], ['yellow', 'black', 'red'], ['green', 'white', 'orange'], ['red', 'white', 'yellow'], ['teal', 'white', 'yellow']]);
export function brandStyle(name) {
  const k = String(name).toUpperCase();
  if (BRANDS[k] || WORLD_BRANDS[k]) return BRANDS[k] || WORLD_BRANDS[k];
  let h = 7; for (const ch of k) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  const [g, t, a] = POOL[h % POOL.length], L = ['diamond', 'hex', 'star', 'ring', 'chevrons', 'sun'];
  return { g, t, a, c: t, logo: L[(h >>> 4) % L.length], face: ['bold', 'tall', 'slant', 'drop'][(h >>> 8) % 4], pat: ['bars', 'stripes', 'ends', null][(h >>> 11) % 4] };
}
