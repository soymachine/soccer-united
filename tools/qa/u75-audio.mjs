#!/usr/bin/env node
// u75-audio.mjs — render the voices of the stands and the menu tune offline: peak, rms, and the crowd bed beside them.
//   node tools/qa/u75-audio.mjs [--out dir]   (writes a WAV each when --out is given)
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs, startServer, launchBrowser } from './lib/harness.mjs';
const a = parseArgs(), srv = await startServer(), browser = await launchBrowser();
const page = await browser.newPage();
await page.goto(`${srv.url}/index.html?scene=blank`);
const res = await page.evaluate(async () => {
  const { makeNoise, makePinkNoise } = await import('/src/engine/audio/synth.js');
  const { CHANTS } = await import('/src/engine/audio/chant.js'), { createMusic } = await import('/src/engine/audio/music.js'), { createCrowd } = await import('/src/engine/audio/crowd.js');
  const R = 22050, out = {};
  const run = async (name, s, f) => {
    const ac = new OfflineAudioContext(1, R * s, R); f(ac, ac.destination, makeNoise(ac, 2));
    const d = (await ac.startRendering()).getChannelData(0); let p = 0, e = 0; for (const v of d) { p = Math.max(p, Math.abs(v)); e += v * v; }
    out[name] = { peak: +p.toFixed(3), rms: +Math.sqrt(e / d.length).toFixed(4), pcm: Array.from(d, (v) => Math.round(v * 9999) / 9999) };
  };
  for (let k = 0; k < 3; k++) await run('sing' + k, 8, (ac, o, n) => CHANTS.sing(ac, o, 0, k, n));
  await run('clap', 5, (ac, o, n) => CHANTS.clap(ac, o, 0, 12, n));
  await run('jeer', 3, (ac, o, n) => CHANTS.jeer(ac, o, 0, 0.6, n));
  await run('gasp', 2, (ac, o, n) => CHANTS.gasp(ac, o, 0, 0.8, n));
  await run('bed', 4, (ac, o) => { createCrowd(ac, o, makePinkNoise(ac, 4)).setLevel(0.3); });
  await run('music', 34, (ac, o, n) => { const m = createMusic({ get currentTime() { return t; }, createGain: () => ac.createGain(), createBiquadFilter: () => ac.createBiquadFilter(), createOscillator: () => ac.createOscillator(), createBufferSource: () => ac.createBufferSource() }, o, n); let t = 0; m.play(true); for (; t < 33.5; t += 0.2) m.tick(); });
  return out;
});
for (const [k, v] of Object.entries(res)) {
  console.log(k, 'peak', v.peak, 'rms', v.rms);
  if (!a.out) continue;
  const n = v.pcm.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  v.pcm.forEach((x, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(x * 32767))), 44 + i * 2));
  fs.mkdirSync(a.out, { recursive: true }); fs.writeFileSync(path.join(a.out, `${k}.wav`), b);
}
await browser.close(); await srv.close?.();
process.exit(0);
