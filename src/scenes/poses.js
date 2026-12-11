// poses.js (scene) — `?scene=poses`: the POSE INSPECTOR (owner request: "players don't render
// well in some orientations" → a viewer where the owner can SHOW which poses look defective).
// Dev tool: a DOM page (mouse + touch, phone-sized layout) around the REAL pixel pipeline. Every
// figure is posed with the game's animator (scenes/pose-inspector.js poseSpec) and rasterised by
// the normal pass graph (pitch, shadows, characters, ball, resolve) into an off-screen frame of
// this scene's own renderer; the PNG crops are read back at native pixel size.
//
// Page (top → bottom; wraps on narrow screens):
//   SHEET    the selected clip: 8 facings (rows: yawStep 0 E … 7 NE) × the clip's keys (paged)
//            or N evenly spaced times; or, for a MATCH CAPTURE, every captured figure. Tap a cell.
//   DETAIL   the selected cell: the pixel figure ×4/×6/×8 (nearest) + the same pose as a smooth
//            3D reference (scenes/poses-ref3d.js: GAME / PIXEL GEOMETRY / ORBIT views)
//   CONTROLS clip, frame ±1 / scrub, facing step 0..7 and a continuous angle slider (GAME =
//            quantized with the match's hysteresis, RAW = drawn at the exact angle), speed, kit
//            (team, home/away/GK), look (skin, hair colour/style, height), IK, ball, key stepping
//   MODEL    v1 (the game's default figures) / v2 (opt-in character model v2: derived skeleton +
//            data/model/body-v2.json body, passes/characters-v2.js) / V1|V2 side-by-side compare;
//            the 3D reference draws the v2 body whenever v2 is shown (&model=v1|v2|compare)
//   REPORT   note + REPORT DEFECT: the exact case (spec + posed joints + PNG crops) to the list
//            (localStorage 'su.poseReports'); EXPORT (one JSON: clipboard, download, text box),
//            CONTACT SHEET (PNG), IMPORT (file or paste); OPEN jumps to a case.
// Query: &clip= &t= &phase= &face=0..7 &angle= &speed= &team= &kit= &capture=<id|latest> &report=<id>
// QA API (tests/browser-poses.test.mjs): scene.state() / set(o) / selectCell(row, col) /
//   renderNow() / report(note) / reports() / exportText() / importText(text) / openReport(id) /
//   loadCapture(cap|id) / measure() → detail figure bbox (G-buffer) / ui (DOM nodes)

import { createRenderer } from '../engine/render/renderer.js';
import { loadClipLibrary, CLIP_NAMES } from '../engine/anim/clip.js';
import { createCharacterView, HAIR_RAMPS } from '../game/view/characters.js';
import { createBallView } from '../game/view/ball.js';
import { SX, SY, SZ, PLAYER_SCALE, WORLD_SCALE } from '../game/pitch.js';
import * as M from './pose-inspector.js';
import { drawPoseRef } from './poses-ref3d.js';
import { loadBodyDef } from '../engine/model/body-v2.js';
import { defaultCharModel } from '../engine/render/char-model.js';

// Off-screen render frame: COLS × ROWS cells of CW × CH px, the figure's ground point at (GX, GY).
const CW = 64, CH = 72, COLS = 6, ROWS = 4, GX = 32, GY = 54, PER = COLS * ROWS;
const CAM = [160, 260];                       // world px of the frame's top-left (inside the pitch)
const SHEET = { w: 56, h: 60, ox: 4, oy: 6 }; // sheet crop inside a cell (ground at 28, 48)
const OBJ0 = 40;
const ZOOMS = [4, 6, 8];
const KEYS_PER_PAGE = 10;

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
  // character model v2 (opt-in): the shared body definition; without it the toggle stays on v1
  let def = null;
  try { def = await loadBodyDef(); } catch (e) { console.warn('pose inspector: model v2 unavailable', e); }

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
   * height, flags, armFree, ball (relative m | null) }. Returns { px (RGBA frame), g (G-buffer) }.
   */
  function renderItems(items, { gbuffer = false, model = sheetModel() } = {}) {
    const { r, draws } = RS;
    r.setCharModel(model);
    view.characters.length = 0; view.ball = null;
    items.forEach((it, i) => {
      const d = draws[i];
      d.joints.set(it.joints); d.axes.set(it.axes);
      const col = i % COLS, row = (i / COLS) | 0;
      d.rootPx[0] = CAM[0] + col * CW + GX; d.rootPx[1] = CAM[1] + row * CH + GY;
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
    const col = i % COLS, row = (i / COLS) | 0, FW = lay.fw;
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++) {
      const sy = row * CH + y0 + y, so = (sy * FW + col * CW + x0) * 4;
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
    model: def && ['v1', 'v2', 'compare'].includes(Q.model) ? Q.model : (def ? defaultCharModel() : 'v1'),
    zoom: (globalThis.innerWidth || 1280) >= 1600 ? 6 : 4, sheetScale: 0, refView: 'game', yaw: 0, elev: 40, grid: false, labels: false,
    prevStep: 2,
    capture: null, capSel: 0, capAngle: null,      // capture source: selected figure, facing override (deg)
    reports: storage ? M.loadReports(storage) : [],
    openId: null, msg: '',
  };
  if (st.spec.quantize === 'raw') st.spec.yawStep = M.stepOfAngle(st.spec.angle_deg);
  else st.spec.angle_deg = M.angleOfStep(st.spec.yawStep);
  st.prevStep = st.spec.yawStep;
  const tlNow = () => M.clipTimeline(lib, st.spec.clip, st.spec.speed);

  /** Model of the sheet / main detail figure ('compare' shows v2 there and v1 beside it). */
  function sheetModel() { return st.model === 'v1' ? 'v1' : 'v2'; }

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

  // ------------------------------------------------------------------ sheet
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
  let sheetCells = [];     // [{ x, y, w, h, row, col, ... }] in sheet canvas px
  function renderSheet() {
    const cv = ui.sheet, g = cv.getContext('2d');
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
    // layout: integer scale that fits the container (×1..×3), label gutters
    const LW = st.source === 'capture' ? 0 : 34, TH = 16, capLab = st.source === 'capture' ? 14 : 0;
    const avail = Math.max(200, (ui.sheetWrap.clientWidth || 800) - 4);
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
        if (i === st.capSel) selRect(g, cell);
      } else {
        cell.yawStep = r; cell.colInfo = sheetColsCache[c];
        if (r === st.spec.yawStep && sameTime(sheetColsCache[c].time)) selRect(g, cell);
        if (reportedAt(r, sheetColsCache[c])) { g.fillStyle = '#f00000'; g.beginPath(); g.arc(x + cw - 6, y + 6, 4, 0, 7); g.fill(); }
      }
      sheetCells.push(cell);
    });
    // page info
    const tl = tlNow();
    const pages = Math.ceil(tl.nKeys / KEYS_PER_PAGE);
    ui.pageInfo.textContent = st.source === 'capture' ? `${st.capture?.figures.length || 0} figures · tick ${st.capture?.tick ?? '-'}`
      : st.cols === 'keys' ? `keys ${st.page * KEYS_PER_PAGE}–${Math.min(tl.nKeys, (st.page + 1) * KEYS_PER_PAGE) - 1} of ${tl.nKeys} (page ${st.page + 1}/${pages})` : `${st.evenN} even times`;
  }
  let sheetColsCache = [];
  function selRect(g, c) { g.strokeStyle = '#ffe040'; g.lineWidth = 3; g.strokeRect(c.x + 1.5, c.y + 1.5, c.w - 3, c.h - 3); }
  function sameTime(tm) {
    const tl = tlNow();
    return tl.mode === 'phase' ? Math.abs(tm.phase - st.spec.phase) < 1e-4 : Math.abs(tm.t - st.spec.t) < 1e-4;
  }
  function reportedAt(row, col) {
    return st.reports.some((r) => r.source === 'clip' && r.clip === st.spec.clip && r.yawStep === row && (col.key !== undefined ? r.frameKey === col.key : Math.abs((r.spec?.t ?? 0) - col.time.t) < 1e-4 && Math.abs((r.spec?.phase ?? 0) - col.time.phase) < 1e-4));
  }

  // ------------------------------------------------------------------ detail
  let detail = null;       // { posed, item, crop (ImageData CW×CH), info }
  function renderDetail() {
    room(14);
    let item, posed, info;
    if (st.source === 'capture' && capFig()) {
      const fig = capFig();
      posed = capPosed(fig);
      item = capItem(fig, posed);
      const a = fig.anim || {};
      info = `${fig.player ? `${fig.player.team} #${fig.player.num} ${fig.player.name}` : fig.role} · ${fig.kind}\n` +
        `clip ${a.clip ?? '-'}  t ${a.t != null ? (+a.t).toFixed(3) : '-'}  phase ${a.phase != null ? (+a.phase).toFixed(3) : '-'}  speed ${a.speed != null ? (+a.speed).toFixed(2) : '-'} m/s  act ${fig.player?.act ?? '-'}\n` +
        `captured step ${fig.yawStep} ${M.FACING_NAMES[fig.yawStep]} (${(+fig.angle_deg).toFixed(1)}°)` +
        (st.capAngle !== null ? `  → shown at ${st.capAngle.toFixed(0)}° (step ${posed.yawStep} ${M.FACING_NAMES[posed.yawStep]})` : '');
    } else {
      posed = M.poseSpec(st.spec, env);
      item = specItem(st.spec, posed, st.spec.ball);
      const s = st.spec, tl = posed.timeline, near = M.stepOfAngle(s.angle_deg);
      info = `${s.clip}  key ${posed.key}/${tl.nKeys - 1}  ` + (tl.mode === 'phase' ? `phase ${s.phase.toFixed(3)} (${posed.t.toFixed(3)} s @ ${s.speed} m/s)` : `t ${s.t.toFixed(3)} s`) +
        `\nangle ${s.angle_deg.toFixed(0)}° → drawn ${s.quantize === 'raw' ? `RAW at ${s.angle_deg.toFixed(0)}° (nearest step ${near})` : `step ${s.yawStep} ${M.FACING_NAMES[s.yawStep]} = ${s.yawStep * 45}°` +
        (near !== s.yawStep ? `  (HYSTERESIS: nearest is ${near} ${M.FACING_NAMES[near]})` : '')}` +
        `\n${teamOf(s.team).code} ${s.kit}  skin ${s.look.skin} hair ${s.look.hairColor}/${s.look.hairStyle} height ${s.look.height}  IK ${s.ik ? 'on' : 'off'}${posed.ik.kick ? ` (kick ${posed.ik.kick.toFixed(2)})` : ''}${posed.ik.hands ? ` (hands ${posed.ik.hands.toFixed(2)})` : ''}  ball ${posed.ball ? (posed.held ? 'held' : 'on') : 'off'}  ${s.stepped ? 'stepped' : 'smooth'}`;
    }
    const { px, g } = renderItems([item], { gbuffer: true });
    const img = crop(px, 0);
    const imgV1 = st.model === 'compare' ? crop(renderItems([item], { model: 'v1' }).px, 0) : null;
    // bbox of the figure (G-buffer objId; shadows excluded)
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (g.id[y * lay.fw + x] === OBJ0) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const bbox = x1 < 0 ? null : { w: x1 - x0 + 1, h: y1 - y0 + 1, bbox: [x0, y0, x1, y1] };
    detail = { posed, item, img, info, bbox, imgV1 };
    // pixel canvas (compare: v1 | v2 side by side)
    const z = st.zoom, pc = ui.pix, pg = pc.getContext('2d');
    const panes = imgV1 ? [imgV1, img] : [img], gap = imgV1 ? z * 2 : 0;
    pc.width = CW * z * panes.length + gap; pc.height = CH * z;
    pc.style.width = `${pc.width}px`; pc.style.height = `${CH * z}px`;
    pg.fillStyle = '#111'; pg.fillRect(0, 0, pc.width, pc.height);
    const tmp = document.createElement('canvas'); tmp.width = CW; tmp.height = CH;
    pg.imageSmoothingEnabled = false;
    panes.forEach((im, k) => { tmp.getContext('2d').putImageData(im, 0, 0); pg.drawImage(tmp, 0, 0, CW, CH, k * (CW * z + gap), 0, CW * z, CH * z); });
    if (imgV1) { pg.font = 'bold 12px monospace'; pg.fillStyle = '#ffe040'; pg.fillText('v1', 4, 14); pg.fillText('v2', CW * z + gap + 4, 14); }
    ui.pixCap.textContent = `PIXEL (real pipeline, model ${st.model === 'compare' ? 'v1 | v2' : st.model})`;
    if (st.grid) {
      pg.strokeStyle = 'rgba(0,0,0,0.25)'; pg.lineWidth = 1; pg.beginPath();
      for (let x = 0; x <= CW; x++) { pg.moveTo(x * z + 0.5, 0); pg.lineTo(x * z + 0.5, CH * z); }
      for (let y = 0; y <= CH; y++) { pg.moveTo(0, y * z + 0.5); pg.lineTo(CW * z, y * z + 0.5); }
      pg.stroke();
      pg.strokeStyle = 'rgba(255,224,64,0.9)'; pg.strokeRect(GX * z + 0.5, GY * z + 0.5, z, z);   // the root (ground) pixel
    }
    // 3D reference (same size as the pixel view)
    draw3d(ui.ref, CW * z, CH * z, item, posed);
    ui.info.textContent = info + `\nmodel ${st.model}` + (bbox ? `  figure ${bbox.w}×${bbox.h} px (G-buffer)` : '\nfigure not drawn');
    syncControls();
  }
  /** RGB of a ramp's lit level (3D reference colours). */
  function rgbOf(id) { const pal = RS.r.palette, e = pal.rampEntries(id); return e ? pal.colours[e[0]] : [255, 0, 255]; }
  function draw3d(cv, w, h, item, posed, fit = null) {
    cv.width = w; cv.height = h; cv.style.width = `${w}px`; cv.style.height = `${h}px`;
    const cols = {};
    for (const k of ['shirt', 'shirt2', 'shorts', 'socks', 'boots', 'skin', 'hair', 'glove']) cols[k] = rgbOf(item.ramps[k] ?? item.ramps.skin);
    drawPoseRef(cv.getContext('2d'), {
      joints: posed.joints, axes: posed.axes, cols, hairStyle: item.hairStyle, kind: item.kind, pattern: item.pattern,
      model: st.model === 'v1' || !def ? 'v1' : 'v2', def,
      view: st.refView, yaw_deg: st.yaw, elev_deg: st.elev, depthScale, SX, SY, SZ, rpM: 0.14 * PLAYER_SCALE,
      w, h, ball: item.ball ? { ...item.ball, r: 0.11 } : null, face: posed.face, labels: st.labels,
      // same px per metre and root pixel as the pixel view: the PIXEL GEOMETRY view overlays it 1:1
      scale: SX * w / CW, ground: [(GX + 0.5) * w / CW, (GY + 0.5) * h / CH],
      ...(st.refView === 'orbit' ? { scale: SX * w / CW * 0.85, ground: [w / 2, h * 0.68] } : {}), ...(fit || {}),
    });
  }

  // ------------------------------------------------------------------ actions
  function setSpec(o, { fromAngle = false } = {}) {
    const s = { ...st.spec, ...o, look: { ...st.spec.look, ...(o.look || {}) } };
    if ('yawStep' in o && !fromAngle) { s.angle_deg = M.angleOfStep(o.yawStep); st.prevStep = o.yawStep; }
    if (fromAngle) {
      if (s.quantize === 'game') { s.yawStep = M.resolveStep(s.angle_deg, st.prevStep, hyst); st.prevStep = s.yawStep; }
      else s.yawStep = M.stepOfAngle(s.angle_deg);
    }
    if (o.clip && o.clip !== st.spec.clip) { if (!('t' in o)) s.t = 0; if (!('phase' in o)) s.phase = 0; st.page = 0; }
    st.spec = M.normalizeSpec(s, lib);
    if (('t' in o || 'phase' in o) && st.cols === 'keys') st.page = Math.floor(M.keyOf(tlNow(), st.spec) / KEYS_PER_PAGE);
    dirty.sheet = dirty.sheet || 'clip' in o || 'speed' in o || 'team' in o || 'kit' in o || 'look' in o || 'ik' in o || 'stepped' in o || 'yawStep' in o || 't' in o || 'phase' in o;
    dirty.detail = true;
  }
  function stepFrame(dir) {
    if (st.source === 'capture') { selectCap((st.capSel + dir + st.capture.figures.length) % st.capture.figures.length); return; }
    const tl = tlNow(), k = M.keyOf(tl, st.spec);
    const nk = ((k + dir) % tl.nKeys + tl.nKeys) % tl.nKeys;
    setSpec(M.atKey(tl, nk));
    if (st.cols === 'keys') st.page = Math.floor(nk / KEYS_PER_PAGE);
  }
  function stepFacing(dir) {
    if (st.source === 'capture') { const f = capFig(); if (!f) return; const a = st.capAngle ?? f.angle_deg; st.capAngle = M.angleOfStep(M.stepOfAngle(a) + dir); dirty.detail = true; return; }
    setSpec({ yawStep: (st.spec.yawStep + dir + 8) % 8, quantize: 'game' });
  }
  function selectCell(row, col) {
    if (st.source === 'capture') { selectCap(row * Math.min(6, st.capture.figures.length) + col); return; }
    const c = sheetColsCache[col];
    if (!c) return;
    setSpec({ ...c.time, yawStep: row, quantize: 'game' });
  }
  function selectCap(i) { st.capSel = Math.max(0, Math.min(i, (st.capture?.figures.length || 1) - 1)); st.capAngle = null; dirty.sheet = true; dirty.detail = true; }
  function loadCapture(c) {
    const cap = typeof c === 'string' ? (c === 'latest' ? capList()[0] : capList().find((x) => x.id === c)) : c;
    if (!cap) { note('NO SUCH CAPTURE'); return false; }
    st.capture = cap; st.source = 'capture'; st.capSel = 0; st.capAngle = null;
    dirty.sheet = dirty.detail = true; fillCaptures();
    return true;
  }
  function setModel(m) {
    if (!def || !['v1', 'v2', 'compare'].includes(m)) return;
    st.model = m; dirty.sheet = dirty.detail = true;
  }
  function setSource(s) {
    if (s === 'capture' && !st.capture) { const c = capList()[0]; if (!c) { note('NO MATCH CAPTURE YET: ?debug=true, pause a match, CAPTURE POSES'); return; } st.capture = c; }
    st.source = s; dirty.sheet = dirty.detail = true;
  }

  // ---- reports
  function pngOf(img) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').putImageData(img, 0, 0); return c.toDataURL('image/png'); }
  function ref3dPng() {
    const c = document.createElement('canvas');
    draw3d(c, 192, 216, detail.item, detail.posed, { scale: SX * 5, ground: [96, 168] });   // closer than the detail view
    return c.toDataURL('image/jpeg', 0.85);
  }
  function report(text) {
    renderNow();
    const noteText = text ?? ui.note.value;
    const png = pngOf(detail.img), png3d = ref3dPng();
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
    note(`REPORTED #${st.reports.length}: ${M.reportTitle(rep)}`);
    dirty.sheet = true; renderList();
    return rep;
  }
  function persist() {
    if (!storage) return;
    const r = M.saveReports(storage, st.reports);
    if (!r.ok) note(`NOT SAVED (${r.error}): EXPORT NOW`);
    else if (r.trimmed) note('STORAGE FULL: SOME IMAGES ONLY IN THIS SESSION — EXPORT');
  }
  function openReport(id) {
    const r = st.reports.find((q) => q.id === id);
    if (!r) return false;
    st.openId = id;
    if (r.source === 'clip') {
      st.source = 'clip';
      st.spec = M.normalizeSpec(r.spec, lib); st.prevStep = st.spec.yawStep;
      const tl = tlNow(); st.cols = 'keys'; st.page = Math.floor(M.keyOf(tl, st.spec) / KEYS_PER_PAGE);
      const chk = M.checkReport(r, env);
      note(chk.ok ? `OPENED: ${M.reportTitle(r)}` : `OPENED — POSE CHANGED SINCE THE REPORT (max ${chk.maxErr_m.toFixed(4)} m): the code moved on`);
    } else {
      const f = r.figure;
      st.capture = { format: M.CAPTURE_FORMAT, id: r.capture?.id || 'report', date: r.capture?.date || r.date, tick: r.capture?.tick ?? null, figures: [{ ...f, joints: r.joints, axes: r.axes }] };
      st.source = 'capture'; st.capSel = 0; st.capAngle = null; fillCaptures();
      note(`OPENED (match capture): ${M.reportTitle(r)}`);
    }
    dirty.sheet = dirty.detail = true;
    renderNow();
    ui.detailBox.scrollIntoView?.({ block: 'nearest' });
    return true;
  }
  function deleteReport(id) { st.reports = st.reports.filter((r) => r.id !== id); persist(); dirty.sheet = true; renderList(); }
  function exportText(images = true) { return JSON.stringify(M.exportBundle(st.reports, { images, meta: { profile: Q.profile || 'default' } }), null, 1); }
  function importText(text) {
    let res;
    try { res = M.parseImport(text); } catch (e) { note(`IMPORT: ${e.message}`); return { ok: false, error: e.message }; }
    if (res.kind === 'capture') {
      if (storage) M.saveCapture(storage, res.capture);
      loadCapture(res.capture);
      note(`IMPORTED CAPTURE: ${res.capture.figures.length} figures`);
      return { ok: true, kind: 'capture', n: res.capture.figures.length };
    }
    st.reports = M.mergeReports(st.reports, res.reports); persist(); renderList(); dirty.sheet = true;
    note(`IMPORTED ${res.reports.length} REPORT${res.reports.length === 1 ? '' : 'S'}${res.skipped ? ` (${res.skipped} skipped)` : ''}: tap OPEN on each`);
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
  function doExport() {
    const text = exportText(true);
    const name = `su-poses-${stamp()}.json`;
    try { navigator.clipboard?.writeText?.(text).then(() => note('EXPORTED: COPIED + FILE'), () => note('EXPORTED: FILE + TEXT BOX (clipboard refused)')); } catch { /* no clipboard */ }
    download(name, text, 'application/json');
    overlay('export', text, name);
    return text;
  }
  /** Contact sheet PNG: one tile per report (pixel ×4, 3D reference, title, note). */
  async function contactSheet() {
    const reps = st.reports;
    if (!reps.length) { note('NO REPORTS'); return null; }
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

  // ------------------------------------------------------------------ DOM
  const ui = buildUI();
  function note(s) { st.msg = s; if (ui) ui.msg.textContent = s; }
  const dirty = { sheet: true, detail: true };
  function renderNow() {
    if (dirty.sheet) { dirty.sheet = false; renderSheet(); }
    if (dirty.detail) { dirty.detail = false; renderDetail(); }
  }

  function buildUI() {
    const root = el('div', { id: 'poses-root' });
    const style = el('style');
    style.textContent = `
#poses-root{position:fixed;inset:0;z-index:20;overflow:auto;background:#1b1b1b;color:#eee;font:14px/1.35 monospace;-webkit-text-size-adjust:100%;touch-action:manipulation}
#poses-root *{box-sizing:border-box}
#poses-root .bar{position:sticky;top:0;z-index:2;background:#000;display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;border-bottom:2px solid #f00000}
#poses-root h1{font-size:16px;margin:0 8px 0 0;color:#fff}
#poses-root button,#poses-root select,#poses-root input[type=number]{font:bold 14px monospace;min-height:40px;padding:6px 10px;background:#333;color:#fff;border:2px solid #777;border-radius:4px}
#poses-root button.on{background:#f00000;border-color:#fff}
#poses-root button.big{background:#f00000;border-color:#fff;font-size:16px;min-height:48px}
#poses-root section{padding:8px;border-bottom:1px solid #333}
#poses-root .row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}
#poses-root label{display:inline-flex;gap:4px;align-items:center}
#poses-root input[type=range]{width:min(300px,60vw);height:32px}
#poses-root input[type=checkbox]{width:24px;height:24px}
#poses-root canvas{image-rendering:pixelated;display:block}
#poses-root .views{display:flex;flex-wrap:wrap;gap:8px}
#poses-root .cap{color:#aaa;font-size:12px}
#poses-root pre{white-space:pre-wrap;margin:4px 0;color:#cfe}
#poses-root textarea{width:100%;min-height:56px;font:14px monospace;background:#101010;color:#fff;border:1px solid #888}
#poses-root .msg{color:#ffe040;min-height:1.3em}
#poses-root .rep{display:flex;flex-wrap:wrap;gap:8px;border:1px solid #444;padding:6px;margin:6px 0;align-items:flex-start}
#poses-root .rep.open{border-color:#ffe040}
#poses-root .rep img{image-rendering:pixelated;background:#000}
#poses-root .rep .txt{flex:1 1 220px;min-width:200px}
#poses-sheetwrap{overflow-x:auto}
#poses-root .main{display:block}
@media (min-width:1100px){#poses-root .main{display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,580px);align-items:start}
#poses-root .side{position:sticky;top:56px;max-height:calc(100vh - 60px);overflow-y:auto;border-left:2px solid #333}}
`;
    const bar = el('div', { class: 'bar' });
    const h1 = el('h1', { text: 'POSE INSPECTOR' });
    const bClip = btn('CLIPS', () => setSource('clip'));
    const bCap = btn('MATCH CAPTURE', () => setSource('capture'));
    const capSel = el('select', { title: 'saved match captures' });
    capSel.onchange = () => { if (capSel.value) loadCapture(capSel.value); };
    const bList = btn('REPORTS', () => listBox.scrollIntoView({ block: 'start' }));
    const bRepTop = btn('✚ REPORT', () => { repSec.scrollIntoView({ block: 'center' }); noteTa.focus({ preventScroll: true }); });
    const bHelp = btn('?', () => overlay('help', HELP));
    bar.append(h1, bClip, bCap, capSel, bRepTop, bList, bHelp);
    const msg = el('div', { class: 'msg' });

    // sheet
    const sheetSec = el('section');
    const sheetHead = el('div', { class: 'row' });
    const clipSel = el('select', { title: 'clip' });
    for (const n of names) clipSel.append(el('option', { value: n, text: n === 'loco' ? 'loco (blend by speed)' : n }));
    clipSel.onchange = () => setSpec({ clip: clipSel.value });
    const colsSel = el('select', { title: 'columns' });
    colsSel.append(el('option', { value: 'keys', text: 'key frames' }), ...[4, 6, 8, 12].map((n) => el('option', { value: `even${n}`, text: `${n} even times` })));
    colsSel.onchange = () => { const v = colsSel.value; if (v === 'keys') st.cols = 'keys'; else { st.cols = 'even'; st.evenN = +v.slice(4); } dirty.sheet = true; };
    const bPrevPage = btn('◀ keys', () => { st.page = Math.max(0, st.page - 1); dirty.sheet = true; });
    const bNextPage = btn('keys ▶', () => { st.page++; dirty.sheet = true; });
    const scaleSel = el('select', { title: 'sheet pixel scale' });
    scaleSel.append(...[['0', 'fit'], ['1', '×1'], ['2', '×2'], ['3', '×3']].map(([v, t]) => el('option', { value: v, text: `sheet ${t}` })));
    scaleSel.onchange = () => { st.sheetScale = +scaleSel.value; dirty.sheet = true; };
    const pageInfo = el('span', { class: 'cap' });
    sheetHead.append(clipSel, colsSel, bPrevPage, bNextPage, scaleSel, pageInfo);
    const sheetWrap = el('div', { id: 'poses-sheetwrap' });
    const sheet = el('canvas', { id: 'poses-sheet' });
    sheetWrap.append(sheet);
    sheet.addEventListener('click', (e) => {
      const r = sheet.getBoundingClientRect(), x = (e.clientX - r.left) * sheet.width / r.width, y = (e.clientY - r.top) * sheet.height / r.height;
      const c = sheetCells.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
      if (c) selectCell(c.row, c.col);
    });
    sheetSec.append(el('div', { class: 'cap', text: 'SHEET — rows: facing step 0..7 (E SE S SW W NW N NE), columns: clip keys. Tap a cell.' }), sheetHead, sheetWrap);

    // detail
    const detailBox = el('section');
    const views = el('div', { class: 'views' });
    const pixWrap = el('div'), refWrap = el('div');
    const pix = el('canvas', { id: 'poses-pix' }), ref = el('canvas', { id: 'poses-ref' });
    const pixCap = el('div', { class: 'cap', text: 'PIXEL (real pipeline)' });
    pixWrap.append(pixCap, pix);
    refWrap.append(el('div', { class: 'cap', text: '3D REFERENCE (same joints)' }), ref);
    views.append(pixWrap, refWrap);
    let drag = null;
    ref.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: st.yaw, elev: st.elev }; ref.setPointerCapture?.(e.pointerId); if (st.refView !== 'orbit') { st.refView = 'orbit'; } });
    ref.addEventListener('pointermove', (e) => { if (!drag) return; st.yaw = drag.yaw - (e.clientX - drag.x) * 0.6; st.elev = Math.max(-10, Math.min(90, drag.elev + (e.clientY - drag.y) * 0.4)); dirty.detail = true; });
    ref.addEventListener('pointerup', () => { drag = null; });
    ref.addEventListener('pointercancel', () => { drag = null; });
    ref.style.touchAction = 'none';
    const info = el('pre');
    const viewRow = el('div', { class: 'row' });
    const zoomSel = el('select', { title: 'pixel zoom' });
    zoomSel.append(...ZOOMS.map((z) => el('option', { value: z, text: `×${z}` })));
    zoomSel.onchange = () => { st.zoom = +zoomSel.value; dirty.detail = true; };
    const refSel = el('select', { title: '3D view' });
    refSel.append(el('option', { value: 'game', text: '3D: game camera' }), el('option', { value: 'pixel', text: '3D: pixel geometry (depth ×0.5)' }), el('option', { value: 'orbit', text: '3D: orbit (drag)' }));
    refSel.onchange = () => { st.refView = refSel.value; dirty.detail = true; };
    const gridChk = chk('pixel grid', (v) => { st.grid = v; dirty.detail = true; });
    const labChk = chk('joint names', (v) => { st.labels = v; dirty.detail = true; });
    const modelSel = el('select', { title: 'character model', id: 'poses-model' });
    modelSel.append(el('option', { value: 'v1', text: 'MODEL v1' }), el('option', { value: 'v2', text: 'MODEL v2' }), el('option', { value: 'compare', text: 'MODEL v1 | v2' }));
    modelSel.disabled = !def;
    modelSel.onchange = () => setModel(modelSel.value);
    viewRow.append(modelSel, zoomSel, refSel, gridChk.label, labChk.label);
    detailBox.append(el('div', { class: 'cap', text: 'DETAIL' }), views, viewRow, info);

    // controls
    const ctl = el('section');
    const rowT = el('div', { class: 'row' });
    const bPrevF = btn('◀ frame', () => stepFrame(-1)), bNextF = btn('frame ▶', () => stepFrame(1));
    const tSl = el('input', { type: 'range', min: 0, max: 1, step: 0.01, title: 'time / phase' });
    tSl.oninput = () => {
      const tl = tlNow(), v = +tSl.value;
      if (tl.mode === 'phase') setSpec({ phase: v }); else setSpec({ t: v });
    };
    const tLab = el('span', { class: 'cap' });
    rowT.append(bPrevF, bNextF, tSl, tLab);
    const rowF = el('div', { class: 'row' });
    const bPrevY = btn('◀ face', () => stepFacing(-1)), bNextY = btn('face ▶', () => stepFacing(1));
    const faceBtns = M.FACING_NAMES.map((n, i) => btn(`${i} ${n}`, () => {
      if (st.source === 'capture') { st.capAngle = i * 45; dirty.detail = true; } else setSpec({ yawStep: i, quantize: 'game' });
    }));
    rowF.append(bPrevY, bNextY, ...faceBtns);
    const rowA = el('div', { class: 'row' });
    const aSl = el('input', { type: 'range', min: 0, max: 359, step: 1, title: 'facing angle (deg)' });
    aSl.oninput = () => {
      if (st.source === 'capture') { st.capAngle = +aSl.value; dirty.detail = true; return; }
      setSpec({ angle_deg: +aSl.value }, { fromAngle: true });
    };
    const qSel = el('select', { title: 'facing quantization' });
    qSel.append(el('option', { value: 'game', text: 'GAME: 8 steps + hysteresis' }), el('option', { value: 'raw', text: 'RAW: exact angle' }));
    qSel.onchange = () => setSpec({ quantize: qSel.value, angle_deg: st.spec.angle_deg }, { fromAngle: true });
    const aLab = el('span', { class: 'cap' });
    rowA.append(el('span', { text: 'angle' }), aSl, aLab, qSel);
    const rowS = el('div', { class: 'row' });
    const sSl = el('input', { type: 'range', min: 0, max: 10, step: 0.1, title: 'speed m/s' });
    sSl.oninput = () => setSpec({ speed: +sSl.value });
    const sLab = el('span', { class: 'cap' });
    rowS.append(el('span', { text: 'speed' }), sSl, sLab);
    const rowK = el('div', { class: 'row' });
    const teamSel = el('select', { title: 'team' });
    for (const t of teamList) teamSel.append(el('option', { value: t.code, text: `${t.code} ${t.name || ''}` }));
    teamSel.onchange = () => setSpec({ team: teamSel.value });
    const kitSel = el('select', { title: 'kit' });
    kitSel.append(...['home', 'away', 'gk'].map((k) => el('option', { value: k, text: k.toUpperCase() })));
    kitSel.onchange = () => setSpec({ kit: kitSel.value });
    const skinSel = el('select', { title: 'skin' }); skinSel.append(...[0, 1, 2, 3, 4].map((k) => el('option', { value: k, text: `skin ${k}` })));
    skinSel.onchange = () => setSpec({ look: { skin: +skinSel.value } });
    const hairSel = el('select', { title: 'hair colour' }); hairSel.append(...M.HAIR_COLORS.filter((h) => h === 'none' || HAIR_RAMPS[h]).map((h) => el('option', { value: h, text: `hair ${h}` })));
    hairSel.onchange = () => setSpec({ look: { hairColor: hairSel.value } });
    const styleSel = el('select', { title: 'hair style' }); styleSel.append(...M.HAIR_STYLES.map((h) => el('option', { value: h, text: h })));
    styleSel.onchange = () => setSpec({ look: { hairStyle: styleSel.value } });
    const hSel = el('select', { title: 'height class' }); hSel.append(...[0, 1, 2].map((h) => el('option', { value: h, text: `height ${h}` })));
    hSel.onchange = () => setSpec({ look: { height: +hSel.value } });
    rowK.append(teamSel, kitSel, skinSel, hairSel, styleSel, hSel);
    const rowB = el('div', { class: 'row' });
    const ikC = chk('IK', (v) => setSpec({ ik: v })), ballC = chk('ball', (v) => setSpec({ ball: v })), stepC = chk('key stepping (game)', (v) => setSpec({ stepped: v }));
    rowB.append(ikC.label, ballC.label, stepC.label);
    ctl.append(el('div', { class: 'cap', text: 'CONTROLS (keys: ←/→ frame, ↑/↓ facing, R report)' }), rowT, rowF, rowA, rowS, rowK, rowB);

    // report
    const repSec = el('section');
    const noteTa = el('textarea', { placeholder: 'What looks wrong? (e.g. "left arm disappears", "legs merge", "head too low")' });
    noteTa.id = 'poses-note';
    const bReport = btn('REPORT DEFECT', () => report()); bReport.className = 'big'; bReport.id = 'poses-report';
    repSec.append(el('div', { class: 'cap', text: 'REPORT — saves this exact case (pose, facing, kit, joints, PNG) to the list below' }), noteTa, el('div', { class: 'row' }, [bReport]));

    // list
    const listBox = el('section', { id: 'poses-list' });
    const listHead = el('div', { class: 'row' });
    const listTitle = el('b');
    const bExp = btn('EXPORT JSON', () => doExport()); bExp.id = 'poses-export';
    const bSheet = btn('CONTACT SHEET PNG', () => contactSheet());
    const bImp = btn('IMPORT', () => overlay('import')); bImp.id = 'poses-import';
    const bClear = btn('DELETE ALL', () => { if (globalThis.confirm?.('Delete every report?') !== false) { st.reports = []; persist(); renderList(); dirty.sheet = true; } });
    listHead.append(listTitle, bExp, bSheet, bImp, bClear);
    const items = el('div');
    listBox.append(listHead, items);

    const main = el('div', { class: 'main' }), side = el('div', { class: 'side' });
    side.append(detailBox, ctl, repSec);
    main.append(sheetSec, side);
    root.append(style, bar, msg, main, listBox);
    document.body.append(root);
    // the canvas behind stays hidden (the renderer draws off-screen)
    const scr = document.getElementById('screen'); if (scr) scr.style.visibility = 'hidden';
    return { root, msg, sheet, sheetWrap, pageInfo, pix, pixCap, modelSel, ref, info, detailBox, clipSel, colsSel, bPrevPage, bNextPage, tSl, tLab, aSl, aLab, qSel, sSl, sLab, rowS,
      teamSel, kitSel, skinSel, hairSel, styleSel, hSel, ikC, ballC, stepC, zoomSel, refSel, note: noteTa, listTitle, items, bClip, bCap, capSel, rowK, rowT, faceBtns, rowB };
  }
  function fillCaptures() {
    const s = ui.capSel; s.textContent = '';
    const list = capList();
    if (st.capture && !list.find((c) => c.id === st.capture.id)) list.unshift(st.capture);
    s.append(el('option', { value: '', text: list.length ? 'captures…' : 'no captures' }));
    for (const c of list) s.append(el('option', { value: c.id, text: `${c.date.slice(5, 16).replace('T', ' ')} · ${c.figures.length} figs` }));
    if (st.capture) s.value = st.capture.id;
  }
  function syncControls() {
    const s = st.spec, tl = tlNow(), cap = st.source === 'capture';
    ui.bClip.className = cap ? '' : 'on'; ui.bCap.className = cap ? 'on' : '';
    ui.clipSel.value = s.clip;
    for (const n of [ui.clipSel, ui.colsSel, ui.bPrevPage, ui.bNextPage, ui.tSl, ui.sSl, ui.teamSel, ui.kitSel, ui.skinSel, ui.hairSel, ui.styleSel, ui.hSel, ui.qSel, ui.ikC.input, ui.ballC.input, ui.stepC.input]) n.disabled = cap;
    ui.colsSel.value = st.cols === 'keys' ? 'keys' : `even${st.evenN}`;
    if (tl.mode === 'phase') { ui.tSl.max = 0.999; ui.tSl.step = 0.001; ui.tSl.value = s.phase; ui.tLab.textContent = `phase ${s.phase.toFixed(3)} · key ${M.keyOf(tl, s)}`; }
    else { ui.tSl.max = (tl.nKeys - 1) / tl.fps; ui.tSl.step = 0.001; ui.tSl.value = s.t; ui.tLab.textContent = `t ${s.t.toFixed(3)} s · key ${M.keyOf(tl, s)}/${tl.nKeys - 1}`; }
    const ang = cap ? (st.capAngle ?? capFig()?.angle_deg ?? 0) : s.angle_deg;
    ui.aSl.value = Math.round(ang);
    const stepNow = cap ? (st.capAngle !== null ? M.stepOfAngle(st.capAngle) : capFig()?.yawStep) : s.yawStep;
    ui.aLab.textContent = `${Math.round(ang)}° → step ${stepNow} ${M.FACING_NAMES[stepNow] ?? ''}`;
    ui.faceBtns.forEach((b, i) => { b.className = i === stepNow ? 'on' : ''; });
    ui.qSel.value = s.quantize;
    ui.sSl.value = s.speed; ui.sLab.textContent = `${s.speed.toFixed(1)} m/s${tl.mode === 'time' ? ' (action clips play on the spot)' : ''}`;
    ui.teamSel.value = teamOf(s.team).code; ui.kitSel.value = s.kit;
    ui.skinSel.value = s.look.skin; ui.hairSel.value = s.look.hairColor; ui.styleSel.value = s.look.hairStyle; ui.hSel.value = s.look.height;
    ui.ikC.input.checked = s.ik; ui.ballC.input.checked = s.ball; ui.stepC.input.checked = s.stepped;
    ui.zoomSel.value = st.zoom; ui.refSel.value = st.refView; ui.modelSel.value = st.model;
    const pages = Math.ceil(tl.nKeys / KEYS_PER_PAGE);
    ui.bPrevPage.style.display = ui.bNextPage.style.display = !cap && st.cols === 'keys' && pages > 1 ? '' : 'none';
  }
  function renderList() {
    if (!ui) return;
    ui.listTitle.textContent = `REPORTS (${st.reports.length})`;
    ui.items.textContent = '';
    st.reports.forEach((r, i) => {
      const box = el('div', { class: `rep${r.id === st.openId ? ' open' : ''}` }); box.dataset.id = r.id;
      if (r.png) { const im = el('img'); im.src = r.png; im.style.width = '128px'; im.style.height = '144px'; box.append(im); }
      if (r.png3d) { const im = el('img'); im.src = r.png3d; im.style.width = '96px'; im.style.height = '108px'; box.append(im); }
      const txt = el('div', { class: 'txt' });
      txt.append(el('div', { text: `#${i + 1} ${M.reportTitle(r)}` }), el('div', { class: 'cap', text: `${r.id} · ${r.date.slice(0, 16).replace('T', ' ')} · ${r.team} ${r.kit} · IK ${r.ik ? 'on' : 'off'}` }));
      const ta = el('textarea'); ta.value = r.note || ''; ta.placeholder = 'note';
      ta.oninput = () => { r.note = ta.value; persist(); };
      const row = el('div', { class: 'row' });
      const bo = btn('OPEN', () => openReport(r.id)); bo.dataset.act = 'open';
      const bd = btn('DELETE', () => deleteReport(r.id)); bd.dataset.act = 'delete';
      row.append(bo, bd);
      txt.append(ta, row);
      box.append(txt);
      ui.items.append(box);
    });
  }

  /** Text box overlay (export: copy by hand on mobile; import: paste or load a file; help). */
  function overlay(mode, text = '', fileName = '') {
    document.getElementById('poses-overlay')?.remove();
    const box = el('div', { id: 'poses-overlay' });
    Object.assign(box.style, { position: 'fixed', inset: '0', zIndex: '60', background: '#000', display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px', font: '13px/1.35 monospace', color: '#f0f0f0' });
    const head = el('div', { text: mode === 'export' ? `EXPORT (${st.reports.length} reports): send this JSON or the downloaded ${fileName} to the developer` : mode === 'import' ? 'IMPORT: paste a pose report JSON (or a match capture), or load the file, then APPLY' : 'POSE INSPECTOR — HOW TO' });
    const ta = el('textarea'); ta.value = text; ta.spellcheck = false; ta.readOnly = mode === 'help';
    Object.assign(ta.style, { flex: '1', width: '100%', background: '#101010', color: '#f0f0f0', border: '1px solid #909090', font: '12px/1.3 monospace', padding: '6px' });
    const bar = el('div', { class: 'row' }); Object.assign(bar.style, { display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' });
    const status = el('span');
    const ob = (label, fn) => { const b = el('button', { text: label }); b.dataset.act = label.toLowerCase(); Object.assign(b.style, { font: 'bold 14px monospace', padding: '10px 16px', background: '#f00000', color: '#fff', border: '2px solid #fff' }); b.onclick = (e) => { e.stopPropagation(); fn(); }; bar.append(b); return b; };
    if (mode === 'export') {
      ob('COPY', () => { ta.focus(); ta.select(); const ok = () => { status.textContent = 'copied'; }; const fb = () => { try { document.execCommand('copy'); ok(); } catch { status.textContent = 'select the text and copy it by hand'; } }; try { navigator.clipboard.writeText(ta.value).then(ok, fb); } catch { fb(); } });
      ob('DOWNLOAD', () => { download(fileName || `su-poses-${stamp()}.json`, ta.value, 'application/json'); status.textContent = 'downloaded'; });
    } else if (mode === 'import') {
      const file = el('input', { type: 'file', accept: '.json,application/json' });
      file.onchange = async () => { const f = file.files?.[0]; if (f) ta.value = await f.text(); };
      bar.append(file);
      ob('APPLY', () => { const r = importText(ta.value); if (r.ok) box.remove(); else status.textContent = st.msg; });
    }
    ob('CLOSE', () => box.remove());
    bar.append(status);
    box.append(head, ta, bar);
    document.body.append(box);
    if (mode === 'import') ta.focus();
    return box;
  }

  const onKey = (e) => {
    const tg = e.target?.tagName;
    if (tg === 'TEXTAREA' || tg === 'INPUT' || tg === 'SELECT' || document.getElementById('poses-overlay')) return;
    if (e.key === 'ArrowLeft') { stepFrame(-1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { stepFrame(1); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { stepFacing(-1); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { stepFacing(1); e.preventDefault(); }
    else if (e.key === 'r' || e.key === 'R') report();
  };
  window.addEventListener('keydown', onKey);
  const onResize = () => { dirty.sheet = true; };
  window.addEventListener('resize', onResize);

  // ------------------------------------------------------------------ boot
  newRS();
  fillCaptures();
  if (Q.capture) loadCapture(Q.capture);
  if (Q.report && !openReport(Q.report)) note(`REPORT ${Q.report} NOT IN THIS BROWSER: IMPORT THE FILE`);
  renderList();
  renderNow();
  if (!st.msg) note(st.reports.length ? `${st.reports.length} saved report(s) below` : 'Tap a cell, look at it large, REPORT DEFECT with a note, EXPORT when done.');

  const api = {
    get renderer() { return RS?.r || null; }, ui, st, lib,
    state() {
      renderNow();
      const f = capFig();
      return { source: st.source, spec: { ...st.spec, look: { ...st.spec.look } }, key: detail?.posed?.key ?? null, capSel: st.capSel, capAngle: st.capAngle,
        capture: st.capture ? { id: st.capture.id, n: st.capture.figures.length } : null, figure: st.source === 'capture' && f ? { yawStep: f.yawStep, player: f.player || null } : null,
        reports: st.reports.length, cells: sheetCells.length, bbox: detail?.bbox || null, msg: st.msg, model: st.model, charModel: RS?.r.charModel ?? null, playerScale: PLAYER_SCALE, worldScale: WORLD_SCALE };
    },
    set(o = {}) {
      const { cols, evenN, page, zoom, refView, source, model, ...spec } = o;
      if (model) setModel(model);
      if (cols) { st.cols = cols; dirty.sheet = true; } if (evenN) { st.evenN = evenN; dirty.sheet = true; } if (page !== undefined) { st.page = page; dirty.sheet = true; }
      if (zoom) { st.zoom = zoom; dirty.detail = true; } if (refView) { st.refView = refView; dirty.detail = true; }
      if (source) setSource(source);
      if (Object.keys(spec).length) setSpec(spec, { fromAngle: 'angle_deg' in spec && !('yawStep' in spec) });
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
    cells: () => sheetCells.map((c) => ({ x: c.x, y: c.y, w: c.w, h: c.h, row: c.row, col: c.col })),
    posed: () => detail?.posed || null,
    step() {},
    render() { renderNow(); },
    dispose() {
      window.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize);
      ui.root.remove(); document.getElementById('poses-overlay')?.remove();
      const scr = document.getElementById('screen'); if (scr) scr.style.visibility = '';
      RS?.r.dispose();
    },
  };
  return api;
}

const HELP = `POSE INSPECTOR (index.html?scene=poses)

1. Pick a CLIP (top of the sheet). The sheet shows it in the 8 facings (rows 0 E … 7 NE)
   for every key frame (columns; ◀ keys / keys ▶ for long clips) through the real pixel renderer.
2. Tap a cell that looks wrong. DETAIL shows it large (×4/×6/×8) next to a smooth 3D
   reference of the SAME pose (drag it to orbit).
3. Fine-tune: ◀ frame / frame ▶, the facing buttons, the ANGLE slider (GAME = what the match
   draws: 8 steps with hysteresis; RAW = the exact angle), speed, team / kit, skin / hair / height,
   IK and ball.
4. Write what is wrong in the note and press REPORT DEFECT (or R). Repeat.
5. EXPORT JSON (copies + downloads + shows the text) and send the file to the developer.
   CONTACT SHEET PNG gives one picture of every report.
MATCH CAPTURE: start the game with ?debug=true, pause a match, CAPTURE POSES; the frame's
   figures open here one by one (MATCH CAPTURE button) with the same REPORT flow.
Developer: IMPORT the file, then OPEN each report to see exactly that case.`;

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
