// events.js — sim events (SYNTHESIS §4.3 Event = { t, kind, ...data }) and the
// ONE place where physics contacts become events (B1 carry-over).
//
// Event kinds (state.EVENT_KINDS, append-only) and their data fields:
//   kick     { by, team, type: 'pass'|'shot'|'chip'|'lob'|'cross'|'header'|'volley'|'throw'|'punt'|'gkthrow'|'throwin'|'clear', power }
//   bounce   { x, y, speed }                     ball bounced on the grass
//   post     { x, y, speed, bar: 0|1, end }      ball hit a post (bar = 1: crossbar)
//   net      { x, y, speed, end }                ball hit a net panel
//   deflect  { x, y, speed, player }             ball bounced off a player body
//   goal     { team, scorer, own: 0|1 }          team = team credited with the goal
//   out      { type: 'throw'|'corner'|'goalkick', team }   team = team awarded the restart
//   foul     { by, victim, penalty: 0|1 }
//   card     { player, color: 'yellow'|'red' }
//   whistle  { why: 'foul'|'out'|'goal'|'half'|'end'|'kickoff' }
//   save     { gk, team, catch: 0|1 }
//   tackle   { by, victim, won: 0|1, slide: 0|1 }
//   phase    { phase, prev }                     every phase change
// Audio (S7), HUD, director and the network event channel key off `kind`.
//
// The sim reuses one events array per sim context (sim.js): the array returned
// by step() is valid until the next step() call; copy what you keep.

import { CONTACT } from '../engine/physics/ball.js';

/** Physics contact kind → [event kind, extra field] (single mapping, B1 carry-over). */
export const CONTACT_EVENT = Object.freeze({
  [CONTACT.BOUNCE]: 'bounce',
  [CONTACT.POST]: 'post',
  [CONTACT.BAR]: 'post',      // with bar: 1
  [CONTACT.NET]: 'net',
  [CONTACT.PLAYER]: 'deflect',
});

/** Append one event record to `out` (allocates the record: events are rare). */
export function emit(out, tick, kind, a, av, b, bv, c, cv, d, dv) {
  const e = { t: tick, kind };
  if (a !== undefined) e[a] = av;
  if (b !== undefined) e[b] = bv;
  if (c !== undefined) e[c] = cv;
  if (d !== undefined) e[d] = dv;
  out.push(e);
  return e;
}

/**
 * Turn the contact list filled by collide.stepBallTick into events.
 * Bounces slower than minBounce (m/s) are dropped (rolling ball micro-hops).
 */
export function contactsToEvents(contacts, tick, out, minBounce = 1.5) {
  for (let i = 0; i < contacts.n; i++) {
    const c = contacts.list[i];
    const kind = CONTACT_EVENT[c.kind];
    if (!kind) continue;
    if (c.kind === CONTACT.BOUNCE && c.speed < minBounce) continue;
    const e = { t: tick, kind, x: c.x, y: c.y, speed: c.speed };
    if (c.kind === CONTACT.POST || c.kind === CONTACT.BAR) { e.bar = c.kind === CONTACT.BAR ? 1 : 0; e.end = c.end; }
    else if (c.kind === CONTACT.NET) e.end = c.end;
    else if (c.kind === CONTACT.PLAYER) e.player = c.id;
    out.push(e);
  }
}
