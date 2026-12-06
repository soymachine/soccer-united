// ref.js (scene) — `?scene=ref`: the ref-frame fixture (data/refscene.json,
// SYNTHESIS §6.1) as a RenderView, rendered by the normal pass graph. This is
// what tools/qa/refscene.mjs captures and tools/ref/score.py compares with
// ref/soccer_ref.png (contract: tools/qa/README.md "Scene contract").
//
// Figures (S2): each fixture figure becomes a CharacterDraw (game/view/
// characters.js) posed from its static test pose (scenes/ref-poses.js: a clip
// key + fitted joint offsets), facing = the fixture yawStep, root = the
// fixture rootWorldPx (snapped), kits/hair/skin = the fixture's BASE palette
// indices (so the frame uses exactly the 11 ref colours; readability guard
// off, D-DL4).
//
// report() → { figures: [{ refObj, status, reason, bbox, heightPx, widthPx }] }:
// bbox = the rendered body bbox in screen px (inclusive, from the G-buffer
// object ids), so the scorer / critics can compare sizes with refBodyBBox.
//
// The scene is static: step() does nothing, render() draws the same frame.
// Dev: ?scene=ref&view=ids|depth|ramp shows a debug view.

import { createCharacterView } from '../game/view/characters.js';
import { rotFromFrame, NJ } from '../engine/anim/skeleton.js';
import { REF_POSES, REF_CLIPS } from './ref-poses.js';

const FIXTURE_URL = 'data/refscene.json';
export const REF_OBJ_ID_BASE = 32;   // G-buffer objId of figure i = base + i

async function getJson(url) {
  const r = await fetch(url, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}

/** Load the clips the ref poses use ({ name: clip }); missing clips are skipped. */
export async function loadClips(names) {
  const out = {};
  await Promise.all(names.map(async (n) => {
    try { out[n] = await getJson(`data/anim/${n}.json`); } catch { /* reported as n/a */ }
  }));
  return out;
}

/** Rotation array (deg, Float32Array 48) for a pose spec: clip key + per-joint offsets. */
export function poseRot(spec, clips, joints) {
  const clip = clips[spec.clip];
  if (!clip) return null;
  const frame = clip.frames[Math.max(0, Math.min(clip.frames.length - 1, spec.key | 0))];
  const rot = rotFromFrame(frame);
  if (spec.add) for (const [j, v] of Object.entries(spec.add)) {
    const i = joints.indexOf(j);
    if (i >= 0) { rot[i * 3] += v[0]; rot[i * 3 + 1] += v[1]; rot[i * 3 + 2] += v[2]; }
  }
  const root = frame.root.slice();
  if (spec.root) for (let k = 0; k < 3; k++) root[k] += spec.root[k];
  return { rot, root };
}

export async function create(ctx) {
  const { renderer, T, params } = ctx;
  const fx = await getJson(FIXTURE_URL);
  const clips = await loadClips(REF_CLIPS);
  const cv = createCharacterView({ T, palette: renderer.palette });
  const poses = JSON.parse(JSON.stringify(REF_POSES));

  const figs = fx.figures || [];
  const draws = figs.map((f, i) => {
    const d = cv.createDraw(i);
    d.objId = REF_OBJ_ID_BASE + i;
    d.kind = f.kind === 'keeper' ? 'keeper' : 'outfield';
    const k = f.kit;
    d.ramps = { ...cv.kitRamps({ shirt: k.shirt, shirt2: k.shirt2, shorts: k.shorts, socks: k.socks, boots: k.boots }, `ref:${f.team}`, { guard: false }) };
    d.ramps.skin = cv.skinRamp(1);
    d.ramps.hair = cv.hairRamp(f.hairRamp === 'ginger' ? 'ginger' : 'black');
    d.ramps.glove = d.ramps.skin;          // refscene keeper: bare hands (D-DL4)
    d.pattern = 'plain';
    d.look.hairStyle = 'short';
    return d;
  });

  /** (Re)pose every figure from `poses` (the fitter edits poses and calls this). */
  function poseAll() {
    figs.forEach((f, i) => {
      const spec = poses[f.refObj];
      const pr = spec ? poseRot(spec, clips, T.anim.joints) : null;
      draws[i].hidden = !pr;
      draws[i].look.height = f.heightClass ?? 1;
      cv.pose(draws[i], {
        face: spec?.face ?? (spec?.yawStep ?? f.yawStep) * Math.PI / 4, continuousYaw: spec?.face != null,
        rot: pr?.rot, root: pr?.root, rootPx: f.rootWorldPx, heightClass: spec?.heightClass ?? 1,
      });
    });
    view.characters = draws.filter((d) => !d.hidden);
  }

  const view = {
    camPx: [fx.camPx[0], fx.camPx[1]],
    sun: T.render.light.sunDir,
    pitch: { tileOffset: fx.grassTileOffset, markings: fx.pitch?.markings !== false, type: fx.pitch?.type || 'normal' },
    goals: (fx.goals || []).map((g) => ({ ...g })),
    characters: [],
    ball: fx.ball ? { ...fx.ball } : null,
    hud: [],
    debugView: params.raw.view || 'none',
  };
  poseAll();

  /** Rendered body bboxes per figure from the G-buffer object ids (QA only: renders + GPU sync). */
  function measure() {
    renderer.frame(view);
    const g = renderer.readGBuffer();
    const W = 320, H = 256, box = figs.map(() => [1e9, 1e9, -1, -1, 0]);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = g.id[y * W + x] - REF_OBJ_ID_BASE;
      if (i < 0 || i >= figs.length) continue;
      const b = box[i];
      if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; b[4]++;
    }
    return box;
  }

  /** Figure status + rendered bboxes for the scorer (copied into meta.json by refscene.mjs). */
  function report() {
    const hasChars = !!renderer.getPass('characters');
    const hasProps = !!renderer.getPass('props');
    const boxes = hasChars ? measure() : null;
    return {
      fixture: FIXTURE_URL,
      camPx: view.camPx.slice(),
      goal: hasProps ? 'ok' : 'n/a',
      ball: renderer.getPass('ball') || renderer.getPass('props')?.drawsBall ? 'ok' : 'n/a',
      figures: figs.map((f, i) => {
        const spec = poses[f.refObj], b = boxes?.[i];
        const ok = hasChars && !draws[i].hidden && b && b[4] > 0;
        return {
          refObj: f.refObj,
          status: ok ? 'ok' : 'n/a',
          reason: !hasChars ? 'characters pass missing' : !spec ? 'no test pose' : draws[i].hidden ? `clip '${spec.clip}' missing` : '',
          pose: spec ? { clip: spec.clip, key: spec.key } : null,
          bbox: ok ? b.slice(0, 4) : null,
          heightPx: ok ? b[3] - b[1] + 1 : null,
          widthPx: ok ? b[2] - b[0] + 1 : null,
          bodyPx: ok ? b[4] : 0,
          refBodyBBox: f.refBodyBBox,
        };
      }),
    };
  }

  return {
    view, fixture: fx, report, measure,
    /** Fitter hooks (dev): pose specs by refObj and the characters view helper. */
    poses, draws, clips, poseAll, cv,
    step() {},
    render() { renderer.frame(view); },
  };
}

export { NJ };
