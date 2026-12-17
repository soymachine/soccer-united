// U16/M0 — Wikidata SPARQL builders/parsers and the fetcher cache (no network). Invented data.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { factsQuery, parseFacts, squadQuery, parseSquad } from '../tools/data/manager/wikidata.mjs';
import { Fetcher, USER_AGENT } from '../tools/data/manager/fetch.mjs';

const lit = (v) => ({ type: 'literal', value: v });

test('factsQuery escapes titles and asks for P569/P2048/P552/P413', () => {
  const q = factsQuery(['Jo "Quote" Bloggs', 'Ann Other']);
  assert.match(q, /"Jo \\"Quote\\" Bloggs"@en/);
  for (const p of ['P569', 'P2048', 'P552', 'P413', 'P1532']) assert.match(q, new RegExp(p));
});

test('parseFacts merges rows; height units m/cm; foot; position list', () => {
  const json = { results: { bindings: [
    { t: lit('Jo Bloggs'), item: { value: 'http://www.wikidata.org/entity/Q1' }, dob: lit('1962-05-04T00:00:00Z'),
      hAmt: lit('1.81'), hUnit: { value: 'http://www.wikidata.org/entity/Q11573' }, footLabel: lit('left-footedness'), posLabel: lit('defender'), natLabel: lit('Wales') },
    { t: lit('Jo Bloggs'), item: { value: 'http://www.wikidata.org/entity/Q1' }, posLabel: lit('midfielder') },
    { t: lit('Ann Other'), item: { value: 'http://www.wikidata.org/entity/Q2' }, hAmt: lit('178'), hUnit: { value: 'http://www.wikidata.org/entity/Q174728' } },
    { t: lit('Bad Height'), item: { value: 'http://www.wikidata.org/entity/Q3' }, hAmt: lit('5'), hUnit: { value: 'http://www.wikidata.org/entity/Q11573' } },
  ] } };
  const m = parseFacts(json);
  assert.deepEqual(m.get('Jo Bloggs'), { qid: 'Q1', birthDate: '1962-05-04', heightCm: 181, foot: 'L', positions: ['defender', 'midfielder'], nat: 'Wales' });
  assert.equal(m.get('Ann Other').heightCm, 178);
  assert.equal(m.get('Bad Height').heightCm, null);
});

test('squadQuery/parseSquad: season overlap, sure vs edge, dedupe', () => {
  assert.match(squadQuery('Imaginary F.C.', 1990), /YEAR\(\?s\) <= 1991 && YEAR\(\?e\) >= 1990/);
  const row = (t, s, e) => ({ pt: lit(t), s: lit(`${s}-07-01T00:00:00Z`), e: lit(`${e}-06-30T00:00:00Z`) });
  const r = parseSquad({ results: { bindings: [row('A', 1988, 1993), row('B', 1991, 1994), row('B', 1989, 1991), row('C', 1985, 1990)] } }, 1990);
  const by = Object.fromEntries(r.map((x) => [x.title, x.sure]));
  assert.deepEqual(by, { A: true, B: true, C: false });
});

test('Fetcher: generic UA without contact data; offline cache hit/miss', async () => {
  assert.doesNotMatch(USER_AGENT, /@|mailto/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'm0-'));
  const F = new Fetcher({ cacheDir: dir, offline: true });
  const url = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent('Some_Page')}&action=raw`;
  fs.writeFileSync(F.file(url, 'json'), JSON.stringify({ title: 'Some Page', text: '#REDIRECT [[Other Page]]' }));
  const url2 = `https://en.wikipedia.org/w/index.php?title=${encodeURIComponent('Other_Page')}&action=raw`;
  fs.writeFileSync(F.file(url2, 'json'), JSON.stringify({ title: 'Other Page', text: 'hello' }));
  const got = await F.wikitext('Some Page');
  assert.deepEqual(got, { title: 'Other Page', text: 'hello', redirectedFrom: 'Some Page' });
  assert.equal(await F.wikitext('Missing Page'), null);
  assert.equal(F.stats.network, 0); assert.equal(F.stats.cacheHits, 2);
  fs.rmSync(dir, { recursive: true, force: true });
});
