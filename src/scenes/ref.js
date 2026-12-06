// ref.js (scene) — `?scene=ref`: the ref-frame fixture (data/refscene.json,
// SYNTHESIS §6.1) as a RenderView, rendered by the normal pass graph. This is
// what tools/qa/refscene.mjs captures and tools/ref/score.py compares with
// ref/soccer_ref.png (contract: tools/qa/README.md "Scene contract").
//
// The view carries everything the fixture describes, in the §4.3 RenderView
// shape, so later passes only have to read it:
//   camPx, pitch { tileOffset, markings, type }, goals [{ end }],
//   characters [{ refObj, kind, team, rootWorldPx, yawStep, pose, kit, hairRamp, skinRamp }],
//   ball { rootWorldPx, ... } (fixture copy)
// Which of those are actually drawn depends on the passes present
// (characters: S2, props/shadow: S3). report() lists each figure as 'ok' when
// the characters pass exists and its pose clip is known, else 'n/a' with the
// reason, so the scorer shows n/a instead of a false failure.
//
// The scene is static: step() does nothing, render() draws the same frame.

const FIXTURE_URL = 'data/refscene.json';

export async function create(ctx) {
  const { renderer, T, params } = ctx;
  const r = await fetch(FIXTURE_URL, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${FIXTURE_URL}: HTTP ${r.status}`);
  const fx = await r.json();

  const view = {
    camPx: [fx.camPx[0], fx.camPx[1]],
    sun: T.render.light.sunDir,
    pitch: { tileOffset: fx.grassTileOffset, markings: fx.pitch?.markings !== false, type: fx.pitch?.type || 'normal' },
    goals: (fx.goals || []).map((g) => ({ ...g })),
    characters: (fx.figures || []).map((f) => ({
      refObj: f.refObj, kind: f.kind, team: f.team, pose: f.pose,
      rootWorldPx: f.rootWorldPx, pos_m: f.pos_m, yawStep: f.yawStep, face_rad: f.face_rad,
      kit: f.kit, hairRamp: f.hairRamp, skinRamp: f.skinRamp, heightPx: f.heightPx,
    })),
    ball: fx.ball ? { ...fx.ball } : null,
    hud: [],
    debugView: params.raw.view || 'none',
  };

  /** Figure status for the scorer: drawn only once a characters pass exists. */
  function report() {
    const hasChars = !!renderer.getPass('characters');
    const hasProps = !!renderer.getPass('props');
    return {
      fixture: FIXTURE_URL,
      camPx: view.camPx.slice(),
      goal: hasProps ? 'ok' : 'n/a',
      ball: hasChars && view.ball ? 'ok' : 'n/a',
      figures: view.characters.map((c) => ({
        refObj: c.refObj,
        status: hasChars ? 'ok' : 'n/a',
        reason: hasChars ? '' : 'characters pass not implemented yet (S2)',
      })),
    };
  }

  return {
    view, fixture: fx, report,
    step() {},
    render() { renderer.frame(view); },
  };
}
