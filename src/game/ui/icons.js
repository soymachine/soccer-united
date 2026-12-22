// icons.js — U21 pixel icons and cursor shapes (UI-U21.md §4). Data only.
//
// Row-string format: each shape is an array of equal-length strings, one per pixel row, top
// first. Characters:
//   icons   '#' = the ink the caller passes (kit.icon(L, ICON.x, x, y, ink)), 'o' = black,
//           'y' = yellow, anything else ('.') = transparent.
//   cursors 'K' = black, 'W' = white, '.' = transparent; `hot` = [x, y] of the click point
//           inside the shape (B-ENG builds CSS cursors from these at the UI scale).
// Icons are 7×7 (rail, toasts, buttons); shapes are parsed once (kit.js caches by object).

const ic = (rows) => Object.freeze({ rows: Object.freeze(rows), w: rows[0].length, h: rows.length });

/** 7×7 icons (rail items, toasts, inbox lines, buttons). */
export const ICON = Object.freeze({
  home: ic(['...#...', '..###..', '.#####.', '#######', '.#...#.', '.#.#.#.', '.#####.']),
  shirt: ic(['##.#.##', '#######', '.#####.', '.#####.', '.#####.', '.#####.', '.#####.']),
  tactic: ic(['#.....#', '.......', '..#.#..', '.......', '#..#..#', '.......', '...#...']),
  board: ic(['#######', '#.....#', '#.#.#.#', '#.....#', '#..#..#', '#.....#', '#######']),
  swap: ic(['..#....', '.######', '..#....', '.......', '....#..', '######.', '....#..']),
  mail: ic(['#######', '##...##', '#.#.#.#', '#..#..#', '#.....#', '#######', '.......']),
  scroll: ic(['.#####.', '#.....#', '.#.##.#', '.#....#', '.#.##.#', '.#....#', '.#####.']),
  money: ic(['..#....', '.####..', '#.#....', '.###...', '..#.#..', '####...', '..#....']),
  deal: ic(['..###..', '..#.#..', '#######', '#######', '##.#.##', '#######', '#######']),   // U62: BUSINESS (briefcase)
  whistle: ic(['.......', '#######', '#.....#', '#.##..#', '#.....#', '.#####.', '.......']),
  cup: ic(['#######', '#.###.#', '#.###.#', '.#####.', '..###..', '...#...', '.#####.']),
  star: ic(['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.']),
  list: ic(['#.#####', '.......', '#.#####', '.......', '#.#####', '.......', '#.#####']),
  ball: ic(['.#####.', '##.#.##', '#.###.#', '###.###', '#.###.#', '##.#.##', '.#####.']),
  news: ic(['######.', '#....##', '#.##.##', '#....##', '#.##.##', '#....##', '#######']),
  disk: ic(['######.', '#.##.##', '#.##..#', '#######', '#.....#', '#.....#', '#######']),
  chart: ic(['......#', '....#.#', '....#.#', '..#.#.#', '..#.#.#', '#.#.#.#', '#######']),
  back: ic(['..#....', '.##....', '#######', '.##...#', '..#...#', '......#', '..#####']),
  club: ic(['#######', '#.....#', '#.....#', '#.....#', '.#...#.', '..#.#..', '...#...']),
  search: ic(['.###...', '#...#..', '#...#..', '#...#..', '.###...', '....##.', '.....##']),
  close: ic(['#.....#', '.#...#.', '..#.#..', '...#...', '..#.#..', '.#...#.', '#.....#']),
  warn: ic(['...#...', '..#.#..', '..#o#..', '.#.o.#.', '.#...#.', '#..o..#', '#######']),
  ok: ic(['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....', '.......']),
  info: ic(['...#...', '.......', '..##...', '...#...', '...#...', '...#...', '..###..']),
  pad: ic(['.......', '.#####.', '#.###.#', '#######', '##.#.##', '##...##', '.......']),   // U24: CONTROLS (manager rail)
});

const cur = (rows, hot) => Object.freeze({ rows: Object.freeze(rows), hot: Object.freeze(hot), w: rows[0].length, h: rows.length });

/** Pointer shapes for the CSS cursor (B-ENG setCursor): arrow, hand (clickable / draggable), grab (dragging). */
export const CURSORS = Object.freeze({
  arrow: cur([
    'K.........', 'KK........', 'KWK.......', 'KWWK......', 'KWWWK.....', 'KWWWWK....', 'KWWWWWK...', 'KWWWWWWK..',
    'KWWWWWWWK.', 'KWWWWKKKKK', 'KWWKWK....', 'KWK.KWK...', 'KK..KWK...', 'K....KWK..', '.....KKK..',
  ], [0, 0]),
  hand: cur([
    '...KK......', '..KWWK.....', '..KWWK.....', '..KWWKKK...', '..KWWKWWKK.', 'KKKWWKWWKWK', 'KWKWWWWWKWK',
    'KWWWWWWWWWK', '.KWWWWWWWWK', '..KWWWWWWK.', '...KWWWWWK.', '....KKKKK..',
  ], [4, 0]),
  grab: cur([
    '...KKKKK...', '..KWKWKWKK.', '.KWWWWWWKWK', '.KWWWWWWWWK', 'KWWWWWWWWWK', 'KWWWWWWWWWK',
    '.KWWWWWWWK.', '..KWWWWWWK.', '...KKKKKK..',
  ], [5, 4]),
});

/** 7×12 player figure for cards (S shirt, P shorts, k socks, s skin, H hair, b boots). */
export const FIG = Object.freeze({
  rows: Object.freeze(['..HHH..', '.HsssH.', '..sss..', '.SSSSS.', 'SSSSSSS', 'S.SSS.S', 's.SSS.s', '..PPP..', '..P.P..', '..k.k..', '..k.k..', '.bb.bb.']),
  w: 7, h: 12,
});
