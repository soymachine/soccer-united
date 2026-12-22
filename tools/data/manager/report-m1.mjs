#!/usr/bin/env node
// report-m1.mjs — U17/M1 coverage tables (markdown, Spanish headers) from data/manager-cache/build/<year>-report.json.
// Prints only shipped club names and counts (no real names).
//   node tools/data/manager/report-m1.mjs [--year 1990]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const i = process.argv.indexOf('--year');
const year = i > 0 ? +process.argv[i + 1] : 1990;
const rep = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager-cache/build', `${year}-report.json`), 'utf8'));
const NAMES = { eng1: 'Inglaterra', esp1: 'España', ita1: 'Italia', ger1: 'Alemania (RFA)', fra1: 'Francia', eng2: 'Inglaterra, segunda', esp2: 'España, segunda', ita2: 'Italia, segunda', ger2: 'Alemania (RFA), segunda' };
const SRC = ['season', 'article', 'native', 'wikidata'];

const summary = [];
for (const lg of Object.keys(NAMES)) {
  const rs = rep.filter((r) => r.league === lg);
  if (!rs.length) continue;
  console.log(`\n### ${NAMES[lg]} (${lg})\n`);
  console.log('| Pos. | Club (nombre en el juego) | Reales seguros | Reales de borde | Generados | Total | Porteros | Origen (temp./art. inglés/art. nativo/wikidata) | Fallos antes de rellenar |');
  console.log('|---|---|---|---|---|---|---|---|---|');
  for (const r of rs) {
    const s = r.sources ?? {};
    const sure = SRC.reduce((a, k) => a + (s[k] ?? 0), 0);
    const edge = r.edgeUsed ?? 0;
    const mix = SRC.map((k) => (s[k] ?? 0) + (s[`${k}-edge`] ?? 0)).join('/');
    console.log(`| ${r.finalPos ?? ''} | ${r.name} | ${sure} | ${edge} | ${r.generated} | ${r.real + r.generated} | ${r.after.counts.GK} | ${mix} | ${r.before.issues.join('; ') || '—'} |`);
  }
  const real = rs.reduce((a, r) => a + r.real, 0), gen = rs.reduce((a, r) => a + r.generated, 0);
  const sureAll = rs.reduce((a, r) => a + SRC.reduce((b, k) => b + (r.sources?.[k] ?? 0), 0), 0);
  summary.push({ lg, clubs: rs.length, real, sure: sureAll, gen, failBefore: rs.filter((r) => r.before.issues.length).length,
    sureBelow18: rs.filter((r) => r.before.counts.total < 18).length, failAfter: rs.filter((r) => !r.after.ok).length });
}
console.log('\n### Resumen\n');
console.log('| Liga | Clubes | Jugadores/club | Reales (seguros + borde) | % reales | Generados | Clubes que fallaban la validación solo con seguros | Clubes con < 18 seguros | Fallan después |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const s of summary) {
  console.log(`| ${NAMES[s.lg]} | ${s.clubs} | ${((s.real + s.gen) / s.clubs).toFixed(1)} | ${s.real} (${s.sure} + ${s.real - s.sure}) | ${(100 * s.real / (s.real + s.gen)).toFixed(0)} % | ${s.gen} | ${s.failBefore} | ${s.sureBelow18} | ${s.failAfter} |`);
}
