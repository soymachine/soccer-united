// director.js — match presentation (SYNTHESIS §2.8–2.9, §3.5 "Goal", §4
// `director.js`; hud.md §1.1; data/tuning/camera.json intro/director/replay).
// Presentation only: it reads the MatchState and the sim events, drives the
// camera, the goal replay and the sounds, and never feeds the sim. The match
// runner (scenes/play.js) asks it whether to step the sim.
//
//   const dir = createDirector({ T, cam, replay, audio, online, sfx });
//   dir.start(state)                 // match start: intro pan (own goal → centre spot)
//   dir.live(state, events)          // after every LIVE sim tick (camera cues, sounds, crowd, goal → banner)
//   dir.holdSim                      // true while the sim must not step (rewind / replay / return; never online)
//   dir.held(skip)                   // one 60 Hz tick while the sim is held; skip = fire pressed (edge)
//   dir.showReplay                   // render from the replay buffer: dir.vTick (+ dir.vFrac) …
//   dir.drawOverlay(L)               // … and the tape noise into the HUD layer (rewind / return)
//   dir.phase                        // 'live' | 'banner' | 'rewind' | 'replay' | 'return'
//   dir.forceReplay(state, endTick)  // QA: replay the buffer up to endTick now (no goal needed)
//   dir.stats                        // { replays, skipped, pans, sounds: {name: n} }
//
// Sequence on a goal (local play; online the host's sim never waits, so the
// banner + camera run but the replay is skipped):
//   banner   T_BANNER (2.0 s) of live play: the GOAL! banner (hud.js), camera
//            holds on the scorer (camera.focus), crowd roar, long whistle;
//   rewind   rewind_s (0.5 s): the sim is held; the buffer plays BACKWARDS
//            fast (the VHS-rewind look of the genre's replays) under noise bars;
//   replay   replay_s (5 s) of recorded frames ending afterGoal_s after the
//            goal, the last slow_s at slowRate (0.5×: in-betweens), REPLAY tag,
//            the recorded kicks/bounces/posts/net and the roar re-played;
//            fire skips it;
//   return   return_s of noise over the frozen live frame, then the sim goes
//            on (the rest of the goal freeze, then the kick-off pan).
// Camera cues: every restart phase in panPhases starts a scripted ease-in-out
// pan (scriptedPan_s) onto the ball; the first kick-off starts with an intro
// pan from the kick-off team's own goal.
// U4 (owner items 1–2, D-U4-front-3; sim contract D-U4-game-0): in the 'foul'
// phase, while the referee runs to the offender (act 'run', target ≥ 0) and shows
// the card, the camera frames the referee AND the offender (camera.pair); in the
// 'sendoff' phase it follows the sent-off player (camera.focus(i, true)) until he
// is off the pitch, then pans back to the ball. Restart pans that fall inside
// that sequence are deferred to its end.
// Outside the card, the 'foul' phase holds the view on the foul spot (state.restart x, y)
// while the dead ball rolls away.
//   dir.card   { stage: ''|'spot'|'show'|'off', player, t (ticks in the stage) }
// Sounds (engine/audio): kick thud by power, header, bounce by speed, post /
// bar clang (+ crowd "ooh"), net swish, deflection, tackle scuffle, keeper
// catch, whistles by reason, crowd bed level from the attack (ball near the
// goal of the team out of possession, fast shots), roar on goals.

import { T_BANNER } from './hud.js';
import { PX, LENGTH, attackedEnd, defendedEnd } from './pitch.js';
import { attackSign } from './common.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function createDirector({ T, cam, replay = null, audio = null, online = false, sfx = true }) {
  const D = (T.camera && T.camera.director) || {};
  const R = (T.camera && T.camera.replay) || {};
  const I = (T.camera && T.camera.intro) || {};
  const hz = (T.gameplay && T.gameplay.sim && T.gameplay.sim.rate_hz) || 60;
  const panPhases = D.panPhases || ['kickoff', 'throw', 'corner', 'goalkick', 'freekick', 'penalty'];
  const panS = T.camera.scriptedPan_s ?? 0.7;
  const REWIND = Math.max(1, Math.round((D.rewind_s ?? 0.5) * hz));
  const RETURN = Math.max(1, Math.round((D.return_s ?? 0.2) * hz));
  const LEN = Math.round((R.replay_s ?? 8) * hz), AFTER = Math.round((R.afterGoal_s ?? 1) * hz);
  const SLOW = Math.round((R.slow_s ?? 2) * hz), RATE = R.slowRate ?? 0.5;

  const dir = {
    phase: 'live', t: 0, vTick: -1, vFrac: 0,
    goalTick: -1, scorer: -1,
    win: { start: 0, end: 0, slowFrom: 0, pos: 0 },
    stats: { replays: 0, skipped: 0, pans: 0, sounds: {}, cardCams: 0, sendOffCams: 0 },
    card: { stage: '', player: -1, t: 0 },
    get holdSim() { return dir.phase === 'rewind' || dir.phase === 'replay' || dir.phase === 'return'; },
    get showReplay() { return dir.phase === 'rewind' || dir.phase === 'replay'; },
  };

  function sound(name, a, b) {
    dir.stats.sounds[name] = (dir.stats.sounds[name] || 0) + 1;
    if (audio && sfx) audio.play(name, a, b);
  }

  let lastTouch = -1e9;   // tick of the last body contact (deflect debounce)

  /**
   * Kick strength 0..1: the human power when there is one, else the launch
   * speed of the ball (CPU passes, set pieces and headers carry power −1).
   */
  function kickPower(e, state) {
    if (e.power >= 0) return clamp01(e.power);
    const b = state ? state.ball : null;
    if (!b) return 0.5;
    const v = Math.sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
    return clamp01((v - 6) / 26);
  }

  /** U5: true when this tick's events already carry a whistle. */
  function hasWhistle(events) { for (let i = 0; i < events.length; i++) if (events[i].kind === 'whistle') return true; return false; }

  /** Sim events → sounds (live and replayed); state = the state after that tick. */
  function sounds(events, replaying, state) {
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      switch (e.kind) {
        case 'kick': {
          const ty = e.type;
          const pw = kickPower(e, state);
          if (ty === 'header') sound('header', pw);
          else if (ty === 'throwin' || ty === 'throw' || ty === 'gkthrow') sound('throw', pw);
          else sound('kick', pw);
          break;
        }
        case 'bounce': if (e.speed >= 2.2) sound('bounce', clamp01((e.speed - 1.5) / 12)); break;   // no patter for dribble hops
        case 'deflect':
          // a ball against a body reports a contact on consecutive ticks: one thud per touch
          if (e.t - lastTouch > 15 && e.speed >= 3) sound('bounce', clamp01(e.speed / 14) * 0.8);
          lastTouch = e.t;
          break;
        case 'post': sound('post', clamp01((e.speed || 0) / 25), e.bar ? 1 : 0); if (audio) audio.ooh(); break;
        case 'net': sound('net', clamp01((e.speed || 0) / 20)); break;
        case 'tackle': if (e.slide || e.won) sound('tackle', e.won ? 1 : 0.6); break;
        case 'save': sound(e.catch ? 'catch' : 'kick', e.catch ? 0.8 : 0.7); if (!e.catch && audio) audio.ooh(); break;
        case 'whistle': if (!replaying) sound('whistle', 0, e.why); break;
        // U3: a card: a second, long blast as it is shown; the crowd reacts to a red
        case 'card': if (!replaying) { sound('whistle', 0, 'card'); if (e.color === 'red' && audio) audio.ooh(); } break;
        case 'goal': if (audio) audio.roar(); break;
        // knockout shootout kick: the crowd roars a goal, groans a save / miss
        case 'shootout': if (audio) { if (e.result === 'goal') audio.roar(); else audio.ooh(); } break;
        // U5: an offside call blows the foul whistle (unless the sim sent its own whistle this tick)
        case 'offside': if (!replaying && !hasWhistle(events)) sound('whistle', 0, 'foul'); break;
        // the sim has no kick-off whistle event: blow it as the kick-off is taken
        case 'phase': if (!replaying && e.phase === 'play' && e.prev === 'kickoff') sound('whistle', 0, 'kickoff'); break;
        default: break;
      }
    }
  }

  /** Crowd bed: swells as the ball nears the goal of the team out of possession. */
  function crowdLevel(state) {
    if (!audio) return;
    const ph = state.phase;
    if (ph === 'halftime' || ph === 'end') { setCrowd(0.1); return; }
    if (ph === 'goal') { setCrowd(0.9); return; }
    const b = state.ball;
    const team = b.owner >= 0 ? state.players[b.owner].team : b.lastTeam;
    let lvl = 0.18;
    if (team === 0 || team === 1) {
      const gy = attackedEnd(team, state.half) === 1 ? LENGTH : 0;   // the goal line this team attacks
      const d = Math.abs(gy - b.y);                             // m to the attacked goal line
      const near = clamp01(1 - (d - 11) / 34);
      lvl += 0.55 * near * near;
      // a fast ball toward that goal (a shot / cross in flight)
      const toward = attackSign(team, state.half) * b.vy;
      if (toward > 14 && d < 35) lvl += 0.25;
    }
    setCrowd(lvl);
  }
  // the crowd level goes to the audio graph in 5 % steps, only on change (no double boxed per tick)
  let crowdQ = -1;
  function setCrowd(l) {
    const q = (l >= 1 ? 20 : l <= 0 ? 0 : l * 20 + 0.5) | 0;
    if (q !== crowdQ) { crowdQ = q; audio.crowd(q / 20); }
  }

  dir.start = (state) => {
    dir.phase = 'live';
    if (I.fromGoal !== false && state.phase === 'kickoff') {
      // start over the kick-off team's own goal, pan to the centre spot
      const team = state.restart && state.restart.team >= 0 ? state.restart.team : 0;
      const end = defendedEnd(team, state.half);
      cam.place(PX.centreSpot[0], end === 1 ? PX.length - 60 : 60);   // U1: 40 px ×1.5
      cam.panToBall(state, I.pan_s ?? 1.4);
      dir.stats.pans++;
    }
  };

  // ---- U4: card / send-off camera (state-driven: works the same for host, guest and replays) ----
  // 'foul' phase + the referee running to / showing a card to players[referee.target] → frame both
  // (camera.pair); 'sendoff' phase → follow referee.target (the sent-off player) off the pitch.
  // Leaving either → back to the ball with a scripted pan. Whistle / point without a card keep
  // the foul spot in view (tackler, victim): camera.spot on state.restart.
  function cardCam(state) {
    const C = dir.card, rf = state.referee, ph = state.phase;
    let want = '', who = -1;
    if (rf && rf.target >= 0 && ph === 'sendoff') { want = 'off'; who = rf.target; }
    else if (rf && rf.target >= 0 && ph === 'foul' && (rf.act === 'run' || rf.act === 'yellow' || rf.act === 'red')) { want = 'show'; who = rf.target; }
    else if (ph === 'foul' && state.restart) want = 'spot';      // the dead ball rolls away: stay on the foul
    if (want === C.stage && who === C.player) { if (want) C.t++; return; }
    if (want === 'spot') cam.spot(state.restart.x, state.restart.y);
    else if (want === 'show') { cam.pair(who); dir.stats.cardCams++; }
    else if (want === 'off') { cam.focus(who, true); dir.stats.sendOffCams++; }
    else if (C.stage) { cam.focus(-1); cam.panToBall(state, panS); dir.stats.pans++; }
    C.stage = want; C.player = who; C.t = 0;
  }

  /** Called after each live sim tick with that tick's events. */
  dir.live = (state, events) => {
    if (events && events.length) {
      sounds(events, false, state);
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.kind === 'phase' && panPhases.indexOf(e.phase) >= 0 && dir.phase === 'live') {
          if (!dir.card.stage) { cam.panToBall(state, panS); dir.stats.pans++; }   // else: cardCam pans when the card / send-off view ends

        } else if (e.kind === 'phase' && e.phase === 'kickoff' && dir.phase !== 'live') {
          cam.focus(-1); cam.panToBall(state, panS); dir.stats.pans++; dir.phase = 'live';
        } else if (e.kind === 'goal') {
          dir.card.stage = '';
          dir.phase = 'banner'; dir.t = 0; dir.goalTick = state.tick; dir.scorer = e.scorer;
          if (T.camera.holdOnScorer !== false && e.scorer >= 0 && !e.own) cam.focus(e.scorer);
        }
      }
    }
    crowdLevel(state);
    if (dir.phase === 'live') cardCam(state);
    if (dir.phase === 'banner') {
      dir.t = state.tick - dir.goalTick;              // the banner is drawn for ticks goal .. goal + T_BANNER − 1
      if (dir.t >= T_BANNER) {
        if (!online && replay && replay.has(dir.goalTick)) beginReplay(Math.min(replay.newest, dir.goalTick + AFTER));
        else { dir.phase = 'live'; cam.focus(-1); }
      }
    }
  };

  function beginReplay(end) {
    const W = dir.win;
    W.end = end;
    W.start = Math.max(replay.oldest, end - LEN + 1);
    W.slowFrom = Math.max(W.start, end - SLOW + 1);
    W.pos = W.start;
    dir.phase = 'rewind'; dir.t = 0;
    dir.vTick = end; dir.vFrac = 0;
    lastTouch = -1e9;
    dir.stats.replays++;
    if (audio && sfx) audio.play('rewind', REWIND / hz);
  }

  /** QA / debug: replay the buffer now, ending at endTick (default: the newest tick). */
  dir.forceReplay = (state, endTick = -1) => {
    if (!replay || replay.newest < 0) return false;
    beginReplay(endTick >= 0 ? Math.min(endTick, replay.newest) : replay.newest);
    return true;
  };

  /** One 60 Hz tick while the sim is held. skip: fire pressed this tick. */
  dir.held = (skip) => {
    const W = dir.win;
    if (dir.phase === 'rewind') {
      dir.t++;
      const k = dir.t / REWIND;
      dir.vTick = Math.round(W.end - (W.end - W.start) * (k > 1 ? 1 : k)); dir.vFrac = 0;
      if (dir.t >= REWIND) { dir.phase = 'replay'; dir.t = 0; W.pos = W.start; dir.vTick = W.start; replayed(W.start); }
      else if (skip) endReplay(true);
      return;
    }
    if (dir.phase === 'replay') {
      if (skip) { endReplay(true); return; }
      const prevTick = Math.floor(W.pos);
      W.pos += W.pos >= W.slowFrom ? RATE : 1;
      const t = Math.floor(W.pos);
      if (t > W.end) { endReplay(false); return; }
      for (let k = prevTick + 1; k <= t; k++) replayed(k);
      dir.vTick = t; dir.vFrac = W.pos - t;
      return;
    }
    if (dir.phase === 'return') {
      dir.t++;
      if (dir.t >= RETURN) { dir.phase = 'live'; dir.t = 0; }
    }
  };

  function replayed(tick) {
    const ev = replay.eventsAt(tick);
    if (ev.length) sounds(ev, true, replay.stateAt(tick));
  }

  function endReplay(skipped) {
    if (skipped) dir.stats.skipped++;
    dir.phase = 'return'; dir.t = 0;
    lastTouch = -1e9;
    cam.focus(-1);
  }

  // ---- tape noise (rewind / return), drawn into the indexed HUD layer ----
  let seed = 0x2545f491;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; };
  /** Noise bars: a tracking band plus scattered grey/white/black streaks. */
  dir.drawOverlay = (L) => {
    let amt = 0;
    if (dir.phase === 'rewind') amt = 0.55 + 0.45 * Math.abs(1 - 2 * (dir.t / REWIND));
    else if (dir.phase === 'return') amt = 1 - dir.t / RETURN;
    else if (dir.phase === 'replay' && dir.t === 0 && dir.win.pos - dir.win.start < 3) amt = 0.3;
    if (amt <= 0) return;
    seed = (0x9e3779b9 ^ Math.imul(dir.vTick + 1, 0x85ebca6b) ^ Math.imul(dir.t + 1, 0xc2b2ae35)) | 0;
    if (seed === 0) seed = 1;
    const W = L.w, H = L.h, px = L.px;   // layer cells hold palette index + 1 (font.js)
    L.used = true; L.version++;
    // tracking band: a few rows of heavy noise rolling down the screen
    const bandY = Math.floor((dir.t * 23 + dir.vTick * 7) % H), bandH = 4 + Math.floor(amt * 10);
    for (let y = bandY; y < bandY + bandH && y < H; y++) {
      const row = y * W;
      for (let x = 0; x < W; x++) { const r = rnd(); if (r < 0.6 * amt) px[row + x] = 1 + (r < 0.2 ? 3 : r < 0.4 ? 8 : 4); }
    }
    // streaks
    const n = Math.floor(10 + 40 * amt);
    for (let k = 0; k < n; k++) {
      const y = Math.floor(rnd() * H), x0 = Math.floor(rnd() * W), len = 4 + Math.floor(rnd() * 60 * amt);
      const ink = 1 + (rnd() < 0.5 ? 4 : rnd() < 0.5 ? 8 : 3), row = y * W;
      for (let x = x0; x < x0 + len && x < W; x++) px[row + x] = ink;
    }
  };

  return dir;
}
