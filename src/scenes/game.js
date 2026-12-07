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
// kind 'match' | 'demo'. Sound (B3/S7-camera-audio-replay): one engine/audio graph for the page
// (__SU.audio), started by the first user gesture, volume = options SOUND; matches play their
// sounds through game/director.js (the attract demo: crowd only); menus blip on nav.

import { createRenderer } from '../engine/render/renderer.js';
import { createLayer, drawTextC } from '../engine/render/font.js';
import { createInput } from '../engine/input/index.js';
import { createAudio } from '../engine/audio/audio.js';
import { createMenus, loadOptions, saveOptions } from '../game/menus.js';
import { UI_COLOURS } from '../game/hud.js';
import { createPlay } from './play.js';
import { attachFormations } from '../game/teams.js';
import { applyOptions } from '../game/tuning.js';
import { createCharacterView } from '../game/view/characters.js';
import { rotFromFrame } from '../engine/anim/skeleton.js';
import { loadClips } from './ref.js';

const FIG_SRC = [[20, 170], [180, 170]];   // screen px of the team-select figure source patches (under the panels)
const HALF_AUTO = 8 * 60;                   // half-time card auto-continues after 8 s

export async function create(ctx) {
  const { T, teams, params, layout, glc } = ctx;
  const q = params.raw;
  if (!T.formations) {
    const r = await fetch('data/formations.json', { cache: 'no-store' });
    if (r.ok) attachFormations(T, await r.json());
  }
  let lib = null;
  try { lib = await (await import('../engine/anim/clip.js')).loadClipLibrary(); } catch (e) { console.warn('clips', e); }
  const idleClips = await loadClips(['idle']);
  const rotIdle = idleClips.idle ? rotFromFrame(idleClips.idle.frames[0]) : null;

  const options = loadOptions();
  const audio = createAudio({ volume: options.sound });
  if (window.__SU) window.__SU.audio = audio;
  const listeners = [];
  const timing = params.debug || params.bench;
  // every renderer registers the P1/P2 UI colours first (hud.md §0), so the menus can
  // draw U1/U2 with or without a match (createHud's palette.add then finds the same slots)
  const mkR = () => {
    const r = createRenderer({ glc, T, layout, timing });
    r.uiIdx = [r.palette.add('ui:U1', UI_COLOURS.U1), r.palette.add('ui:U2', UI_COLOURS.U2)];
    return r;
  };
  const layer = createLayer();
  const input = createInput({
    getFrameRect: () => { const d = window.devicePixelRatio || 1; return { x: layout.x / d, y: layout.y / d, w: layout.w / d, h: layout.h / d }; },
    leftHanded: () => options.touchLayout === 'left',
  });
  let seedN = (params.seed >>> 0) || 1;
  const nextSeed = () => (seedN = (Math.imul(seedN, 1664525) + 1013904223) >>> 0);

  // ---- options → tuning / layout / listeners ----
  function applyOpts() {
    const pitch = options.pitchType === 'random' ? null : options.pitchType;
    try { applyOptions(T, { difficulty: options.difficulty, aftertouch: options.aftertouch, ...(pitch ? { pitchType: pitch } : {}) }); } catch (e) { console.warn(e); }
    ctx.setPixelScale?.(options.pixelScale);
    audio.setVolume(options.sound);
    if (window.__SU) window.__SU.options = options;
    window.dispatchEvent?.(new CustomEvent('su-options', { detail: options }));
  }
  applyOpts();

  // ---- state ----
  let flow = 'menu';            // 'menu' | 'match'
  let overlay = null;           // match overlay: null | 'pause' | 'half' | 'full' | 'left' (online: the other side quit)
  let match = null, matchR = null, lastCfg = null, halfShown = 0, overlayT = 0, room = null;
  let demo = null, demoR = null, demoBusy = false;
  let teamR = null, teamCV = null, figDraws = [null, null];
  const teamView = { camPx: [100, 120], sun: T.render.light.sunDir, pitch: { markings: false, type: 'normal' },
    goals: [], flags: false, characters: [], ball: null, hud: [], debugView: 'none', hudLayer: layer };
  const ramps = new Map();
  let figReq = null;

  // ---- demo (attract / menu background): CPU vs CPU on a renderer of its own ----
  async function startDemo() {
    if (demoBusy) return;
    demoBusy = true;
    try {
      const list = teams.teams || [];
      const a = nextSeed() % list.length; let b = nextSeed() % list.length; if (b === a) b = (a + 1) % list.length;
      demoR?.dispose();
      demoR = mkR();
      demo = await createPlay({ T, teams, renderer: demoR, lib, cfg: { home: list[a].code, away: list[b].code, humans: [null, null], halfLength_s: 60, seed: nextSeed(), sfx: false }, audio });
    } finally { demoBusy = false; }
  }
  function stopDemo() { demo = null; demoR?.dispose(); demoR = null; }

  // ---- team-select kit figures (the real renderer; the hud pass zooms them ×3) ----
  function buildFigures(req) {
    if (!teamR || teamR.palette.size > 40) { teamR?.dispose(); teamR = mkR(); teamCV = createCharacterView({ T, palette: teamR.palette }); ramps.clear(); figDraws = [null, null]; }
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
      const [sx, sy] = FIG_SRC[f.side];
      teamCV.pose(d, { face: Math.PI / 2, rot: rotIdle, heightClass: d.look.height,
        rootPx: [teamView.camPx[0] + sx + 10, teamView.camPx[1] + sy + 15] });
      teamView.characters.push(d);
    });
  }

  // ---- matches ----
  function matchCfg(sel) {
    const list = Object.keys(T.gameplay.pitchTypes || {}).filter((k) => !k.startsWith('_'));
    const pitchType = options.pitchType === 'random' ? list[nextSeed() % list.length] : options.pitchType;
    return {
      mode: sel.mode, home: sel.home, away: sel.away, kits: sel.kits,
      humans: sel.mode === 'local2' ? [{ team: 0 }, { team: 1 }] : [{ team: 0 }, null],
      halfLength_s: options.halfLength, seed: nextSeed(), pitchType,
    };
  }
  async function startMatch(cfg, session = null) {
    lastCfg = cfg;
    endMatch();
    stopDemo();
    if (session) applyOptions(T, { pitchType: 'normal' });
    else applyOptions(T, { pitchType: cfg.pitchType || 'normal' });
    matchR = mkR();
    match = await createPlay({ T, teams, renderer: matchR, input, lib, cfg, session, audio });
    flow = 'match'; overlay = null; halfShown = 0; overlayT = 0;
    input.setMode('play');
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

  // ---- menus ----
  const env = {
    actions(kind, data) {
      switch (kind) {
        case 'options': saveOptions(options); applyOpts(); break;
        case 'figures': figReq = data; buildFigures(data); break;
        case 'start':
          if (data.online) {
            if (data.online.role === 'host') {
              data.online.start({ home: data.home, away: data.away, halfLength_s: options.halfLength, difficulty: options.difficulty, seed: nextSeed() });
            }
            return;   // both sides start on the room's 'start' event
          }
          startMatch(matchCfg(data));
          break;
        case 'room': {
          room = data;
          data.on?.('start', ({ session }) => { startMatch({ mode: 'online', online: true }, session); });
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
          overlay = null; menus.prev.length = 0; input.setMode('play');
          if (match?.online && room?.role === 'host') room.pause?.(false);
          break;
        case 'continue': overlay = null; input.setMode('play'); break;
        case 'quit': closeRoom(); toMenus('title'); break;
        case 'rematch': if (lastCfg && !lastCfg.online) startMatch({ ...lastCfg, seed: nextSeed() }); else { closeRoom(); toMenus('play'); } break;
        case 'newTeams': {
          const mode = lastCfg?.mode || 'cpu';
          closeRoom();
          toMenus('play').then(() => { if (mode !== 'online') menus.openTeams(mode); });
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
    roomOpts: () => ({ T, teams, name: 'PLAYER', ...(q.broker ? { brokers: [q.broker] } : {}) }),
    copy: (text) => copyText(text),
    hud: () => match?.hud || null,
    ui: () => (flow === 'match' ? matchR : menus.screen === 'teams' && teamR ? teamR : demoR)?.uiIdx || null,
    lastDevice: () => input.lastDevice(),
    soundHint: () => audio.state === 'locked' && input.pads.lastUse > 0 && !input.keyboard.lastUse && !input.touch.lastUse,
    state: () => match?.state || null,
    isOnline: () => !!match?.online,
    textEntry: (on) => { input.textEntry(on); input.wasdNav = !on; },
    figureSrc: (side) => FIG_SRC[side],
    pausedBy: () => null,
  };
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

  // ---- boot target ----
  await startDemo();
  const hashCode = /#join=([A-Za-z0-9-]+)/.exec(location.hash || '');
  if (hashCode) menus.joinFromLink(hashCode[1]);
  else if (q.go === 'match') {
    await startMatch(matchCfg({ mode: q.p2 === '1' ? 'local2' : 'cpu', home: q.home || 'BRA', away: q.away || 'ARG', kits: undefined }));
    if (Number(q.half) > 0) match.state.aux.halfLen = Number(q.half);
  } else if (q.go === 'teams') { menus.go('play'); menus.openTeams(q.p2 === '1' ? 'local2' : 'cpu'); }
  else if (q.go) { menus.go('play'); if (q.go !== 'play') menus.go(q.go); }

  // ---- per tick ----
  const hudOpts = { state: null, prev: null, alpha: 1, camPx: null, replay: false, paused: false, radar: false, quickRestarts: true, net: null, roots: null };
  const netInfo = { rtt: 0, stalledMs: 0 };
  function emit(ev, state, kind) { for (let i = 0; i < listeners.length; i++) listeners[i](ev, state, kind); }

  // menu blips (only where the menus take the event)
  const BLIP = { up: 'move', down: 'move', left: 'move', right: 'move', fire: 'ok', tap: 'ok', back: 'back', pause: 'ok' };
  function onNav(ev) {
    if (!(flow === 'match' && !overlay) || ev.type === 'pause') { const b = BLIP[ev.type]; if (b) audio.play('blip', 0, b); }
    if (flow === 'match' && !overlay) {
      if (ev.type === 'pause') {
        overlay = 'pause'; menus.go('pause', { replace: true }); input.setMode('menu');
        if (match.online && room?.role === 'host') room.pause?.(true);
      }
      return;
    }
    menus.handle(ev);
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

  function step() {
    input.poll();
    input.drainNav(onNav);
    menus.tick();
    // portrait touch play: frame at the top, controls below (hud.md §4)
    ctx.setFrameTop?.(flow === 'match' && input.touch.active && window.innerHeight > window.innerWidth);
    if (flow === 'match' && match) {
      const turn = input.touch.active && input.touch.layout?.mode === 'turn';
      const frozen = overlay !== null || turn;
      if (overlay) overlayT++;
      if (overlay === 'half' && overlayT >= HALF_AUTO) { overlay = null; input.setMode('play'); }
      if (!frozen || match.online) {
        const ev = match.step();
        emit(ev, match.state, 'match');
        haptics(ev, match.state);
        const st = match.state;
        if (st.phase === 'halftime' && halfShown < 1 && !overlay) {
          halfShown = 1; overlay = 'half'; overlayT = 0; menus.go('half', { replace: true }); input.setMode('menu');
        }
        if (st.phase === 'end' && overlay !== 'full' && overlay !== 'left') {
          overlay = 'full'; overlayT = 0; menus.go('full', { replace: true }); menus.resetFull(); input.setMode('menu');
        }
      }
    } else if (demo) {
      const ev = demo.step();
      emit(ev, demo.state, 'demo');
      if (demo.ended && !demoBusy) startDemo();
    }
  }

  // overlays drawn after the HUD (hoisted: render runs every frame)
  const BIG2 = { scale: 2 };
  function matchExtra(L) {
    if (overlay) menus.draw(L);
    if (input.touch.active && input.touch.layout?.mode === 'turn') { L.dim = true; drawTextC(L, 'TURN YOUR DEVICE', 120, 4, BIG2); }
  }
  const menuExtra = (L) => menus.draw(L);

  function render(alpha) {
    layer.clear();
    if (flow === 'match' && match) {
      const frozen = overlay !== null;
      hudOpts.paused = overlay === 'pause';
      hudOpts.radar = !!options.radar;
      hudOpts.quickRestarts = options.quickRestarts;
      if (match.online && match.session) {
        netInfo.rtt = room?.rtt || 0; netInfo.stalledMs = match.session.link === 'ok' ? 0 : 1000;
        hudOpts.net = netInfo;
      } else hudOpts.net = null;
      match.render(frozen ? 1 : alpha, layer, overlay === 'half' || overlay === 'full' || overlay === 'left' ? null : hudOpts, matchExtra);
      return;
    }
    if (menus.screen === 'teams' && teamR) {
      menus.draw(layer);
      teamR.frame(teamView);
      return;
    }
    if (demo) {
      demo.render(alpha, layer, null, menuExtra);
    }
  }

  const scene = {
    get renderer() { return flow === 'match' ? matchR : menus.screen === 'teams' ? teamR : demoR; },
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
      match: () => match, demo: () => demo, audio,
      nav: (ev) => onNav(ev),
      startMatch: (sel) => startMatch(matchCfg({ mode: 'cpu', home: 'BRA', away: 'ARG', ...sel })),
      get figReq() { return figReq; },
    };
  }
  return scene;
}
