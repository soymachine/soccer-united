// poses.js (scene) — `?scene=poses`: the ANIMATION EDITOR / POSE INSPECTOR.
// U59 (owner: "make it modern and practical"): one large 3D stage in the centre (drag = rotate the
// world, wheel = zoom), the REAL pixel figure big in its corner, a transport bar (play / pause,
// frame steps, a time slider, playback speed, loop), the frame sheet in a right drawer hidden until
// asked for (one or several frames can be selected there), NOTES on the selected frames (body parts,
// text, a sketch drawn over the 3D view), the MATCH MOTION of moves whose turning / travel the sim
// adds (scenes/pose-motion.js: the roulette's 360° spin, the cut / drag-back / slide travel, with the
// same code as the match) and SHAPE sliders over the v2 body (scenes/pose-notes.js; editor only).
// Earlier (pre-U59) flow kept: every figure is posed with the game's animator
// (scenes/pose-inspector.js poseSpec) and rasterised by the normal pass graph into an off-screen frame
// of this scene's own renderer; DEFECT reports, match captures, export / import, contact sheet.
//
// Page:
//   TOP BAR   title, clip, model (v1 / v2 / v1|v2), CLIPS / MATCH CAPTURE, FOTOGRAMAS (drawer), help
//   LEFT      tabs AJUSTES (facing, speed, kit, look, IK, ball, view) · NOTAS (annotate the selected
//             frames, defect case, both lists, export / import) · FORMAS (body shape sliders)
//   STAGE     3D (scenes/poses-ref3d.js orbit view of the same joints, the floor, the root and ball
//             paths of the match motion) + the pixel figure (×2..×6) in the top-right corner
//   TRANSPORT ▶/❚❚, ◀ frame / frame ▶, time slider, speed, loop, match motion, the frame label
//   DRAWER    the sheet: 8 facings × the clip's keys; click = go there, Ctrl/⌘-click = add to the
//             selection, Shift-click = a range in that row (or SELECCIÓN MÚLTIPLE on: every click adds)
// Query: &clip= &t= &phase= &face=0..7 &angle= &speed= &team= &kit= &capture=<id|latest> &report=<id>
//   &model=v1|v2|compare &motion=0|1 &frames=1 (drawer open)
// QA API (tests/browser-poses.test.mjs, tests/u59-pose-editor.test.mjs): scene.state() / set(o) /
//   selectCell(row, col) / stepFrame(d) / stepFacing(d) / renderNow() / report(note) / reports() /
//   exportText() / importText(text) / openReport(id) / loadCapture(cap|id) / measure() / sweep() /
//   play(on) / seek(v) / setMotion(on) / motion() / toggleDrawer(on) / selectFrames([[row, col], …]) /
//   annotate(text, parts) / notes() / exportNotes() / importNotes(text) / setShape(mods) / ui

import { createRenderer } from '../engine/render/renderer.js';
import { loadClipLibrary, CLIP_NAMES } from '../engine/anim/clip.js';
import { createCharacterView, HAIR_RAMPS } from '../game/view/characters.js';
import { createBallView } from '../game/view/ball.js';
import { SX, SY, SZ, PLAYER_SCALE, WORLD_SCALE } from '../game/pitch.js';
import * as M from './pose-inspector.js';
import { drawPoseRef } from './poses-ref3d.js';
import { loadBodyDef, setBodyDef, bodyDef, compileAnatDef, setAnatDef } from '../engine/model/body-v2.js';
import { defaultCharModel } from '../engine/render/char-model.js';
import { motionOf, sampleMotion, pixelSteps, hasMotion } from './pose-motion.js';
import * as N from './pose-notes.js';

// Off-screen render frame: COLS × ROWS cells of CW × CH px, the figure's ground point at (GX, GY).
const CW = 64, CH = 72, COLS = 6, ROWS = 4, GX = 32, GY = 54, PER = COLS * ROWS;
const CAM = [160, 260];                       // world px of the frame's top-left (inside the pitch)
const SHEET = { w: 56, h: 60, ox: 4, oy: 6 }; // sheet crop inside a cell (ground at 28, 48)
const DET = { w: 160, h: 128, gx: 80, gy: 96 };   // U59: the detail figure's own crop (room for the match motion)
const OBJ0 = 40;
const PIX_ZOOMS = [0, 2, 3, 4, 5, 6, 8];   // 0 = auto (fits the corner box)
const KEYS_PER_PAGE = 10;
const RATES = [0.1, 0.25, 0.5, 1];
const R2D = 180 / Math.PI;

export async function create(ctx) {
  const { glc, T, teams, params } = ctx;
  const Q = params.raw;
  const lib = await loadClipLibrary();
  const names = M.clipNames(lib, CLIP_NAMES);
  const teamList = (teams?.teams || []).filter((t) => t.kits?.home);
  const storage = (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
  const hyst = T.render.characters?.facingHysteresis_deg ?? 6;
  const depthScale = T.anim?.rig?.figureDepthScale ?? 0.5;
  const env = { lib, T };
  // character model v2: the shared body definition (+ its raw JSON for the shape sliders)
  let def = null, def0 = null, bodyJson = null;
  try { def = def0 = await loadBodyDef(); } catch (e) { console.warn('pose editor: model v2 unavailable', e); }
  try { if (def) { const r = await fetch('data/model/body-v2.json', { cache: 'no-store' }); bodyJson = r.ok ? await r.json() : null; } } catch { bodyJson = null; }
  // U60: the anatomical 3D body (data/model/body-anat.json; the 3D stage only, the pixel figure keeps body-v2)
  let anatJson = null, defAnat = null;
  try { if (bodyJson) { const r = await fetch('data/model/body-anat.json', { cache: 'no-store' }); anatJson = r.ok ? await r.json() : null; } } catch { anatJson = null; }
  /** Compile the anatomical body: body-v2's skeleton / stature / hair / face + the anatomical parts, both shaped. */
  function compileAnat(mods) {
    if (!bodyJson || !anatJson) return null;
    try {
      return setAnatDef(compileAnatDef(bodyJson, anatJson, (j) => N.applyShape(j, mods)));
    } catch (e) { console.warn('pose editor: anatomical body', e); return null; }
  }
  defAnat = compileAnat({});

  // ------------------------------------------------------------------ render service
  const lay = { scale: 1, x: 0, y: 0, w: CW * COLS, h: CH * ROWS, cw: CW * COLS, ch: CH * ROWS, fw: CW * COLS, fh: CH * ROWS };
  let RS = null;
  function newRS() {
    RS?.r.dispose();
    const r = createRenderer({ glc, T, layout: lay });
    const pres = r.getPass('present'); if (pres) pres.enabled = false;   // the page shows read-back crops, not the canvas
    const cv = createCharacterView({ T, palette: r.palette });
    const draws = Array.from({ length: PER }, (_, i) => { const d = cv.createDraw(i); d.objId = OBJ0 + i; return d; });
    RS = { r, cv, bv: createBallView(T), draws, capRamps: new Map() };
    return RS;
  }
  /** A fresh renderer when the palette may not hold `need` more colours (cap 48). */
  function room(need = 14) { if (!RS || RS.r.palette.size + need > 46) newRS(); return RS; }
  const view = {
    camPx: CAM.slice(), sun: T.render.light.sunDir, pitch: { markings: false, type: 'normal' },
    goals: [], flags: false, characters: [], ball: null, hud: [], debugView: 'none',
  };

  /** Ramps of a clip spec (team kit + look) in the current renderer. */
  function specRamps(spec) {
    const { cv } = RS;
    const team = teamOf(spec.team);
    let k, kind = 'outfield';
    try {
      if (spec.kit === 'gk') { k = cv.keeperRamps(team, team.code); kind = 'keeper'; }
      else k = cv.kitRamps(team.kits[spec.kit] || team.kits.home, `${team.code}:${spec.kit}`);
    } catch { newRS(); return specRamps(spec); }
    const L = spec.look;
    let skin, hair;
    try { skin = cv.skinRamp(L.skin); hair = cv.hairRamp(L.hairColor === 'none' ? 'black' : L.hairColor); } catch { newRS(); return specRamps(spec); }
    return {
      ramps: { shirt: k.shirt, shirt2: k.shirt2, shorts: k.shorts, socks: k.socks, boots: k.boots, skin, hair, glove: kind === 'keeper' ? (k.glove ?? skin) : skin },
      pattern: k.pattern || 'plain', kind, hairStyle: L.hairColor === 'none' ? 'bald' : L.hairStyle,
    };
  }
  /** Ramps of a captured figure (its RGB ramps re-registered in this palette). */
  function capRamps(fig) {
    const pal = RS.r.palette, out = {};
    for (const [slot, cols] of Object.entries(fig.ramps || {})) {
      if (!cols) continue;
      const key = cols.map((c) => c.join(',')).join('|');
      let id = RS.capRamps.get(key);
      if (id === undefined) {
        const idx = cols.map((c, i) => pal.add(`cap:${key}:${i}`, c));
        id = pal.defineRamp(`cap:${key}`, idx);
        RS.capRamps.set(key, id);
      }
      out[slot] = id;
    }
    return out;
  }
  const teamOf = (code) => teamList.find((t) => t.code === code) || teamList[0] || { code: 'T', kits: { home: { shirt: '#F04020' } } };

  /**
   * Render up to PER items into the cell grid. item = { joints, axes, ramps, pattern, kind, hairStyle,
   * height, flags, armFree, ball (relative m | null), at ([x, y] frame px of the ground point: the
   * detail crop; default the item's cell) }. Returns { px (RGBA frame), g (G-buffer) }.
   */
  function renderItems(items, { gbuffer = false, model = sheetModel() } = {}) {
    const { r, draws } = RS;
    r.setCharModel(model);
    view.characters.length = 0; view.ball = null;
    items.forEach((it, i) => {
      const d = draws[i];
      d.joints.set(it.joints); d.axes.set(it.axes);
      const col = i % COLS, row = (i / COLS) | 0;
      if (it.at) { d.rootPx[0] = CAM[0] + it.at[0]; d.rootPx[1] = CAM[1] + it.at[1]; }
      else { d.rootPx[0] = CAM[0] + col * CW + GX; d.rootPx[1] = CAM[1] + row * CH + GY; }
      d.depthKey = SZ * (d.rootPx[1] / SY);
      Object.assign(d.ramps, it.ramps);
      d.pattern = it.pattern || 'plain'; d.kind = it.kind || 'outfield';
      d.look.hairStyle = it.hairStyle || 'short'; d.look.height = it.height ?? 1;
      d.flags = it.flags || 0; d.armFree = !!it.armFree;
      if (it.yawStep !== undefined) d.yawStep = it.yawStep;
      if (it.face !== undefined) d.face = it.face;
      view.characters.push(d);
      if (it.ball) {
        view.ball = RS.bv.update({ x: d.rootPx[0] / SX + it.ball.x, y: d.rootPx[1] / SY + it.ball.y, z: it.ball.z, vx: 0, vy: 0, spin: 0, flags: 0 }, 0);
      }
    });
    r.frame(view);
    return { px: r.readLowRes(), g: gbuffer ? r.readGBuffer() : null };
  }
  /** Copy a cell (or a sub-rectangle of it) out of a frame read-back. */
  function crop(px, i, x0 = 0, y0 = 0, w = CW, h = CH) {
    const col = i % COLS, row = (i / COLS) | 0;
    return cropAt(px, col * CW + x0, row * CH + y0, w, h);
  }
  function cropAt(px, fx, fy, w, h) {
    const FW = lay.fw, img = new ImageData(w, h);
    for (let y = 0; y < h; y++) {
      const so = ((fy + y) * FW + fx) * 4;
      img.data.set(px.subarray(so, so + w * 4), y * w * 4);
    }
    return img;
  }

  // ------------------------------------------------------------------ state
  const capList = () => (storage ? M.loadCaptures(storage) : []);
  const st = {
    source: 'clip',
    spec: M.normalizeSpec({
      clip: names.includes(Q.clip) ? Q.clip : 'loco', speed: Q.speed !== undefined ? +Q.speed : 5,
      t: +Q.t || 0, phase: +Q.phase || 0,
      yawStep: Q.face !== undefined ? +Q.face : 2, angle_deg: Q.angle !== undefined ? +Q.angle : undefined,
      quantize: Q.angle !== undefined ? 'raw' : 'game', team: Q.team || teamList[0]?.code || '', kit: Q.kit || 'home',
    }, lib),
    cols: 'keys', evenN: 8, page: 0,
    body3d: Q.body3d === 'game' ? 'game' : 'anat',
    model: def && ['v1', 'v2', 'v3', 'compare', 'compare3'].includes(Q.model) ? Q.model : (def ? defaultCharModel() : 'v1'),
    zoom: 0, sheetScale: 0, refView: 'orbit', yaw: 0, elev: 32, zoom3d: 1, grid: false, labels: false,
    prevStep: 2,
    capture: null, capSel: 0, capAngle: null,      // capture source: selected figure, facing override (deg)
    reports: storage ? M.loadReports(storage) : [],
    openId: null, msg: '',
    // U59 editor
    playing: false, rate: 1, loop: true, holdT: 0,
    motion: Q.motion !== '0', mt: 0,               // match motion on (where the clip has one), time into the move (s)
    drawer: Q.frames === '1', tab: 'ajustes', multi: false, sel: [], selAnchor: null,
    notes: storage ? N.loadNotes(storage) : [], parts: new Set(), openNote: null,
    draw: false, strokes: [], shape: storage ? N.loadShape(storage) : {},
  };
  if (st.spec.quantize === 'raw') st.spec.yawStep = M.stepOfAngle(st.spec.angle_deg);
  else st.spec.angle_deg = M.angleOfStep(st.spec.yawStep);
  st.prevStep = st.spec.yawStep;
  const tlNow = () => M.clipTimeline(lib, st.spec.clip, st.spec.speed);

  /** Model of the sheet / main detail figure ('compare' shows v2 there and v1 beside it). */
  function sheetModel() { return st.model === 'v1' ? 'v1' : st.model === 'v3' || st.model === 'compare3' ? 'v3' : 'v2'; }
  /** The left pane's model in a comparison (null = one pane). */
  function refModel() { return st.model === 'compare' ? 'v1' : st.model === 'compare3' ? 'v2' : null; }

  // ------------------------------------------------------------------ match motion (U59)
  let mCache = null;
  /** The match motion of the current clip (null: none, off, or a match capture). */
  function motionNow() {
    if (!st.motion || st.source !== 'clip' || !hasMotion(st.spec.clip)) return null;
    const face = M.faceOf(st.spec), key = `${st.spec.clip}|${st.spec.speed}|${face}`;
    if (!mCache || mCache.key !== key) {
      const m = motionOf(st.spec.clip, { T, lib, speed: st.spec.speed, face });
      if (!m) return null;
      const steps = pixelSteps(m, hyst);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let i = 0; i <= m.n; i++) {
        for (const [x, y] of [[m.x[i], m.y[i]], m.bx ? [m.bx[i], m.by[i]] : [m.x[i], m.y[i]]]) {
          if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        }
      }
      mCache = { key, m, steps, mid: [(x0 + x1) / 2, (y0 + y1) / 2], span: Math.max(x1 - x0, y1 - y0) };
      if (st.mt > m.dur_s) st.mt = m.dur_s;
    }
    return mCache;
  }

  // ------------------------------------------------------------------ the current detail item
  function capFig() { return st.capture?.figures?.[st.capSel] || null; }
  /** Joints of a captured figure at the current facing override. */
  function capPosed(fig) {
    if (st.capAngle === null) return { joints: Float32Array.from(fig.joints), axes: Float32Array.from(fig.axes), face: fig.face, yawStep: fig.yawStep, angle_deg: fig.angle_deg };
    const f = st.capAngle * Math.PI / 180;
    const r = M.rotateFigure(fig.joints, fig.axes, fig.face, f);
    return { ...r, face: f, yawStep: M.stepOfAngle(st.capAngle), angle_deg: st.capAngle };
  }
  function capItem(fig, posed = null) {
    const p = posed || { joints: fig.joints, axes: fig.axes };
    return { joints: p.joints, axes: p.axes, ramps: capRamps(fig), pattern: fig.pattern, kind: fig.kind, hairStyle: fig.look?.hairStyle,
      height: fig.look?.height, flags: fig.flags & ~8, armFree: fig.armFree, yawStep: p.yawStep ?? fig.yawStep, face: p.face ?? fig.face };
  }
  function specItem(spec, posed, withBall) {
    const k = specRamps(spec);
    return { joints: posed.joints, axes: posed.axes, ramps: k.ramps, pattern: k.pattern, kind: k.kind, hairStyle: k.hairStyle,
      height: spec.look.height, yawStep: posed.yawStep, face: posed.face, ball: withBall ? posed.ball : null };
  }

  // ------------------------------------------------------------------ sheet (drawer)
  /** Columns of the clip sheet: [{ label, time: { t, phase }, key }]. */
  function sheetCols() {
    const tl = tlNow();
    if (st.cols === 'even') return M.evenTimes(tl, st.evenN).map((tm, i) => ({ label: tl.mode === 'phase' ? `${(tm.phase * 100).toFixed(0)}%` : `${tm.t.toFixed(2)}s`, time: tm, i }));
    const pages = Math.ceil(tl.nKeys / KEYS_PER_PAGE);
    if (st.page >= pages) st.page = pages - 1;
    const out = [];
    for (let k = st.page * KEYS_PER_PAGE; k < Math.min(tl.nKeys, (st.page + 1) * KEYS_PER_PAGE); k++) out.push({ label: `k${k}`, time: M.atKey(tl, k), key: k });
    return out;
  }
  let sheetCells = [], sheetColsCache = [], sheetImgs = null;     // cells in sheet canvas px; cached crops
  /** Render the sheet's figures (expensive: 8 × columns through the renderer). */
  function buildSheet() {
    const cellImgs = [];
    let rowsN, colsN, rowLabels, colLabels;
    if (st.source === 'capture' && st.capture) {
      const figs = st.capture.figures;
      colsN = Math.min(6, Math.max(1, figs.length)); rowsN = Math.ceil(figs.length / colsN);
      room(30);
      for (let b = 0; b < figs.length; b += PER) {
        const part = figs.slice(b, b + PER);
        const { px } = renderItems(part.map((f) => capItem(f)));
        part.forEach((_, i) => cellImgs.push(crop(px, i, SHEET.ox, SHEET.oy, SHEET.w, SHEET.h)));
      }
      rowLabels = Array.from({ length: rowsN }, () => '');
      colLabels = Array.from({ length: colsN }, () => '');
    } else {
      const cols = sheetCols();
      colsN = cols.length; rowsN = 8;
      room(14);
      const items = [];
      for (let row = 0; row < 8; row++) for (const c of cols) {
        const spec = { ...st.spec, ...c.time, yawStep: row, quantize: 'game', angle_deg: row * 45 };
        items.push(specItem(spec, M.poseSpec(spec, env), false));
      }
      for (let b = 0; b < items.length; b += PER) {
        const part = items.slice(b, b + PER);
        const { px } = renderItems(part);
        part.forEach((_, i) => cellImgs.push(crop(px, i, SHEET.ox, SHEET.oy, SHEET.w, SHEET.h)));
      }
      rowLabels = M.FACING_NAMES.map((n, i) => `${i} ${n}`);
      colLabels = cols.map((c) => c.label);
      sheetColsCache = cols;
    }
    sheetImgs = { cellImgs, rowsN, colsN, rowLabels, colLabels };
  }
  /** Paint the cached sheet (cheap: selection / current-frame marks). */
  function paintSheet() {
    if (!sheetImgs) return;
    const { cellImgs, rowsN, colsN, rowLabels, colLabels } = sheetImgs;
    const cv = ui.sheet, g = cv.getContext('2d');
    const LW = st.source === 'capture' ? 0 : 34, TH = 16, capLab = st.source === 'capture' ? 14 : 0;
    const avail = Math.max(200, (ui.sheetWrap.clientWidth || 480) - 4);
    let s = st.sheetScale || Math.max(1, Math.min(3, Math.floor((avail - LW) / (colsN * SHEET.w))));
    if (s < 1) s = 1;
    const cw = SHEET.w * s, ch = SHEET.h * s + capLab;
    cv.width = LW + colsN * cw; cv.height = TH + rowsN * ch;
    cv.style.width = `${cv.width}px`; cv.style.height = `${cv.height}px`;
    g.fillStyle = '#111'; g.fillRect(0, 0, cv.width, cv.height);
    g.imageSmoothingEnabled = false;
    const tmp = document.createElement('canvas'); tmp.width = SHEET.w; tmp.height = SHEET.h;
    const tg = tmp.getContext('2d');
    sheetCells = [];
    g.font = '11px monospace'; g.textBaseline = 'middle';
    colLabels.forEach((l, c) => { g.fillStyle = '#ccc'; g.fillText(l, LW + c * cw + 3, TH / 2); });
    rowLabels.forEach((l, r) => { g.fillStyle = '#ccc'; g.fillText(l, 2, TH + r * ch + ch / 2); });
    cellImgs.forEach((img, i) => {
      const r = (i / colsN) | 0, c = i % colsN, x = LW + c * cw, y = TH + r * ch;
      tg.putImageData(img, 0, 0);
      g.drawImage(tmp, 0, 0, SHEET.w, SHEET.h, x, y, cw, SHEET.h * s);
      g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
      const cell = { x, y, w: cw, h: ch, i, row: r, col: c };
      if (st.source === 'capture') {
        const f = st.capture.figures[i];
        g.fillStyle = '#ddd'; g.fillText(`${f.player ? `${f.player.team} ${f.player.num}` : f.role} ${M.FACING_NAMES[f.yawStep]}`, x + 3, y + SHEET.h * s + capLab / 2);
        if (i === st.capSel) selRect(g, cell, '#ffe040');
      } else {
        cell.yawStep = r; cell.colInfo = sheetColsCache[c];
        if (isSelected(r, sheetColsCache[c])) { g.fillStyle = 'rgba(64,224,255,0.18)'; g.fillRect(x, y, cw, ch); selRect(g, cell, '#40e0ff'); }
        if (r === st.spec.yawStep && sameTime(sheetColsCache[c].time)) selRect(g, cell, '#ffe040', 2);
        if (reportedAt(r, sheetColsCache[c])) { g.fillStyle = '#f00000'; g.beginPath(); g.arc(x + cw - 6, y + 6, 4, 0, 7); g.fill(); }
        if (notedAt(r, sheetColsCache[c])) { g.fillStyle = '#40e0ff'; g.beginPath(); g.arc(x + 6, y + 6, 4, 0, 7); g.fill(); }
      }
      sheetCells.push(cell);
    });
    const tl = tlNow();
    const pages = Math.ceil(tl.nKeys / KEYS_PER_PAGE);
    ui.pageInfo.textContent = st.source === 'capture' ? `${st.capture?.figures.length || 0} figuras · tick ${st.capture?.tick ?? '-'}`
      : st.cols === 'keys' ? `claves ${st.page * KEYS_PER_PAGE}–${Math.min(tl.nKeys, (st.page + 1) * KEYS_PER_PAGE) - 1} de ${tl.nKeys} (página ${st.page + 1}/${pages})` : `${st.evenN} tiempos iguales`;
    ui.selInfo.textContent = st.sel.length ? `${st.sel.length} seleccionado${st.sel.length === 1 ? '' : 's'}` : 'sin selección';
  }
  function selRect(g, c, col, inset = 0) { g.strokeStyle = col; g.lineWidth = 3; g.strokeRect(c.x + 1.5 + inset, c.y + 1.5 + inset, c.w - 3 - 2 * inset, c.h - 3 - 2 * inset); }
  function sameTime(tm) {
    const tl = tlNow();
    return tl.mode === 'phase' ? Math.abs(tm.phase - st.spec.phase) < 1e-4 : Math.abs(tm.t - st.spec.t) < 1e-4;
  }
  const colKey = (col) => (col.key !== undefined ? `k${col.key}` : `t${col.time.t.toFixed(4)}p${col.time.phase.toFixed(4)}`);
  function isSelected(row, col) { const id = `${row}:${colKey(col)}`; return st.sel.some((s) => s.id === id); }
  function reportedAt(row, col) {
    return st.reports.some((r) => r.source === 'clip' && r.clip === st.spec.clip && r.yawStep === row && (col.key !== undefined ? r.frameKey === col.key : Math.abs((r.spec?.t ?? 0) - col.time.t) < 1e-4 && Math.abs((r.spec?.phase ?? 0) - col.time.phase) < 1e-4));
  }
  function notedAt(row, col) {
    return st.notes.some((n) => n.clip === st.spec.clip && n.frames.some((f) => f.yawStep === row && (col.key !== undefined ? f.key === col.key : Math.abs(f.t - col.time.t) < 1e-4 && Math.abs(f.phase - col.time.phase) < 1e-4)));
  }

  // ------------------------------------------------------------------ the frame on stage
  let detail = null;       // { posed, item, img, imgV1, info, bbox, stage: { joints, ball, root, face, center, paths } }
  function renderDetail() {
    room(14);
    let item, posed, info, stage, at = [DET.gx, DET.gy];
    const mc = motionNow();
    if (st.source === 'capture' && capFig()) {
      const fig = capFig();
      posed = capPosed(fig);
      item = capItem(fig, posed);
      const a = fig.anim || {};
      info = `${fig.player ? `${fig.player.team} #${fig.player.num} ${fig.player.name}` : fig.role} · ${fig.kind}\n` +
        `clip ${a.clip ?? '-'}  t ${a.t != null ? (+a.t).toFixed(3) : '-'}  phase ${a.phase != null ? (+a.phase).toFixed(3) : '-'}  speed ${a.speed != null ? (+a.speed).toFixed(2) : '-'} m/s  act ${fig.player?.act ?? '-'}\n` +
        `captured step ${fig.yawStep} ${M.FACING_NAMES[fig.yawStep]} (${(+fig.angle_deg).toFixed(1)}°)` +
        (st.capAngle !== null ? `  → shown at ${st.capAngle.toFixed(0)}° (step ${posed.yawStep} ${M.FACING_NAMES[posed.yawStep]})` : '');
      stage = { posed, item, root: [0, 0], center: [0, 0], paths: [] };
    } else if (mc) {
      // U59 match motion: the sim's root path + facing; the 3D at the exact facing, the pixel at the match's step
      const m = mc.m, s = sampleMotion(m, st.mt);
      st.spec.t = s.clipT;
      const ballAt = s.bx !== null ? { x: s.bx - s.x, y: s.by - s.y, z: 0 } : null;
      const base = { ...st.spec, t: s.clipT, ball: st.spec.ball && !!ballAt };
      const p3 = M.poseSpec({ ...base, quantize: 'raw', angle_deg: M.wrapDeg(s.face * R2D), ballAt }, env);
      const step = mc.steps[Math.min(mc.steps.length - 1, s.i)];
      posed = M.poseSpec({ ...base, quantize: 'game', yawStep: step, ballAt: ballAt && /roulette/.test(m.name) ? { ...ballAt, y: ballAt.y * depthScale } : ballAt }, env);   // U71: as match.js draws it
      item = specItem(st.spec, posed, base.ball);
      at = [Math.round(DET.gx + SX * (s.x - mc.mid[0])), Math.round(DET.gy + SY * (s.y - mc.mid[1]))];
      const item3 = specItem(st.spec, p3, base.ball);
      const pts = m.x.map((x, i) => [x, m.y[i]]);
      const paths = [{ pts, col: 'rgba(255,224,64,0.9)', w: 2 }];
      if (m.bx) paths.push({ pts: m.bx.map((x, i) => [x, m.by[i]]), col: 'rgba(255,255,255,0.8)', w: 1.5, dash: [4, 4] });
      stage = { posed: p3, item: item3, root: [s.x, s.y], center: mc.mid, paths, span: mc.span, gridR: Math.max(3, Math.ceil(mc.span / 2 + 2)) };
      const k = Math.round(s.clipT * (lib.get(st.spec.clip)?.fps || 12));
      info = `${st.spec.clip} · MOVIMIENTO DE PARTIDO  ${st.mt.toFixed(3)} / ${m.dur_s.toFixed(2)} s (tick ${s.i}/${m.n}) · clip t ${s.clipT.toFixed(3)} s (clave ${k}, ritmo ×${m.rate.toFixed(2)})\n` +
        `giro ${(s.face * R2D - m.face[0] * R2D).toFixed(0)}° · posición (${s.x.toFixed(2)}, ${s.y.toFixed(2)}) m · pixel dibujado en el paso ${step} ${M.FACING_NAMES[step]} (8 pasos + histéresis, como el partido)\n${m.note}`;
    } else {
      posed = M.poseSpec(st.spec, env);
      item = specItem(st.spec, posed, st.spec.ball);
      const s = st.spec, tl = posed.timeline, near = M.stepOfAngle(s.angle_deg);
      info = `${s.clip}  clave ${posed.key}/${tl.nKeys - 1}  ` + (tl.mode === 'phase' ? `fase ${s.phase.toFixed(3)} (${posed.t.toFixed(3)} s @ ${s.speed} m/s)` : `t ${s.t.toFixed(3)} s`) +
        `\nángulo ${s.angle_deg.toFixed(0)}° → ${s.quantize === 'raw' ? `RAW a ${s.angle_deg.toFixed(0)}° (paso más cercano ${near})` : `paso ${s.yawStep} ${M.FACING_NAMES[s.yawStep]} = ${s.yawStep * 45}°` +
        (near !== s.yawStep ? `  (HISTÉRESIS: el más cercano es ${near} ${M.FACING_NAMES[near]})` : '')}` +
        `\n${teamOf(s.team).code} ${s.kit}  piel ${s.look.skin} pelo ${s.look.hairColor}/${s.look.hairStyle} altura ${s.look.height}  IK ${s.ik ? 'sí' : 'no'}${posed.ik.kick ? ` (kick ${posed.ik.kick.toFixed(2)})` : ''}${posed.ik.hands ? ` (hands ${posed.ik.hands.toFixed(2)})` : ''}  balón ${posed.ball ? (posed.held ? 'en las manos' : 'sí') : 'no'}  ${s.stepped ? 'por claves' : 'suave'}` +
        (hasMotion(s.clip) && !st.motion ? '\n(este clip tiene MOVIMIENTO DE PARTIDO: actívalo para verlo como en el juego)' : '');
      stage = { posed, item, root: [0, 0], center: [0, 0], paths: [] };
    }
    item.at = at;
    // the pixel crop: the old 64 × 72 cell around the figure, or the whole match-motion path (fixed over the move)
    let cr = { x: at[0] - GX, y: at[1] - GY, w: CW, h: CH };
    if (mc) {
      const m = mc.m, P = (x, y) => [DET.gx + SX * (x - mc.mid[0]), DET.gy + SY * (y - mc.mid[1])];
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (let i = 0; i <= m.n; i++) for (const q of [P(m.x[i], m.y[i]), ...(m.bx ? [P(m.bx[i], m.by[i])] : [])]) {
        if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1];
      }
      x0 = Math.floor(x0 - 26); x1 = Math.ceil(x1 + 26); y0 = Math.floor(y0 - 48); y1 = Math.ceil(y1 + 16);
      cr = { x: Math.max(0, x0), y: Math.max(0, y0), w: Math.min(DET.w, x1) - Math.max(0, x0), h: Math.min(DET.h, y1) - Math.max(0, y0) };
    }
    cr.x = Math.max(0, Math.min(DET.w - cr.w, cr.x)); cr.y = Math.max(0, Math.min(DET.h - cr.h, cr.y));
    const { px, g } = renderItems([item], { gbuffer: true });
    const img = cropAt(px, 0, 0, DET.w, DET.h);
    const imgV1 = refModel() ? cropAt(renderItems([item], { model: refModel() }).px, 0, 0, DET.w, DET.h) : null;
    const pixImg = cropAt(px, cr.x, cr.y, cr.w, cr.h);
    const pixV1 = imgV1 ? cropAt(renderItems([item], { model: refModel() }).px, cr.x, cr.y, cr.w, cr.h) : null;
    // bbox of the figure (G-buffer objId; shadows excluded)
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < DET.h; y++) for (let x = 0; x < DET.w; x++) if (g.id[y * lay.fw + x] === OBJ0) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const bbox = x1 < 0 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1, bbox: [x0, y0, x1, y1] };
    detail = { posed, item, img, info, bbox, imgV1, pixImg, pixV1, cr, stage, motion: !!mc };
    paintPixel();
    ui.info.textContent = info + `\nmodelo ${st.model}` + (bbox ? `  figura ${bbox.w}×${bbox.h} px (G-buffer)` : '\nfigura no dibujada') + (Object.keys(st.shape).length ? '  · FORMAS modificadas (solo en el editor)' : '');
    dirty.stage = true;
    syncControls();
  }
  function paintPixel() {
    if (!detail) return;
    const { pixImg: img, pixV1: imgV1, cr } = detail;
    const W = img.width, H = img.height, nP = imgV1 ? 2 : 1;
    // auto: the largest whole zoom that fits ~36 % of the stage width and ~60 % of its height
    const sw = ui.stageWrap.clientWidth || 1000, sh = ui.stageWrap.clientHeight || 700;
    const z = st.zoom || Math.max(2, Math.min(10, Math.floor(Math.min(sw * 0.36 / (W * nP), sh * 0.6 / H))));
    const pc = ui.pix, pg = pc.getContext('2d');
    const panes = imgV1 ? [imgV1, img] : [img], gap = imgV1 ? z * 2 : 0;
    pc.width = W * z * panes.length + gap; pc.height = H * z;
    pc.style.width = `${pc.width}px`; pc.style.height = `${pc.height}px`;
    pg.fillStyle = '#111'; pg.fillRect(0, 0, pc.width, pc.height);
    const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
    pg.imageSmoothingEnabled = false;
    panes.forEach((im, k) => { tmp.getContext('2d').putImageData(im, 0, 0); pg.drawImage(tmp, 0, 0, W, H, k * (W * z + gap), 0, W * z, H * z); });
    if (imgV1) { pg.font = 'bold 12px monospace'; pg.fillStyle = '#ffe040'; pg.fillText(refModel(), 4, 14); pg.fillText(sheetModel(), W * z + gap + 4, 14); }
    ui.pixCap.textContent = `PIXEL ×${z}${detail.motion ? ' · recorrido' : ''}`;
    ui.pixCap.title = `pixel art real del juego, ${W}×${H} px${detail.motion ? ', encuadre fijo de todo el recorrido' : ''}`;
    if (st.grid) {
      pg.strokeStyle = 'rgba(0,0,0,0.25)'; pg.lineWidth = 1; pg.beginPath();
      for (let x = 0; x <= W; x++) { pg.moveTo(x * z + 0.5, 0); pg.lineTo(x * z + 0.5, H * z); }
      for (let y = 0; y <= H; y++) { pg.moveTo(0, y * z + 0.5); pg.lineTo(W * z, y * z + 0.5); }
      pg.stroke();
      const at = detail.item.at;
      pg.strokeStyle = 'rgba(255,224,64,0.9)'; pg.strokeRect((at[0] - cr.x) * z + 0.5, (at[1] - cr.y) * z + 0.5, z, z);   // the root (ground) pixel
    }
  }
  /** RGB of a ramp's lit level (3D reference colours). */
  function rgbOf(id) { const pal = RS.r.palette, e = pal.rampEntries(id); return e ? pal.colours[e[0]] : [255, 0, 255]; }
  /** Draw a 3D view of the stage (cv sized w × h canvas px). fit = overrides (report snapshots). */
  function draw3d(cv, w, h, stage, fit = null, gxPx = null) {
    cv.width = w; cv.height = h;
    const item = stage.item, posed = stage.posed;
    const cols = {};
    for (const k of ['shirt', 'shirt2', 'shorts', 'socks', 'boots', 'skin', 'hair', 'glove']) cols[k] = rgbOf(item.ramps[k] ?? item.ramps.skin);
    // the joints at the motion's ground point (root-relative joints + root)
    const [rx, ry] = stage.root;
    let joints = posed.joints;
    if (rx || ry) { joints = Float32Array.from(posed.joints); for (let i = 0; i < joints.length; i += 3) { joints[i] += rx; joints[i + 1] += ry; } }
    const ball = item.ball ? { x: item.ball.x + rx, y: item.ball.y + ry, z: item.ball.z, r: 0.11 } : null;
    const base = Math.min(w * 0.8, h);   // the figure (~2.5 world m tall at PLAYER_SCALE) ≈ 45 % of the height
    drawPoseRef(cv.getContext('2d'), {
      joints, axes: posed.axes, cols, hairStyle: item.hairStyle, kind: item.kind, pattern: item.pattern,
      ...(st.model !== 'v1' && def && st.body3d === 'anat' && defAnat ? { model: 'v2', def: defAnat, anat: true } : { model: st.model === 'v1' || !def ? 'v1' : 'v2', def }),
      view: st.refView, yaw_deg: st.yaw, elev_deg: st.elev, depthScale, SX, SY, SZ, rpM: 0.14 * PLAYER_SCALE,
      w, h, ball, face: posed.face, root: stage.root, labels: st.labels, center: stage.center, paths: stage.paths, gridR: stage.gridR || 3, stripes: true,
      // the match motion's whole path stays in view (span + the figure)
      scale: Math.min(base * 0.45 / 2.5, Math.min(w, h) * 0.8 / ((stage.span || 0) + 2.2)) * st.zoom3d, ground: [gxPx ?? w / 2, h * 0.66],
      ...(fit || {}),
    });
  }
  let stageOrigin = [0, 0];   // CSS px of the figure's ground point on the stage (sketch strokes are relative to it)
  function paintStage() {
    if (!detail) return;
    const cv = ui.stage, box = ui.stageWrap.getBoundingClientRect();
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(200, Math.round(box.width * dpr)), h = Math.max(200, Math.round(box.height * dpr));
    // the figure stands in the free part of the stage (left of the pixel box)
    const pw = (ui.pixBox.offsetWidth || 0) + 20, gxC = Math.round(Math.max(w * 0.3, (w - pw * dpr) / 2));
    draw3d(cv, w, h, detail.stage, null, gxC);
    cv.style.width = `${Math.round(w / dpr)}px`; cv.style.height = `${Math.round(h / dpr)}px`;
    // the owner's sketch (normalised stage coordinates)
    const g = cv.getContext('2d');
    g.lineCap = 'round'; g.lineJoin = 'round';
    stageOrigin = [gxC / dpr, h * 0.66 / dpr];
    for (const s of st.strokes) {
      g.strokeStyle = '#ff2050'; g.lineWidth = 4 * dpr; g.beginPath();
      s.forEach((q, i) => { const x = (stageOrigin[0] + q[0]) * dpr, y = (stageOrigin[1] + q[1]) * dpr; if (i) g.lineTo(x, y); else g.moveTo(x, y); });
      g.stroke();
    }
    if (st.draw) { g.fillStyle = '#ff2050'; g.font = `bold ${13 * dpr}px monospace`; g.fillText('DIBUJANDO: arrastra para marcar · el 3D no gira', 10 * dpr, h - 12 * dpr); }
  }

  // ------------------------------------------------------------------ actions
  const TIME_ONLY = new Set(['t', 'phase']);
  function setSpec(o, { fromAngle = false } = {}) {
    const s = { ...st.spec, ...o, look: { ...st.spec.look, ...(o.look || {}) } };
    if ('yawStep' in o && !fromAngle) { s.angle_deg = M.angleOfStep(o.yawStep); st.prevStep = o.yawStep; }
    if (fromAngle) {
      if (s.quantize === 'game') { s.yawStep = M.resolveStep(s.angle_deg, st.prevStep, hyst); st.prevStep = s.yawStep; }
      else s.yawStep = M.stepOfAngle(s.angle_deg);
    }
    if (o.clip && o.clip !== st.spec.clip) { if (!('t' in o)) s.t = 0; if (!('phase' in o)) s.phase = 0; st.page = 0; st.sel = []; st.mt = 0; }
    st.spec = M.normalizeSpec(s, lib);
    if (('t' in o || 'phase' in o) && st.cols === 'keys') {
      const pg = Math.floor(M.keyOf(tlNow(), st.spec) / KEYS_PER_PAGE);
      if (pg !== st.page) { st.page = pg; dirty.sheet = true; }
    }
    const keys = Object.keys(o);
    if (keys.every((k) => TIME_ONLY.has(k))) dirty.sheetPaint = true;
    else if (keys.length === 1 && keys[0] === 'yawStep' || (keys.length === 2 && 'yawStep' in o && 'quantize' in o)) dirty.sheetPaint = true;
    else if (keys.some((k) => ['clip', 'speed', 'team', 'kit', 'look', 'ik', 'stepped'].includes(k))) dirty.sheet = true;
    else dirty.sheetPaint = true;
    // a time set from outside the motion (sheet, slider) moves the motion time to that clip time
    const mc = motionNow();
    if (mc && ('t' in o) && !o._fromMotion) st.mt = Math.min(mc.m.dur_s, st.spec.t / mc.m.rate);
    dirty.detail = true;
  }
  function stepFrame(dir) {
    if (st.source === 'capture') { selectCap((st.capSel + dir + st.capture.figures.length) % st.capture.figures.length); return; }
    const tl = tlNow(), k = M.keyOf(tl, st.spec);
    const nk = ((k + dir) % tl.nKeys + tl.nKeys) % tl.nKeys;
    setSpec(M.atKey(tl, nk));
  }
  function stepFacing(dir) {
    if (st.source === 'capture') { const f = capFig(); if (!f) return; const a = st.capAngle ?? f.angle_deg; st.capAngle = M.angleOfStep(M.stepOfAngle(a) + dir); dirty.detail = true; return; }
    setSpec({ yawStep: (st.spec.yawStep + dir + 8) % 8, quantize: 'game' });
  }
  function selectCell(row, col) {
    ensureSheet();
    if (st.source === 'capture') { selectCap(row * Math.min(6, st.capture.figures.length) + col); return; }
    const c = sheetColsCache[col];
    if (!c) return;
    setSpec({ ...c.time, yawStep: row, quantize: 'game' });
  }
  /** Frame selection (drawer): mode 'set' | 'toggle' | 'range'. */
  function selectFrame(row, col, mode = 'toggle') {
    ensureSheet();
    const c = sheetColsCache[col];
    if (!c || st.source !== 'clip') return;
    const mk = (r, cc) => ({ id: `${r}:${colKey(cc)}`, yawStep: r, key: cc.key ?? null, t: cc.time.t, phase: cc.time.phase, label: `${cc.label} ${M.FACING_NAMES[r]}` });
    if (mode === 'set') st.sel = [mk(row, c)];
    else if (mode === 'range' && st.selAnchor && st.selAnchor.row === row) {
      const a = Math.min(st.selAnchor.col, col), b = Math.max(st.selAnchor.col, col);
      for (let k = a; k <= b; k++) { const it = mk(row, sheetColsCache[k]); if (!st.sel.some((s) => s.id === it.id)) st.sel.push(it); }
    } else {
      const it = mk(row, c), i = st.sel.findIndex((s) => s.id === it.id);
      if (i >= 0) st.sel.splice(i, 1); else st.sel.push(it);
    }
    st.selAnchor = { row, col };
    dirty.sheetPaint = true; renderNotesHead();
  }
  function clearSel() { st.sel = []; st.selAnchor = null; dirty.sheetPaint = true; renderNotesHead(); }
  function selectCap(i) { st.capSel = Math.max(0, Math.min(i, (st.capture?.figures.length || 1) - 1)); st.capAngle = null; dirty.sheet = true; dirty.detail = true; }
  function loadCapture(c) {
    const cap = typeof c === 'string' ? (c === 'latest' ? capList()[0] : capList().find((x) => x.id === c)) : c;
    if (!cap) { note('NO EXISTE ESA CAPTURA'); return false; }
    st.capture = cap; st.source = 'capture'; st.capSel = 0; st.capAngle = null; st.playing = false;
    dirty.sheet = dirty.detail = true; fillCaptures();
    return true;
  }
  function setModel(m) {
    if (!def || !['v1', 'v2', 'v3', 'compare', 'compare3'].includes(m)) return;
    st.model = m; dirty.sheet = dirty.detail = true;
  }
  function setSource(s) {
    if (s === 'capture' && !st.capture) { const c = capList()[0]; if (!c) { note('AÚN NO HAY CAPTURAS: ?debug=true, pausa un partido, CAPTURE POSES'); return; } st.capture = c; }
    st.source = s; if (s === 'capture') st.playing = false; dirty.sheet = dirty.detail = true;
  }
  function setBody3d(b) {
    if (!['anat', 'game'].includes(b)) return false;
    st.body3d = b; if (ui) ui.bodySel.value = b; dirty.detail = true; return true;
  }
  function setMotion(on) { st.motion = !!on; mCache = null; dirty.detail = true; dirty.sheetPaint = true; }

  // ---- playback (U59): presentation time only (never feeds the sim)
  /** The transport's timeline: { kind: 'motion' | 'time' | 'phase', max, value }. */
  function timeline() {
    const mc = motionNow();
    if (mc) return { kind: 'motion', max: mc.m.dur_s, value: st.mt };
    const tl = tlNow();
    if (tl.mode === 'phase') return { kind: 'phase', max: 0.999, value: st.spec.phase, period: tl.period_s || 1 };
    return { kind: 'time', max: Math.max(0.001, (tl.nKeys - 1) / tl.fps), value: st.spec.t };
  }
  function seek(v) {
    const L = timeline();
    if (L.kind === 'motion') { st.mt = Math.max(0, Math.min(L.max, v)); dirty.detail = true; dirty.sheetPaint = true; }
    else if (L.kind === 'phase') setSpec({ phase: v });
    else setSpec({ t: Math.max(0, Math.min(L.max, v)) });
  }
  function play(on = !st.playing) {
    if (st.source !== 'clip') on = false;
    st.playing = !!on; st.holdT = 0;
    const L = timeline();
    if (st.playing && L.kind !== 'phase' && L.value >= L.max - 1e-6) seek(0);
    syncTransport();
  }
  function advance(dt) {
    if (!st.playing) return;
    if (st.holdT > 0) { st.holdT -= dt; if (st.holdT <= 0) seek(0); return; }
    const L = timeline(), d = dt * st.rate;
    if (L.kind === 'phase') { seek((L.value + d / L.period) % 1); return; }
    const v = L.value + d;
    if (v >= L.max) { seek(L.max); if (st.loop) st.holdT = 0.35; else { st.playing = false; syncTransport(); } return; }
    seek(v);
  }

  // ---- reports (pre-U59 defect flow)
  function pngOf(img) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0); return c.toDataURL('image/png'); }
  /** The figure part of the detail crop (the old 64 × 72 cell around the ground point). */
  function figCrop() {
    const c = document.createElement('canvas'); c.width = CW; c.height = CH;
    const t = document.createElement('canvas'); t.width = DET.w; t.height = DET.h; t.getContext('2d').putImageData(detail.img, 0, 0);
    const at = detail.item.at || [DET.gx, DET.gy];
    c.getContext('2d').drawImage(t, at[0] - GX, at[1] - GY, CW, CH, 0, 0, CW, CH);
    return c.toDataURL('image/png');
  }
  function ref3dPng() {
    const c = document.createElement('canvas');
    draw3d(c, 192, 216, { ...detail.stage, paths: [], center: detail.stage.root }, { scale: SX * 5, ground: [96, 168], view: st.refView === 'orbit' ? 'orbit' : st.refView, gridR: 2 });
    return c.toDataURL('image/jpeg', 0.85);
  }
  function report(text) {
    renderNow();
    const noteText = text ?? ui.note.value;
    const png = figCrop(), png3d = ref3dPng();
    let rep;
    if (st.source === 'capture' && capFig()) {
      const fig = capFig(), p = detail.posed;
      const turned = { ...fig, joints: Array.from(p.joints), axes: Array.from(p.axes), face: p.face, yawStep: p.yawStep, angle_deg: p.angle_deg };
      rep = M.makeReport({ figure: turned, capture: st.capture, note: noteText, png, png3d });
      if (st.capAngle !== null) rep.turnedFrom = { yawStep: fig.yawStep, angle_deg: fig.angle_deg };
    } else rep = M.makeReport({ spec: st.spec, posed: detail.posed, note: noteText, png, png3d, team: teamOf(st.spec.team).code });
    st.reports.push(rep);
    persist();
    ui.note.value = '';
    note(`CASO GUARDADO #${st.reports.length}: ${M.reportTitle(rep)}`);
    dirty.sheetPaint = true; renderList();
    return rep;
  }
  function persist() {
    if (!storage) return;
    const r = M.saveReports(storage, st.reports);
    if (!r.ok) note(`NO GUARDADO (${r.error}): EXPORTA YA`);
    else if (r.trimmed) note('ALMACENAMIENTO LLENO: ALGUNAS IMÁGENES SOLO EN ESTA SESIÓN — EXPORTA');
  }
  function openReport(id) {
    const r = st.reports.find((q) => q.id === id);
    if (!r) return false;
    st.openId = id; st.playing = false;
    if (r.source === 'clip') {
      st.source = 'clip';
      st.spec = M.normalizeSpec(r.spec, lib); st.prevStep = st.spec.yawStep;
      setMotion(false);
      const tl = tlNow(); st.cols = 'keys'; st.page = Math.floor(M.keyOf(tl, st.spec) / KEYS_PER_PAGE);
      const chk = M.checkReport(r, env);
      note(chk.ok ? `ABIERTO: ${M.reportTitle(r)}` : `ABIERTO — LA POSE CAMBIÓ DESDE EL INFORME (máx ${chk.maxErr_m.toFixed(4)} m): el código ha cambiado`);
    } else {
      const f = r.figure;
      st.capture = { format: M.CAPTURE_FORMAT, id: r.capture?.id || 'report', date: r.capture?.date || r.date, tick: r.capture?.tick ?? null, figures: [{ ...f, joints: r.joints, axes: r.axes }] };
      st.source = 'capture'; st.capSel = 0; st.capAngle = null; fillCaptures();
      note(`ABIERTO (captura de partido): ${M.reportTitle(r)}`);
    }
    dirty.sheet = dirty.detail = true;
    renderNow();
    return true;
  }
  function deleteReport(id) { st.reports = st.reports.filter((r) => r.id !== id); persist(); dirty.sheetPaint = true; renderList(); }
  function exportText(images = true) { return JSON.stringify(M.exportBundle(st.reports, { images, meta: { profile: Q.profile || 'default' } }), null, 1); }
  function importText(text) {
    let j = null;
    try { j = JSON.parse(text); } catch { /* reported below */ }
    if (j && j.format === N.NOTES_FORMAT) return importNotes(j);
    let res;
    try { res = M.parseImport(text); } catch (e) { note(`IMPORTAR: ${e.message}`); return { ok: false, error: e.message }; }
    if (res.kind === 'capture') {
      if (storage) M.saveCapture(storage, res.capture);
      loadCapture(res.capture);
      note(`CAPTURA IMPORTADA: ${res.capture.figures.length} figuras`);
      return { ok: true, kind: 'capture', n: res.capture.figures.length };
    }
    st.reports = M.mergeReports(st.reports, res.reports); persist(); renderList(); dirty.sheetPaint = true;
    note(`${res.reports.length} CASO${res.reports.length === 1 ? '' : 'S'} IMPORTADO${res.reports.length === 1 ? '' : 'S'}${res.skipped ? ` (${res.skipped} descartados)` : ''}: ABRIR en cada uno`);
    return { ok: true, kind: 'reports', n: res.reports.length, skipped: res.skipped };
  }
  const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
  function download(name, data, type) {
    try {
      const a = document.createElement('a');
      a.href = typeof data === 'string' && data.startsWith('data:') ? data : URL.createObjectURL(new Blob([data], { type }));
      a.download = name; document.body.appendChild(a); a.click(); a.remove();
      if (!a.href.startsWith('data:')) setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    } catch { /* no downloads here: the text box remains */ }
  }
  function copyAndOverlay(text, name, what) {
    try { navigator.clipboard?.writeText?.(text).then(() => note(`${what}: COPIADO + ARCHIVO`), () => note(`${what}: ARCHIVO + CUADRO DE TEXTO (portapapeles rechazado)`)); } catch { /* no clipboard */ }
    download(name, text, 'application/json');
    overlay('export', text, name, what);
  }
  function doExport() { const text = exportText(true); copyAndOverlay(text, `su-poses-${stamp()}.json`, 'CASOS EXPORTADOS'); return text; }
  /** Contact sheet PNG: one tile per report (pixel ×4, 3D reference, title, note). */
  async function contactSheet() {
    const reps = st.reports;
    if (!reps.length) { note('NO HAY CASOS'); return null; }
    const TW = 520, TH2 = 340, per = 2;
    const c = document.createElement('canvas'); c.width = TW * Math.min(per, reps.length); c.height = TH2 * Math.ceil(reps.length / per);
    const g = c.getContext('2d'); g.fillStyle = '#181818'; g.fillRect(0, 0, c.width, c.height);
    const load = (src) => new Promise((res) => { if (!src) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
    for (let i = 0; i < reps.length; i++) {
      const r = reps[i], x = (i % per) * TW, y = ((i / per) | 0) * TH2;
      const [a, b] = await Promise.all([load(r.png), load(r.png3d)]);
      g.imageSmoothingEnabled = false;
      if (a) g.drawImage(a, x + 8, y + 8, a.width * 4, a.height * 4);
      if (b) { g.imageSmoothingEnabled = true; g.drawImage(b, x + 8 + 264, y + 8, 240, 270); }
      g.fillStyle = '#ffe040'; g.font = 'bold 13px monospace'; g.fillText(`#${i + 1} ${r.id}`, x + 8, y + 300);
      g.fillStyle = '#eee'; g.font = '12px monospace'; g.fillText(M.reportTitle(r).slice(0, 70), x + 8, y + 316);
      g.fillStyle = '#9cf'; g.fillText((r.note || '').slice(0, 70), x + 8, y + 332);
    }
    const url = c.toDataURL('image/png');
    download(`su-poses-sheet-${stamp()}.png`, url);
    return url;
  }

  // ---- notes (U59): annotations over one or several frames
  /** The frames a note is about: the selection, else the frame on stage. */
  function noteFrames() {
    if (st.sel.length) return st.sel.map((s) => ({ yawStep: s.yawStep, key: s.key, t: s.t, phase: s.phase }));
    const tl = tlNow();
    return [{ yawStep: st.spec.yawStep, key: M.keyOf(tl, st.spec), t: st.spec.t, phase: st.spec.phase }];
  }
  /** A strip of the frames' pixel figures (≤ 12, sheet crops at ×2) as a PNG. */
  function framesStrip(frames) {
    room(14);
    const list = frames.slice(0, 12), out = document.createElement('canvas');
    out.width = list.length * SHEET.w * 2; out.height = SHEET.h * 2;
    const g = out.getContext('2d'); g.imageSmoothingEnabled = false;
    const tmp = document.createElement('canvas'); tmp.width = SHEET.w; tmp.height = SHEET.h;
    for (let b = 0; b < list.length; b += PER) {
      const part = list.slice(b, b + PER);
      const items = part.map((f) => { const spec = { ...st.spec, t: f.t, phase: f.phase, yawStep: f.yawStep, quantize: 'game', angle_deg: f.yawStep * 45 }; return specItem(spec, M.poseSpec(spec, env), false); });
      const { px } = renderItems(items);
      part.forEach((_, i) => { tmp.getContext('2d').putImageData(crop(px, i, SHEET.ox, SHEET.oy, SHEET.w, SHEET.h), 0, 0); g.drawImage(tmp, 0, 0, SHEET.w, SHEET.h, (b + i) * SHEET.w * 2, 0, SHEET.w * 2, SHEET.h * 2); });
    }
    dirty.detail = true;
    return out.toDataURL('image/png');
  }
  /** The stage as the owner sees it (3D + his sketch), ≤ 480 px wide JPEG. */
  function stagePng() {
    paintStage();
    const src = ui.stage, k = Math.min(1, 480 / src.width), c = document.createElement('canvas');
    c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  }
  function annotate(text, parts) {
    if (st.source !== 'clip') { note('LAS NOTAS SON SOBRE CLIPS: vuelve a CLIPS'); return null; }
    renderNow();
    const frames = noteFrames();
    const n = N.makeNote({
      clip: st.spec.clip, frames, parts: parts ?? [...st.parts], text: text ?? ui.note.value, motion: !!motionNow(),
      model: st.model, shape: st.shape, speed: st.spec.speed, png: framesStrip(frames), png3d: stagePng(),
    });
    st.notes.push(n);
    persistNotes();
    ui.note.value = ''; st.strokes = []; st.parts.clear(); syncParts();
    note(`NOTA #${st.notes.length}: ${N.noteTitle(n)}`);
    dirty.sheetPaint = true; dirty.stage = true; renderNotes();
    return n;
  }
  function persistNotes() {
    if (!storage) return;
    const r = N.saveNotes(storage, st.notes);
    if (!r.ok) note(`NOTAS NO GUARDADAS (${r.error}): EXPORTA YA`);
    else if (r.trimmed) note('ALMACENAMIENTO LLENO: imágenes de notas antiguas solo en esta sesión — EXPORTA');
  }
  function openNote(id) {
    const n = st.notes.find((q) => q.id === id);
    if (!n) return false;
    st.openNote = id; st.playing = false; st.source = 'clip';
    const f = n.frames[0] || { yawStep: 0, t: 0, phase: 0 };
    setSpec({ clip: names.includes(n.clip) ? n.clip : st.spec.clip, t: f.t, phase: f.phase, yawStep: f.yawStep, quantize: 'game', ...(n.speed != null ? { speed: n.speed } : {}) });
    setMotion(!!n.motion);
    st.sel = n.frames.map((q) => ({ id: `${q.yawStep}:${q.key !== null ? `k${q.key}` : `t${q.t.toFixed(4)}p${q.phase.toFixed(4)}`}`, yawStep: q.yawStep, key: q.key, t: q.t, phase: q.phase, label: `k${q.key} ${M.FACING_NAMES[q.yawStep]}` }));
    if (st.cols === 'keys' && f.key !== null) st.page = Math.floor(f.key / KEYS_PER_PAGE);
    dirty.sheet = dirty.detail = true;
    renderNow(); renderNotes(); renderNotesHead();
    note(`NOTA ABIERTA: ${N.noteTitle(n)}`);
    return true;
  }
  function deleteNote(id) { st.notes = st.notes.filter((n) => n.id !== id); persistNotes(); dirty.sheetPaint = true; renderNotes(); }
  function exportNotes(images = true) {
    const text = JSON.stringify({ ...N.notesBundle(st.notes, { images }), shape: N.shapeReport(bodyJson || { parts: [] }, st.shape) }, null, 1);
    return text;
  }
  function doExportNotes() { const text = exportNotes(true); copyAndOverlay(text, `su-pose-notes-${stamp()}.json`, 'NOTAS EXPORTADAS'); return text; }
  function importNotes(text) {
    let res;
    try { res = N.parseNotes(text); } catch (e) { note(`IMPORTAR: ${e.message}`); return { ok: false, error: e.message }; }
    st.notes = N.mergeNotes(st.notes, res.notes); persistNotes(); renderNotes(); dirty.sheetPaint = true;
    note(`${res.notes.length} NOTA${res.notes.length === 1 ? '' : 'S'} IMPORTADA${res.notes.length === 1 ? '' : 'S'}`);
    return { ok: true, kind: 'notes', n: res.notes.length, skipped: res.skipped };
  }

  // ---- shape (U59): body-v2 multipliers, editor only
  function applyShapeNow() {
    if (!bodyJson) return false;
    try { def = setBodyDef(N.applyShape(bodyJson, st.shape)); }
    catch (e) { note(`FORMAS: ${e.message}`); return false; }
    defAnat = compileAnat(st.shape);
    if (storage) N.saveShape(storage, st.shape);
    newRS();
    dirty.sheet = dirty.detail = true;
    return true;
  }
  let shapeTimer = 0;
  function setShape(mods, { now = false } = {}) {
    st.shape = N.cleanShape({ ...st.shape, ...mods });
    for (const [k, v] of Object.entries(mods)) if (Math.abs(+v - 1) < 1e-6) delete st.shape[k];
    syncShape();
    clearTimeout(shapeTimer);
    if (now) return applyShapeNow();
    shapeTimer = setTimeout(applyShapeNow, 120);
    return true;
  }
  function resetShape() { st.shape = {}; syncShape(); applyShapeNow(); }

  // ------------------------------------------------------------------ DOM
  const ui = buildUI();
  function note(s) { st.msg = s; if (ui) ui.msg.textContent = s; }
  const dirty = { sheet: true, sheetPaint: true, detail: true, stage: true };
  /** The sheet's figures are rendered lazily (drawer open, or a cell is asked for). */
  function ensureSheet() { if (dirty.sheet || !sheetImgs) { dirty.sheet = false; buildSheet(); dirty.sheetPaint = true; } }
  function renderNow() {
    if (st.drawer) {
      ensureSheet();
      if (dirty.sheetPaint) { dirty.sheetPaint = false; paintSheet(); }
    }
    if (dirty.detail) { dirty.detail = false; renderDetail(); }
    if (dirty.stage) { dirty.stage = false; paintStage(); }
  }
  function toggleDrawer(on = !st.drawer) {
    st.drawer = !!on;
    ui.drawer.style.display = st.drawer ? '' : 'none';
    paintPixel();
    ui.bFrames.className = st.drawer ? 'on' : '';
    dirty.sheetPaint = true; dirty.stage = true;
    renderNow();
  }
  function setTab(t) {
    st.tab = t;
    for (const [k, b] of Object.entries(ui.tabs)) { b.className = k === t ? 'on' : ''; ui.panes[k].style.display = k === t ? '' : 'none'; }
  }

  function buildUI() {
    const root = el('div', { id: 'poses-root' });
    const style = el('style');
    style.textContent = `
#poses-root{position:fixed;inset:0;z-index:20;display:flex;flex-direction:column;background:#15171a;color:#e8e8e8;font:13px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;-webkit-text-size-adjust:100%}
#poses-root *{box-sizing:border-box}
#poses-root .bar{flex:0 0 auto;display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;background:#0c0d0f;border-bottom:1px solid #2c2f35}
#poses-root h1{font-size:15px;margin:0 10px 0 0;color:#fff;font-weight:700;letter-spacing:.04em}
#poses-root button,#poses-root select,#poses-root input[type=number]{font:600 13px system-ui,sans-serif;min-height:32px;padding:4px 10px;background:#262a30;color:#eee;border:1px solid #3c424b;border-radius:6px;cursor:pointer}
#poses-root button:hover{background:#30353d}
#poses-root button.on{background:#e8392b;border-color:#ff8a7f;color:#fff}
#poses-root button.big{background:#e8392b;border-color:#ff8a7f;color:#fff}
#poses-root button.chip{min-height:26px;padding:2px 8px;border-radius:13px;font-size:12px}
#poses-root .body{flex:1 1 auto;display:flex;min-height:0}
#poses-root .left{flex:0 0 300px;display:flex;flex-direction:column;border-right:1px solid #2c2f35;min-height:0;background:#1a1c20}
#poses-root .tabs{display:flex;gap:4px;padding:6px}
#poses-root .tabs button{flex:1}
#poses-root .pane{flex:1 1 auto;overflow-y:auto;padding:8px 10px}
#poses-root .center{flex:1 1 auto;display:flex;flex-direction:column;min-width:0}
#poses-stagewrap{position:relative;flex:1 1 auto;min-height:0;overflow:hidden;background:#3f6418;cursor:grab}
#poses-stagewrap.drawing{cursor:crosshair}
#poses-stage{position:absolute;left:0;top:0;display:block}
#poses-root .pixbox{position:absolute;right:10px;top:10px;width:max-content;background:rgba(0,0,0,.55);border:1px solid #000;border-radius:6px;padding:4px;max-width:70%;max-height:80%;overflow:auto}
#poses-root .pixbox canvas{image-rendering:pixelated;display:block}
#poses-root .stagetools{position:absolute;left:10px;top:10px;display:flex;gap:6px;flex-wrap:wrap}
#poses-root .stagetools button{background:rgba(20,22,26,.8)}
#poses-root .transport{flex:0 0 auto;display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 10px;background:#0c0d0f;border-top:1px solid #2c2f35}
#poses-root .transport input[type=range]{flex:1 1 260px;min-width:160px;height:28px}
#poses-play{min-width:54px;font-size:16px!important}
#poses-root .drawer{flex:0 0 min(560px,46vw);border-left:1px solid #2c2f35;overflow:auto;padding:8px;background:#1a1c20}
#poses-root section{padding:6px 0;border-bottom:1px solid #2c2f35}
#poses-root .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}
#poses-root label{display:inline-flex;gap:4px;align-items:center}
#poses-root .pane input[type=range]{width:100%;height:24px}
#poses-root input[type=checkbox]{width:18px;height:18px}
#poses-root canvas{display:block}
#poses-sheet{image-rendering:pixelated;cursor:pointer}
#poses-root .cap{color:#9aa3ad;font-size:12px}
#poses-root h3{font-size:12px;color:#9aa3ad;margin:8px 0 4px;text-transform:uppercase;letter-spacing:.06em}
#poses-root pre{white-space:pre-wrap;margin:4px 0;color:#bfe6d6;font:11px/1.35 monospace}
#poses-root textarea{width:100%;min-height:64px;font:13px system-ui,sans-serif;background:#0f1013;color:#fff;border:1px solid #3c424b;border-radius:6px;padding:6px}
#poses-root .msg{flex:0 0 auto;color:#ffe040;min-height:1.3em;padding:2px 10px;font-size:12px;background:#0c0d0f}
#poses-root .rep{display:flex;flex-wrap:wrap;gap:6px;border:1px solid #2c2f35;border-radius:6px;padding:6px;margin:6px 0;align-items:flex-start}
#poses-root .rep.open{border-color:#ffe040}
#poses-root .rep img{image-rendering:pixelated;background:#000;max-width:100%}
#poses-root .rep .txt{flex:1 1 180px;min-width:160px}
#poses-root .slider{display:grid;grid-template-columns:1fr 46px;gap:4px;align-items:center;margin:2px 0}
#poses-root .slider span{font:11px monospace;text-align:right}
#poses-root .slider.mod span{color:#ffe040}
@media (max-width:900px){#poses-root .body{flex-direction:column}#poses-root .left{flex:0 0 auto;max-height:40vh;border-right:0}#poses-root .drawer{flex:0 0 auto;max-height:40vh}}
`;
    // ---- top bar
    const bar = el('div', { class: 'bar' });
    const h1 = el('h1', { text: 'EDITOR DE ANIMACIONES' });
    const clipSel = el('select', { title: 'clip' });
    for (const n of names) clipSel.append(el('option', { value: n, text: n === 'loco' ? 'loco (mezcla por velocidad)' : `${n}${hasMotion(n) ? '  ⟳' : ''}` }));
    clipSel.onchange = () => setSpec({ clip: clipSel.value });
    const modelSel = el('select', { title: 'character model', id: 'poses-model' });
    modelSel.append(el('option', { value: 'v1', text: 'MODELO v1' }), el('option', { value: 'v2', text: 'MODELO v2' }), el('option', { value: 'v3', text: 'MODELO v3 (ANATÓMICO)' }), el('option', { value: 'compare', text: 'MODELO v1 | v2' }), el('option', { value: 'compare3', text: 'MODELO v2 | v3' }));
    modelSel.disabled = !def;
    modelSel.onchange = () => setModel(modelSel.value);
    const bodySel = el('select', { title: 'cuerpo del 3D', id: 'poses-body3d' });
    bodySel.append(el('option', { value: 'anat', text: '3D ANATÓMICO' }), el('option', { value: 'game', text: '3D COMO EL PIXEL' }));
    bodySel.disabled = !anatJson;
    bodySel.onchange = () => setBody3d(bodySel.value);
    const bClip = btn('CLIPS', () => setSource('clip'));
    const bCap = btn('CAPTURA DE PARTIDO', () => setSource('capture'));
    const capSel = el('select', { title: 'saved match captures' });
    capSel.onchange = () => { if (capSel.value) loadCapture(capSel.value); };
    const bFrames = btn('FOTOGRAMAS', () => toggleDrawer()); bFrames.id = 'poses-frames';
    const bHelp = btn('?', () => overlay('help', HELP));
    const spacer = el('span'); spacer.style.flex = '1';
    bar.append(h1, clipSel, modelSel, bodySel, bClip, bCap, capSel, spacer, bFrames, bHelp);
    const msg = el('div', { class: 'msg' });

    // ---- left: tabs
    const left = el('div', { class: 'left' });
    const tabsRow = el('div', { class: 'tabs' });
    const tabs = { ajustes: btn('AJUSTES', () => setTab('ajustes')), notas: btn('NOTAS', () => setTab('notas')), formas: btn('FORMAS', () => setTab('formas')) };
    tabs.notas.id = 'poses-tab-notas'; tabs.formas.id = 'poses-tab-formas';
    tabsRow.append(tabs.ajustes, tabs.notas, tabs.formas);
    const panes = { ajustes: el('div', { class: 'pane' }), notas: el('div', { class: 'pane' }), formas: el('div', { class: 'pane' }) };
    left.append(tabsRow, panes.ajustes, panes.notas, panes.formas);

    // AJUSTES
    const A = panes.ajustes;
    const rowF = el('div', { class: 'row' });
    const bPrevY = btn('◀ girar', () => stepFacing(-1)), bNextY = btn('girar ▶', () => stepFacing(1));
    const faceBtns = M.FACING_NAMES.map((n, i) => btn(`${i} ${n}`, () => {
      if (st.source === 'capture') { st.capAngle = i * 45; dirty.detail = true; } else setSpec({ yawStep: i, quantize: 'game' });
    }));
    faceBtns.forEach((b) => { b.className = ''; b.style.minWidth = '52px'; });
    rowF.append(bPrevY, bNextY, ...faceBtns);
    const aSl = el('input', { type: 'range', min: 0, max: 359, step: 1, title: 'facing angle (deg)' });
    aSl.oninput = () => {
      if (st.source === 'capture') { st.capAngle = +aSl.value; dirty.detail = true; return; }
      setSpec({ angle_deg: +aSl.value }, { fromAngle: true });
    };
    const qSel = el('select', { title: 'facing quantization' });
    qSel.append(el('option', { value: 'game', text: 'JUEGO: 8 pasos + histéresis' }), el('option', { value: 'raw', text: 'RAW: ángulo exacto' }));
    qSel.onchange = () => setSpec({ quantize: qSel.value, angle_deg: st.spec.angle_deg }, { fromAngle: true });
    const aLab = el('span', { class: 'cap' });
    const sSl = el('input', { type: 'range', min: 0, max: 10, step: 0.1, title: 'speed m/s' });
    sSl.oninput = () => setSpec({ speed: +sSl.value });
    const sLab = el('span', { class: 'cap' });
    const teamSel = el('select', { title: 'team' });
    for (const t of teamList) teamSel.append(el('option', { value: t.code, text: `${t.code} ${t.name || ''}` }));
    teamSel.onchange = () => setSpec({ team: teamSel.value });
    const kitSel = el('select', { title: 'kit' });
    kitSel.append(...[['home', 'LOCAL'], ['away', 'VISITANTE'], ['gk', 'PORTERO']].map(([k, t]) => el('option', { value: k, text: t })));
    kitSel.onchange = () => setSpec({ kit: kitSel.value });
    const skinSel = el('select', { title: 'skin' }); skinSel.append(...[0, 1, 2, 3, 4].map((k) => el('option', { value: k, text: `piel ${k}` })));
    skinSel.onchange = () => setSpec({ look: { skin: +skinSel.value } });
    const hairSel = el('select', { title: 'hair colour' }); hairSel.append(...M.HAIR_COLORS.filter((h) => h === 'none' || HAIR_RAMPS[h]).map((h) => el('option', { value: h, text: `pelo ${h}` })));
    hairSel.onchange = () => setSpec({ look: { hairColor: hairSel.value } });
    const styleSel = el('select', { title: 'hair style' }); styleSel.append(...M.HAIR_STYLES.map((h) => el('option', { value: h, text: h })));
    styleSel.onchange = () => setSpec({ look: { hairStyle: styleSel.value } });
    const hSel = el('select', { title: 'height class' }); hSel.append(...[0, 1, 2].map((h) => el('option', { value: h, text: `altura ${h}` })));
    hSel.onchange = () => setSpec({ look: { height: +hSel.value } });
    const ikC = chk('IK', (v) => setSpec({ ik: v })), ballC = chk('balón', (v) => setSpec({ ball: v })), stepC = chk('por claves (juego)', (v) => setSpec({ stepped: v }));
    const zoomSel = el('select', { title: 'pixel zoom' });
    zoomSel.append(...PIX_ZOOMS.map((z) => el('option', { value: z, text: z ? `pixel ×${z}` : 'pixel: auto' })));
    zoomSel.onchange = () => { st.zoom = +zoomSel.value; paintPixel(); };
    const refSel = el('select', { title: '3D view' });
    refSel.append(el('option', { value: 'orbit', text: '3D: libre (arrastra)' }), el('option', { value: 'game', text: '3D: cámara del juego' }), el('option', { value: 'pixel', text: '3D: geometría del pixel (prof. ×0,5)' }));
    refSel.onchange = () => { st.refView = refSel.value; dirty.stage = true; };
    const gridChk = chk('rejilla de píxeles', (v) => { st.grid = v; paintPixel(); });
    const labChk = chk('nombres de articulaciones', (v) => { st.labels = v; dirty.stage = true; });
    const info = el('pre');
    A.append(
      el('h3', { text: 'Orientación' }), rowF, el('div', { class: 'row' }, [aSl]), el('div', { class: 'row' }, [aLab, qSel]),
      el('h3', { text: 'Velocidad (m/s)' }), el('div', { class: 'row' }, [sSl]), el('div', { class: 'row' }, [sLab]),
      el('h3', { text: 'Equipación y aspecto' }), el('div', { class: 'row' }, [teamSel, kitSel]), el('div', { class: 'row' }, [skinSel, hairSel, styleSel, hSel]),
      el('h3', { text: 'Opciones' }), el('div', { class: 'row' }, [ikC.label, ballC.label, stepC.label]),
      el('h3', { text: 'Vista' }), el('div', { class: 'row' }, [zoomSel, refSel]), el('div', { class: 'row' }, [gridChk.label, labChk.label]),
      el('h3', { text: 'Datos del fotograma' }), info,
    );

    // NOTAS
    const Nn = panes.notas;
    const notesHead = el('div', { class: 'cap' });
    const partsRow = el('div', { class: 'row' });
    const partBtns = N.NOTE_PARTS.map(([id, label]) => { const b = btn(label, () => { if (st.parts.has(id)) st.parts.delete(id); else st.parts.add(id); syncParts(); }); b.dataset.part = id; return b; });
    partsRow.append(...partBtns);
    const noteTa = el('textarea', { placeholder: '¿Qué hay que mejorar? (p. ej. «la pierna de apoyo se queda rígida», «el giro no se aprecia», «los hombros demasiado anchos»)' });
    noteTa.id = 'poses-note';
    const bAnnot = btn('ANOTAR', () => annotate()); bAnnot.className = 'big'; bAnnot.id = 'poses-annotate';
    const bReport = btn('CASO DE DEFECTO (1 fotograma)', () => report()); bReport.id = 'poses-report';
    const notesTitle = el('b');
    const bExpN = btn('EXPORTAR NOTAS', () => doExportNotes()); bExpN.id = 'poses-export-notes';
    const bImpN = btn('IMPORTAR', () => overlay('import')); bImpN.id = 'poses-import-notes';
    const notesItems = el('div', { id: 'poses-notes' });
    const listTitle = el('b');
    const bExp = btn('EXPORTAR CASOS', () => doExport()); bExp.id = 'poses-export';
    const bSheet = btn('HOJA PNG', () => contactSheet());
    const bImp = btn('IMPORTAR', () => overlay('import')); bImp.id = 'poses-import';
    const bClear = btn('BORRAR TODOS', () => { if (globalThis.confirm?.('¿Borrar todos los casos?') !== false) { st.reports = []; persist(); renderList(); dirty.sheetPaint = true; } });
    const items = el('div');
    const listBox = el('section', { id: 'poses-list' }, [el('div', { class: 'row' }, [listTitle]), el('div', { class: 'row' }, [bExp, bSheet, bImp, bClear]), items]);
    Nn.append(
      el('h3', { text: 'Anotar' }), notesHead, el('div', { class: 'cap', text: 'Partes:' }), partsRow, noteTa,
      el('div', { class: 'row' }, [bAnnot, bReport]),
      el('div', { class: 'cap', text: 'Abre FOTOGRAMAS para elegir uno o varios (Ctrl/⌘-clic, Mayús-clic = rango). Sin selección, la nota es del fotograma en pantalla. DIBUJAR (arriba a la izquierda del 3D) marca sobre la vista; el dibujo se guarda con la nota.' }),
      el('section', {}, [el('div', { class: 'row' }, [notesTitle]), el('div', { class: 'row' }, [bExpN, bImpN]), notesItems]),
      listBox,
    );

    // FORMAS
    const F = panes.formas;
    const shapeRows = {};
    F.append(el('div', { class: 'cap', text: 'Cambia las formas del modelo v2 y míralas en el 3D y en el pixel art. Solo afecta al editor: el juego no cambia hasta que me envíes los cambios (EXPORTAR NOTAS los incluye, o COPIAR CAMBIOS).' }));
    let lastKind = '';
    for (const g of N.SHAPE_GROUPS) {
      if (g.kind !== lastKind) { F.append(el('h3', { text: g.kind === 'girth' ? 'Grosor general' : g.kind === 'stature' ? 'Proporciones' : 'Partes (grosor)' })); lastKind = g.kind; }
      const r = el('div', { class: 'slider' });
      const lab = el('div', { class: 'cap', text: g.label });
      const sl = el('input', { type: 'range', min: N.SHAPE_RANGE[0], max: N.SHAPE_RANGE[1], step: 0.02, title: g.id }); sl.dataset.shape = g.id;
      const val = el('span');
      sl.oninput = () => setShape({ [g.id]: +sl.value });
      r.append(sl, val);
      F.append(lab, r);
      shapeRows[g.id] = { r, sl, val };
    }
    const bShapeReset = btn('RESTABLECER', () => resetShape());
    const bShapeCopy = btn('COPIAR CAMBIOS', () => { const t = JSON.stringify({ format: 'su-body-tweak/1', mods: st.shape, result: N.shapeReport(bodyJson || { parts: [] }, st.shape) }, null, 1); copyAndOverlay(t, `su-body-tweak-${stamp()}.json`, 'FORMAS'); });
    F.append(el('div', { class: 'row' }, [bShapeReset, bShapeCopy]));
    if (!bodyJson) F.append(el('div', { class: 'cap', text: '(el modelo v2 no está disponible: formas desactivadas)' }));

    // ---- centre: stage + transport
    const center = el('div', { class: 'center' });
    const stageWrap = el('div', { id: 'poses-stagewrap' });
    const stage = el('canvas', { id: 'poses-stage' });
    const pixBox = el('div', { class: 'pixbox' });
    const pixCap = el('div', { class: 'cap', text: 'PIXEL ART' });
    const pix = el('canvas', { id: 'poses-pix' });
    pixBox.append(pixCap, pix);
    const tools = el('div', { class: 'stagetools' });
    const bDraw = btn('✎ DIBUJAR', () => { st.draw = !st.draw; bDraw.className = st.draw ? 'on' : ''; stageWrap.className = st.draw ? 'drawing' : ''; dirty.stage = true; }); bDraw.id = 'poses-draw';
    const bClearDraw = btn('BORRAR TRAZOS', () => { st.strokes = []; dirty.stage = true; });
    const bReset = btn('⟲ VISTA', () => { st.yaw = 0; st.elev = 32; st.zoom3d = 1; st.refView = 'orbit'; dirty.stage = true; syncControls(); });
    const bZin = btn('+', () => { st.zoom3d = Math.min(4, st.zoom3d * 1.2); dirty.stage = true; });
    const bZout = btn('−', () => { st.zoom3d = Math.max(0.3, st.zoom3d / 1.2); dirty.stage = true; });
    tools.append(bReset, bZin, bZout, bDraw, bClearDraw);
    stageWrap.append(stage, tools, pixBox);
    let drag = null;
    const rel = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left - stageOrigin[0], e.clientY - r.top - stageOrigin[1]]; };
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture?.(e.pointerId);
      if (st.draw) { drag = { draw: true }; st.strokes.push([rel(e)]); dirty.stage = true; return; }
      drag = { x: e.clientX, y: e.clientY, yaw: st.yaw, elev: st.elev };
      if (st.refView !== 'orbit') { st.refView = 'orbit'; syncControls(); }
      stageWrap.style.cursor = 'grabbing';
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag) return;
      if (drag.draw) { st.strokes[st.strokes.length - 1].push(rel(e)); dirty.stage = true; return; }
      st.yaw = drag.yaw - (e.clientX - drag.x) * 0.5; st.elev = Math.max(-10, Math.min(89, drag.elev + (e.clientY - drag.y) * 0.35)); dirty.stage = true;
    });
    const endDrag = () => { drag = null; stageWrap.style.cursor = ''; };
    stage.addEventListener('pointerup', endDrag); stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('wheel', (e) => { e.preventDefault(); st.zoom3d = Math.max(0.3, Math.min(4, st.zoom3d * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); dirty.stage = true; }, { passive: false });
    stage.addEventListener('dblclick', () => { if (!st.draw) { st.yaw = 0; st.elev = 32; st.zoom3d = 1; dirty.stage = true; } });
    stage.style.touchAction = 'none';

    const transport = el('div', { class: 'transport' });
    const bPlay = btn('▶', () => play()); bPlay.id = 'poses-play'; bPlay.title = 'reproducir / pausa (espacio)';
    const bPrevF = btn('◀ fotograma', () => stepFrame(-1)), bNextF = btn('fotograma ▶', () => stepFrame(1));
    bPrevF.id = 'poses-prev'; bNextF.id = 'poses-next';
    const tSl = el('input', { type: 'range', min: 0, max: 1, step: 0.001, title: 'time / phase' }); tSl.id = 'poses-time';
    tSl.oninput = () => { const v = +tSl.value; st.playing = false; seek(v); syncTransport(); };
    const tLab = el('span', { class: 'cap' }); tLab.style.minWidth = '170px';
    const rateSel = el('select', { title: 'playback speed' });
    rateSel.append(...RATES.map((r) => el('option', { value: r, text: `${r}×` })));
    rateSel.value = '1'; rateSel.onchange = () => { st.rate = +rateSel.value; };
    const loopC = chk('bucle', (v) => { st.loop = v; }); loopC.input.checked = true;
    const motionC = chk('movimiento de partido', (v) => setMotion(v)); motionC.input.id = 'poses-motion';
    motionC.label.title = 'el giro y el desplazamiento que el partido añade al clip (ruleta, regates, entrada)';
    transport.append(bPlay, bPrevF, bNextF, tSl, tLab, rateSel, loopC.label, motionC.label);
    center.append(stageWrap, transport);

    // ---- right: frames drawer (hidden by default)
    const drawer = el('div', { class: 'drawer' });
    drawer.style.display = st.drawer ? '' : 'none';
    const colsSel = el('select', { title: 'columns' });
    colsSel.append(el('option', { value: 'keys', text: 'claves' }), ...[4, 6, 8, 12].map((n) => el('option', { value: `even${n}`, text: `${n} tiempos iguales` })));
    colsSel.onchange = () => { const v = colsSel.value; if (v === 'keys') st.cols = 'keys'; else { st.cols = 'even'; st.evenN = +v.slice(4); } dirty.sheet = true; };
    const bPrevPage = btn('◀ claves', () => { st.page = Math.max(0, st.page - 1); dirty.sheet = true; });
    const bNextPage = btn('claves ▶', () => { st.page++; dirty.sheet = true; });
    const scaleSel = el('select', { title: 'sheet pixel scale' });
    scaleSel.append(...[['0', 'ajustar'], ['1', '×1'], ['2', '×2'], ['3', '×3']].map(([v, t]) => el('option', { value: v, text: `hoja ${t}` })));
    scaleSel.onchange = () => { st.sheetScale = +scaleSel.value; dirty.sheetPaint = true; };
    const pageInfo = el('span', { class: 'cap' });
    const multiC = chk('selección múltiple', (v) => { st.multi = v; }); multiC.input.id = 'poses-multi';
    const selInfo = el('span', { class: 'cap' });
    const bClearSel = btn('quitar selección', () => clearSel());
    const bNoteSel = btn('ANOTAR SELECCIÓN…', () => { setTab('notas'); noteTa.focus({ preventScroll: true }); });
    const sheetWrap = el('div', { id: 'poses-sheetwrap' }); sheetWrap.style.overflowX = 'auto';
    const sheet = el('canvas', { id: 'poses-sheet' });
    sheetWrap.append(sheet);
    sheet.addEventListener('click', (e) => {
      const r = sheet.getBoundingClientRect(), x = (e.clientX - r.left) * sheet.width / r.width, y = (e.clientY - r.top) * sheet.height / r.height;
      const c = sheetCells.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
      if (!c) return;
      if (st.source === 'clip' && e.shiftKey) selectFrame(c.row, c.col, 'range');
      else if (st.source === 'clip' && (e.ctrlKey || e.metaKey || st.multi)) selectFrame(c.row, c.col, 'toggle');
      else { st.playing = false; syncTransport(); selectCell(c.row, c.col); }
    });
    drawer.append(
      el('div', { class: 'cap', text: 'FOTOGRAMAS — filas: orientación 0..7 (E SE S SW W NW N NE), columnas: claves del clip. Clic = ir al fotograma.' }),
      el('div', { class: 'row' }, [colsSel, bPrevPage, bNextPage, scaleSel, pageInfo]),
      el('div', { class: 'row' }, [multiC.label, selInfo, bClearSel, bNoteSel]),
      sheetWrap,
    );

    const body = el('div', { class: 'body' });
    body.append(left, center, drawer);
    root.append(style, bar, msg, body);
    document.body.append(root);
    // the canvas behind stays hidden (the renderer draws off-screen)
    const scr = document.getElementById('screen'); if (scr) scr.style.visibility = 'hidden';
    return { root, msg, sheet, sheetWrap, pageInfo, selInfo, pix, pixCap, pixBox, modelSel, bodySel, stage, stageWrap, info, clipSel, colsSel, bPrevPage, bNextPage, tSl, tLab, aSl, aLab, qSel, sSl, sLab,
      teamSel, kitSel, skinSel, hairSel, styleSel, hSel, ikC, ballC, stepC, zoomSel, refSel, note: noteTa, listTitle, items, notesTitle, notesItems, notesHead, partBtns,
      bClip, bCap, capSel, faceBtns, bPlay, rateSel, loopC, motionC, drawer, bFrames, tabs, panes, shapeRows, bDraw };
  }
  function fillCaptures() {
    const s = ui.capSel; s.textContent = '';
    const list = capList();
    if (st.capture && !list.find((c) => c.id === st.capture.id)) list.unshift(st.capture);
    s.append(el('option', { value: '', text: list.length ? 'capturas…' : 'sin capturas' }));
    for (const c of list) s.append(el('option', { value: c.id, text: `${c.date.slice(5, 16).replace('T', ' ')} · ${c.figures.length} figs` }));
    if (st.capture) s.value = st.capture.id;
  }
  function syncTransport() {
    const L = timeline(), cap = st.source === 'capture';
    ui.bPlay.textContent = st.playing ? '❚❚' : '▶';
    ui.bPlay.className = st.playing ? 'on' : '';
    ui.bPlay.disabled = cap;
    ui.tSl.disabled = cap;
    ui.tSl.max = L.max; ui.tSl.step = L.kind === 'phase' ? 0.001 : Math.max(0.001, L.max / 500);
    ui.tSl.value = L.value;
    const tl = tlNow(), mc = motionNow();
    if (cap) ui.tLab.textContent = `figura ${st.capSel + 1}/${st.capture?.figures.length ?? 0}`;
    else if (L.kind === 'motion') ui.tLab.textContent = `${st.mt.toFixed(2)} / ${L.max.toFixed(2)} s · clave ${M.keyOf(tl, st.spec)}/${tl.nKeys - 1}`;
    else if (L.kind === 'phase') ui.tLab.textContent = `fase ${st.spec.phase.toFixed(3)} · clave ${M.keyOf(tl, st.spec)}/${tl.nKeys - 1}`;
    else ui.tLab.textContent = `${st.spec.t.toFixed(3)} s · clave ${M.keyOf(tl, st.spec)}/${tl.nKeys - 1}`;
    ui.motionC.input.checked = st.motion;
    ui.motionC.input.disabled = cap || !hasMotion(st.spec.clip);
    ui.motionC.label.style.opacity = hasMotion(st.spec.clip) && !cap ? '1' : '0.45';
    ui.motionC.label.style.color = mc ? '#ffe040' : '';
  }
  function syncControls() {
    const s = st.spec, tl = tlNow(), cap = st.source === 'capture';
    ui.bClip.className = cap ? '' : 'on'; ui.bCap.className = cap ? 'on' : '';
    ui.clipSel.value = s.clip;
    for (const n of [ui.clipSel, ui.colsSel, ui.bPrevPage, ui.bNextPage, ui.sSl, ui.teamSel, ui.kitSel, ui.skinSel, ui.hairSel, ui.styleSel, ui.hSel, ui.qSel, ui.ikC.input, ui.ballC.input, ui.stepC.input]) n.disabled = cap;
    ui.colsSel.value = st.cols === 'keys' ? 'keys' : `even${st.evenN}`;
    const ang = cap ? (st.capAngle ?? capFig()?.angle_deg ?? 0) : s.angle_deg;
    ui.aSl.value = Math.round(ang);
    const stepNow = cap ? (st.capAngle !== null ? M.stepOfAngle(st.capAngle) : capFig()?.yawStep) : s.yawStep;
    ui.aLab.textContent = `${Math.round(ang)}° → paso ${stepNow} ${M.FACING_NAMES[stepNow] ?? ''}`;
    ui.faceBtns.forEach((b, i) => { b.className = i === stepNow ? 'on' : ''; });
    ui.qSel.value = s.quantize;
    ui.sSl.value = s.speed; ui.sLab.textContent = `${s.speed.toFixed(1)} m/s${tl.mode === 'time' ? (motionNow() ? ' (velocidad de entrada al movimiento)' : ' (los clips de acción se ven en el sitio)') : ''}`;
    ui.teamSel.value = teamOf(s.team).code; ui.kitSel.value = s.kit;
    ui.skinSel.value = s.look.skin; ui.hairSel.value = s.look.hairColor; ui.styleSel.value = s.look.hairStyle; ui.hSel.value = s.look.height;
    ui.ikC.input.checked = s.ik; ui.ballC.input.checked = s.ball; ui.stepC.input.checked = s.stepped;
    ui.zoomSel.value = st.zoom; ui.refSel.value = st.refView; ui.modelSel.value = st.model; ui.bodySel.value = st.body3d;
    const pages = Math.ceil(tl.nKeys / KEYS_PER_PAGE);
    ui.bPrevPage.style.display = ui.bNextPage.style.display = !cap && st.cols === 'keys' && pages > 1 ? '' : 'none';
    syncTransport();
  }
  function syncParts() { ui.partBtns.forEach((b) => { b.className = `chip${st.parts.has(b.dataset.part) ? ' on' : ''}`; }); }
  function syncShape() {
    for (const g of N.SHAPE_GROUPS) {
      const r = ui.shapeRows[g.id], v = st.shape[g.id] ?? 1;
      r.sl.value = v; r.val.textContent = `×${v.toFixed(2)}`; r.r.className = `slider${st.shape[g.id] !== undefined ? ' mod' : ''}`;
      r.sl.disabled = !bodyJson;
    }
  }
  function renderNotesHead() {
    if (!ui) return;
    ui.notesHead.textContent = st.source !== 'clip' ? 'Las notas son sobre clips (vuelve a CLIPS).'
      : st.sel.length ? `${st.sel.length} fotograma${st.sel.length === 1 ? '' : 's'} seleccionado${st.sel.length === 1 ? '' : 's'}: ${st.sel.slice(0, 8).map((s) => s.label).join(', ')}${st.sel.length > 8 ? '…' : ''}`
        : `Sin selección: la nota será del fotograma en pantalla (${st.spec.clip}, clave ${M.keyOf(tlNow(), st.spec)}, ${M.FACING_NAMES[st.spec.yawStep]}).`;
  }
  function renderNotes() {
    if (!ui) return;
    ui.notesTitle.textContent = `NOTAS (${st.notes.length})`;
    ui.notesItems.textContent = '';
    st.notes.forEach((n, i) => {
      const box = el('div', { class: `rep${n.id === st.openNote ? ' open' : ''}` }); box.dataset.id = n.id;
      const txt = el('div', { class: 'txt' });
      const partsTxt = n.parts.map((p) => N.NOTE_PARTS.find((q) => q[0] === p)?.[1] || p).join(', ');
      txt.append(el('div', { text: `#${i + 1} ${N.noteTitle(n)}` }), el('div', { class: 'cap', text: `${n.date.slice(0, 16).replace('T', ' ')}${partsTxt ? ` · ${partsTxt}` : ''}${Object.keys(n.shape || {}).length ? ' · con FORMAS' : ''}` }));
      const ta = el('textarea'); ta.value = n.text || ''; ta.placeholder = 'nota';
      ta.oninput = () => { n.text = ta.value; persistNotes(); };
      const row = el('div', { class: 'row' });
      const bo = btn('ABRIR', () => openNote(n.id)); bo.dataset.act = 'open';
      const bd = btn('BORRAR', () => deleteNote(n.id)); bd.dataset.act = 'delete';
      row.append(bo, bd);
      txt.append(ta, row);
      if (n.png) { const im = el('img'); im.src = n.png; im.style.height = '60px'; box.append(im); }
      if (n.png3d) { const im = el('img'); im.src = n.png3d; im.style.width = '100%'; box.append(im); }
      box.append(txt);
      ui.notesItems.append(box);
    });
  }
  function renderList() {
    if (!ui) return;
    ui.listTitle.textContent = `CASOS DE DEFECTO (${st.reports.length})`;
    ui.items.textContent = '';
    st.reports.forEach((r, i) => {
      const box = el('div', { class: `rep${r.id === st.openId ? ' open' : ''}` }); box.dataset.id = r.id;
      if (r.png) { const im = el('img'); im.src = r.png; im.style.width = '96px'; im.style.height = '108px'; box.append(im); }
      if (r.png3d) { const im = el('img'); im.src = r.png3d; im.style.width = '72px'; im.style.height = '81px'; box.append(im); }
      const txt = el('div', { class: 'txt' });
      txt.append(el('div', { text: `#${i + 1} ${M.reportTitle(r)}` }), el('div', { class: 'cap', text: `${r.id} · ${r.date.slice(0, 16).replace('T', ' ')} · ${r.team} ${r.kit} · IK ${r.ik ? 'sí' : 'no'}` }));
      const ta = el('textarea'); ta.value = r.note || ''; ta.placeholder = 'nota';
      ta.oninput = () => { r.note = ta.value; persist(); };
      const row = el('div', { class: 'row' });
      const bo = btn('ABRIR', () => openReport(r.id)); bo.dataset.act = 'open';
      const bd = btn('BORRAR', () => deleteReport(r.id)); bd.dataset.act = 'delete';
      row.append(bo, bd);
      txt.append(ta, row);
      box.append(txt);
      ui.items.append(box);
    });
  }

  /** Text box overlay (export: copy by hand on mobile; import: paste or load a file; help). */
  function overlay(mode, text = '', fileName = '', what = '') {
    document.getElementById('poses-overlay')?.remove();
    const box = el('div', { id: 'poses-overlay' });
    Object.assign(box.style, { position: 'fixed', inset: '0', zIndex: '60', background: '#000', display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', font: '13px/1.35 monospace', color: '#f0f0f0' });
    const head = el('div', { text: mode === 'export' ? `${what || 'EXPORTAR'}: envíame este JSON o el archivo descargado ${fileName}` : mode === 'import' ? 'IMPORTAR: pega un JSON de casos, de notas o una captura de partido (o carga el archivo) y pulsa APLICAR' : 'EDITOR DE ANIMACIONES — CÓMO SE USA' });
    const ta = el('textarea'); ta.value = text; ta.spellcheck = false; ta.readOnly = mode === 'help';
    Object.assign(ta.style, { flex: '1', width: '100%', background: '#101010', color: '#f0f0f0', border: '1px solid #909090', font: '12px/1.3 monospace', padding: '6px' });
    const bar = el('div', { class: 'row' }); Object.assign(bar.style, { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' });
    const status = el('span');
    const ob = (label, act, fn) => { const b = el('button', { text: label }); b.dataset.act = act; Object.assign(b.style, { font: 'bold 14px monospace', padding: '10px 16px', background: '#e8392b', color: '#fff', border: '2px solid #fff' }); b.onclick = (e) => { e.stopPropagation(); fn(); }; bar.append(b); return b; };
    if (mode === 'export') {
      ob('COPIAR', 'copy', () => { ta.focus(); ta.select(); const ok = () => { status.textContent = 'copiado'; }; const fb = () => { try { document.execCommand('copy'); ok(); } catch { status.textContent = 'selecciona el texto y cópialo a mano'; } }; try { navigator.clipboard.writeText(ta.value).then(ok, fb); } catch { fb(); } });
      ob('DESCARGAR', 'download', () => { download(fileName || `su-poses-${stamp()}.json`, ta.value, 'application/json'); status.textContent = 'descargado'; });
    } else if (mode === 'import') {
      const file = el('input', { type: 'file', accept: '.json,application/json' });
      file.onchange = async () => { const f = file.files?.[0]; if (f) ta.value = await f.text(); };
      bar.append(file);
      ob('APLICAR', 'apply', () => { const r = importText(ta.value); if (r.ok) box.remove(); else status.textContent = st.msg; });
    }
    ob('CERRAR', 'close', () => box.remove());
    bar.append(status);
    box.append(head, ta, bar);
    document.body.append(box);
    if (mode === 'import') ta.focus();
    return box;
  }

  const onKey = (e) => {
    const tg = e.target?.tagName;
    if (tg === 'TEXTAREA' || tg === 'INPUT' || tg === 'SELECT' || document.getElementById('poses-overlay')) return;
    if (e.key === ' ') { play(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { st.playing = false; stepFrame(-1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { st.playing = false; stepFrame(1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { stepFacing(-1); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { stepFacing(1); e.preventDefault(); }
    else if (e.key === 'f' || e.key === 'F') toggleDrawer();
    else if (e.key === 'r' || e.key === 'R') report();
  };
  window.addEventListener('keydown', onKey);
  const onResize = () => { dirty.sheetPaint = true; dirty.stage = true; paintPixel(); };
  window.addEventListener('resize', onResize);

  // ------------------------------------------------------------------ boot
  newRS();
  if (Object.keys(st.shape).length && bodyJson) applyShapeNow();
  fillCaptures();
  setTab('ajustes'); syncParts(); syncShape();
  if (Q.capture) loadCapture(Q.capture);
  if (Q.report && !openReport(Q.report)) note(`EL CASO ${Q.report} NO ESTÁ EN ESTE NAVEGADOR: IMPORTA EL ARCHIVO`);
  renderList(); renderNotes(); renderNotesHead();
  renderNow();
  if (!st.msg) note('▶ reproduce · arrastra el 3D para girarlo (rueda = zoom) · FOTOGRAMAS a la derecha para elegir y anotar · ⟳ en la lista = el clip tiene movimiento de partido');

  let lastNow = 0;
  const api = {
    get renderer() { return RS?.r || null; }, ui, st, lib,
    state() {
      renderNow();
      const f = capFig(), mc = motionNow();
      return { source: st.source, spec: { ...st.spec, look: { ...st.spec.look } }, key: detail?.posed?.key ?? null, capSel: st.capSel, capAngle: st.capAngle,
        capture: st.capture ? { id: st.capture.id, n: st.capture.figures.length } : null, figure: st.source === 'capture' && f ? { yawStep: f.yawStep, player: f.player || null } : null,
        reports: st.reports.length, cells: (ensureSheet(), sheetImgs ? sheetImgs.cellImgs.length : 0), bbox: detail?.bbox || null, msg: st.msg, model: st.model, charModel: RS?.r.charModel ?? null, playerScale: PLAYER_SCALE, worldScale: WORLD_SCALE,
        playing: st.playing, rate: st.rate, motion: !!mc, mt: st.mt, drawer: st.drawer, sel: st.sel.length, notes: st.notes.length, shape: { ...st.shape }, body3d: st.body3d, anat: !!defAnat,
        root: detail?.stage?.root ?? null, face: detail?.stage?.posed?.face ?? null, pixStep: detail?.posed?.yawStep ?? null, at: detail?.item?.at ?? null };
    },
    set(o = {}) {
      const { cols, evenN, page, zoom, refView, source, model, motion, mt, ...spec } = o;
      if (model) setModel(model);
      if (cols) { st.cols = cols; dirty.sheet = true; } if (evenN) { st.evenN = evenN; dirty.sheet = true; } if (page !== undefined) { st.page = page; dirty.sheet = true; }
      if (zoom) { st.zoom = zoom; dirty.detail = true; } if (refView) { st.refView = refView; dirty.stage = true; }
      if (source) setSource(source);
      if (motion !== undefined) setMotion(motion);
      if (Object.keys(spec).length) setSpec(spec, { fromAngle: 'angle_deg' in spec && !('yawStep' in spec) });
      if (mt !== undefined) seek(mt);
      renderNow();
      return api.state();
    },
    selectCell(row, col) { selectCell(row, col); renderNow(); return api.state(); },
    stepFrame(d) { stepFrame(d); renderNow(); return api.state(); },
    stepFacing(d) { stepFacing(d); renderNow(); return api.state(); },
    renderNow, report, reports: () => st.reports, exportText, doExport, importText, openReport, deleteReport, contactSheet,
    loadCapture(c) { const ok = loadCapture(c); renderNow(); return ok; },
    selectFigure(i) { selectCap(i); renderNow(); return api.state(); },
    measure() { renderNow(); return detail?.bbox || null; },
    // U59 editor
    play(on) { play(on); renderNow(); return api.state(); },
    seek(v) { seek(v); renderNow(); return api.state(); },
    setMotion(on) { setMotion(on); renderNow(); return api.state(); },
    motion() { const mc = motionNow(); return mc ? { n: mc.m.n, dur_s: mc.m.dur_s, rate: mc.m.rate, turn_deg: (mc.m.face[mc.m.n] - mc.m.face[0]) * R2D, end: [mc.m.x[mc.m.n], mc.m.y[mc.m.n]], steps: mc.steps.slice(), note: mc.m.note } : null; },
    toggleDrawer(on) { toggleDrawer(on); return api.state(); },
    selectFrames(list, mode = 'toggle') { renderNow(); for (const [r, c] of list) selectFrame(r, c, mode); renderNow(); return st.sel.map((s) => s.id); },
    clearSelection() { clearSel(); renderNow(); },
    annotate(text, parts) { return annotate(text, parts); },
    notes: () => st.notes, exportNotes, importNotes, openNote, deleteNote,
    /** U69 QA: one pose as model v2, model v3 (pixel, PNG data URLs) and the anatomical 3D from the game's camera. */
    modelShot({ c, t = 0, f = 2, ...o }) {
      const tl = M.clipTimeline(lib, c, o.speed ?? st.spec.speed);
      setMotion(false); setSpec({ clip: c, quantize: 'game', yawStep: f, ...(tl.mode === 'phase' ? { phase: t } : { t: t * (tl.duration_s ?? 0) }), ...o });
      renderNow();
      const url = (im) => { const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height; cv.getContext('2d').putImageData(im, 0, 0); return cv.toDataURL(); };
      const it = { ...detail.item, at: undefined }, cv = document.createElement('canvas');
      room(14);
      const one = (m) => url(crop(renderItems([it], { model: m }).px, 0));
      const v2 = one('v2'), v3 = one('v3');
      const keep = st.model; st.model = 'v2'; draw3d(cv, CW * 6, CH * 6, detail.stage, { view: 'pixel', scale: SX * 6, ground: [(GX + 0.5) * 6, (GY + 0.5) * 6], grid: false, face: undefined }); st.model = keep;
      return { v2, v3, d3: cv.toDataURL() };
    },
    setBody3d(b) { const ok = setBody3d(b); renderNow(); return ok; },
    setShape(mods) { const ok = setShape(mods, { now: true }); renderNow(); return ok; }, resetShape() { resetShape(); renderNow(); },
    /**
     * QA sweep: every key × facing of a clip through the real renderer → per cell the figure bbox
     * and pixel counts per kit slot (G-buffer ramp ids), e.g. to find facings where a limb vanishes.
     */
    sweep(clip = st.spec.clip, oIn = {}) {
      const { model: sweepModel, ...o } = oIn;
      room(14);
      const tl = M.clipTimeline(lib, clip, o.speed ?? st.spec.speed), out = [];
      const jobs = [];
      for (let k = 0; k < tl.nKeys; k++) for (let row = 0; row < 8; row++) jobs.push({ k, row, spec: { ...st.spec, ...o, clip, ...M.atKey(tl, k), yawStep: row, quantize: 'game' } });
      for (let b = 0; b < jobs.length; b += PER) {
        const part = jobs.slice(b, b + PER);
        const items = part.map((j) => specItem(j.spec, M.poseSpec(j.spec, env), false));
        const { g } = renderItems(items, { gbuffer: true, model: sweepModel || sheetModel() });
        part.forEach((j, i) => {
          const it = items[i], slot = new Map();
          for (const k of ['boots', 'socks', 'shorts', 'skin', 'hair', 'shirt']) slot.set(it.ramps[k], k);
          const col = i % COLS, rw = (i / COLS) | 0, cnt = {};
          let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
          for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
            const q = (rw * CH + y) * lay.fw + col * CW + x;
            if (g.id[q] !== OBJ0 + i) continue;
            const nm = slot.get(g.ramp[q]) || 'other'; cnt[nm] = (cnt[nm] || 0) + 1;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
          }
          out.push({ clip, key: j.k, yawStep: j.row, w: x1 - x0 + 1, h: y1 - y0 + 1, counts: cnt });
        });
      }
      dirty.sheet = dirty.detail = true;
      return out;
    },
    cells: () => { ensureSheet(); if (!sheetCells.length || dirty.sheetPaint) { dirty.sheetPaint = false; paintSheet(); } return sheetCells.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h, row: c.row, col: c.col })); },
    posed: () => detail?.posed || null,
    step() {},
    render(alpha, frameDt) {
      // playback runs on the frame time (presentation only); frameDt from the main loop, else the clock
      let dt = frameDt;
      if (!(dt > 0)) { const now = performance.now(); dt = lastNow ? (now - lastNow) / 1000 : 0; lastNow = now; }
      advance(Math.min(0.1, dt || 0));
      renderNow();
    },
    dispose() {
      window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize);
      clearTimeout(shapeTimer);
      ui.root.remove(); document.getElementById('poses-overlay')?.remove();
      const scr = document.getElementById('screen'); if (scr) scr.style.visibility = '';
      if (def0 && bodyDef() !== def0) setBodyDef(def0);   // the game keeps its own body
      RS?.r.dispose();
    },
  };
  return api;
}

const HELP = `EDITOR DE ANIMACIONES (index.html?scene=poses)

CENTRO   el fotograma en 3D. Arrastra para girar el mundo, rueda = zoom, doble clic o ⟲ VISTA = vista inicial.
         Arriba a la derecha, el pixel art REAL tal y como lo pinta el juego (×2..×6 en AJUSTES → Vista).
ABAJO    ▶ / ❚❚ (espacio) reproduce; ◀ fotograma / fotograma ▶ (← →) paso a paso; la barra va a cualquier
         momento; 0.1×..1× velocidad; bucle.
         MOVIMIENTO DE PARTIDO: en los clips marcados ⟳ (ruleta, elástica, recorte, arrastre, autopase,
         entrada) el partido añade el giro y el desplazamiento del jugador entero. Con la casilla activa
         el editor lo reproduce con el mismo código del juego: el 3D gira y se mueve sobre el césped (línea
         amarilla = su recorrido, blanca = el balón) y el pixel art cambia de orientación en los 8 pasos
         con la misma histéresis del partido.
DERECHA  FOTOGRAMAS (F): la hoja de 8 orientaciones × claves, escondida hasta que la pidas.
         Clic = ir a ese fotograma. Ctrl/⌘-clic = añadir a la selección, Mayús-clic = rango en la fila,
         o activa «selección múltiple» para que cada clic añada.
NOTAS    elige las partes (cabeza, brazos, giro…), escribe qué mejorar y pulsa ANOTAR: guarda los fotogramas
         seleccionados (o el de pantalla), una tira con su pixel art y una imagen del 3D. ✎ DIBUJAR marca
         sobre el 3D (no gira mientras dibujas); el dibujo va con la nota. EXPORTAR NOTAS → envíame el JSON.
         CASO DE DEFECTO guarda un único fotograma exacto (pose, articulaciones, PNG) como antes.
FORMAS   deslizadores del modelo v2: grosor, proporciones y el grosor de cada parte. Se ven al momento en el
         3D y en el pixel art, solo en el editor. COPIAR CAMBIOS o EXPORTAR NOTAS me dan los números.
AJUSTES  orientación (8 pasos o ángulo exacto), velocidad, equipación, piel, pelo, altura, IK, balón, vista.
CAPTURA DE PARTIDO: arranca el juego con ?debug=true, pausa un partido, CAPTURE POSES; aquí se abren sus
         figuras una a una, con CASO DE DEFECTO igual que antes.`;

// ---- tiny DOM helpers
function el(tag, o = {}, kids = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(o)) {
    if (k === 'text') e.textContent = v; else if (k === 'class') e.className = v; else e.setAttribute(k, v);
  }
  for (const k of kids) e.append(k);
  return e;
}
function btn(text, fn) { const b = el('button', { text }); b.addEventListener('click', (e) => { e.preventDefault(); fn(); }); return b; }
function chk(text, fn) {
  const input = el('input', { type: 'checkbox' });
  input.addEventListener('change', () => fn(input.checked));
  const label = el('label', {}, [input, document.createTextNode(text)]);
  return { input, label };
}
