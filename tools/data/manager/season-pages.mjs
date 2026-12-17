#!/usr/bin/env node
// season-pages.mjs — which clubs of a league season have an en.wikipedia club season page.
//   node tools/data/manager/season-pages.mjs eng1 1992   → prints "n/N" and the missing clubs
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Fetcher } from './fetch.mjs';
import { parseLeagueSeason } from './parse-league.mjs';
import { LEAGUES, seasonLabel } from './probe.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const [league, y] = process.argv.slice(2);
const year = +y, season = seasonLabel(year);
const F = new Fetcher({ cacheDir: path.join(ROOT, 'data/manager-cache') });
const lp = await F.wikitext(LEAGUES[league].page(season, year));
const { clubs } = parseLeagueSeason(lp.text);
const missing = [];
for (const c of clubs) if (!(await F.wikitext(`${season} ${c.title} season`))) missing.push(c.name);
console.log(`${lp.title}: ${clubs.length - missing.length}/${clubs.length} season pages; missing: ${missing.join(', ') || '-'} (${F.stats.network} requests)`);
