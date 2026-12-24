// play.js — a match runner for the front-end flow (scenes/game.js): one match
// (local sim, or an online room session) + camera + figures + HUD, rendered
// through the renderer it is given. Not a scene itself: game.js owns the loop,
// menus and pause; this module only steps and draws a match. The dev scene
// `?scene=match` (scenes/match.js) stays the QA/tool entry point.
//
//   const pr = await createPlay({ T, teams, renderer, input, lib, cfg });          // local
//   const pr = await createPlay({ T, teams, renderer, input, lib, session });      // online (net/room.js)
//   pr.step()            → events of this tick (sim events; HUD/audio/haptics key off them)
//   pr.render(alpha, layer, hudOpts, extra)             // camera snap, figures, HUD layer (+ extra(layer)), renderer.frame
//   pr.state / pr.prev / pr.setup / pr.hud / pr.view / pr.cam / pr.mv
//   pr.director / pr.replay        (B3/S7-camera-audio-replay: game/director.js, game/replay.js)
//   pr.dispose()
//
// Presentation (game/director.js): restart / kick-off camera pans, the goal
// sequence (banner on the scorer → tape rewind → replay from the ring buffer
// game/replay.js → back to live; fire skips), sounds from the sim events and
// the crowd level (engine/audio, `audio` option). While the director holds
// the sim (rewind / replay) step() does not step it; online the host's sim
// never waits, so there is no replay (banner + camera only).
//
// cfg = { home, away, kits: ['home'|'away', …], humans: [{team}|null, {team}|null] (U16 J1: {team, solo, player}),
//         halfLength_s, seed, formations?, sfx? (false: crowd only, e.g. the attract demo),
//         pitchScale? (U2: pitch size, game/pitch.js PITCH_PRESETS; default = the active scale),
//         U5: tactics? [TacRec|null ×2], duties? [number[11]|null ×2], lineups? [nums[11]|null ×2],
//         offside? (bool), auto? [bool ×2] (tactics.md §9.4),
//         U21: rules? { maxSubs?: 1..11, backPass?: bool } (MANAGER-EVENTS.md §4; teams.matchSetup → setup.rules →
//         state.aux.rSubs / bpRule; absent = gameplay.match.maxSubs and no back-pass rule) }
// layout (optional, U2): main.js layout; the camera / HUD follow layout.fw × layout.fh
// (the variable fill frame) at every render; without it the view is 320×256.
// Inputs: human slot s reads input.player(s) (keyboard binding, his pad: gamepad.js forSlot, touch for P1).

import { DEFAULT_ADS } from '../engine/render/boards.js';   // U65
import { stadiumOf, stadiumMargin } from '../game/stadiums.js';   // U84
import { createStadiumView } from '../game/view/stadium.js';
import { bakeCrowd } from '../game/view/crowd.js';   // U96
import { nationAds } from '../game/ads.js';   // U67
import { createMatch, copyInto, inputFromVector, createInput } from '../game/state.js';
import { createSim } from '../game/sim.js';
import { matchSetup } from '../game/teams.js';
import { createCamera } from '../game/camera.js';
import { createBallView } from '../game/view/ball.js';
import { createHud } from '../game/hud.js';
import { createDirector } from '../game/director.js';
import { createReplay } from '../game/replay.js';
import { createChallenge, CHALLENGES, loadBests } from '../game/challenge.js';   // U78: practice with a score
import { createDribbleDrill } from '../game/drill.js';   // U56 (D-U56-3): DRIBBLE PRACTICE
import { PX, SX, SY } from '../game/pitch.js';
import { createWeatherView } from '../game/view/weather.js';
import { posAid } from '../game/posaid.js';   // U17 J2: single-player position aid

export async function createPlay({ T, teams, renderer, input = null, lib = null, cfg = {}, session = null, audio = null, layout = null }) {
  const online = !!session;
  // U5 (tactics.md §9.4): tactics, duties, lineups and the offside option go into the setup
  // (teams.matchSetup takes them; copied on if an older matchSetup drops them)
  // U6 (D-U6-game-0): + per-player orders (insts) and the ball physics options (ball)
  const u5 = { tactics: cfg.tactics, duties: cfg.duties, lineups: cfg.lineups, offside: cfg.offside, auto: cfg.auto, insts: cfg.insts, zones: cfg.zones, ball: cfg.ball,
    knockout: cfg.knockout ? true : undefined,   // knockout (cup): extra time + penalty shootout when level
    firstLeg: cfg.knockout && cfg.firstLeg ? cfg.firstLeg : undefined,   // U65
    switchAssist: cfg.switchAssist ? true : undefined,     // U9 (D-U9-3): assisted auto-switch (OPTIONS → SWITCH)
    conditions: cfg.cond || undefined,                       // U11: pitch + weather (game/conditions.js → aux.surf/wthr/wind)
    start: cfg.start || undefined,                           // U76: from the bench to the pitch (state.startAt)
    rules: cfg.rules || undefined,                           // U21 (E-ENG): per-match rules { maxSubs?, backPass? } → setup.rules
    sim: cfg.sim ? true : undefined };                       // U26 (D-U26-2): SIMULATION match (aux.sim)
  const setup = online ? session.setup : matchSetup(teams, {
    home: cfg.home, away: cfg.away, seed: cfg.seed >>> 0, humans: cfg.humans || [{ team: 0 }, null],
    halfLength_s: cfg.halfLength_s, formations: cfg.formations,
    ...(cfg.pitchScale ? { pitchScale: cfg.pitchScale } : {}),
    ...u5, T, difficulty: cfg.difficulty,   // U5: T lets matchSetup run autoTactic for CPU sides without a given tactic
  });
  if (!online) for (const k of Object.keys(u5)) if (setup[k] === undefined && u5[k] !== undefined) setup[k] = u5[k];
  if (!online && Array.isArray(cfg.kits)) setup.kits = cfg.kits.slice();
  const state = online ? session.view : createMatch(setup);
  const prev = createMatch(setup);
  copyInto(prev, state);
  const sim = online ? null : createSim(T);
  // U8 co-op: the local slot's team comes from the room's setup (both slots on team 0)
  const humans = online ? [0, 1].map((k) => (k === session.slot ? setup.humans?.[k] || { team: k } : null)) : setup.humans;

  // ---- view: S1 RenderView + B3 match view (figures); falls back to ball-only
  const view = {
    camPx: [0, 0], sun: T.render.light.sunDir,
    pitch: { tileOffset: PX.grassTileOffset, markings: true, type: 'normal' },
    goals: [{ end: 0 }, { end: 1 }], flags: true, ads: cfg.ads || nationAds(typeof cfg.home === 'number' ? teams.teams[cfg.home]?.code : cfg.home) || DEFAULT_ADS,   // U65; U67: the home country's advertisers
    characters: [], ball: null, hud: [], debugView: 'none',
    hudLayer: null,
    frameW: 320, frameH: 256,     // U2: the frame this view is drawn into (replay records the view centre)
  };
  let mv = null;
  try {
    if (lib) {
      const { createMatchView } = await import('../game/view/match.js');
      mv = createMatchView({ T, palette: renderer.palette, lib, setup });
    }
  } catch (e) { console.warn('match view unavailable, ball only:', e); mv = null; }
  const bv = mv ? null : createBallView(T);
  // Opt-in smooth 3D view (exploration prototype, `?view=3d`): the same view / state drawn by
  // engine/render3d/match3d.js instead of the pixel pass graph; the pixel HUD layer is composited on top.
  let r3d = null;
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('view') === '3d' && globalThis.__SU?.glc) {
    try {
      const { getMatch3D } = await import('../engine/render3d/match3d.js');
      r3d = getMatch3D(globalThis.__SU.glc, T);
      r3d.bind({ setup, mv });
      r3d.snap();
    } catch (e) { console.warn('3D view unavailable, pixel view:', e); r3d = null; }
  }
  const r3o = { state: null, prev: null, alpha: 1, layer: null, palette: renderer.palette, layout, replay: false };
  /** renderer.frame(view), or the 3D view when it is on. */
  function present(alpha, replaying) {
    if (!r3d) { renderer.frame(view); return; }
    r3o.state = state; r3o.prev = prev; r3o.alpha = alpha; r3o.layer = view.hudLayer; r3o.replay = replaying;
    r3d.frame(view, r3o);
  }
  const hud = createHud({ T, setup: { ...setup, humans: humans || setup.humans, kits: mv?.kits || setup.kits, ...(cfg.watch ? { own: cfg.watch.team } : {}) }, palette: renderer.palette });
  // U11: pitch surface / weather presentation (ramps after the kits and HUD took their colours)
  const wv = createWeatherView({ T, palette: renderer.palette });
  wv.update(view, state);
  // U84 (D-U84-1): the home side's ground: its grass, its stands, its people
  const ground = !online && cfg.drill ? null : stadiumOf(setup.teams[0], { seats: cfg.mgr?.seats | 0 }), sv = ground ? createStadiumView({ palette: renderer.palette, away: setup.teams[1], st: ground, crowd: r3d ? null : bakeCrowd(renderer, T) }) : null;
  sv?.update(view, state);
  const fw0 = layout?.fw || 320, fh0 = layout?.fh || 256;
  view.frameW = fw0; view.frameH = fh0;
  const cam = createCamera(T, { w: fw0, h: fh0 });
  if (ground) cam.setMargin(stadiumMargin(ground));
  // U16 J1 (D-U16-J1-3): single-player mode — the camera frames the local human's one player too
  const alone = online || !(humans && humans[0] && humans[1]);   // U93: one human at this screen: whichever pad he picks up
  const soloSlot = humans ? humans.findIndex((h) => h && h.solo) : -1;
  if (soloSlot >= 0) cam.setSolo(soloSlot);
  cam.reset(state);
  // U56: DRIBBLE PRACTICE re-arranges the state after each step (offline only; no replay of it)
  const drill = online || !cfg.drill ? null : CHALLENGES[cfg.drill] ? createChallenge(T, cfg.drill, { best: loadBests()[cfg.drill] }) : createDribbleDrill(T);
  const replay = online || drill ? null : createReplay({ T, setup });
  const director = createDirector({ T, cam, replay, audio, online, derby: !!cfg.mgr?.derby, sfx: cfg.sfx !== false });
  director.start(state);

  const frames = [createInput(), createInput()];
  const vec = { dx: 0, dy: 0, fire: false, fire2: false, shoot: false, thru: false, sprint: false, keeper: false, look: false, skReq: 0 };
  // U17 J2: single-player position aid (hud.js drawPosAid) — filled per render from the sim context that stepped
  const aid = { on: false, slot: soloSlot, x: 0, y: 0, d: 0 }, aidOut = new Float64Array(3);
  const inputs = [null, null];
  function readInput(slot) {
    if (!input) return null;
    // U7 (owner: "online player 2 should move with the arrows, not WASD"): online the one local
    // human always reads the P1 controls (arrows + Space / X / Z, pad 0, touch), whatever the slot
    input.player(online ? 0 : slot, vec, alone);
    // no human kick-off while the camera still pans to the ball (the 1.4 s intro pan,
    // post-goal pans): the buttons read as released until it arrives (B3-fix-ui)
    if (state.phase === 'kickoff' && cam.mode === 'pan') { vec.fire = false; vec.fire2 = false; vec.shoot = false; vec.thru = false; }
    return inputFromVector(vec.dx, vec.dy, vec.fire, vec.fire2, frames[slot], vec.shoot, vec.thru, vec.sprint, vec.keeper, vec.skReq);   // U10: + SPRINT; U11: + KEEPER; U56: + right-stick dribble
  }
  const NO_EVENTS = [];
  // U80: the goals of the match, kept for THE GOALS on the full-time card (offline; at most HL_MAX)
  const HL_MAX = 8, HL_BEFORE = 200, HL_AFTER = 45;
  const goals = [];
  let goalDue = null, hl = null;                    // hl = { i, t } while the goals are shown
  function watchGoals(ev) {
    for (let i = 0; ev && i < ev.length; i++) {
      const e = ev[i]; if (e.kind !== 'goal' || state.phase === 'shootout') continue;
      const p = state.players[e.scorer], q = p ? setup.teams[p.team].players.find((x) => x.num === p.num) : null;
      goalDue = { tick: state.tick, team: e.team, own: !!e.own, name: String(q?.shortAscii || q?.short || q?.name || '').toUpperCase(), minute: hud.minuteOf(state), score: [state.score[0], state.score[1]] };
    }
    if (goalDue && (state.tick >= goalDue.tick + HL_AFTER || state.phase === 'end')) {
      const clip = goals.length < HL_MAX ? replay.keep(goalDue.tick - HL_BEFORE, state.tick) : null;
      if (clip) goals.push({ ...goalDue, clip });
      goalDue = null;
    }
  }
  const evBuf = [];
  // fire edges of the human slots (skip the replay)
  const fireWas = [true, true];
  function firePressed() {
    let hit = false;
    for (let k = 0; k < 2; k++) {
      if (!humans[k] || !input) continue;
      input.player(online ? 0 : k, vec, alone);
      const f = !!(vec.fire || vec.fire2 || vec.shoot || vec.thru);
      if (f && !fireWas[k]) hit = true;
      fireWas[k] = f;
    }
    return hit;
  }
  const hudReplay = { offside: null, state: null, prev: null, alpha: 1, camPx: null, replay: true, paused: false, radar: false, quickRestarts: true, net: null, roots: null };

  let skipReq = false;
  const pr = {
    watch: online ? null : cfg.watch || null,         // U88: { team } = nobody plays, the manager watches his team
    /** U88: leave the replay on screen. */
    skip() { skipReq = director.holdSim; },
    online, setup, state, prev, cam, view, hud, mv, session, director, replay, sim, drill,   // sim: local sim context (debug retune); drill: U56 DRIBBLE PRACTICE
    solo: soloSlot >= 0,                            // U16 J1: single-player mode (radar forced on, ball arrow)
    qaLook: null,                                   // U17 J2 QA: true / false forces LOOK (null = the input)
    qaAid: false,
    weather: wv,                                    // U11: view/weather.js (conditions in use, QA)
    get ended() { return state.phase === 'end'; },
    goals,                                          // U80
    get showing() { return hl ? goals[hl.i] : null; },
    get showingN() { return hl ? hl.i + 1 : 0; },
    /** U80: show the goals from number i (null = stop). */
    showGoals(i = 0) { hl = i != null && goals[i] ? { i, t: 0 } : null; if (hl) replay.bind(mv); return !!hl; },
    /** One tick of the show; a goal ends with a short still. Returns false when the last one is over. */
    stepGoals() {
      if (!hl) return false;
      if (++hl.t > goals[hl.i].clip.n + 40) return pr.showGoals(hl.i + 1 < goals.length ? hl.i + 1 : null);
      return true;
    },
    /** One 60 Hz tick. Returns this tick's events (valid until the next step). */
    step() {
      if (director.holdSim) { const sk = skipReq; skipReq = false; director.held(firePressed() || sk); return NO_EVENTS; }
      copyInto(prev, state);
      let ev;
      if (online) {
        session.update(performance.now(), readInput(session.slot));
        evBuf.length = 0;
        ev = session.drainEvents(evBuf);
      } else {
        if (state.phase === 'end') return NO_EVENTS;
        inputs[0] = humans[0] ? readInput(0) : null;
        inputs[1] = humans[1] ? readInput(1) : null;
        ev = sim.step(state, inputs);
        if (drill?.info) drill.after(sim, state, firePressed());   // U78
        else if (drill) drill.after(state);
        else replay.record(state, inputs, ev);
      }
      if (ev) { wv.onEvents(ev); sv?.onEvents(ev); }                       // U11: splashes on wet / snow / mud
      // U17 J2 (D-U17-J2-5): LOOK held (B / L / pad L3) = the single-player camera looks at the play (presentation only)
      if (soloSlot >= 0) {
        let look = false;
        if (pr.qaLook != null) look = !!pr.qaLook;
        else if (input) { input.player(online ? 0 : soloSlot, vec, alone); look = !!vec.look; }
        cam.setLook(look);
      }
      if (drill?.info) {                              // U78: each attempt starts framed; crosses and keeper on a fixed view
        const w = drill.view;
        if (drill.cut) { drill.cut = false; cam.reset(state); if (w) cam.place(w.x * SX, w.y * SY); }
        if (w) cam.spot(w.x, w.y);
      }
      cam.update(state, 1 / 60);
      hud.update(state, ev);
      if (replay) watchGoals(ev);                     // U80
      if (drill?.info) { hud._s.banner = null; hud._s.caption = null; hud._s.notice = null; }   // its own panel tells the result
      director.live(state, ev || NO_EVENTS);
      if (director.holdSim && replay) replay.bind(mv);         // the replay draws take the live kits / looks
      // keep the fire state current while live: a button still held from the goal must not skip the replay
      for (let k = 0; k < 2; k++) { const f = inputs[k]; fireWas[k] = f ? (f.fire || f.fire2) : true; }
      return ev || NO_EVENTS;
    },
    /** Draw: camera, figures, HUD (into layer, not cleared here), extra(layer) overlays, frame. */
    render(alpha, layer, hudOpts = null, extra = null) {
      if (layout && (layout.fw !== view.frameW || layout.fh !== view.frameH)) {
        // U2: zoom / resize: the camera keeps its centre, the replay track stores centres
        view.frameW = layout.fw; view.frameH = layout.fh;
        cam.setView(layout.fw, layout.fh);
      }
      if (hl && replay.clipAt(goals[hl.i].clip, hl.t, view)) {   // U80
        if (layer && extra) extra(layer);
        wv.update(view, state); sv?.update(view, state);
        view.hudLayer = layer;
        present(1, true);
        return;
      }
      if (director.showReplay && replay && replay.viewAt(director.vTick, view, director.vFrac)) {
        // replay: the recorded frame (figures, ball, camera) + REPLAY tag, tape noise
        const rs = replay.stateAt(director.vTick) || state;
        director.frameOffside(rs, view, cam.lim);      // U57: an offside replay frames the passer and the offside player
        if (layer && hudOpts) {
          hudReplay.offside = director.offView;
          hudReplay.state = rs; hudReplay.prev = rs; hudReplay.camPx = view.camPx; hudReplay.radar = hudOpts.radar;
          hudReplay.quickRestarts = hudOpts.quickRestarts; hudReplay.net = hudOpts.net;
          hud.draw(layer, hudReplay);
        }
        if (layer) director.drawOverlay(layer);
        if (layer && extra) extra(layer);
        wv.update(view, state); sv?.update(view, state, director.vTick);   // U11, U84
        view.hudLayer = layer;
        present(1, true);
        return;
      }
      cam.snap(director.holdSim ? 1 : alpha, view.camPx);
      if (mv) mv.update(view, state, prev, director.holdSim ? 1 : alpha);
      else { view.ball = bv.updateAt(state.ball, (state.tick + alpha) / 60, alpha, prev.ball); view.characters.length = 0; }
      if (replay && !director.holdSim) replay.recordView(state.tick, view);
      if (layer && hudOpts) {
        hudOpts.state = state; hudOpts.prev = prev; hudOpts.alpha = alpha; hudOpts.camPx = view.camPx;
        hudOpts.roots = mv ? mv.draws : null;
        hudOpts.refCard = mv ? mv.referee.card : null;   // U3: card in the referee's hand
        // U9 (D-U9-2): the NEXT-switch markers come from the sim context that stepped this state
        hudOpts.swNext = (online ? (session.host?.sim ?? session.guest?.sim) : sim)?.swNext ?? null;
        { const sx = online ? (session.host?.sim ?? session.guest?.sim) : sim; hudOpts.open = sx?.open ?? null; hudOpts.push = sx?.push ?? null; }   // U92
        hudOpts.call = (online ? (session.host?.sim ?? session.guest?.sim) : sim)?.aiw?.call ?? null;
        hudOpts.BP = (online ? (session.host?.sim ?? session.guest?.sim) : sim)?.BP ?? null;   // U23: the live ball model for the through-pass aim line   // U15: team-mates calling for the ball
        // U17 J2 (D-U17-J2-6): the position aid of the single player (OPTIONS POSITION AID: hudOpts.posAidOn)
        if (soloSlot >= 0 && hudOpts.posAidOn !== false && (hudOpts.posAidOn || pr.qaAid)) {
          aid.on = posAid(online ? (session.host?.sim ?? session.guest?.sim) : sim, state, soloSlot, aidOut);
          aid.x = aidOut[0]; aid.y = aidOut[1]; aid.d = aidOut[2];
          hudOpts.posAid = aid;
        } else hudOpts.posAid = null;
        if (r3d) { hudOpts.markers = false; hudOpts.refCard = null; }   // 3D view: markers are drawn in 3D
        hud.draw(layer, hudOpts);
        wv.drawHud(layer, (layer.w || 320) - 16, 20);   // U11: wind arrow (only with wind)
      }
      sv?.update(view, state);
      wv.update(view, state);                        // U11: surface + weather fields of the view
      if (layer && director.holdSim) director.drawOverlay(layer);
      if (layer && extra) extra(layer);
      view.hudLayer = layer;
      present(director.holdSim ? 1 : alpha, false);
    },
    /** QA: replay the buffer now (ending at endTick, default the newest tick). */
    forceReplay(endTick = -1) { if (!replay) return false; replay.bind(mv); return director.forceReplay(state, endTick); },
    dispose() { /* the renderer is owned by the caller; nothing global to undo */ },
  };
  return pr;
}
