// wikidata.mjs — SPARQL query builders and result parsers (query.wikidata.org).
// The MediaWiki action API is rate-limited hard from this environment; the SPARQL endpoint answers
// batches of 50 enwiki titles in one request, so we use it for P569 (birth), P2048 (height),
// P552 (handedness/footedness), P413 (position), P1532 (country for sport), and P54 (member of sports team) to list
// candidate players of a club in a season.

const lit = (t, lang = 'en') => `"${String(t).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"@${lang}`;

/** Facts for enwiki article titles. One row per (title, value) combination; merge with parseFacts. */
export function factsQuery(titles, lang = 'en') {
  return `SELECT ?t ?item ?dob ?hAmt ?hUnit ?footLabel ?posLabel ?natLabel WHERE {
  VALUES ?t { ${titles.map((t) => lit(t, lang)).join(' ')} }
  ?a schema:name ?t ; schema:isPartOf <https://${lang}.wikipedia.org/> ; schema:about ?item .
  OPTIONAL { ?item wdt:P569 ?dob }
  OPTIONAL { ?item p:P2048/psv:P2048 [ wikibase:quantityAmount ?hAmt ; wikibase:quantityUnit ?hUnit ] }
  OPTIONAL { ?item wdt:P552 ?foot . ?foot rdfs:label ?footLabel FILTER(lang(?footLabel)="en") }
  OPTIONAL { ?item wdt:P413 ?pos . ?pos rdfs:label ?posLabel FILTER(lang(?posLabel)="en") }
  OPTIONAL { ?item wdt:P1532 ?nat . ?nat rdfs:label ?natLabel FILTER(lang(?natLabel)="en") }
}`;
}

const UNIT_CM = { Q174728: 1, Q11573: 100, Q3710: 30.48, Q218593: 2.54 };

/** SPARQL JSON → Map(title → { qid, birthDate, heightCm, foot, positions[] }). */
export function parseFacts(json) {
  const out = new Map();
  for (const b of json?.results?.bindings ?? []) {
    const t = b.t?.value;
    if (!t) continue;
    const r = out.get(t) ?? { qid: b.item?.value?.split('/').pop() ?? null, birthDate: null, heightCm: null, foot: null, positions: [], nat: null };
    if (b.dob && !r.birthDate) {
      // precision is not returned here; year-only dates come as YYYY-01-01 — keep full date, callers may treat Jan 1 as uncertain
      r.birthDate = b.dob.value.slice(0, 10);
    }
    if (b.hAmt && r.heightCm == null) {
      const unit = b.hUnit?.value?.split('/').pop();
      const k = UNIT_CM[unit];
      const v = parseFloat(b.hAmt.value);
      if (k && Number.isFinite(v)) { const cm = Math.round(v * k); if (cm > 140 && cm < 215) r.heightCm = cm; }
    }
    if (b.footLabel && !r.foot) {
      const f = b.footLabel.value.toLowerCase();
      r.foot = /left/.test(f) ? 'L' : /right/.test(f) ? 'R' : /ambi|both/.test(f) ? 'B' : null;
    }
    if (b.posLabel && !r.positions.includes(b.posLabel.value)) r.positions.push(b.posLabel.value);
    // P1532 "country for sport" (e.g. 'England', 'Republic of Ireland'); first value wins
    if (b.natLabel && !r.nat) r.nat = b.natLabel.value;
    out.set(t, r);
  }
  return out;
}

/**
 * Players with a P54 (member of sports team) statement for one club whose start/end qualifiers
 * overlap the season [year, year+1]. Statements without both qualifiers are not used.
 */
export function squadQuery(clubTitle, year) {
  return `SELECT DISTINCT ?pt ?s ?e WHERE {
  ?ca schema:name ${lit(clubTitle)} ; schema:isPartOf <https://en.wikipedia.org/> ; schema:about ?club .
  ?player p:P54 ?st . ?st ps:P54 ?club .
  ?st pq:P580 ?s . ?st pq:P582 ?e .
  FILTER(YEAR(?s) <= ${year + 1} && YEAR(?e) >= ${year})
  ?pa schema:about ?player ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?pt .
}`;
}

/** SPARQL JSON → [{ title, from, to, sure }] for squadQuery. */
export function parseSquad(json, year) {
  const seen = new Map();
  for (const b of json?.results?.bindings ?? []) {
    const title = b.pt?.value;
    if (!title) continue;
    const from = parseInt(b.s.value.slice(0, 4), 10), to = parseInt(b.e.value.slice(0, 4), 10);
    const sure = from <= year && to >= year + 1;
    const cur = seen.get(title);
    if (!cur || (sure && !cur.sure)) seen.set(title, { title, from, to, sure });
  }
  return [...seen.values()];
}
