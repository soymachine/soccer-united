// match-view.test.mjs — B3/match-view: game/view/match.js drives 22 animated
// figures from the MatchState (Node, no GL: the palette and the animator are
// plain JS). Checks: kit-clash choice, one CharacterDraw per player on the
// pitch, act → clip mapping, kick contact keys on the kick tick, held ball in
// the hands, interpolation/teleport handling, and per-frame cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, makeBot, ROOT } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, copyInto, createInput, inputFromVector } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createPalette } from '../src/engine/render/palette.js';
import { createClipLibrary } from '../src/engine/anim/clip.js';
import { createMatchView, resolveKits, PLAYER_OBJ_BASE } from '../src/game/view/match.js';
import { SX, WIDTH, LENGTH } from '../src/game/pitch.js';

const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const JSONS = Object.fromEntries(fs.readdirSync(`${ROOT}/data/anim`).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .map((f) => [f.slice(0, -5), read(`data/anim/${f}`)]));
const lib = createClipLibrary(JSONS);
const { T, teams } = loadData();

/** Run a match for n ticks, updating the view every tick (alpha 1). Collects kick alignment and act/clip pairs. */
function run({ n = 3600, seed = 4, humans = [null, null], half = 90, home, away, bot = makeBot, TT = T } = {}) {
  const setup = matchSetup(teams, { seed, humans, halfLength_s: half, home, away });
  const state = createMatch(setup), prev = createMatch(setup);
  const sim = createSim(TT);
  const mv = createMatchView({ T, palette: createPalette(T.render.palette), lib, setup });
  const view = { characters: [], ball: null };
  const bots = [humans[0] ? bot(0) : null, humans[1] ? bot(1) : null];
  const kicks = [], pairs = {}, held = [];
  const lastAct = state.players.map((p) => p.act);
  for (let t = 0; t < n && state.phase !== 'end'; t++) {
    copyInto(prev, state);
    const ev = sim.step(state, [bots[0] ? bots[0](state) : null, bots[1] ? bots[1](state) : null]);
    mv.update(view, state, prev, 1);
    // U3: + the referee; a sent-off player is drawn while he walks off (x ≥ −2)
    // U4 (D-U4-front-4): drawn until 2 m past ANY line (he may leave by either touchline or a goal line)
    assert.equal(view.characters.length, state.players.filter((p) => !p.sentOff || (p.x >= -2 && p.x <= WIDTH + 2 && p.y >= -2 && p.y <= LENGTH + 2)).length + (state.referee ? 1 : 0));
    for (let i = 0; i < 22; i++) {
      const a = state.players[i].act;
      if (a !== lastAct[i]) { const k = `${a}:${mv.animators[i].action || 'loco'}`; pairs[k] = (pairs[k] || 0) + 1; lastAct[i] = a; }
    }
    for (const e of ev) if (e.kind === 'kick') {
      const an = mv.animators[e.by], st = an.state.action;
      const c = st && st.clip, ev2 = c && c.events;
      const k = !c ? -1 : ev2.contact ? ev2.contact.frame : ev2.release >= 0 ? ev2.release : ev2.headContact >= 0 ? ev2.headContact : -1;
      kicks.push({ type: e.type, clip: an.action, errMs: k >= 0 ? (an.actionTime - k / c.fps) * 1000 : null, from: prev.players[e.by].act, act: state.players[e.by].act });
    }
    const b = state.ball;
    if (b.owner >= 0 && (state.players[b.owner].act === 'throwin' || state.players[b.owner].act === 'hold')) {
      const d = mv.draws[b.owner];
      held.push({ act: state.players[b.owner].act, dx: view.ball.x - d.rootPx[0] / SX, z: view.ball.z });
    }
  }
  return { mv, state, view, kicks, pairs, held };
}

test('resolveKits: clashing home shirts → an away kit with a larger OKLab distance', () => {
  const list = teams.teams;
  // find a pair whose home shirts clash
  let pair = null;
  outer: for (const a of list) for (const b of list) {
    if (a === b || !b.kits?.away) continue;
    const r = resolveKits(a, b, ['home', 'home'], 0.12);
    if (r.kits[0] !== 'home' || r.kits[1] !== 'home') { pair = [a, b, r]; break outer; }
  }
  assert.ok(pair, 'no clashing pair in teams.json');
  const [, , r] = pair;
  assert.ok(r.deltaE >= 0.12 || r.kits.join() !== 'home,home', JSON.stringify(r));
  // a non-clashing pair keeps its preferred kits
  const bra = list.find((t) => t.code === 'BRA'), arg = list.find((t) => t.code === 'ARG');
  assert.deepEqual(resolveKits(bra, arg).kits, ['home', 'home']);
});

test('match view: 22 figures, act → clip mapping, kicks drawn at their contact key', () => {
  // U1-fix-front: throw-ins are seed data and the U1 pitch (90.7 m wide) has fewer of
  // them per minute than the 68 m one, so scan seeds until a throw-in is held
  let r = null;
  for (const seed of [5, 1, 2, 3, 4, 6, 7, 8, 9, 10]) { r = run({ n: 5400, seed }); if (r.held.some((h) => h.act === 'throwin')) break; }
  const { mv, kicks, pairs, held } = r;
  // held ball: a throw-in taker holds it above his head (animator.heldBall), near his root
  const thr = held.filter((h) => h.act === 'throwin');
  assert.ok(thr.length > 0, 'no throw-in seen');
  assert.ok(thr.filter((h) => h.z > 1.4).length / thr.length > 0.8, `throw-in ball z ${thr.map((h) => h.z.toFixed(2)).slice(0, 8)}`);
  for (const h of held) assert.ok(Math.abs(h.dx) < 0.75, JSON.stringify(h));
  assert.equal(mv.draws.length, 22);
  assert.equal(mv.draws[0].kind, 'keeper'); assert.equal(mv.draws[11].kind, 'keeper'); assert.equal(mv.draws[5].kind, 'outfield');
  assert.equal(mv.draws[3].objId, PLAYER_OBJ_BASE + 3);
  assert.ok(kicks.length > 30, `kicks ${kicks.length}`);
  // every kick has a clip; no-windup kicks land the contact key on the kick tick
  for (const k of kicks) assert.ok(k.clip, JSON.stringify(k));
  const ground = kicks.filter((k) => k.type === 'pass' || k.type === 'shot' || k.type === 'clear' || k.type === 'header');
  for (const k of ground) assert.ok(Math.abs(k.errMs) < 1, JSON.stringify(k));
  // throw-ins: released from the held windup, release key within 0.1 s of clip time
  for (const k of kicks.filter((q) => q.type === 'throwin')) assert.ok(k.clip === 'throwin' && Math.abs(k.errMs) <= 100, JSON.stringify(k));
  // acts map to the expected clips
  const ok = { slide: ['slide', 'slide_R'], divehead: ['divehead'], roll: ['roll'], header: ['header'], dive: ['dive', 'dive_R', 'dive_low', 'dive_low_R'], throwin: ['throwin'], catch: ['gk_catch'], hold: ['gk_catch'], celebrate: ['celeb_run', 'celeb_kneeslide'] };
  for (const [k, n] of Object.entries(pairs)) {
    const [act, clip] = k.split(':');
    if (ok[act]) assert.ok(ok[act].includes(clip), `${k} ×${n}`);
  }
  assert.ok(pairs['slide:slide'] || pairs['slide:slide_R'] || pairs['header:header'], JSON.stringify(pairs));
});

test('match view: human windup holds the shot clip and releases it on the kick', () => {
  // U1-fix-front: the shared scripted bot (sim-harness makeBot) holds fire only
  // inside its shot distance, which the U1 pitch rarely reaches; this test needs
  // held kicks, not goals, so its own bot holds fire 18 ticks (a driven kick:
  // shot or strong pass, D-U1-5) whenever the human gets the ball, and plays the
  // harness bot otherwise. Seeds are scanned as before.
  const holdBot = (slot) => {
    const base = makeBot(slot), inp = createInput();
    let hold = 0, cool = 0;
    return (state) => {
      const i = state.ctrlOf[slot];
      if (cool > 0) cool--;
      if (i >= 0 && state.phase === 'play' && (hold > 0 || (state.ball.owner === i && cool === 0 && !(state.ball.flags & 2)))) {
        if (hold === 0) { hold = 19; cool = 90; }
        hold--;
        const p = state.players[i];
        inputFromVector(Math.cos(p.face), Math.sin(p.face), false, false, inp, hold > 0); // lint-allow: test bot (U9: the held drive is the SHOOT bar)
        return inp;
      }
      hold = 0;
      return base(state);
    };
  };
  // U10 (D-U10-1): a SHOOT charge no longer enters act 'windup' (the carrier keeps running), so the
  // wind-up clip is only reached with the pre-U9 controls (controls.passOnPress false)
  const TL = structuredClone(T); TL.gameplay.controls.passOnPress = false;
  let w = [];
  for (const seed of [4, 2, 5, 1, 8]) {
    const { kicks } = run({ n: 7200, seed, humans: [{ team: 0 }, null], bot: holdBot, TT: TL });
    w = kicks.filter((k) => k.from === 'windup' && k.act !== 'down');   // U72: not one brought down on the very tick of his kick
    if (w.length) break;
  }
  assert.ok(w.length > 0, 'no windup kicks');
  for (const k of w) assert.equal(k.clip, 'shot', JSON.stringify(k));
});

test('match view: teleports reset the animator; sent-off players drawn on the walk-off, then skipped', () => {
  const setup = matchSetup(teams, { seed: 1, humans: [null, null] });
  const state = createMatch(setup), prev = createMatch(setup);
  const mv = createMatchView({ T, palette: createPalette(T.render.palette), lib, setup });
  const view = { characters: [] };
  mv.update(view, state, prev, 0.5);
  assert.equal(view.characters.length, 23, '22 players + the referee (U3)');
  assert.equal(view.characters[22], mv.referee.draw);
  copyInto(prev, state);
  state.players[4].x += 10; state.tick++;
  mv.update(view, state, prev, 0.5);
  assert.equal(mv.draws[4].rootPx[0], Math.round(SX * state.players[4].x), 'no lerp across a teleport');
  assert.ok(mv.stats.resets >= 1);
  state.players[7].sentOff = true; state.tick++;
  mv.update(view, state, prev, 1);
  assert.ok(view.characters.includes(mv.draws[7]), 'U3: drawn while he walks off');
  state.players[7].x = -3; state.tick++;
  mv.update(view, state, prev, 1);
  assert.equal(view.characters.length, 22);
  assert.ok(!view.characters.includes(mv.draws[7]));
});

test('match view: per-frame update cost (22 animators, Node) < 1 ms mean', () => {
  const setup = matchSetup(teams, { seed: 9, humans: [null, null] });
  const state = createMatch(setup), prev = createMatch(setup);
  const sim = createSim(T);
  const mv = createMatchView({ T, palette: createPalette(T.render.palette), lib, setup });
  const view = { characters: [] };
  for (let t = 0; t < 600; t++) { copyInto(prev, state); sim.step(state, [null, null]); mv.update(view, state, prev, 1); }
  let ms = 0;
  for (let t = 0; t < 600; t++) {
    copyInto(prev, state); sim.step(state, [null, null]);
    const t0 = performance.now(); mv.update(view, state, prev, 0.5); ms += performance.now() - t0;
  }
  assert.ok(ms / 600 < 1, `mean ${(ms / 600).toFixed(3)} ms`);
});
