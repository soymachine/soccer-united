// events.js — sim events (SYNTHESIS §4.3 Event = { t, kind, ...data }) and the
// ONE place where physics contacts become events (B1 carry-over).
//
// Event kinds (state.EVENT_KINDS, append-only) and their data fields:
//   kick     { by, team, to (U6: intended receiver or −1), type: 'pass'|'shot'|'chip'|'lob'|'cross'|'header'|'volley'|'throw'|'punt'|'gkthrow'|'throwin'|'clear', power }
//   bounce   { x, y, speed }                     ball bounced on the grass
//   post     { x, y, speed, bar: 0|1, end }      ball hit a post (bar = 1: crossbar)
//   net      { x, y, speed, end }                ball hit a net panel
//   deflect  { x, y, speed, player }             ball bounced off a player body
//   goal     { team, scorer, own: 0|1 }          team = team credited with the goal
//   out      { type: 'throw'|'corner'|'goalkick', team }   team = team awarded the restart
//   foul     { by, victim, penalty: 0|1, x, y }     U3: x, y = foul spot (m)
//   card     { player, color: 'yellow'|'red', team, why }   U3: why 'reckless'|'tactical'|'dogso'|'serious'|'second'
//   whistle  { why: 'foul'|'out'|'goal'|'half'|'end'|'kickoff' }
//   save     { gk, team, catch: 0|1 }
//   tackle   { by, victim, won: 0|1, slide: 0|1 }
//   phase    { phase, prev }                     every phase change
//   shootout { team, taker, result: 'goal'|'saved'|'missed', g0, g1 }   knockout: a shootout kick resolved
//            (g0/g1 = shootout goals after it; shootout goals never count in state.score). The breaks
//            before / within extra time blow whistle 'half'; the end of extra time 'end' (then 'shootout')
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

// The last 32 event records (B3-fix-game): a GC that collects every record of a
// hidden class deopts the code that builds it ("weak objects"); holding the most
// recent records keeps the classes in use alive. Not read by anything.
const _ring = new Array(32).fill(null);
let _ri = 0;

/** Append one event record to `out` (allocates the record: events are rare). */
export function emit(out, tick, kind, a, av, b, bv, c, cv, d, dv, f, fv) {
  const e = { t: tick, kind };
  if (a !== undefined) e[a] = av;
  if (b !== undefined) e[b] = bv;
  if (c !== undefined) e[c] = cv;
  if (d !== undefined) e[d] = dv;
  if (f !== undefined) e[f] = fv;
  out.push(e);
  _ring[_ri = (_ri + 1) & 31] = e;    // keep recent records' hidden classes alive across GCs (see SHAPES)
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
    _ring[_ri = (_ri + 1) & 31] = e;
  }
}

// Keep one record of every event shape alive (B3/sim-alloc-balance). Event
// records are short-lived, so a full GC can collect the last object of a
// shape; optimized code that builds that shape holds its hidden class weakly
// and is thrown away when it dies ("weak objects" deopt of stepCtx and
// contactsToEvents), then runs un-optimized until V8 re-optimizes it. These
// templates pin the hidden classes for the lifetime of the module.
const SHAPES = [];
emit(SHAPES, 0, 'kick', 'by', 0, 'team', 0, 'type', 'pass', 'power', 0.5, 'to', -1);   // U6: + to (receiver)
emit(SHAPES, 0, 'card', 'player', 0, 'color', 'yellow', 'team', 0, 'why', 'reckless');
emit(SHAPES, 0, 'offside', 'by', 0, 'team', 0, 'x', 0.5, 'y', 0.5);     // U5
emit(SHAPES, 0, 'tactic', 'team', 0, 'band', 0, 'why', 'band');
emit(SHAPES, 0, 'foul', 'by', 0, 'victim', 0, 'penalty', 0, 'x', 0.5, 'y', 0.5);
emit(SHAPES, 0, 'goal', 'team', 0, 'scorer', 0, 'own', 0);
emit(SHAPES, 0, 'out', 'type', 'throw', 'team', 0);
emit(SHAPES, 0, 'phase', 'phase', 'play', 'prev', 'kickoff');
emit(SHAPES, 0, 'save', 'gk', 0, 'team', 0, 'catch', 1);
emit(SHAPES, 0, 'tackle', 'by', 0, 'victim', 0, 'won', 1, 'slide', 1);
emit(SHAPES, 0, 'whistle', 'why', 'foul');
emit(SHAPES, 0, 'shootout', 'team', 0, 'taker', 0, 'result', 'goal', 'g0', 0, 'g1', 0);   // knockout
{
  const c = { n: 4, list: [] };
  for (const kind of [CONTACT.BOUNCE, CONTACT.POST, CONTACT.NET, CONTACT.PLAYER]) c.list.push({ kind, id: 0, end: 0, x: 0.5, y: 0.5, z: 0.5, speed: 2.5 });
  contactsToEvents(c, 0, SHAPES);
}
// ...and give the templates their final field representations (double, mutable):
// otherwise the first real event with a fractional power / a second store
// generalizes the class, deprecating the template's, and every GC that collects
// the short-lived generalized class repeats it (B3-fix-game; state.stabilizeShape).
for (const e of SHAPES) for (const k in e) { const v = e[k]; if (typeof v === 'number') { e[k] = 0.5; e[k] = v; } }
