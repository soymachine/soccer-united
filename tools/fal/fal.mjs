#!/usr/bin/env node
// Zero-dependency fal.ai queue client for generating reference art / video.
// Server/tooling side only: reads FAL_KEY from the project .env, never prints it.
//
// Usage:
//   node tools/fal/fal.mjs info <endpoint-id>                 # print model llms.txt (schema + price)
//   node tools/fal/fal.mjs run <endpoint-id> \
//        --input '{"prompt":"..."}' | --input-file in.json \
//        [--image image_url=path.png] [--images image_urls=a.png,b.png] \
//        --est <usd> --label <short-name> --out <dir>
//   node tools/fal/fal.mjs ledger                              # spend summary
//
// Every run is appended to docs/tracking/fal-ledger.jsonl with its estimated
// cost. Runs are refused once the estimated total would exceed FAL_BUDGET_USD
// (default 30). Outputs hosted on fal media hosts are downloaded into --out.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const LEDGER = path.join(ROOT, 'docs', 'tracking', 'fal-ledger.jsonl');
const BUDGET = Number(process.env.FAL_BUDGET_USD || 30);

// Node's fetch only honours HTTPS_PROXY with NODE_USE_ENV_PROXY=1: re-exec once.
if (process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY !== '1') {
  const r = spawnSync(process.execPath, ['--no-warnings', ...process.argv.slice(1)], {
    stdio: 'inherit', env: { ...process.env, NODE_USE_ENV_PROXY: '1' },
  });
  process.exit(r.status ?? 1);
}

function loadKey() {
  if (process.env.FAL_KEY) return process.env.FAL_KEY;
  const envFile = path.join(ROOT, '.env');
  if (!fs.existsSync(envFile)) throw new Error('FAL_KEY absent: no .env');
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*FAL_KEY\s*=\s*(.*)\s*$/);
    if (m) return m[1].replace(/^['"]|['"]$/g, '');
  }
  throw new Error('FAL_KEY absent from .env');
}

function args(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      if (o[k] !== undefined) o[k] = [].concat(o[k], v); else o[k] = v;
    } else o._.push(a);
  }
  return o;
}

function ledgerEntries() {
  if (!fs.existsSync(LEDGER)) return [];
  return fs.readFileSync(LEDGER, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}
// One billable job = one request_id. Each job logs a 'submitted' and a 'completed'
// row; count each request_id once (rows without one, e.g. failed submits, add est_usd 0).
function spent() {
  const seen = new Map();
  for (const e of ledgerEntries()) {
    if (e.status === 'refused') continue;
    const k = e.request_id || `${e.ts}:${e.label}`;
    seen.set(k, Math.max(seen.get(k) || 0, e.est_usd || 0));
  }
  let s = 0; for (const v of seen.values()) s += v; return s;
}
function appendLedger(e) {
  fs.mkdirSync(path.dirname(LEDGER), { recursive: true });
  fs.appendFileSync(LEDGER, JSON.stringify(e) + '\n');
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.mp4': 'video/mp4' };
function dataUri(p) {
  const buf = fs.readFileSync(p);
  return `data:${MIME[path.extname(p).toLowerCase()] || 'application/octet-stream'};base64,${buf.toString('base64')}`;
}

const FAL_ORIGINS = ['https://queue.fal.run', 'https://fal.run'];
const MEDIA_HOST = /^https:\/\/([a-z0-9-]+\.)*fal\.media\//;
function assertFalOrigin(u) {
  if (!FAL_ORIGINS.some(o => u.startsWith(o + '/'))) throw new Error('refusing non-fal URL from queue response');
}

function collectUrls(x, out = []) {
  if (typeof x === 'string' && MEDIA_HOST.test(x)) out.push(x);
  else if (Array.isArray(x)) x.forEach(v => collectUrls(v, out));
  else if (x && typeof x === 'object') Object.values(x).forEach(v => collectUrls(v, out));
  return out;
}

async function run(endpoint, o) {
  if (!o.est || !o.label || !o.out) throw new Error('run needs --est <usd> --label <name> --out <dir>');
  const est = Number(o.est);
  const already = spent();
  if (already + est > BUDGET) {
    appendLedger({ ts: new Date().toISOString(), endpoint, label: o.label, est_usd: est, status: 'refused', reason: `budget ${BUDGET} exceeded (spent ${already.toFixed(2)})` });
    throw new Error(`Budget cap: estimated spend ${already.toFixed(2)} + ${est} > FAL_BUDGET_USD ${BUDGET}`);
  }
  let input = o['input-file'] ? JSON.parse(fs.readFileSync(o['input-file'], 'utf8')) : JSON.parse(o.input || '{}');
  for (const spec of [].concat(o.image || [])) {
    const [k, p] = spec.split('='); input[k] = dataUri(p);
  }
  for (const spec of [].concat(o.images || [])) {
    const [k, ps] = spec.split('='); input[k] = ps.split(',').map(dataUri);
  }
  const key = loadKey();
  const headers = { Authorization: `Key ${key}`, 'Content-Type': 'application/json' };
  const t0 = Date.now();
  const sub = await fetch(`https://queue.fal.run/${endpoint}`, { method: 'POST', headers, body: JSON.stringify(input) });
  const subBody = await sub.json().catch(() => ({}));
  if (!sub.ok) {
    appendLedger({ ts: new Date().toISOString(), endpoint, label: o.label, est_usd: 0, status: `submit_http_${sub.status}`, detail: subBody });
    throw new Error(`submit failed HTTP ${sub.status}: ${JSON.stringify(subBody).slice(0, 500)}`);
  }
  const { request_id, status_url, response_url } = subBody;
  assertFalOrigin(status_url); assertFalOrigin(response_url);
  // A submitted job is billable: record it immediately, never resubmit on ambiguity.
  appendLedger({ ts: new Date().toISOString(), endpoint, label: o.label, est_usd: est, status: 'submitted', request_id });
  process.stderr.write(`submitted ${endpoint} request_id=${request_id}\n`);
  let st;
  const deadline = Date.now() + Number(o.timeout || 900) * 1000;
  for (;;) {
    const r = await fetch(status_url, { headers });
    st = await r.json().catch(() => ({}));
    if (st.status === 'COMPLETED') break;
    if (Date.now() > deadline) throw new Error(`timeout waiting; request_id=${request_id} (do not resubmit; fetch later)`);
    await new Promise(res => setTimeout(res, 3000));
  }
  const res = await fetch(response_url, { headers });
  const out = await res.json();
  if (!res.ok) throw new Error(`result HTTP ${res.status}: ${JSON.stringify(out).slice(0, 500)}`);
  fs.mkdirSync(o.out, { recursive: true });
  const files = [];
  const urls = collectUrls(out);
  for (let i = 0; i < urls.length; i++) {
    const u = urls[i];
    const ext = path.extname(new URL(u).pathname) || '.bin';
    const f = path.join(o.out, `${o.label}${urls.length > 1 ? '_' + i : ''}${ext}`);
    const r = await fetch(u);
    fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
    files.push(path.relative(ROOT, f));
  }
  const meta = { endpoint, label: o.label, request_id, input: redactInput(input), output: out, files, seconds: (Date.now() - t0) / 1000 };
  fs.writeFileSync(path.join(o.out, `${o.label}.json`), JSON.stringify(meta, null, 2));
  appendLedger({ ts: new Date().toISOString(), endpoint, label: o.label, est_usd: est, status: 'completed', request_id, files });
  console.log(JSON.stringify({ request_id, files, spent_est_usd: +(already + est).toFixed(3), budget_usd: BUDGET }));
}

function redactInput(input) {
  const c = {};
  for (const [k, v] of Object.entries(input)) {
    c[k] = typeof v === 'string' && v.startsWith('data:') ? `<data-uri ${v.length}b>` : Array.isArray(v) ? v.map(x => typeof x === 'string' && x.startsWith('data:') ? '<data-uri>' : x) : v;
  }
  return c;
}

async function info(endpoint) {
  const r = await fetch(`https://fal.ai/models/${endpoint}/llms.txt`);
  console.log(await r.text());
}

const o = args(process.argv.slice(2));
const [cmd, endpoint] = o._;
try {
  if (cmd === 'info') await info(endpoint);
  else if (cmd === 'run') await run(endpoint, o);
  else if (cmd === 'ledger') {
    const es = ledgerEntries();
    console.log(JSON.stringify({ runs: new Set(es.filter(e => e.request_id).map(e => e.request_id)).size, spent_est_usd: +spent().toFixed(3), budget_usd: BUDGET }, null, 2));
  } else { console.error('usage: fal.mjs info|run|ledger ...'); process.exit(2); }
} catch (e) { console.error('fal.mjs error:', e.message); process.exit(1); }
