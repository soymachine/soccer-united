#!/usr/bin/env node
// probe-sitelinks.mjs — how many players Wikidata places at each club in a season (P54 with dates),
// and which Wikipedias have an article on them (en / fr only / none). Measures what a French-Wikipedia
// pass could add. Needs a probe output first (club article titles).
//   node tools/data/manager/probe-sitelinks.mjs fra1-1990
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fetcher } from './fetch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CACHE = path.join(ROOT, 'data/manager-cache');
const lit = (t) => `"${String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"@en`;

export function sitelinkQuery(clubTitle, year) {
  return `SELECT ?player (SAMPLE(?en) AS ?enT) (SAMPLE(?fr) AS ?frT) (MIN(?sure) AS ?minSure) WHERE {
  ?ca schema:name ${lit(clubTitle)} ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?club .
  ?player p:P54 ?st . ?st ps:P54 ?club ; pq:P580 ?s ; pq:P582 ?e .
  FILTER(YEAR(?s) <= ${year + 1} && YEAR(?e) >= ${year})
  BIND(IF(YEAR(?s) <= ${year} && YEAR(?e) >= ${year + 1}, 0, 1) AS ?sure)
  OPTIONAL { ?ea schema:about ?player ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?en }
  OPTIONAL { ?fa schema:about ?player ; schema:isPartOf <https://fr.wikipedia.org/> ; schema:name ?fr }
} GROUP BY ?player`;
}

async function main() {
  const name = process.argv[2];
  const probe = JSON.parse(fs.readFileSync(path.join(CACHE, 'probe', `${name}.json`), 'utf8'));
  const F = new Fetcher({ cacheDir: CACHE, log: console.log });
  const out = [];
  for (const c of probe.clubs) {
    const j = await F.sparql(sitelinkQuery(c.articleTitle ?? c.title, probe.year));
    const rows = j?.results?.bindings ?? [];
    const r = { name: c.name, total: rows.length, en: 0, frOnly: 0, none: 0, frOnlySure: 0 };
    for (const b of rows) {
      if (b.enT) r.en++;
      else if (b.frT) { r.frOnly++; if (b.minSure?.value === '0') r.frOnlySure++; } else r.none++;
    }
    out.push(r);
    console.log(`  ${c.name}: ${r.total} (en ${r.en}, fr only ${r.frOnly}, none ${r.none})`);
  }
  fs.writeFileSync(path.join(CACHE, 'probe', `${name}-sitelinks.json`), JSON.stringify({ name, clubs: out, stats: F.stats }, null, 1));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main().catch((e) => { console.error(e); process.exit(1); });
