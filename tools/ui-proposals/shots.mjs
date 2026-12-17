#!/usr/bin/env node
// shots.mjs — PNG screenshots of every mockup frame → docs/design/ui-proposals/<id>.png
// node tools/ui-proposals/shots.mjs [port] (serves the repo itself)
import { spawn } from 'node:child_process'; import { createRequire } from 'node:module';
import path from 'node:path'; import fs from 'node:fs'; import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.join(ROOT, 'docs/design/ui-proposals'); fs.mkdirSync(OUT, { recursive: true });
const port = Number(process.argv[2] || 8765);
const srv = spawn('node', [path.join(ROOT, 'tools/qa/serve.mjs'), String(port)], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 600));
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 2100, height: 1200 } });
  const errs = []; page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`http://127.0.0.1:${port}/tools/ui-proposals/index.html?scale=1`);
  await page.waitForSelector('body[data-ready="1"]');
  const ids = await page.$$eval('canvas', (cs) => cs.map((c) => [c.id, c.width]));
  for (const [id, w] of ids) {
    const sc = w <= 480 ? 3 : 2;
    await page.goto(`http://127.0.0.1:${port}/tools/ui-proposals/index.html?frame=${id}&scale=${sc}`);
    await page.waitForSelector('body[data-ready="1"]');
    await (await page.$('canvas')).screenshot({ path: path.join(OUT, `${id}.png`) });
    console.log(id, `×${sc}`);
  }
  if (errs.length) console.log('console:', errs.join('\n'));
} finally { await browser.close(); srv.kill(); }
