#!/usr/bin/env node
// pose.mjs — per-frame pose for a clip take (SYNTHESIS §6.5 step "pose").
//   node tools/anim/pose.mjs <clipdir> --frames 35-57[:step] [--model sam3d|dwpose] [--par 4] [--dry]
// <clipdir> = assets/gen/anim/<clip>/<take> (made by frames.sh: frames/ + masks/).
// sam3d (default): fal-ai/sam-3/3d-body with our own figure mask as mask_url (its person detector does
//   not fire on the vinyl-toy character without one). Returns 70 named 2D + 3D keypoints per frame
//   ($0.02/frame, checked 2026-12-06). Raw replies -> <clipdir>/pose_s3d/, merged -> <clipdir>/kp.json
// dwpose: fal-ai/dwpose body-pose render ($0.0006/compute-s) -> <clipdir>/pose_dw/*.png, then run
//   tools/anim/parse_pose.py --dir <clipdir>/pose_dw  (colour-coded skeleton -> COCO-18 2D).
// Frames already posed are skipped, so a run can be extended without paying twice.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAL = path.join(ROOT, 'tools', 'fal', 'fal.mjs');
const MODELS = {
  sam3d: { ep: 'fal-ai/sam-3/3d-body', est: 0.02, dir: 'pose_s3d',
    input: { export_meshes: false, include_3d_keypoints: false, include_mhr_params: false }, mask: true },
  dwpose: { ep: 'fal-ai/dwpose', est: 0.003, dir: 'pose_dw', input: { draw_mode: 'body-pose' }, mask: false },
};
function args(a) { const o = { _: [] }; for (let i = 0; i < a.length; i++) { if (a[i].startsWith('--')) { const k = a[i].slice(2); o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; } else o._.push(a[i]); } return o; }
const o = args(process.argv.slice(2));
const clip = o._[0];
if (!clip || !o.frames) { console.error('usage: pose.mjs <clipdir> --frames a-b[:step][,c,...] [--model sam3d|dwpose] [--par 4] [--dry]'); process.exit(2); }
const m = MODELS[o.model || 'sam3d'];
const list = [];
for (const part of String(o.frames).split(',')) {
  const [rng, st] = part.split(':'); const [a, b] = rng.split('-').map(Number);
  for (let f = a; f <= (b ?? a); f += Number(st || 1)) list.push(f);
}
const tag = path.relative(path.join(ROOT, 'assets', 'gen', 'anim'), path.resolve(clip)).replace(/[\/]/g, '_');
const outDir = path.join(clip, m.dir);
fs.mkdirSync(outDir, { recursive: true });
const name = f => `f${String(f).padStart(3, '0')}`;
const todo = list.filter(f => !fs.existsSync(path.join(outDir, `${tag}_${name(f)}.json`)));
console.error(`${m.ep}: ${list.length} frames, ${todo.length} to run, est $${(todo.length * m.est).toFixed(3)}`);
if (o.dry) process.exit(0);
let i = 0, fails = [];
async function worker() {
  while (i < todo.length) {
    const f = todo[i++];
    const fr = path.join(clip, 'frames', name(f) + '.png');
    if (!fs.existsSync(fr)) { fails.push(f); continue; }
    const a = [FAL, 'run', m.ep, '--input', JSON.stringify(m.input), '--image', `image_url=${fr}`,
      '--est', String(m.est), '--label', `${tag}_${name(f)}`, '--out', outDir];
    if (m.mask) a.push('--image', `mask_url=${path.join(clip, 'masks', name(f) + '.png')}`);
    await new Promise(res => {
      const p = spawn(process.execPath, a, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
      let err = ''; p.stderr.on('data', d => err += d);
      p.on('close', c => {
        // the GLB mesh (~0.5 MB/frame) is not used: keypoints are in the JSON, the overlay JPG stays for review
        for (const fn of fs.readdirSync(outDir)) if (fn.startsWith(`${tag}_${name(f)}`) && fn.endsWith('.glb')) fs.rmSync(path.join(outDir, fn));
        if (c) { fails.push(f); console.error(`frame ${f} failed: ${err.trim().split('\n').pop()}`); } else console.error(`frame ${f} ok`); res(); });
    });
  }
}
await Promise.all(Array.from({ length: Number(o.par || 4) }, worker));
if (m === MODELS.sam3d) {
  // merge -> kp.json : { names, frames: { f: { kp2d: [[x,y]...70], kp3d: [[x,y,z]...70], cam_t, focal } } }
  const out = { source: 'sam-3/3d-body', names: null, frames: {} };
  for (const fn of fs.readdirSync(outDir).filter(x => x.endsWith('.json')).sort()) {
    const j = JSON.parse(fs.readFileSync(path.join(outDir, fn), 'utf8'));
    const md = j.output?.metadata; if (!md?.people?.length) continue;
    out.names = md.keypoint_names;
    const p = md.people[0];
    const f = Number(fn.match(/_f(\d+)\.json$/)[1]);
    out.frames[f] = { kp2d: p.keypoints_2d, kp3d: p.keypoints_3d, cam_t: p.pred_cam_t, focal: p.focal_length, bbox: p.bbox };
  }
  fs.writeFileSync(path.join(clip, 'kp.json'), JSON.stringify(out));
  console.error(`merged ${Object.keys(out.frames).length} frames -> ${path.join(clip, 'kp.json')}`);
}
if (fails.length) { console.error(`FAILED frames (not retried automatically; check the ledger before re-running): ${fails}`); process.exit(1); }
