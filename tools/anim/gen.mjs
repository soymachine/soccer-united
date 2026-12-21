#!/usr/bin/env node
// gen.mjs — animation reference video from a locked first frame (SYNTHESIS §6.5 / §7.2).
// Wraps tools/fal/fal.mjs (ledgered, budget-capped). Output: assets/gen/anim/<clip>/<take>.mp4
// plus <take>.json (fal meta) and a line in assets/gen/anim/<clip>/takes.jsonl.
//
//   node tools/anim/gen.mjs --clip V2_run --take t1 --image ref/locked/I4s_firstframe_side.png \
//        --prompt "..." [--model hailuo02|hailuo02-768|seedance-fast|seedance-fast-720|kling21|kling25] [--dur 6] [--dry]
//
// The standard framing suffix (locked camera / tracking, plain grey, full body) is appended
// unless --no-suffix. Never re-run a take label that already has a ledger entry (fal.mjs records
// every submit; ambiguous jobs must not be resubmitted).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FAL = path.join(ROOT, 'tools', 'fal', 'fal.mjs');

// Prices checked 2026-12-06 with `fal.mjs info` (update if llms.txt changes).
const MODELS = {
  'hailuo02':        { ep: 'fal-ai/minimax/hailuo-02/standard/image-to-video', est: d => 0.017 * d + 0.002,
                       input: (p, d) => ({ prompt: p, duration: String(d), resolution: '512P', prompt_optimizer: false }), durs: [6, 10] },
  'hailuo02-768':    { ep: 'fal-ai/minimax/hailuo-02/standard/image-to-video', est: d => 0.045 * d,
                       input: (p, d) => ({ prompt: p, duration: String(d), resolution: '768P', prompt_optimizer: false }), durs: [6, 10] },
  // Seedance 1 pro fast: $1 per 1M video tokens, tokens = w*h*24*dur/1024
  'seedance-fast':   { ep: 'fal-ai/bytedance/seedance/v1/pro/fast/image-to-video', est: d => 864 * 480 * 24 * d / 1024 / 1e6 + 0.005,
                       input: (p, d) => ({ prompt: p, duration: String(d), resolution: '480p', aspect_ratio: '16:9', camera_fixed: CAMFIXED }), durs: [2,3,4,5,6,7,8,9,10,11,12] },
  'seedance-fast-720': { ep: 'fal-ai/bytedance/seedance/v1/pro/fast/image-to-video', est: d => 1280 * 720 * 24 * d / 1024 / 1e6 + 0.005,
                       input: (p, d) => ({ prompt: p, duration: String(d), resolution: '720p', aspect_ratio: '16:9', camera_fixed: CAMFIXED }), durs: [2,3,4,5,6,7,8,9,10,11,12] },
  'kling25':         { ep: 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video', est: d => d <= 5 ? 0.35 : 0.70,   // U58: $0.35 / 5 s (fal.mjs info 2026-12-21)
                       input: (p, d) => ({ prompt: p, duration: String(d <= 5 ? 5 : 10) }), durs: [5, 10] },
  'kling21':         { ep: 'fal-ai/kling-video/v2.1/standard/image-to-video', est: d => d <= 5 ? 0.28 : 0.56,
                       input: (p, d) => ({ prompt: p, duration: String(d <= 5 ? 5 : 10) }), durs: [5, 10] },
};

export const SUFFIX = {
  track: ' The camera tracks sideways at exactly the same speed as the character, so he stays centred in the frame the whole time. Orthographic-looking long lens, camera height at the hips, no zoom, no cuts. Full body always in frame including both feet. Plain flat light-grey studio background with no floor texture, no props, even soft lighting. Same character, same proportions and same plain kit as the first frame.',
  fixed: ' Locked-off static camera, orthographic-looking long lens, no zoom, no pan, no cuts. Full body always in frame including both feet. Plain flat light-grey studio background, no props, even soft lighting. Same character, same proportions and same plain kit as the first frame.',
};

function args(a) { const o = {}; for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) { const k = a[i].slice(2); o[k] = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true; } return o; }

const o = args(process.argv.slice(2));
if (!o.clip || !o.take || !o.image || !(o.prompt || o['prompt-file'])) {
  console.error('usage: gen.mjs --clip <name> --take <label> --image <locked first frame> --prompt "<motion>" [--camera track|fixed] [--model hailuo02] [--dur 6] [--dry]');
  process.exit(2);
}
var CAMFIXED = (o.camera || 'track') === 'fixed';   // seedance camera_fixed follows --camera (was always false)
const m = MODELS[o.model || 'hailuo02'];
if (!m) { console.error('unknown model; one of ' + Object.keys(MODELS).join(', ')); process.exit(2); }
const dur = Number(o.dur || 6);
if (!m.durs.includes(dur)) { console.error(`duration ${dur} not offered; use ${m.durs}`); process.exit(2); }
if (!/^ref\/locked\/|^assets\/gen\//.test(path.relative(ROOT, path.resolve(o.image)))) console.warn('warning: first frame should come from ref/locked/');
let prompt = o.prompt || fs.readFileSync(o['prompt-file'], 'utf8').trim();
if (!o['no-suffix']) prompt += SUFFIX[o.camera || 'track'];
const outDir = path.join(ROOT, 'assets', 'gen', 'anim', o.clip);
const label = `${o.clip}_${o.take}`;
const ledger = path.join(ROOT, 'docs', 'tracking', 'fal-ledger.jsonl');
if (fs.existsSync(ledger) && fs.readFileSync(ledger, 'utf8').includes(`"label":"${label}"`)) {
  console.error(`take ${label} already in the ledger: pick a new --take (never resubmit)`); process.exit(3);
}
const est = +m.est(dur).toFixed(3);
const input = m.input(prompt, dur);
console.error(`${m.ep} dur=${dur}s est=$${est}\nprompt: ${prompt}`);
if (o.dry) process.exit(0);
fs.mkdirSync(outDir, { recursive: true });
const r = spawnSync(process.execPath, [FAL, 'run', m.ep, '--input', JSON.stringify(input), '--image', `image_url=${o.image}`,
  '--est', String(est), '--label', label, '--out', outDir, '--timeout', '1500'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'inherit'] });
const out = r.stdout.toString();
process.stdout.write(out);
fs.appendFileSync(path.join(outDir, 'takes.jsonl'), JSON.stringify({ ts: new Date().toISOString(), take: o.take, label, model: o.model || 'hailuo02', endpoint: m.ep, dur, est, image: path.relative(ROOT, path.resolve(o.image)), prompt, status: r.status, result: out.trim() }) + '\n');
process.exit(r.status ?? 1);
