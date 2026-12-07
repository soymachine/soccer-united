#!/usr/bin/env node
// audio-render.mjs — render the procedural sounds of src/engine/audio offline
// (OfflineAudioContext in headless Chromium) to WAV files and report their
// levels, so the synth can be checked (and listened to) without a speaker:
// every voice must be audible (peak > 0.05) and not clip (peak ≤ 1), and the
// crowd must swell / roar above its bed.
//
//   node tools/qa/audio-render.mjs [--out dir]
//
// Output (default docs/tracking/rounds/B3/S7-camera-audio-replay/audio/):
//   <voice>.wav (mono 44.1 kHz 16-bit), crowd_sequence.wav (bed 0.15 → attack 0.8 → roar → ooh),
//   audio.json { voice: { peak, rms, dur_s } , crowd: { bedRms, attackRms, roarRms } }.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const a = parseArgs();
const out = ensureDir(path.resolve(ROOT, a.out || 'docs/tracking/rounds/B3/S7-camera-audio-replay/audio'));

function wav(samples, rate = 44100) {
  const n = samples.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i] * 32767))), 44 + i * 2);
  return b;
}

const srv = await startServer();
const browser = await launchBrowser();
const report = { voices: {}, crowd: null, errors: [] };
try {
  const page = await browser.newPage();
  await page.goto(`${srv.url}/__blank`).catch(() => {});
  await page.goto(`${srv.url}/index.html?scene=blank`);
  const res = await page.evaluate(async () => {
    const { VOICES, makeNoise, makePinkNoise } = await import('/src/engine/audio/synth.js');
    const { createCrowd } = await import('/src/engine/audio/crowd.js');
    const R = 44100, outv = {};
    const cases = [['kick', 0.2], ['kick', 1], ['header', 0.6], ['throw', 0.5], ['bounce', 0.6], ['post', 0.8, 0], ['post', 0.8, 1], ['net', 0.7], ['tackle', 1], ['catch', 0.8],
      ['whistle', 0, 'foul'], ['whistle', 0, 'goal'], ['whistle', 0, 'end'], ['blip', 0, 'move'], ['blip', 0, 'ok'], ['blip', 0, 'back'], ['rewind', 0.5]];
    for (const [name, x, y] of cases) {
      const ac = new OfflineAudioContext(1, R * 2.2, R);
      VOICES[name](ac, ac.destination, 0.01, x, y, makeNoise(ac, 2));
      const buf = await ac.startRendering(), d = buf.getChannelData(0);
      let peak = 0, ss = 0, last = 0;
      for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; ss += d[i] * d[i]; if (v > 1e-3) last = i; }
      const key = name + (y !== undefined ? `_${y}` : x !== undefined && name === 'kick' ? `_${x}` : '');
      outv[key] = { peak, rms: Math.sqrt(ss / Math.max(1, last)), dur_s: last / R, samples: Array.from(d.subarray(0, last + 2000)) };
    }
    // crowd: bed 0.15 for 2 s, attack 0.8 for 2 s, roar at 4 s, ooh at 8 s
    const ac = new OfflineAudioContext(1, R * 10, R);
    const cr = createCrowd(ac, ac.destination, makePinkNoise(ac, 4));
    cr.setLevel(0.15);
    ac.suspend(2).then(() => { cr.setLevel(0.8); ac.resume(); });
    ac.suspend(4).then(() => { cr.setLevel(0.9); cr.roar(); ac.resume(); });
    ac.suspend(8).then(() => { cr.setLevel(0.2); cr.ooh(); ac.resume(); });
    const buf = await ac.startRendering(), d = buf.getChannelData(0);
    const rms = (t0, t1) => { let s = 0; for (let i = Math.floor(t0 * R); i < Math.floor(t1 * R); i++) s += d[i] * d[i]; return Math.sqrt(s / ((t1 - t0) * R)); };
    let peak = 0; for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
    return { voices: outv, crowd: { bedRms: rms(1, 2), attackRms: rms(3, 4), roarRms: rms(4.5, 5.5), oohRms: rms(8.2, 8.6), peak, samples: Array.from(d) } };
  });
  for (const [k, v] of Object.entries(res.voices)) {
    fs.writeFileSync(path.join(out, `${k}.wav`), wav(v.samples));
    report.voices[k] = { peak: +v.peak.toFixed(3), rms: +v.rms.toFixed(4), dur_s: +v.dur_s.toFixed(2) };
    if (!(v.peak > 0.05 && v.peak <= 1)) report.errors.push(`${k}: peak ${v.peak}`);
  }
  fs.writeFileSync(path.join(out, 'crowd_sequence.wav'), wav(res.crowd.samples));
  const c = res.crowd;
  report.crowd = { bedRms: +c.bedRms.toFixed(4), attackRms: +c.attackRms.toFixed(4), roarRms: +c.roarRms.toFixed(4), oohRms: +c.oohRms.toFixed(4), peak: +c.peak.toFixed(3) };
  if (!(c.attackRms > 1.5 * c.bedRms && c.roarRms > c.attackRms && c.peak <= 1)) report.errors.push('crowd levels');
} catch (e) { report.errors.push(String(e && e.stack || e)); }
finally { await browser.close(); await srv.close(); }
fs.writeFileSync(path.join(out, 'audio.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report, null, 1), '\n→', rel(out));
process.exit(report.errors.length ? 1 : 0);
