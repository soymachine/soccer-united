// game.js (scene) — the default front end: title → mode select → team select
// → match (HUD, pause, half-time, full-time) → rematch / new teams / main menu,
// plus online rooms (net/room.js) and options. `index.html` boots here
// (main.js default scene 'game'); `?scene=match` remains the dev/QA match.
//
// Flow state lives here; screens are game/menus.js, the HUD game/hud.js, the
// match runner scenes/play.js, input engine/input/. Everything visible is
// rendered into the 320×256 palette frame: menus/HUD go through the indexed
// HUD layer (render/font.js) composited by the GL hud pass.
//
// Renderers: each match gets its own renderer (a fresh per-match palette:
// kits, skins and hair fill the 48-entry cap), the attract demo another,
// and team select a third (rebuilt when its palette nears the cap).
//
// Query params: ?home=BRA&away=SCO&go=match (skip the menus: straight into a
// vs-CPU match; QA), ?go=teams|options|play, ?p2=1 with go=match (local 2P).
// QA: __SU.game = { flow(), menus, match(), demo(), layer, input, options, nav(ev), startMatch(cfg) }.
// Events for other front-end modules: scene.onEvents(fn(events, state, kind)) per tick,
// kind 'match' | 'demo'.
// U2 (D-U2-front-1..4): fullscreen variable frame (main.js fill mode): the HUD layer follows
// layout.fw × layout.fh; menus/overlays are the 320×256 layouts drawn centred (layer origin,
// taps shifted); in play the zoom (options.zoom, +/- keys, wheel, pinch) picks the integer pixel
// scale and a brief ZOOM indicator shows; menus switch main.js to a level holding 320×256.
// Pitch size (options.pitchSize → pitch.js PITCH_PRESETS) goes into every match / demo /
// online room the local player starts (online: the host's choice applies to both).
// Sound (B3/S7-camera-audio-replay): one engine/audio graph for the page
// (__SU.audio), started by the first user gesture, volume = options SOUND; matches play their
// sounds through game/director.js (the attract demo: crowd only); menus blip on nav.
// U21 (docs/design/UI-U21.md §1.4): a second UI layer (engine/ui/scale.js uiLayout: 640×360 full /
// 480×270 compact at its own integer scale, drawn by render/passes/ui.js after present) for the new
// "v2" screens. Bridge: menus.v2Screen?.() (B-MKT) returns the current screen's v2 module
// { draw(ui, uctx), event?(ev) → consumed, action?(action, ev) } or null. While one is up: the legacy
// menus draw nothing, the UI layer dims the pitch behind, the UI runtime (game/ui/runtime.js) runs
// the screen, nav events go to the runtime in UI px, its unconsumed ones to screen.event() and
// then (non-pointer legacy types only) to menus.handle. Null: exactly the pre-U21 behaviour (the
// U21-only events hover / ctx / wheel / info / page keys are dropped). QA: __SU.game.ui.

import { createRenderer } from '../engine/render/renderer.js';
import { drawChallenge } from '../game/view/challenge-hud.js';   // U78
import { saveBest, CHALLENGES } from '../game/challenge.js';
import { createMatchFeats, practiceFeats, earn } from '../game/feats.js';   // U80
import { createLayer, drawTextC, drawText, fillRect } from '../engine/render/font.js';
import { createInput, loadBindings, saveBindings } from '../engine/input/index.js';
import { loadPadMap, savePadMap } from '../engine/input/gamepad.js';
import { createAudio } from '../engine/audio/audio.js';
import { createMenus, loadOptions, saveOptions } from '../game/menus.js';
import { UI_COLOURS } from '../game/hud.js';
import { createPlay } from './play.js';
import { attachFormations } from '../game/teams.js';
import * as TEAMS from '../game/teams.js';
import { applyOptions } from '../game/tuning.js';
import { createCharacterView } from '../game/view/characters.js';
import { rotFromFrame } from '../engine/anim/skeleton.js';
import { loadClips } from './ref.js';
import { pitchPreset, setPitchScale, PITCH_SCALE } from '../game/pitch.js';
import { normalizeConditions, conditionsFromOptions, condOfAux } from '../game/conditions.js';
import { REF_W, REF_H } from '../engine/render/viewport.js';
import { loadTacticsApi } from '../game/view/tactics-api.js';
import { uiLayout, uiPoint, sameUiLayout } from '../engine/ui/scale.js';
// namespace import: matchResult (extra time / shoot-out engine) may not exist in older rules.js
import * as RULES from '../game/rules.js';
import { cpuSub } from '../game/cpu-subs.js';   // U75

const FIG_SRC = [[20, 170], [180, 170]];   // screen px of the team-select figure source patches (under the panels)
const HALF_AUTO = 8 * 60;                   // half-time card auto-continues after 8 s
/** Nav events with frame-px coordinates (taps; U6 pointer drag), shifted to the menu origin. */
const PTR_EV = new Set(['tap', 'pdown', 'pmove', 'pup', 'pcancel']);

/** U21: nav events only the new UI understands (dropped for the legacy screens). */
const NEW_EV = new Set(['hover', 'ctx', 'wheel', 'info', 'pageUp', 'pageDown', 'home', 'end']);
/** U21: UI redraw at most every N ticks while idle (10 Hz: focus ants, toast timers, caret). */
const UI_IDLE_TICKS = 6;
/** U21: the UI palette slots (contract values) when game/ui/palette.js is not there. */
const UI_RGB_FALLBACK = [['ui:HI', [16, 80, 16]], ['ui:LO', [0, 32, 0]]];

/** U6: localStorage key of the custom teams (GAME's teamimport CUSTOM_KEY; same literal). */
const CUSTOM_KEY_FALLBACK = 'su.customTeams';

export async function create(ctx) {
  const { T, teams: shipped, params, layout, glc } = ctx;
  // U6 (D-U6-front-6): custom teams (TEAM EDITOR, localStorage) appended to teams.json by GAME's
  // mergeTeams; `teams` is the merged list everywhere offline (menus, matches). The attract demo
  // keeps the shipped teams; online the host sends its custom teams in the room setup.
  // the importer module loads at boot only when custom teams are saved (else on TEAM EDITOR)
  let TI = null;
  let hasSaved = false;
  try { hasSaved = (localStorage.getItem(CUSTOM_KEY_FALLBACK) || '[]').length > 2; } catch { hasSaved = false; }
  if (hasSaved) { try { TI = await import('../game/teamimport/index.js'); } catch { TI = null; } }
  const customKey = () => TI?.CUSTOM_KEY || CUSTOM_KEY_FALLBACK;
  function loadCustoms() {
    try { const a = JSON.parse(localStorage.getItem(customKey()) || '[]'); return Array.isArray(a) ? a.filter((t) => t && Array.isArray(t.players)) : []; } catch { return []; }
  }
  function merged(cs) {
    if (!cs.length) return shipped;
    try { if (TI?.mergeTeams) return TI.mergeTeams(shipped, cs); } catch (e) { console.warn('mergeTeams', e); }
    return { ...shipped, teams: [...shipped.teams, ...cs] };
  }
  let customs = loadCustoms();
  let teams = merged(customs);
  const q = params.raw;
  if (!T.formations) {
    const r = await fetch('data/formations.json', { cache: 'no-store' });
    if (r.ok) attachFormations(T, await r.json());
  }
  // U5 (D-U5-front-1): tactics api (GAME's game/tactics.js + data/tactics.json when present;
  // the front's fallback otherwise) for the SQUAD / TACTIC screen, the pause and the HUD
  const tacApi = await loadTacticsApi(T, {
    fetchJson: async (p) => { const r = await fetch(p, { cache: 'no-store' }); return r.ok ? r.json() : null; },
    importer: () => import('../game/tactics.js'),
  });
  if (window.__SU) window.__SU.tactics = tacApi;
  let lib = null;
  try { lib = await (await import('../engine/anim/clip.js')).loadClipLibrary(); } catch (e) { console.warn('clips', e); }
  const idleClips = await loadClips(['idle']);
  const rotIdle = idleClips.idle ? rotFromFrame(idleClips.idle.frames[0]) : null;

  const options = loadOptions();
  if (q.zoom != null && q.zoom !== '') options.zoom = Number(q.zoom) | 0;   // U2 QA: ?zoom=<offset> (not saved until changed)
  const audio = createAudio({ volume: options.sound });
  if (window.__SU) window.__SU.audio = audio;
  const listeners = [];
  const timing = params.debug || params.bench;
  // ---- U21: the new UI layer, its layout and the B-KIT modules (optional until they exist) ----
  const uiKit = { UI_RGB: UI_RGB_FALLBACK, UI: null, createUI: null, CURSORS: null };
  try { const m = await import('../game/ui/palette.js'); if (Array.isArray(m.UI_RGB)) uiKit.UI_RGB = m.UI_RGB; uiKit.UI = m.UI || null; uiKit.BOARD_RGB = m.BOARD_RGB || []; } catch { /* B-KIT palette not there yet */ }
  try { const m = await import('../game/ui/runtime.js'); uiKit.createUI = m.createUI || null; } catch { /* B-KIT runtime not there yet */ }
  try { const m = await import('../game/ui/icons.js'); uiKit.CURSORS = m.CURSORS || null; } catch { /* B-KIT icons not there yet */ }
  const uiModeOpt = { mode: q.ui === 'full' || q.ui === 'compact' ? q.ui : 'auto' };   // ?ui=full|compact forces the size
  const uiLay = uiLayout(layout.cw || REF_W, layout.ch || REF_H, window.devicePixelRatio || 1, uiModeOpt);
  const uiLayNext = { ...uiLay };
  const uiLayer = createLayer(uiLay.uw, uiLay.uh);
  // every renderer registers the P1/P2 UI colours first (hud.md §0), so the menus can
  // draw U1/U2 with or without a match (createHud's palette.add then finds the same slots);
  // U21: then the new UI slots (ui:HI, ui:LO) in a fixed order, and the UI layer is bound
  const uiColours = [['ui:U1', UI_COLOURS.U1], ['ui:U2', UI_COLOURS.U2], ...uiKit.UI_RGB];
  const uiPassOn = !(q.nouipass && q.nouipass !== '0');   // ?nouipass=1: perf A/B (UI-U21.md §7)
  const uiPal = { ok: true, checked: false };
  // U67: the menu's renderers also hold the board colours at fixed slots (the manager's board previews); a match keeps its palette for the kits
  const menuColours = [...uiColours, ...(uiKit.BOARD_RGB || [])];
  const mkR = (menu = false) => {
    const r = createRenderer({ glc, T, layout, timing, uiPass: uiPassOn, uiColours: menu ? menuColours : uiColours });
    r.setUiLayer(uiLayer, uiLay);
    if (!uiPal.checked && uiKit.UI) {
      // the kit's index table must match what the renderers registered (same order everywhere)
      uiPal.checked = true;
      for (let i = 2; i < uiColours.length; i++) {
        const key = uiColours[i][0].replace(/^ui:/, '');
        if (key in uiKit.UI && uiKit.UI[key] !== r.uiIdx[i]) { uiPal.ok = false; console.warn(`U21 UI palette: ${key} is ${r.uiIdx[i]} in the renderer, ${uiKit.UI[key]} in game/ui/palette.js`); }
      }
    }
    return r;
  };
  const layer = createLayer(layout.fw || REF_W, layout.fh || REF_H);
  const input = createInput({
    getFrameRect: () => { const d = window.devicePixelRatio || 1; return { x: layout.x / d, y: layout.y / d, w: layout.w / d, h: layout.h / d, fw: layout.fw || REF_W, fh: layout.fh || REF_H, fill: !!ctx.fill }; },
    leftHanded: () => options.touchLayout === 'left',
    bindings: loadBindings(),     // U8: the CONTROLS remap ('su.keys')
    padMap: loadPadMap(),         // U24: the pad remap ('su.pad')
    cursorTarget: ctx.canvas,     // U21: CSS pixel cursors on the new UI
  });
  let seedN = (params.seed >>> 0) || 1;
  const nextSeed = () => (seedN = (Math.imul(seedN, 1664525) + 1013904223) >>> 0);

  // ---- options → tuning / layout / listeners ----
  function applyOpts() {
    // U11: the pitch type is a match condition (setup.conditions → aux.surf), not a T-wide option
    try { applyOptions(T, { difficulty: options.difficulty, aftertouch: options.aftertouch, pitchType: 'normal' }); } catch (e) { console.warn(e); }
    ctx.setZoom?.(options.zoom | 0);
    // U21 G1: OPTIONS > UI SIZE (AUTO / FULL / COMPACT) applies live (syncUi re-lays the UI next render); ?ui= wins
    if (q.ui !== 'full' && q.ui !== 'compact') uiModeOpt.mode = options.uiSize === 'full' || options.uiSize === 'compact' ? options.uiSize : 'auto';
    audio.setVolume(options.sound); audio.setMusic(options.music ?? 3);
    if (window.__SU) window.__SU.options = options;
    window.dispatchEvent?.(new CustomEvent('su-options', { detail: options }));
  }
  applyOpts();

  // ---- state ----
  let flow = 'menu';            // 'menu' | 'match'
  let overlay = null;           // match overlay: null | 'pause' | 'half' | 'full' | 'left' (online: the other side quit)
  let match = null, matchR = null, lastCfg = null, halfShown = 0, overlayT = 0, room = null;
  let demo = null, demoR = null, demoBusy = false;
  let demoStop = 0, stopN = 0;   // stopDemo() generation (an in-flight startDemo checks it)
  let teamR = null, teamCV = null, figDraws = [null, null];
  const teamView = { camPx: [100, 120], sun: T.render.light.sunDir, pitch: { markings: false, type: 'normal' },
    goals: [], flags: false, characters: [], ball: null, hud: [], debugView: 'none', hudLayer: layer };
  const ramps = new Map();
  let figReq = null;

  // ---- demo (attract / menu background): CPU vs CPU on a renderer of its own ----
  async function startDemo() {
    if (demoBusy) return;
    demoBusy = true;
    demoStop = stopN;
    try {
      const list = shipped.teams || [];
      const a = nextSeed() % list.length; let b = nextSeed() % list.length; if (b === a) b = (a + 1) % list.length;
      // U2: the demo plays on the chosen pitch size; the profile is set before the renderer
      // exists (render passes read the pitch geometry at creation)
      const ps = pitchPreset(options.pitchSize).pitchScale;
      setPitchScale(ps);
      // U3 (D-U3-front-4): build the next demo on a NEW renderer while the old one keeps
      // drawing, then swap. Disposing the old renderer before the await left `demo` (still
      // rendered every frame) on dead targets: "Cannot read properties of null (reading
      // 'fbo')" ~2 min into the menus, when the attract match ended and restarted.
      let r = mkR(true), d;
      const make = () => createPlay({ T, teams: shipped, renderer: r, lib, layout, cfg: { home: list[a].code, away: list[b].code, humans: [null, null], halfLength_s: 60, seed: nextSeed(), sfx: false, pitchScale: ps,
          auto: [true, true], offside: !!options.offside, difficulty: options.difficulty }, audio });
      try { d = await make().catch((e) => { if (!/palette full/.test(e?.message)) throw e; r.dispose(); r = mkR(); return make(); }); } catch (e) { r.dispose(); throw e; }
      // a match started (or the demo was stopped) while this one was being built: drop it
      if (flow === 'match' || demoStop !== stopN) { r.dispose(); return; }
      const oldR = demoR;
      demoR = r; demo = d;
      if (oldR && oldR !== r) oldR.dispose();
    } finally { demoBusy = false; }
  }
  function stopDemo() { demo = null; demoR?.dispose(); demoR = null; stopN++; }

  // ---- team-select kit figures (the real renderer; the hud pass zooms them ×3) ----
  function buildFigures(req) {
    if (!teamR || teamR.palette.size > 40) { teamR?.dispose(); teamR = mkR(true); teamCV = createCharacterView({ T, palette: teamR.palette }); ramps.clear(); figDraws = [null, null]; }
    teamView.characters.length = 0;
    req.forEach((f) => {
      if (!f.team) return;
      const key = `${f.team.code}:${f.kit}`;
      let r = ramps.get(key);
      if (!r) {
        try {
          const kit = teamCV.kitRamps(f.team.kits[f.kit] || f.team.kits.home, key);
          const pl = (f.team.players || []).find((p) => p.pos === 'FW' && p.starter) || f.team.players?.[0];
          const look = pl?.look || {};
          let skin, hair;
          try { skin = teamCV.skinRamp(look.skin ?? 1); } catch { skin = teamCV.skinRamp(1); }
          try { hair = look.hairColor && look.hairColor !== 'none' ? teamCV.hairRamp(look.hairColor) : teamCV.hairRamp('black'); } catch { hair = teamCV.hairRamp('black'); }
          r = { ramps: { ...kit, skin, hair, glove: skin }, pattern: kit.pattern || 'plain', look };
          ramps.set(key, r);
        } catch (e) { console.warn('kit figure', e); return; }
      }
      const d = figDraws[f.side] || (figDraws[f.side] = teamCV.createDraw(f.side));
      d.objId = 40 + f.side;
      d.ramps = r.ramps; d.pattern = r.pattern;
      d.look.hairStyle = r.look.hairColor === 'none' ? 'bald' : (r.look.hairStyle || 'short');
      d.look.height = r.look.height ?? 1;
      const [sx, sy] = figSrc(f.side);
      teamCV.pose(d, { face: Math.PI / 2, rot: rotIdle, heightClass: d.look.height,
        rootPx: [teamView.camPx[0] + sx + 16, teamView.camPx[1] + sy + 25] });   // U8: centred in the 32×28 source of the ×2 zoom
      teamView.characters.push(d);
    });
  }

  // ---- U2: menu origin (320×256 layouts centred in the variable frame) ----
  let uiOx = 0, uiOy = 0;
  const figSrcBuf = [[0, 0], [0, 0]];
  function figSrc(side) { const b = figSrcBuf[side]; b[0] = FIG_SRC[side][0] + uiOx; b[1] = FIG_SRC[side][1] + uiOy; return b; }
  /** Fit the HUD layer to the frame and update the menu origin; true when the origin moved. */
  function syncFrame() {
    layer.resize(layout.fw || REF_W, layout.fh || REF_H);
    const ox = Math.max(0, (layer.w - REF_W) >> 1), oy = Math.max(0, (layer.h - REF_H) >> 1);
    const moved = ox !== uiOx || oy !== uiOy;
    uiOx = ox; uiOy = oy;
    return moved;
  }

  // ---- U2: zoom (play) ----
  const ZOOM_SHOW = 75;               // indicator ticks (1.25 s)
  let zoomShowT = -1e9, tickN = 0;
  function zoomStep(d, show = true) {
    if (!ctx.setZoom) return;
    const zi = ctx.zoomInfo();
    const z = Math.max(-zi.def, Math.min(zi.n - 1 - zi.def, zi.offset + d));
    if (z !== zi.offset || options.zoom !== z) {
      options.zoom = z;
      ctx.setZoom(z);
      saveOptions(options);
      if (window.__SU) window.__SU.options = options;
    }
    if (show) zoomShowT = tickN;
  }
  // U57: an offside replay zooms out (fill mode) to the nearest level whose frame holds the passer and the
  // offside player (director.zoomNeed), and back to the player's level when it ends. Not saved in the options.
  let rzSaved = null;
  function replayZoom(dir) {
    if (!ctx.setZoom || !ctx.zoomInfo || !dir) return;
    const need = dir.zoomNeed;
    if (need && rzSaved === null) {
      const zi = ctx.zoomInfo();
      if (zi.n <= 1) return;
      let pick = 0;                                     // the farthest level if none holds them
      for (let i = zi.index; i >= 0; i--) {
        const k = zi.scale / zi.scales[i];
        if (zi.fw * k >= need.w && zi.fh * k >= need.h) { pick = i; break; }
      }
      if (pick !== zi.index) { rzSaved = zi.offset; ctx.setZoom(pick - zi.def); }
    } else if (!need && rzSaved !== null) { ctx.setZoom(rzSaved); rzSaved = null; }
  }
  function drawZoom(L) {
    const t = tickN - zoomShowT;
    if (t < 0 || t >= ZOOM_SHOW || !ctx.zoomInfo) return;
    const zi = ctx.zoomInfo(), n = zi.n, cw = 6 * n + 2;
    const label = 'ZOOM', lw = 23, w = lw + 6 + cw + 4;
    const x0 = (L.w >> 1) - (w >> 1), y0 = 20;
    fillRect(L, x0 - 2, y0 - 2, x0 + w + 1, y0 + 9, 7);
    drawText(L, label, x0, y0, 4);
    for (let i = 0; i < n; i++) {
      const bx = x0 + lw + 6 + 6 * i, h = 2 + i;   // growing bars: far (small) → near (tall)
      fillRect(L, bx, y0 + 7 - h, bx + 3, y0 + 7, i === zi.index ? (matchR?.uiIdx?.[0] ?? 4) : i === zi.def ? 4 : 8);
    }
  }

  // ---- U88: WATCH — a manager's match that nobody plays: speed and pause, on a bar at the foot of the frame ----
  const SPEEDS = [1, 2, 4], WB = { w: 116, h: 13 };
  const NO_SH = { shadow: 0 };
  let watchK = 0;                                   // SPEEDS index, kept from match to match
  function playMode() { input.setMode(match?.watch ? 'watch' : 'play'); }
  /** The bar's cells: [x0, x1] of PAUSE, x1, x2, x4 (frame px); y0 = its top. */
  const watchX = (L, i) => (L.w >> 1) - (WB.w >> 1) + (i ? 44 + 24 * (i - 1) : 0), watchY = (L) => L.h - WB.h - 4;
  function drawWatch(L) {
    const y = watchY(L), hot = matchR?.uiIdx?.[0] ?? 4;
    fillRect(L, watchX(L, 0), y, watchX(L, 0) + WB.w - 1, y + WB.h - 1, 7);
    drawText(L, 'PAUSE', watchX(L, 0) + 6, y + 3, 4);
    SPEEDS.forEach((k, i) => { const x = watchX(L, i + 1); if (i === watchK) fillRect(L, x + 1, y + 1, x + 22, y + WB.h - 2, hot); drawText(L, `X${k}`, x + 6, y + 3, i === watchK ? 7 : 4, i === watchK ? NO_SH : undefined); });
  }
  function watchNav(ev) {
    const t = ev.type;
    if (t === 'left' || t === 'down') watchK = Math.max(0, watchK - 1);
    else if (t === 'right' || t === 'up') watchK = Math.min(SPEEDS.length - 1, watchK + 1);
    else if (t === 'fire') match.skip();
    else if (t === 'tap') {
      const L = layer, x = ev.x + uiOx, y = ev.y + uiOy, x0 = watchX(L, 0);
      if (y >= watchY(L) - 6 && x >= x0 - 4 && x < x0 + WB.w + 4) { if (x < x0 + 44) openPause(); else watchK = Math.min(2, ((x - x0 - 44) / 24) | 0); } else match.skip();
    }
  }

  // ---- matches ----
  /**
   * U11 (game/conditions.js): the match conditions: a cup fixture's own (random, from the cup seed),
   * else OPTIONS → PITCH / WEATHER (RANDOM parts and a windy weather's wind draw one front-end seed).
   */
  function condFor(sel) {
    if (sel?.cup?.cond) return normalizeConditions(sel.cup.cond);
    if (sel?.mgr?.cond) return normalizeConditions(sel.mgr.cond);   // U18 M2: the manager fixture's own
    const pt = options.pitchType, wt = options.weather || 'clear';
    const needSeed = pt === 'random' || wt === 'random' || wt === 'wind' || wt === 'storm';
    return conditionsFromOptions(pt, wt, needSeed ? nextSeed() : 1);
  }
  // U26 (D-U26-2): OPTIONS → MODE. SIMULATION: halves of SIM LENGTH, aux.sim (U94: on the PITCH SIZE chosen, as ARCADE; CLASSIC = the real 68 x 110 m)
  function simMode() { return options.mode === 'simulation'; }
  function matchHalf() { return simMode() ? (options.simHalf || 1200) : options.halfLength; }
  function matchPitchScale() { return pitchPreset(options.pitchSize).pitchScale; }
  function matchCfg(sel) {
    const cond = condFor(sel);
    const hs = sel.humanSide | 0;   // INTERNATIONAL CUP: the user's team may play away (P1 controls team 1)
    return {
      sel,   // U95: REMATCH builds the match again from it, with the options of then
      mode: sel.mode, home: sel.home, away: sel.away, kits: sel.kits,
      // CUP co-op (sel.coop): P1 and P2 both on the user's nation
      humans: sel.mode === 'local2' ? [{ team: 0 }, { team: 1 }] : sel.coop ? [{ team: hs }, { team: hs }]
        : sel.watch ? [null, null]   // U88: the manager watches: nobody holds a player
        : sel.solo ? [{ team: hs, solo: true, player: sel.solo.player | 0, gkAssist: options.keeperAssist !== false }, null]   // U16 J1: single-player mode (one human, offline); U17 J2: KEEPER ASSIST
          : [{ team: hs }, null],
      ...(sel.solo ? { solo: { player: sel.solo.player | 0 } } : {}),
      ...(sel.watch ? { watch: { team: hs } } : {}),   // U88
      ...(sel.drill ? { drill: sel.drill } : {}),   // U56 (D-U56-3): DRIBBLE PRACTICE
      knockout: !!sel.knockout,                      // cup knockouts: extra time + shoot-out (rules.js)
      ...(sel.knockout && sel.firstLeg ? { firstLeg: sel.firstLeg.slice() } : {}),   // U65: the second leg of a manager's tie
      ...(sel.cup ? { cup: { ...sel.cup } } : {}),
      ...(sel.teamOverride ? { teamOverride: sel.teamOverride } : {}),   // U15: cup condition of the user's nation
      ...(sel.mgr ? { mgr: { ...sel.mgr } } : {}),                       // U18 M2: MANAGER fixture (full time → season)
      ...(sel.ads ? { ads: sel.ads } : {}),                               // U65: the boards' texts
      ...(sel.start ? { start: sel.start } : {}),                         // U76
      ...(sel.rules ? { rules: { ...sel.rules } } : {}),                 // U21: manager season rules { maxSubs, backPass } (play.js → setup.rules)
      ...(sel.extraTeams ? { extraTeams: sel.extraTeams } : {}),         // U18 M2: club teams (not in teams.json)
      halfLength_s: sel.drill ? 1800 : matchHalf(), seed: nextSeed(), cond,   // U56: a practice runs 30 min a half; U11: pitch + weather; U26: SIMULATION half
      pitchScale: matchPitchScale(),   // U2; U94: in SIMULATION too
      ...(simMode() ? { sim: true } : {}),   // U26 (D-U26-2): OPTIONS → MODE SIMULATION
      // U5: SQUAD / TACTIC picks (menus) and the offside option; CPU sides adjust by the score
      ...(sel.tactics ? { tactics: sel.tactics, duties: sel.duties, lineups: sel.lineups } : {}),
      ...(sel.insts ? { insts: sel.insts } : {}),   // U6: per-player orders (D-U6-game-0)
      ...(sel.zones ? { zones: sel.zones } : {}),   // U66: drawn spots and zones
      ball: { ...menus.ballOpts },                  // U6: OPTIONS → BALL PHYSICS (D-U6-front-5)
      ...(sel.formations ? { formations: sel.formations } : {}),
      offside: sel.offside ?? !!options.offside,
      difficulty: options.difficulty,
      switchAssist: options.switchAssist === 'assisted',   // U9 (D-U9-3): OPTIONS → SWITCH
      auto: sel.auto ?? (sel.mode === 'local2' ? [false, false] : hs ? [true, false] : [false, true]),   // QA may override
    };
  }
  async function startMatch(cfg, session = null) {
    lastCfg = cfg;
    endMatch();
    stopDemo();
    applyOptions(T, { pitchType: 'normal' });   // U11: surfaces are per match (cfg.cond → aux.surf)
    // U2: pitch size BEFORE the renderer (its passes read the pitch geometry at creation).
    // Online: the room built the match on the host's pitch (config.pitchScale → state.aux.pitch).
    const ps = session ? (session.view?.aux?.pitch ?? session.config?.pitchScale ?? session.setup?.pitchScale) : cfg.pitchScale;
    if (ps) setPitchScale(ps);
    matchR = mkR();
    squadQ.length = 0; squadSentT = -1e9;   // U6-fix: no queued sub carries into a new match
    // U15: a cup match plays the user's nation with its cup condition (form, fatigue, injured players out)
    const ov = cfg.teamOverride;
    let tj = ov ? { base: teams,  ...teams, teams: (teams.teams || []).map((t) => (t.code === ov.code ? ov : t)) } : teams;
    // U18 M2: MANAGER club teams replace a same-code team or join the list (codes avoid national ones)
    if (cfg.extraTeams?.length) {
      const ex = new Map(cfg.extraTeams.map((t) => [t.code, t]));
      tj = { base: teams, ...tj, teams: [...(tj.teams || []).filter((t) => !ex.has(t.code)), ...cfg.extraTeams] };
    }
    match = await createPlay({ T, teams: tj, renderer: matchR, input, lib, cfg, session, audio, layout });
    if (match.drill?.info) match.drill.onOver = (pts) => {   // U78
      const b = saveBest(cfg.drill, pts);
      earn(practiceFeats(Object.keys(CHALLENGES).map((k) => { const M = CHALLENGES[k].medals; return b[k] >= M[2] ? 3 : b[k] >= M[1] ? 2 : b[k] >= M[0] ? 1 : 0; })));   // U80
    };
    // U80: one human against the computer, on this machine
    const hs = match.setup.humans || [];
    feats = !match.online && !match.drill && !!hs[0] !== !!hs[1] && !cfg.mgr?.joined ? createMatchFeats({ team: hs[1] ? 1 : 0, level: cfg.difficulty || options.difficulty }) : null;
    const comp = cfg.cup || cfg.mgr;   // U18 M2: manager matches record like cup matches
    cupStartNums = match.state.players.filter((p) => comp && p.team === (comp.userSide | 0)).map((p) => p.num);
    flow = 'match'; overlay = null; halfShown = 0; overlayT = 0;
    cupGoals.length = 0; injuredNums.length = 0; cupDone = false;
    playMode();
    menus.prev.length = 0;
    if (window.__SU) window.__SU.match = { state: match.state, prev: match.prev, setup: match.setup, cam: match.cam, view: match.mv, hud: match.hud, T };
  }
  function endMatch() {
    if (!match) return;
    match.dispose(); match = null;
    matchR?.dispose(); matchR = null;
    overlay = null;
  }
  async function toMenus(screen) {
    endMatch();
    flow = 'menu'; input.setMode('menu');
    menus.prev.length = 0;
    menus.go(screen, { replace: true });
    if (!demo) await startDemo();
  }
  function closeRoom() { try { room?.close(); } catch { /* closed */ } room = null; }

  // ---- INTERNATIONAL CUP: goals of the cup match in play (scene side), result at full time ----
  const cupGoals = [], injuredNums = [];
  let cupDone = false, cupStartNums = [];
  let feats = null;                                 // U80: feats.js of the match in play
  const isCupMatch = () => !!(lastCfg?.cup && match);
  const isMgrMatch = () => !!(lastCfg?.mgr && match && !match.online);   // U18 M2: offline only
  /** The side that records the cup result: offline, or the host of a CUP co-op room (the guest mirrors). */
  const cupRecorder = () => !match?.online || match.session?.role === 'host';
  function cupCollect(ev, st) {
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.kind === 'injury' && e.team === ((lastCfg.cup || lastCfg.mgr).userSide | 0)) injuredNums.push(st.players[e.player].num);   // U75
      if (e.kind !== 'goal') continue;
      const p = st.players[e.scorer];
      const src = p ? (match.setup?.teams?.[p.team]?.players || []).find((q) => q.num === p.num) : null;
      cupGoals.push({ team: e.team, num: p?.num ?? 0, name: src?.shortAscii || src?.short || src?.name || '',
        minute: match.hud?.minuteOf ? match.hud.minuteOf(st) : 1, ...(e.own ? { own: true } : {}) });
    }
  }
  function cupFinish(st) {
    if (cupDone) return;
    cupDone = true;
    const r = typeof RULES.matchResult === 'function' ? RULES.matchResult(st) : { score: st.score.slice(), pens: null, extraTime: false };
    try {
      // U15: who played and how tired they ended (cup fatigue, injuries, form): the starters and every
      // player on the pitch at the end (a sub who came on counts half a match)
      const comp = lastCfg.cup || lastCfg.mgr;
      const us = comp.userSide | 0, played = [];
      for (const p of st.players) if (p.team === us && !p.sentOff) played.push({ num: p.num, frac: cupStartNums.includes(p.num) ? 1 : 0.5, sta: p.stamina ?? 1 });
      for (const n of cupStartNums) if (!played.some((q) => q.num === n)) played.push({ num: n, frac: 0.6, sta: 0.6 });
      for (const p of st.players) if (p.team === us && p.sentOff) { const q = played.find((x) => x.num === p.num); if (q) q.red = true; else played.push({ num: p.num, frac: 0.5, sta: 0.6, red: true }); }   // U73: a red card = out of the next match
      for (const q of played) { q.live = true; if (injuredNums.includes(q.num)) q.inj = true; }   // U75: the injuries seen on the pitch are the ones that count
      const res = { score: r.score.slice(), pens: r.pens ? r.pens.slice() : null, extraTime: !!r.extraTime, scorers: cupGoals.slice(), played, ratings: match.hud?.ratings?.() || null };
      if (lastCfg.mgr) (lastCfg.mgr.pro ? menus.pro : menus.mgr).record(res, lastCfg.mgr.id);   // U18 M2: the season takes the result
      else menus.cup.record(res, lastCfg.cup.id);
    } catch (e) { console.warn('cup result', e); }
  }

  // ---- menus ----
  const env = {
    /** U80: the goals kept of the match: { of, n (shown now), now, codes }. */
    goals: () => (match?.goals ? { of: match.goals.length, n: match.showingN, now: match.showing, codes: match.setup.teams.map((t) => t.code) } : null),
    actions(kind, data) {
      switch (kind) {
        case 'goalsOn': if (match?.showGoals(0)) menus.go('goals', { replace: true }); break;   // U80
        case 'goalNext': match?.showGoals(match.showingN < match.goals.length ? match.showingN : 0); break;
        case 'goalsOff': match?.showGoals(null); menus.go('full', { replace: true }); break;
        case 'options': saveOptions(options); applyOpts(); break;
        case 'figures': figReq = data; buildFigures(data); break;
        case 'start':
          if (data.online) {
            if (data.online.role === 'host') {
              // U6: custom teams travel in the room setup (room.js packs them with GAME's packTeam)
              const cust = [data.home, data.away].map((c) => { if (data.teamOverride?.code === c) return data.teamOverride;   // U15: cup condition
                const t = (teams.teams || []).find((x) => x.code === c); return t?.custom ? t : null; });
              data.online.start({ home: data.home, away: data.away, halfLength_s: matchHalf(), difficulty: options.difficulty, seed: nextSeed(),
                ...(cust[0] || cust[1] ? { custom: cust } : {}),
                pitchScale: matchPitchScale(),   // U2: the host's pitch size applies to both
                ...(simMode() ? { sim: true } : {}),   // U26: the host's MODE applies to both
                cond: condFor(data),                                     // U11: the host's pitch + weather apply to both
                // U5 (tactics.md §8): the host's offside option and his side's SQUAD / TACTIC pick
                offside: !!options.offside,
                switchAssist: options.switchAssist === 'assisted',   // U9: the host's SWITCH option applies to both
                ...(data.tactics ? { tactics: data.tactics, duties: data.duties, lineups: data.lineups, formations: data.formations } : {}),
                ...(data.insts ? { insts: data.insts } : {}),
                ...(data.zones ? { zones: data.zones } : {}),   // U66
                ...(data.cup ? { cup: data.cup, knockout: !!data.knockout, coopTeam: data.humanSide | 0 } : {}),   // CUP co-op
                ball: { ...menus.ballOpts } });   // U6: the host's ball physics apply to both
            }
            return;   // both sides start on the room's 'start' event
          }
          startMatch(matchCfg(data));
          break;
        case 'room': {
          room = data;
          // CUP co-op: the config names the cup fixture (full time → CONTINUE; the host records it)
          data.on?.('start', ({ session }) => { startMatch({ mode: 'online', online: true, ...(session.config?.cup ? { cup: session.config.cup } : {}) }, session); });
          data.on?.('closed', (info) => {
            // the other side quit / timed out mid-match: an OPPONENT LEFT card with MAIN MENU
            // only (B3-fix-ui; before, the normal FULL TIME card with REMATCH showed)
            const why = info?.reason || 'closed';
            if (why === 'closed') return;                  // our own close (quit / main menu)
            if (flow === 'match' && match?.online && overlay !== 'full') {
              menus.leftWhy = why; overlay = 'left'; overlayT = 0;
              menus.go('left', { replace: true }); input.setMode('menu');
            }
          });
          break;
        }
        case 'resume':
          overlay = null; menus.prev.length = 0; playMode();
          if (match?.online) room?.pause?.(false);   // U7: both sides report; play resumes when neither is in the menu
          break;
        case 'continue': overlay = null; playMode(); break;
        case 'setTactic': setTactic(data); break;
        case 'ballOpts':
          // U6: offline, a change in the pause applies to the match in play (the sim rebuilds its
          // ball params when aux bp* change, D-U6-game-0); online the room's (host's) values stay
          if (match && !match.online) {
            const a = match.state.aux;
            a.bpSpeed = data.speed; a.bpGrav = data.gravity; a.bpDrag = data.drag; a.bpRoll = data.friction; a.bpBounce = data.bounce; a.bpCurl = data.curl;
          }
          break;
        case 'quit':
          closeRoom();
          // a cup match quit from the pause records nothing (the user can replay it): back to the hub
          if (isCupMatch() && !cupDone && cupRecorder()) { toMenus('title').then(() => menus.cup.hub()); break; }
          if (isMgrMatch() && !cupDone) { toMenus('title').then(() => (lastCfg.mgr.pro ? menus.pro : menus.mgr).hub()); break; }   // U18 M2: same for the manager
          toMenus('title'); break;
        case 'cupContinue': toMenus('title').then(() => menus.cup.continueAfterMatch()); break;
        case 'mgrContinue': toMenus('title').then(() => (lastCfg.mgr.pro ? menus.pro : menus.mgr).continueAfterMatch()); break;   // U18 M2
        case 'rematch': if (lastCfg && !lastCfg.online) startMatch(lastCfg.sel ? matchCfg({ ...lastCfg.sel, offside: undefined }) : { ...lastCfg, seed: nextSeed() }); else { closeRoom(); toMenus('play'); } break;
        case 'newTeams': {
          const mode = lastCfg?.mode || 'cpu';
          closeRoom();
          toMenus('play').then(() => { if (mode !== 'online') menus.openTeams(mode, null, !!lastCfg?.solo); });   // U16 J1: PLAYER MODE again
          break;
        }
        case 'mainMenu': closeRoom(); toMenus('title'); break;
        default: break;
      }
    },
    hasSecondDevice: () => input.secondDevice(),
    touchOnly: () => input.touchOnly,
    roomApi: () => import('../net/room.js'),
    // ?broker=ws://host:port/peerjs?key=peerjs selects a self-hosted broker (server/broker.mjs; tests)
    roomOpts: () => ({ T, teams: shipped, name: 'PLAYER', ...(q.broker ? { brokers: [q.broker] } : {}) }),
    copy: (text) => copyText(text),
    hud: () => match?.hud || null,
    ui: () => (flow === 'match' ? matchR : menus.figScreen && teamR ? teamR : demoR)?.uiIdx || null,
    lastDevice: () => input.lastDevice(false),   // U21: legacy screens keep the pre-mouse answer
    lastDeviceUi: () => input.lastDevice(),      // U21: 'key' | 'pad' | 'touch' | 'mouse' | null
    soundHint: () => audio.state === 'locked' && input.pads.lastUse > 0 && !input.keyboard.lastUse && !input.touch.lastUse,
    state: () => match?.state || null,
    isOnline: () => !!match?.online,
    textEntry: (on, o) => { input.textEntry(on, o); input.wasdNav = !on; },
    // U8: keyboard remap (OPTIONS → CONTROLS)
    bindings: () => input.bindings,
    setBindings: (b) => { input.setBindings(b); saveBindings(b); },
    captureKey: (on) => input.captureKey(on),
    padMap: () => input.padMap,                                        // U24 (D-U24-6)
    setPadMap: (m) => { input.setPadMap(m); savePadMap(m); },
    rstick: () => input.rstick, setRstick: (on) => input.setRstick(on),   // U56 (D-U56-2): right-stick dribbles (saved by gamepad.js)
    capturePad: (on) => input.capturePad(on),
    // U6: TEAM EDITOR (owner item 4): GAME's pure importer, Wikipedia fetch, custom teams
    importer: async () => { if (!TI) TI = await import('../game/teamimport/index.js'); return TI; },
    wikiModule: () => import('../game/teamimport/wiki.js'),
    shippedTeams: () => shipped,   // U6-fix: the editor's import borrows the shipped kit of the same country
    fetchText: async (url) => {
      const r = await fetch(url, { headers: { 'Api-User-Agent': 'SoccerUnited-TeamEditor/1.0 (browser game; one request per import)' } });
      if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
      return r.text();
    },
    download: (name, text) => {
      try {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: name.endsWith('.json') ? 'application/json' : 'text/csv' }));
        a.download = name; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      } catch { /* no download in this browser: the clipboard copy remains */ }
    },
    customTeams: () => customs,
    saveCustomTeams: (arr) => {
      customs = arr.slice();
      try { localStorage.setItem(customKey(), JSON.stringify(customs)); } catch (e) { console.warn('custom teams not saved', e); }
      teams = merged(customs);
      menus.setTeams(teams);
    },
    figureSrc: (side) => figSrc(side),
    /** U2: the zoom level in use, as an offset from the screen's default (options ZOOM row). */
    zoomOffset: () => (ctx.zoomInfo ? ctx.zoomInfo().offset : options.zoom),
    zoomStep: (d) => zoomStep(d, false),
    /** U2: online, the match's (the host's) pitch preset id. */
    matchPitch: () => (match?.online ? pitchPreset(match.state?.aux?.pitch ?? PITCH_SCALE).id : null),
    /** U11: online, the match's (the host's) conditions { surface, weather, ... }. */
    matchCond: () => (match?.online && match.state?.aux ? condOfAux(match.state.aux) : null),
    pausedBy: () => null,
    // INTERNATIONAL CUP
    cupMatch: () => isCupMatch(),
    mgrMatch: () => isMgrMatch(),                                   // U18 M2
    mgrSeed: () => (Date.now() ^ nextSeed()) >>> 0,
    nationalCodes: () => (shipped?.teams || []).map((t) => t.code),   // U18 M2: club codes avoid them
    cupSeed: () => (Date.now() ^ nextSeed()) >>> 0,
    // U5: SQUAD / TACTIC
    tactics: () => tacApi,
    T: () => T,
    // U6-fix: changes queued for the next dead ball (the pause SQUAD shows them as made)
    pendingSquad: (t) => squadQ.filter((q) => q.team === t).map((q) => q.change),
    /** Local human teams of the match in play: [{ team, label, side }] (pause → TACTICS). */
    humanTeams: () => {
      if (!match) return [];
      if (match.online) {
        const sl = match.session?.slot ?? 0;
        // U8 co-op: the host sets the shared team's tactic; the guest has none (the CPU side is the host's)
        const ct = match.session.config?.coopTeam === 1 ? 1 : 0;   // CUP co-op away: the shared team is 1
        if (match.session?.config?.coop) return sl === 0 ? [{ team: ct, label: 'YOU', side: ct }] : [];
        return [{ team: sl, label: 'YOU', side: sl }];
      }
      if (match.watch) return [{ team: match.watch.team, label: 'YOU', side: match.watch.team }];   // U88
      const hs = match.setup?.humans || [];
      const out = [];
      hs.forEach((h, k) => { if (h && !out.some((o) => o.team === h.team)) out.push({ team: h.team, label: k ? 'P2' : 'P1', side: k }); });
      return out;
    },
    matchTeams: () => match?.setup?.teams || [null, null],
    matchKits: () => match?.setup?.kits || null,
    /**
     * U6 (D-U6-front-2): palette index of an RGB colour for menu art (board shirts, the fit
     * green) in the renderer drawing the menus now; nearest existing colour when it is full.
     */
    ink: (rgb) => {
      const r = (flow === 'match' ? matchR : menus.figScreen && teamR ? teamR : demoR);
      if (!r) return -1;
      const pal = r.palette, k = rgb.join(',');
      let i = pal.indexOf(rgb);
      if (i >= 0) return i;
      try { return pal.add(`ui:${k}`, rgb); } catch { /* full: nearest */ }
      let best = -1, bd = 1e9;
      pal.colours.forEach((c, j) => { const d = (c[0] - rgb[0]) ** 2 + (c[1] - rgb[1]) ** 2 + (c[2] - rgb[2]) ** 2; if (d < bd) { bd = d; best = j; } });
      return best;
    },
  };

  /**
   * U5 (tactics.md §8, §9.4): a tactic change from the pause menu. Offline it is applied
   * between two sim steps (GAME's applyTacticChange); online it goes to the host (room api,
   * GAME's net) and shows once the host's FULL keyframe carries it.
   */
  function setTactic(ch) {
    if (!match || !ch) return;
    const code = match.setup?.teams?.[ch.team]?.code || '';
    const tac = { team: ch.team, form: ch.form, rec: ch.rec, duty: ch.duty, ...(ch.inst ? { inst: ch.inst } : {}), ...(ch.zones ? { zones: ch.zones } : {}) };
    // U6 (D-U6-game-0): substitutions / swaps go one by one at tick boundaries (squadQ, step())
    for (const c of ch.changes || []) squadQ.push({ team: ch.team, change: c, tries: 0 });
    if (match.online) {
      const send = room?.sendTactic || room?.setTactic || room?.tactic;
      if (typeof send === 'function') { send.call(room, tac); match.hud?.notice?.(`${code}: PENDING`); }
      else match.hud?.notice?.('ONLINE: TACTICS LOCKED');
      return;
    }
    tacApi.applyChange(match.state, ch.team, tac);
    if (!(ch.changes || []).length) match.hud?.notice?.(`${code}: NEW TACTIC`);
  }
  /**
   * U6: pending squad changes { team, change: { kind:'swap', a, b } | { kind:'sub', out, in } }.
   * Offline: GAME's applySquadChange between two sim steps (retried while the phase refuses,
   * e.g. a goal celebration); online: room.squad(change), one per 0.5 s per team (host rule).
   */
  const squadQ = [];
  let squadSentT = -1e9;
  function pumpSquad() {
    if (!match || !squadQ.length) { squadQ.length = 0; return; }
    const q = squadQ[0], st = match.state, teamData = match.setup?.teams?.[q.team];
    if (match.online) {
      if (tickN - squadSentT < 32) return;
      squadSentT = tickN; squadQ.shift();
      try { room?.squad?.(q.change); } catch (e) { console.warn('squad', e); }
      return;
    }
    if (typeof TEAMS.applySquadChange !== 'function') { squadQ.length = 0; return; }
    const chk = TEAMS.squadCheck ? TEAMS.squadCheck(T, st, q.team, q.change, teamData) : { ok: true };
    if (!chk.ok) {
      // U6-fix: subs wait for the next dead ball (GAME D-U6-fix-game-3), however long the ball stays in play
      if (chk.why === 'phase' && st.phase !== 'end') { if (++q.tries === 1 && q.change.kind === 'sub') match.hud?.notice?.('SUB AT NEXT STOPPAGE'); return; }
      squadQ.shift(); match.hud?.notice?.(chk.why === 'solo' ? 'YOU PLAY THE WHOLE MATCH' : `SUB REFUSED: ${String(chk.why || '').toUpperCase()}`);   // U17 J2
      return;
    }
    squadQ.shift();
    const ev = TEAMS.applySquadChange(T, st, q.team, q.change, teamData);
    if (ev) { emit([ev], st, 'match'); match.hud?.update?.(st, [ev]); }
  }
  /** U75: a CPU side's substitutions (an injured or tired player), at a dead ball, offline. */
  function cpuSubs() {
    const st = match.state;
    if (st.phase === 'play' || st.phase === 'end' || lastCfg?.drill) return;
    for (let t = 0; t < 2; t++) {
      if (match.watch?.team === t || (match.setup?.humans || []).some((h) => h && h.team === t)) continue;   // U88: his changes are his
      const team = match.setup?.teams?.[t], ch = cpuSub(T, st, t, team, RULES.gameMinute(st, T));
      const ev = ch && TEAMS.applySquadChange(T, st, t, ch, team);
      if (ev) { emit([ev], st, 'match'); match.hud?.update?.(st, [ev]); return; }
    }
  }
  // ?debug=true: DEBUG SETTINGS (view/debug-menu.js; live tuning overrides, export / import)
  if (params.debug) env.debugTune = (await import('../game/view/debug-menu.js')).createDebugMenu({ T, env });
  // ?debug=true: pause → CAPTURE POSES (every visible figure → the POSE INSPECTOR, scenes/pose-capture.js)
  if (params.debug) env.capturePoses = async () => (match && matchR ? (await import('./pose-capture.js')).capturePoses({ match, renderer: matchR, download: env.download }) : null);
  const menus = createMenus({ teams, options, env });

  // ---- clipboard (COPY LINK): async clipboard, textarea fallback ----
  function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    fallbackCopy(text); return Promise.resolve();
  }
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text; Object.assign(ta.style, { position: 'fixed', left: '-1000px' });
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* unsupported */ }
    ta.remove();
  }

  // ---- U21: the v2 UI (runtime, bridge, redraw policy) ----
  let devScreen = null;          // QA / dev: a v2 screen shown without the menus (__SU.game.ui.show)
  let uiRt = null, uiRtMode = null, uiDirty = true, uiDrawT = -1e9, uiShown = null;
  let uiText = false;            // U21 B-MKT: the OS text input is on for a focused v2 text box
  const uiStats = { redraws: 0, drawMs: 0, lastDrawMs: 0, maxDrawMs: 0, events: 0 };
  const uiPt = [0, 0];
  /** A no-op runtime until game/ui/runtime.js exists (the whole path still runs). */
  const stubRuntime = (mode) => ({ mode, layer: null, dirty: false, cursor: null,
    frame(L) { this.layer = L; }, end() {}, event() { return { used: false }; } });
  /** The v2 screen on screen now, or null (legacy screens, the match in play). */
  function activeV2() {
    if (flow === 'match' && match && !overlay) return null;
    return devScreen || menus.v2Screen?.() || null;
  }
  function uiRuntime() {
    if (!uiRt || uiRtMode !== uiLay.mode) {
      uiRtMode = uiLay.mode;
      try { uiRt = uiKit.createUI ? uiKit.createUI({ pal: uiKit.UI, mode: uiLay.mode }) : stubRuntime(uiLay.mode); } catch (e) { console.warn('UI runtime', e); uiRt = stubRuntime(uiLay.mode); }
      uiDirty = true;
    }
    return uiRt;
  }
  /** Keep the UI layout / layer / cursor scale in step with the canvas (no allocation when unchanged). */
  function syncUi() {
    const dpr = window.devicePixelRatio || 1;
    uiLayout(layout.cw || REF_W, layout.ch || REF_H, dpr, uiModeOpt, uiLayNext);
    if (sameUiLayout(uiLay, uiLayNext) && uiLay.dpr === uiLayNext.dpr) return false;
    Object.assign(uiLay, uiLayNext);
    uiLayer.resize(uiLay.uw, uiLay.uh);
    input.setCursorShapes(uiKit.CURSORS, Math.max(1, Math.round(uiLay.s / dpr)));
    uiDirty = true;
    return true;
  }
  input.setCursorShapes(uiKit.CURSORS, Math.max(1, Math.round(uiLay.s / (window.devicePixelRatio || 1))));
  /** The context handed to screen.draw(ui, uctx). */
  const uiFrameOpts = { device: null, hints: null };   // runtime.frame options (reused)
  const uctx = { layer: uiLayer, layout: uiLay, tick: 0, mode: 'full', device: null, env, menus, pal: null, uiIdx: null, figWin };
  // U21 G1 (D-U21-G1-4): the team-select kit figures on v2 screens are the real renderer seen through a
  // HUD zoom window (as in the legacy screen): figWin(side, x0, y0, x1, y1) (UI px box) picks an integer
  // zoom k that fits the box, stores the frame-px window and returns the UI rect to punch as HOLE
  // (inside the window, so only the zoomed figure shows through). render() writes it into layer.zoom.
  const figWins = new Int32Array(14);
  let figWinN = 0;
  function figWin(side, x0, y0, x1, y1) {
    if (!menus.figScreen || !teamR || side < 0 || side > 1) return null;
    const sc = (layout.w || REF_W) / (layout.fw || REF_W), us = uiLay.s;
    const fx = (ux) => (uiLay.x + ux * us - (layout.x || 0)) / sc, fy = (uy) => (uiLay.y + uy * us - (layout.y || 0)) / sc;
    const bx0 = Math.ceil(fx(x0)), by0 = Math.ceil(fy(y0)), bx1 = Math.floor(fx(x1 + 1)), by1 = Math.floor(fy(y1 + 1));
    const k = Math.max(1, Math.min(4, Math.floor((bx1 - bx0) / 32), Math.floor((by1 - by0) / 28)));
    const dw = 32 * k, dh = 28 * k;
    const dx = bx0 + ((bx1 - bx0 - dw) >> 1), dy = by0 + ((by1 - by0 - dh) >> 1);
    const b = side * 7, src = figSrc(side);
    figWins[b] = dx; figWins[b + 1] = dy; figWins[b + 2] = dw; figWins[b + 3] = dh;
    figWins[b + 4] = src[0]; figWins[b + 5] = src[1]; figWins[b + 6] = k;
    figWinN = Math.max(figWinN, side + 1);
    const ux = (f) => ((layout.x || 0) + f * sc - uiLay.x) / us, uy = (f) => ((layout.y || 0) + f * sc - uiLay.y) / us;
    return [Math.max(x0, Math.ceil(ux(dx))), Math.max(y0, Math.ceil(uy(dy))), Math.min(x1, Math.floor(ux(dx + dw)) - 1), Math.min(y1, Math.floor(uy(dy + dh)) - 1)];
  }
  /** Redraw the UI layer for screen v2 when needed (events, ui.dirty, ≤ 10 Hz idle). */
  function drawUi(v2) {
    const rt = uiRuntime();
    if (uiShown !== v2) { uiShown = v2; uiDirty = true; }
    // events / state changes redraw now; time-based things (focus ants, toast timers, a pending
    // tooltip, caret: runtime.anim; unknown runtimes: always) at most every UI_IDLE_TICKS
    if (!uiDirty && !rt.dirty && (tickN - uiDrawT < UI_IDLE_TICKS || rt.anim === false)) return;
    const t0 = performance.now();   // QA stats only (never drawn)
    uiDirty = false; uiDrawT = tickN;
    const dev = input.lastDevice() || 'mouse';
    uiLayer.origin(0, 0);
    uiLayer.clear();
    uctx.tick = tickN; uctx.mode = uiLay.mode; uctx.device = dev;
    const r = scene.renderer; uctx.pal = r?.palette || null; uctx.uiIdx = r?.uiIdx || null;
    uiFrameOpts.device = dev;
    rt.frame(uiLayer, tickN, uiFrameOpts);
    figWinN = 0;
    try { v2.draw(rt, uctx); } finally { rt.end(); }
    uiLayer.dim = true;
    input.setCursor(rt.cursor || 'arrow');
    // U21 B-MKT: a focused v2 text box (market NAME) takes letters as chars and raises the OS keyboard
    // U21 G1: full text entry (any printable char, case kept, spaces: names, URLs, the room link) unless
    // the focused box says text: { full: false } (letters and digits only, upper case)
    const tr = rt.textFocus ? rt.rect?.(rt.focusId)?.text : null;
    const tf = rt.textFocus ? (tr && tr.full === false ? 'code' : 'full') : false;
    if (tf !== uiText) { uiText = tf; env.textEntry(!!tf, tf === 'full' ? { full: true } : undefined); }
    const ms = performance.now() - t0;
    uiStats.redraws++; uiStats.lastDrawMs = ms; uiStats.drawMs += ms; if (ms > uiStats.maxDrawMs) uiStats.maxDrawMs = ms;
  }
  /** No v2 screen: the layer is cleared once (the pass then skips: no upload, no draw call). */
  function idleUi() {
    if (uiLayer.used || uiLayer.dim) uiLayer.clear();
    if (uiShown) { uiShown = null; input.setCursor(null); }
    if (uiText) { uiText = false; if (menus.screen !== 'join' && menus.screen !== 'editor') env.textEntry(false); }
  }
  /** Route one nav event to the v2 screen (UI px for pointer events). */
  function routeUi(v2, ev) {
    if (ev.type === 'zoomIn' || ev.type === 'zoomOut') return;
    if (ev.type === 'tap' && (ev.drag || ev.long)) return;   // a drag / long press never taps on the new UI
    let uev = ev;
    if (ev.cx != null && ev.cy != null && !ev.ui) {
      uiPoint(uiLay, ev.cx, ev.cy, uiPt);
      uev = { ...ev, x: uiPt[0], y: uiPt[1], ui: true };
    }
    uiStats.events++;
    uiDirty = true;
    // U21 G1: the v2 screen changed since the last draw (a nav() that switched screens, then another
    // event in the same frame): draw the new screen first so the event meets its regions, not the old ones
    if (uiShown !== v2) drawUi(v2);
    const rt = uiRuntime();
    let res = null;
    try { res = rt.event(uev); } catch (e) { console.warn('UI event', e); }
    if (res?.action != null) v2.action?.(res.action, uev);
    if (res?.used) return;
    if (v2.event?.(uev, res)) return;
    // unconsumed: legacy nav types (back, pause, fire, ...) go to the menus as before
    if (!NEW_EV.has(ev.type) && !PTR_EV.has(ev.type)) menus.handle(ev);
  }

  // ---- boot target ----
  await startDemo();
  const hashCode = /#join=([A-Za-z0-9-]+)/.exec(location.hash || '');
  if (hashCode) menus.joinFromLink(hashCode[1]);
  else if (q.go === 'match') {
    await startMatch(matchCfg({ mode: q.p2 === '1' ? 'local2' : 'cpu', home: q.home || 'BRA', away: q.away || 'ARG', kits: undefined,
      ...(q.player != null && q.p2 !== '1' ? { solo: { player: Number(q.player) | 0 } } : {}) }));   // U16 J1 QA: &player=k = PLAYER MODE on slot k
    if (Number(q.half) > 0) match.state.aux.halfLen = Number(q.half);
  } else if (q.go === 'drill') {   // U56: ?go=drill = DRIBBLE PRACTICE straight away
    await startMatch(matchCfg({ mode: 'cpu', home: q.home || 'BRA', away: q.away || 'ARG', kits: undefined, drill: q.drill || 'dribble' }));
  } else if (q.go === 'teams') { menus.go('play'); menus.openTeams(q.p2 === '1' ? 'local2' : 'cpu', null, q.solo === '1'); }   // U16 J1: &solo=1
  else if (q.go) { menus.go('play'); if (q.go !== 'play') menus.go(q.go); }
  // U21 dev / QA: ?uitest=1 shows the UI test screen (scenes/uikit.js) over the attract demo
  if (q.uitest && q.uitest !== '0') devScreen = (await import('./uikit.js')).createTestScreen({ kitFrame: q.uitest === 'kit' });

  // ---- per tick ----
  const hudOpts = { state: null, prev: null, alpha: 1, camPx: null, replay: false, paused: false, radar: false, quickRestarts: true, net: null, roots: null, refCard: null };
  const netInfo = { rtt: 0, stalledMs: 0 };
  function emit(ev, state, kind) { for (let i = 0; i < listeners.length; i++) listeners[i](ev, state, kind); }

  // menu blips (only where the menus take the event)
  const BLIP = { up: 'move', down: 'move', left: 'move', right: 'move', fire: 'ok', tap: 'ok', back: 'back', pause: 'ok' };
  function onNav(ev) {
    // U21: a v2 screen takes the events (UI px); none: the U21-only events are dropped
    const v2 = activeV2();
    if (v2) { const b = BLIP[ev.type]; if (b && !(ev.type === 'tap' && (ev.drag || ev.long))) audio.play('blip', 0, b); routeUi(v2, ev); return; }
    if (NEW_EV.has(ev.type)) return;
    // U2: zoom keys / wheel / pinch act in play only (menus are drawn at a level that holds 320×256)
    if (ev.type === 'zoomIn' || ev.type === 'zoomOut') { if (flow === 'match' && !overlay) zoomStep(ev.type === 'zoomIn' ? 1 : -1); return; }
    // taps arrive in frame px: the 320×256 menu layouts sit at the menu origin
    if (PTR_EV.has(ev.type) && (uiOx || uiOy)) ev = { ...ev, x: ev.x - uiOx, y: ev.y - uiOy };
    if (!(flow === 'match' && !overlay) || ev.type === 'pause') { const b = BLIP[ev.type]; if (b) audio.play('blip', 0, b); }
    if (flow === 'match' && !overlay) {
      if (ev.type === 'pause') {
        // U7 (owner): online the pause menu opens only at a dead ball; a press during play arms
        // it for the next stoppage (a second press cancels)
        if (match.online && match.state.phase === 'play') { pauseArmed = !pauseArmed; return; }
        openPause();
      } else if (match.watch) watchNav(ev);   // U88
      return;
    }
    menus.handle(ev);
  }

  // U7: online pause menu (both sides report it; net/room.js holds the match while either is in it)
  let pauseArmed = false;
  function openPause() {
    pauseArmed = false;
    overlay = 'pause'; menus.go('pause', { replace: true }); input.setMode('menu');
    if (match?.online) room?.pause?.(true);
  }
  /** U7: online banner while playing: armed pause, the other side in its pause menu, waiting for it. */
  function onlineNote() {
    if (!match?.online || !room) return null;
    if (pauseArmed) return 'PAUSE AT NEXT STOPPAGE';
    const other = room.role === 'host' ? room.menu?.guest : room.menu?.host;
    if (other) return match.session?.paused ? 'OPPONENT IN PAUSE MENU' : 'OPPONENT WANTS A PAUSE';
    return null;
  }

  function haptics(ev, state) {
    if (!input.touch.active || options.sound === 0) return;
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.kind === 'kick' && state.ctrlOf.includes(e.by)) input.touch.vibrate(8);
      else if (e.kind === 'tackle' && e.won && state.ctrlOf.includes(e.victim)) input.touch.vibrate(15);
      else if (e.kind === 'goal') input.touch.vibrate([30, 40, 30]);
    }
  }

  /** One tick of the match in play: events, season / feats, half time, full time. */
  function matchTick() {
    const ev = match.step();
    emit(ev, match.state, 'match');
    haptics(ev, match.state);
    const st = match.state;
    if ((isCupMatch() && cupRecorder()) || isMgrMatch()) { cupCollect(ev, st); if (st.phase === 'end') cupFinish(st); }   // U18 M2: + manager
    if (feats && ev.length) feats.update(ev, st, match.hud?.minuteOf ? match.hud.minuteOf(st) : 1);   // U80
    if (st.phase === 'halftime' && halfShown < 1 && !overlay) {
      halfShown = 1; overlay = 'half'; overlayT = 0; menus.go('half', { replace: true }); input.setMode('menu');
    }
    if (st.phase === 'end' && overlay !== 'full' && overlay !== 'left') {
      overlay = 'full'; overlayT = 0; menus.go('full', { replace: true }); menus.resetFull(feats ? earn(feats.done(st, RULES.matchResult(st))) : []); input.setMode('menu');
    }
  }

  function step() {
    tickN++;
    // U2: menus / overlays need a frame that holds the 320×256 layouts; play uses the zoom level
    // U21: not while a v2 screen is up (it has its own scale; the pitch behind keeps the play level)
    ctx.setUiMode?.(!(flow === 'match' && match && !overlay) && !activeV2());
    input.poll();
    input.drainNav(onNav);
    menus.tick();
    audio.music(flow !== 'match');   // U75
    env.debugTune?.tick(match, demo, !!room || !!match?.online);   // ?debug: live retune; off online
    // portrait touch play: frame at the top, controls below (hud.md §4)
    ctx.setFrameTop?.(flow === 'match' && !match?.watch && input.touch.active && window.innerHeight > window.innerWidth);
    if (pauseArmed && (flow !== 'match' || !match?.online)) pauseArmed = false;
    if (pauseArmed && !overlay && match.state.phase !== 'play' && match.state.phase !== 'end') openPause();
    if (flow === 'match' && match) {
      if (!overlay) { pumpSquad(); if (!match.online && (match.state.tick & 63) === 0) cpuSubs(); }
      const turn = !match.watch && input.touch.active && input.touch.layout?.mode === 'turn';
      const frozen = overlay !== null || turn;
      if (overlay) overlayT++;
      if (overlay === 'half' && overlayT >= HALF_AUTO) { overlay = null; playMode(); }
      if (overlay === 'full' && menus.screen === 'goals' && !match.stepGoals()) menus.go('full', { replace: true });   // U80
      if (!frozen || match.online) {
        matchTick();
        // U88: X2 / X4 = more ticks in the same frame (each with its changes and its substitutions)
        for (let n = match.watch ? SPEEDS[watchK] : 1; n > 1 && !overlay; n--) { pumpSquad(); if ((match.state.tick & 63) === 0) cpuSubs(); matchTick(); }
      }
    } else if (demo) {
      const ev = demo.step();
      emit(ev, demo.state, 'demo');
      if (demo.ended && !demoBusy) startDemo();
    }
  }

  // overlays drawn after the HUD (hoisted: render runs every frame)
  const BIG2 = { scale: 2 };
  function menuDraw(L) { L.origin(uiOx, uiOy); menus.draw(L); L.origin(0, 0); }
  function matchExtra(L) {
    if (match?.drill?.info && !overlay) drawChallenge(L, match.drill, match.state.tick);   // U78
    if (!overlay) drawZoom(L);
    if (match?.watch && !overlay) drawWatch(L);   // U88
    if (!overlay) { const n = onlineNote(); if (n) { fillRect(L, (L.w >> 1) - 3 * n.length - 4, 38, (L.w >> 1) + 3 * n.length + 3, 48, 7); drawTextC(L, n, 40, 4, undefined, L.w >> 1); } }
    if (overlay && !activeV2()) menuDraw(L);
    if (!match?.watch && input.touch.active && input.touch.layout?.mode === 'turn') { L.dim = true; drawTextC(L, 'TURN YOUR DEVICE', (L.h >> 1) - 8, 4, BIG2, L.w >> 1); }
  }
  const menuExtra = (L) => menuDraw(L);

  function render(alpha) {
    if (syncFrame() && figReq && menus.figScreen) buildFigures(figReq);   // figures follow the menu origin
    syncUi();
    const v2 = activeV2();
    if (v2) drawUi(v2); else idleUi();
    layer.clear();
    if (flow === 'match' && match) {
      const frozen = overlay !== null;
      hudOpts.paused = overlay === 'pause';
      hudOpts.radar = !!options.radar || !!match.solo;   // U16 J1: the radar is always on in single-player mode
      hudOpts.posAidOn = !!match.solo && options.posAid !== false;   // U17 J2: POSITION AID (play.js fills hudOpts.posAid)
      hudOpts.quickRestarts = options.quickRestarts;
      if (match.online && match.session) {
        netInfo.rtt = room?.rtt || 0; netInfo.stalledMs = match.session.link === 'ok' ? 0 : 1000;
        hudOpts.net = netInfo;
      } else hudOpts.net = null;
      replayZoom(match.director);
      match.render(frozen ? 1 : alpha, layer, overlay === 'half' || overlay === 'full' || overlay === 'left' ? null : hudOpts, matchExtra);
      return;
    }
    if (menus.figScreen && teamR) {
      if (!v2) menuDraw(layer);
      else if (figWinN) { layer.zoom.set(figWins); layer.zoomN = figWinN; }   // U21 G1: windows of the v2 screen
      teamR.frame(teamView);
      return;
    }
    if (demo) {
      demo.render(alpha, layer, null, v2 ? null : menuExtra);
    }
  }

  const scene = {
    get renderer() { return flow === 'match' ? matchR : menus.figScreen ? teamR : demoR; },
    get view() { return flow === 'match' ? match?.view : null; },
    step,
    render,
    onEvents(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    dispose() { endMatch(); stopDemo(); teamR?.dispose(); input.dispose(); closeRoom(); audio.dispose(); },
  };
  if (window.__SU) {
    window.__SU.game = {
      flow: () => (flow === 'match' ? `match:${overlay || 'play'}` : `menu:${menus.screen}`),
      menus, layer, input, options,
      /** U3 QA (tools/qa/u3-crash.mjs): fire a menu action ('rematch', 'resume', 'mainMenu', ...). */
      actions: (kind, data) => env.actions(kind, data),
      match: () => match, demo: () => demo, audio,
      nav: (ev) => onNav(ev),
      startMatch: (sel) => startMatch(matchCfg({ mode: 'cpu', home: 'BRA', away: 'ARG', ...sel })),
      /** U2 QA: set the zoom offset (clamped to the screen's levels); returns main.js zoomInfo(). */
      setZoom: (z) => { const zi = ctx.zoomInfo?.(); if (zi) zoomStep(z - zi.offset, true); return ctx.zoomInfo?.() || null; },
      zoomStep: (d) => { zoomStep(d, true); return ctx.zoomInfo?.() || null; },
      get figReq() { return figReq; },
      /** U21 QA: the new UI layer and its bridge. */
      ui: {
        get layer() { return uiLayer; },
        get layout() { return uiLay; },
        get active() { return !!activeV2(); },
        get runtime() { return uiRt; },
        get palOk() { return uiPal.ok; },
        get cursor() { return input.cursor; },
        stats: uiStats,
        kit: uiKit,
        /** Show a v2 screen without the menus: a module { draw(ui, uctx), event? }, 'test' or 'kit' (+ B-KIT frame) (scenes/uikit.js). */
        async show(screen = 'test') {
          devScreen = typeof screen === 'string' ? (await import('./uikit.js')).createTestScreen({ kitFrame: screen === 'kit' }) : screen;
          uiDirty = true;
          return true;
        },
        hide() { devScreen = null; uiDirty = true; },
        /** QA (perf): force a full redraw of the UI layer on the next render. */
        redraw() { uiDirty = true; },
        /** Feed one nav event as if it came from the input (QA). */
        nav: (ev) => onNav(ev),
        point: (cx, cy) => uiPoint(uiLay, cx, cy, [0, 0]),
      },
    };
  }
  return scene;
}
