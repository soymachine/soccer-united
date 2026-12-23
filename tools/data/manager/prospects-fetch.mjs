#!/usr/bin/env node
// prospects-fetch.mjs — U91: the real youngsters of the seasons after 1990 (tool side; everything it writes stays in
// the git-ignored data/manager-cache). Wikidata only: footballers born FROM..TO with an article in MIN or more
// languages (the name is the English article's title: many labels are only in 'mul'), their positions, height, country, clubs (P54 with dates and games) and national sides.
//   node tools/data/manager/prospects-fetch.mjs     → data/manager-cache/prospects/raw.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fetcher } from './fetch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CACHE = path.join(ROOT, 'data/manager-cache');
export const FROM = 1973, TO = 1984, MIN = 40;
const F = new Fetcher({ cacheDir: CACHE, log: console.log });
const id = (b) => b?.value?.split('/').pop() ?? null;
const rows = async (q) => { const j = await F.sparql(q); if (j.error) throw new Error(`SPARQL ${j.error}`); return j.results.bindings; };

const P = new Map();
for (let y = FROM; y <= TO; y++) {
  const R = await rows(`SELECT ?p ?n ?b ?l WHERE { ?p wdt:P106 wd:Q937857; wdt:P569 ?b; wikibase:sitelinks ?l. FILTER(?b >= "${y}-01-01T00:00:00Z"^^xsd:dateTime && ?b < "${y + 1}-01-01T00:00:00Z"^^xsd:dateTime && ?l >= ${MIN}) ?p wdt:P21 wd:Q6581097. ?a schema:about ?p; schema:isPartOf <https://en.wikipedia.org/>; schema:name ?n }`);
  for (const r of R) if (!P.has(id(r.p))) P.set(id(r.p), { qid: id(r.p), name: r.n.value.replace(/ \(.*\)$/, ''), birth: r.b.value.slice(0, 10), links: +r.l.value, pos: [], height: null, foot: null, nat: null, cit: [], clubs: [], nt: [] });
}
const ids = [...P.keys()], N = 150;
for (let i = 0; i < ids.length; i += N) {
  const V = ids.slice(i, i + N).map((x) => `wd:${x}`).join(' ');
  for (const r of await rows(`SELECT ?p ?pos ?h ?f ?s ?c WHERE { VALUES ?p {${V}} OPTIONAL{?p wdt:P413 ?po. ?po rdfs:label ?pos FILTER(lang(?pos)="en")} OPTIONAL{?p p:P2048/psn:P2048/wikibase:quantityAmount ?h} OPTIONAL{?p wdt:P552 ?fo. ?fo rdfs:label ?f FILTER(lang(?f)="en")} OPTIONAL{?p wdt:P1532 ?so. ?so rdfs:label ?s FILTER(lang(?s)="en")} OPTIONAL{?p wdt:P27 ?co. ?co rdfs:label ?c FILTER(lang(?c)="en")} }`)) {
    const p = P.get(id(r.p));
    if (r.pos && !p.pos.includes(r.pos.value)) p.pos.push(r.pos.value);
    if (r.h) p.height ??= Math.round(+r.h.value * 100);
    if (r.f) p.foot ??= r.f.value;
    if (r.s) p.nat ??= r.s.value;
    if (r.c && !p.cit.includes(r.c.value)) p.cit.push(r.c.value);
  }
  for (const r of await rows(`SELECT ?p ?t ?tl ?ty ?k ?s ?e ?m ?g WHERE { VALUES ?p {${V}} ?p p:P54 ?st. ?st ps:P54 ?t. ?t p:P31/ps:P31 ?ty. FILTER(?ty IN (wd:Q476028, wd:Q103229495, wd:Q6979593, wd:Q135408445)) OPTIONAL{?t rdfs:label ?t1 FILTER(lang(?t1)="en")} OPTIONAL{?t rdfs:label ?t2 FILTER(lang(?t2)="mul")} BIND(COALESCE(?t1,?t2) AS ?tl) OPTIONAL{?t wdt:P17 ?kk. ?kk rdfs:label ?k FILTER(lang(?k)="en")} OPTIONAL{?st pq:P580 ?s} OPTIONAL{?st pq:P582 ?e} OPTIONAL{?st pq:P1350 ?m} OPTIONAL{?st pq:P1351 ?g} }`)) {
    if (!r.tl) continue;
    const p = P.get(id(r.p)), x = { t: r.tl.value, from: r.s ? +r.s.value.slice(0, 4) : null, to: r.e ? +r.e.value.slice(0, 4) : null, games: r.m ? +r.m.value : null, goals: r.g ? +r.g.value : null };
    const L = ['Q476028', 'Q103229495'].includes(id(r.ty)) ? p.clubs : p.nt;
    if (L === p.clubs) x.k = r.k?.value ?? null;
    if (!L.some((q) => q.t === x.t && q.from === x.from)) L.push(x);
  }
}
for (const p of P.values()) p.clubs.sort((a, b) => (a.from ?? 9999) - (b.from ?? 9999));
fs.mkdirSync(path.join(CACHE, 'prospects'), { recursive: true });
fs.writeFileSync(path.join(CACHE, 'prospects/raw.json'), JSON.stringify([...P.values()], null, 1));
console.log(`${P.size} players`, F.stats);
