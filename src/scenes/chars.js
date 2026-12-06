// chars.js (scene) — `?scene=chars`: the character turntable and kit gallery
// (S2 dev/QA scene; renders through the normal pass graph, no HUD text).
//
// Two modes (each ≤ 26 figures = render.json characters.maxCharacters), on clean
// grass (markings off):
//  ?scene=chars (mode=turntable, default)
//   row 1  the 8 facings (yawStep 0..7, left → right; 0 = facing screen-right,
//          2 = toward the viewer, 6 = away), idle key 0, ref white kit
//   row 2  the 8 facings running (run.json, stepped at 12 fps, phase from time)
//   row 3  one figure turning slowly (continuous yaw) | one turning with the
//          quantized facing + hysteresis | height classes 0 and 2 | hair styles
//          short, long, bald, afro, ponytail, curly (front, back, front, ...)
//  ?scene=chars&mode=kits[&page=N]
//   3 teams of data/teams.json per page, one row each: home ×3, away ×3 (the
//   players' own skin / hair / hairStyle / height) and the keeper
//
// Query: [&checks=2] [&pattern=vstripes|checks|sash|sleeves|hoops|halves] (force a kit pattern)
//        [&spin=0] (freeze the turning figures) [&view=ids|depth|ramp]
// QA API (used by tests/browser-characters.test.mjs):
//   scene.figure({ face, continuous, clip, key, heightClass }) → renders ONE figure
//     alone at a fixed root and returns { w, h, bbox, mask: Uint8Array } (G-buffer ids)
//   scene.report() → { page, teams, kits: [{ team, kit, readabilitySteps, dE }] }

import { createCharacterView } from '../game/view/characters.js';
import { rotFromFrame } from '../engine/anim/skeleton.js';
import { loadClips } from './ref.js';

const FIG_ID = 40;          // objId base for the scene's figures
const TEAMS_PER_PAGE = 3;

export async function create(ctx) {
  const { renderer, T, teams, params } = ctx;
  const P = params.raw;
  const clips = await loadClips(['idle', 'run']);
  const cv = createCharacterView({ T, palette: renderer.palette });
  const pass = renderer.getPass('characters');
  if (P.checks && pass) pass.setShape({ checkSize: +P.checks === 2 ? 2 : 1 });

  const cam = [100, 120];
  const view = {
    camPx: cam, sun: T.render.light.sunDir,
    pitch: { markings: false, type: 'normal' },
    goals: [], characters: [], ball: null, hud: [],
    debugView: P.view || 'none',
  };

  // ---- shared colours
  const refKit = cv.kitRamps({ shirt: 4, shirt2: 4, shorts: 3, socks: 4, boots: 3 }, 'chars:ref', { guard: false });
  const skin1 = cv.skinRamp(1), black = cv.hairRamp('black');
  const rotIdle = rotFromFrame(clips.idle.frames[0]);
  const runRots = clips.run.frames.map((f) => rotFromFrame(f));
  const runRoots = clips.run.frames.map((f) => f.root);

  const figs = [];   // { d, x, y (screen px of the ground point), kind: 'static'|'run'|'spin'|'spinq', face }
  function add(kind, sx, sy, face, ramps, look = {}) {
    const d = cv.createDraw(figs.length);
    d.objId = FIG_ID + figs.length;
    d.ramps = { ...ramps };
    d.pattern = ramps.pattern || 'plain';
    d.look.hairStyle = look.hairStyle || 'short';
    d.look.height = look.height ?? 1;
    d.kind = look.keeper ? 'keeper' : 'outfield';
    const f = { d, sx, sy, kind, face, heightClass: d.look.height };
    figs.push(f);
    return f;
  }
  const base = { ...refKit, skin: skin1, hair: black, glove: skin1 };

  const mode = P.mode === 'kits' ? 'kits' : 'turntable';
  const page = Math.max(0, +(P.page || 0));
  const list = mode === 'kits' ? (teams?.teams || []).slice(page * TEAMS_PER_PAGE, page * TEAMS_PER_PAGE + TEAMS_PER_PAGE) : [];
  const kitInfo = [];
  if (mode === 'turntable') {
    // Rows 1–2: the 8 facings (yawStep k = k·45°, 0 = facing screen-right).
    for (let k = 0; k < 8; k++) add('static', 24 + k * 38, 40, k * Math.PI / 4, base);
    for (let k = 0; k < 8; k++) add('run', 24 + k * 38, 90, k * Math.PI / 4, base);
    // Row 3: spinning figures, height classes, hair styles.
    add('spin', 24, 140, 0, base);
    add('spinq', 62, 140, 0, base);
    [0, 2].forEach((h, i) => add('static', 100 + i * 18, 140, Math.PI / 2, base, { height: h }));
    const styles = ['short', 'long', 'bald', 'afro', 'ponytail', 'curly'];
    const hairs = ['black', 'darkbrown', 'brown', 'blond', 'black', 'red'];
    styles.forEach((st, i) => {
      let hair = black;
      try { hair = cv.hairRamp(hairs[i]); } catch { /* palette full: keep black */ }
      add('static', 150 + i * 28, 140, i % 2 ? 3 * Math.PI / 2 : Math.PI / 2, { ...base, hair }, { hairStyle: st });
    });
  }

  // Kit gallery rows.
  list.forEach((team, ti) => {
    const y = 50 + ti * 70;
    ['home', 'away'].forEach((kn, ki) => {
      const kit = team.kits[kn];
      if (!kit) return;
      let ramps;
      try { ramps = cv.kitRamps(P.pattern ? { ...kit, pattern: P.pattern } : kit, `${team.code}:${kn}`); } catch (e) { kitInfo.push({ team: team.code, kit: kn, error: String(e.message) }); return; }
      const shirt = (kit.q12 || kit).shirt;
      const g = cv.readable(hexOf(shirt));
      kitInfo.push({ team: team.code, kit: kn, readabilitySteps: g.steps, dE: +g.dE.toFixed(3) });
      for (let p = 0; p < 3; p++) {
        const pl = team.players[(1 + ki * 3 + p) % team.players.length];
        const look = pl.look || {};
        let skin = skin1, hair = black;
        try { skin = cv.skinRamp(look.skin ?? 1); } catch { /* palette full */ }
        try { hair = look.hairColor && look.hairColor !== 'none' ? cv.hairRamp(look.hairColor) : black; } catch { /* palette full */ }
        add('static', 24 + (ki * 3 + p) * 40, y, [Math.PI / 2, 3 * Math.PI / 4, 3 * Math.PI / 2][p],
          { ...ramps, skin, hair, glove: skin }, { hairStyle: look.hairColor === 'none' ? 'bald' : look.hairStyle, height: look.height ?? 1 });
      }
    });
    try {
      const gk = cv.keeperRamps(team, team.code);
      add('static', 290, y, Math.PI / 2, { ...gk, skin: skin1, hair: black }, { keeper: true });
    } catch (e) { kitInfo.push({ team: team.code, kit: 'gk', error: String(e.message) }); }
  });

  let t = 0;
  const spin = P.spin !== '0';
  function poseAll() {
    const runKey = Math.floor(t * 12) % runRots.length;
    for (const f of figs) {
      let face = f.face, rot = rotIdle, root = null, continuous = false, hysteresis = false;
      if (f.kind === 'run') { rot = runRots[runKey]; root = runRoots[runKey]; }
      if (f.kind === 'spin') { face = spin ? t * 0.35 : 0; continuous = true; }
      if (f.kind === 'spinq') { face = spin ? t * 0.35 : 0; hysteresis = true; }
      cv.pose(f.d, { face, rot, root, continuousYaw: continuous, hysteresis, heightClass: f.heightClass,
        rootPx: [cam[0] + f.sx, cam[1] + f.sy] });
    }
  }
  poseAll();
  view.characters = figs.map((f) => f.d);

  /** QA: render ONE figure alone (screen ground point 160,160) and return its G-buffer mask. */
  const solo = cv.createDraw(0);
  solo.objId = 250;
  solo.ramps = { ...base };
  const soloView = { ...view, characters: [solo] };
  function figure({ face = Math.PI / 2, continuous = true, hysteresis = false, clip = 'idle', key = 0, heightClass = 1 } = {}) {
    const c = clips[clip] || clips.idle;
    const fr = c.frames[key % c.frames.length];
    cv.pose(solo, { face, rot: rotFromFrame(fr), root: fr.root, continuousYaw: continuous, hysteresis, heightClass, rootPx: [cam[0] + 160, cam[1] + 160] });
    renderer.frame(soloView);
    const g = renderer.readGBuffer();
    const W = 320, H = 256, mask = new Uint8Array(W * H);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let i = 0; i < W * H; i++) if (g.id[i] === 250) {
      mask[i] = g.ramp[i] + 1;
      const x = i % W, y = (i / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return { w: x1 - x0 + 1, h: y1 - y0 + 1, bbox: [x0, y0, x1, y1], yawStep: solo.yawStep, mask };
  }

  return {
    view, figs, cv,
    figure,
    report() { return { mode, page, teams: list.map((t) => t.code), kits: kitInfo, figures: figs.length, palette: renderer.palette.size }; },
    step(dt) { t += dt; },
    render() { poseAll(); renderer.frame(view); },
  };
}

function hexOf(h) {
  const v = parseInt(String(h).slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
