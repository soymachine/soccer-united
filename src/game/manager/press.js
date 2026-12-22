// manager/press.js — U64: now and then the press asks one question (docs/design/MANAGER-DEPTH.md §4). Pure.
// c.press = { run: signed run of league wins / defeats, last: matchday of the last question, q: { t, md } | null }
// No answer = NO COMMENT at the next match. An answer moves the squad's mood and the board, each against the other.

import { clamp } from '../../engine/math/dmath.js';
import { moraleOf } from './staff.js';

export const PRESS = Object.freeze({ every: 5, run: 3, rout: 3 });
/** Topics: the question's lines and two answers { label, mood (all players), conf (board), help }. */
export const TOPICS = Object.freeze({
  up: { ask: ['THREE WINS IN A ROW.', 'HOW FAR CAN THIS TEAM GO?'], ans: [{ label: 'WE FEAR NOBODY', mood: 4, conf: -2, help: 'SQUAD HAPPIER, BOARD WORRIED' }, { label: 'STEP BY STEP', mood: -1, conf: 2, help: 'BOARD PLEASED, SQUAD FLAT' }] },
  down: { ask: ['THREE DEFEATS IN A ROW.', 'WHO IS TO BLAME?'], ans: [{ label: 'BLAME ME', mood: 5, conf: -2, help: 'SQUAD GRATEFUL, BOARD WORRIED' }, { label: 'THE PLAYERS', mood: -5, conf: 2, help: 'BOARD AGREES, SQUAD HURT' }] },
  rout: { ask: ['A HEAVY DEFEAT.', 'WHAT DID YOU TELL YOUR MEN?'], ans: [{ label: 'HEADS UP', mood: 3, conf: -1, help: 'SQUAD HAPPIER, BOARD NOT' }, { label: 'NOT GOOD ENOUGH', mood: -3, conf: 1, help: 'BOARD PLEASED, SQUAD HURT' }] },
  cup: { ask: ['OUT OF THE CUP.', 'IS THE SQUAD GOOD ENOUGH?'], ans: [{ label: 'I TRUST THEM', mood: 3, conf: -1, help: 'SQUAD HAPPIER, BOARD NOT' }, { label: 'WE NEED MORE', mood: -3, conf: 1, help: 'BOARD LISTENS, SQUAD HURT' }] },
});
export const ensurePress = (c) => { if (!c.press && c.club) { c.press = { run: 0, last: -PRESS.every, q: null }; return true; } return false; };
/** After a match of the user's: the old question lapses, maybe a new one. diff = goals for − against; cupOut = lost a cup tie. */
export function pressAfterMatch(c, { diff, cup = false, out = false }) {
  const P = c.press; if (!P) return;
  P.q = null;
  if (!cup) P.run = diff > 0 ? Math.max(0, P.run) + 1 : diff < 0 ? Math.min(0, P.run) - 1 : 0;
  if (c.finished || (c.md | 0) - P.last < PRESS.every) return;
  const t = cup ? (out ? 'cup' : null) : P.run === PRESS.run ? 'up' : P.run === -PRESS.run ? 'down' : diff <= -PRESS.rout ? 'rout' : null;
  if (t) { P.q = { t, md: c.md | 0 }; P.last = c.md | 0; }
}
/** The user's answer: i = 0 | 1, anything else = NO COMMENT. */
export function answerPress(c, world, i) {
  const q = c.press?.q; if (!q || c.board?.sacked) return false;
  c.press.q = null;
  const a = TOPICS[q.t].ans[i]; if (!a) return true;
  if (c.board) c.board.conf = clamp(c.board.conf + a.conf, 1, 100);
  if (c.club) for (const p of world.squadOf(c.user.club)) c.club.mor[p.id] = Math.round(10 * clamp(moraleOf(c, p.id) + a.mood, 0, 100)) / 10;
  return true;
}
