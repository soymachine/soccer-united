#!/usr/bin/env node
// birth-patch.mjs — U20/M4-C: apply birth-overrides.json to the shipped players.json WITHOUT the (git-ignored,
// usually absent) probe cache, the same way build.mjs would with the cache present.
//
//   node tools/data/manager/birth-patch.mjs [--year 1990] [--dry]
//
// In build.mjs the birth date feeds the overall O (capsNow and ageCurve terms of ratings.mjs overallReal), the
// attributes (attrsFrom: O, the speed / endurance age terms), the potential (potentialOf), the contract (its seed
// holds the birth; its wage the attribute mean) and the value (age factor). Without the cache we recover O from the
// shipped record: with the attribute seed (the override key when it is a Wikidata id) every O on a fine grid is
// re-rated with the OLD age and kept when it reproduces the shipped attributes and potential exactly. The new O is
// O + 5.6·LF·(0.34·Δ capsNow + 0.18·Δ ageCurve) (the other terms of q do not depend on age), and the record is
// re-rated with the new age. If several O fit and give different results, the middle of the fitting range is used
// (reported). With no Wikidata id (seed unknown) each attribute moves by ΔO plus the change of its own age term
// (approximation, reported). Only the overridden records change; the file keeps build.mjs's shippedText format.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ATTRS, LEAGUE_FACTOR, attrsFrom, potentialOf, capsScore, ageCurve } from './ratings.mjs';
import { contractOf, valueOf, shippedText, validateAges } from './build.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const named = (arr) => Object.fromEntries(ATTRS.map((k, i) => [k, arr[i]]));
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** ΔO from an age change (overallReal's age-dependent terms; clamp of O at 2..9 applied by the caller). */
export function deltaO(oldAge, newAge, caps, lf) {
  return 5.6 * lf * (0.34 * (capsScore(caps, newAge).now - capsScore(caps, oldAge).now) + 0.18 * (ageCurve(newAge) - ageCurve(oldAge)));
}
/** attrsFrom's age term of one attribute (speed / endurance). */
function ageTerm(k, age) {
  if (k === 'speed') return age > 28 ? -0.2 * (age - 28) : age < 23 ? 0.3 : 0;
  if (k === 'endurance' && age > 30) return -0.25 * (age - 30);
  return 0;
}

/**
 * The re-rated record of one shipped player for a new birth date. `ov` = the override entry, `key` its key.
 * → { rec, info } (rec = the new shipped record, same key order; info = how it was derived).
 */
export function rerate(p, key, ov, { year = 1990, league }) {
  const lf = LEAGUE_FACTOR[league] ?? 0.95;
  const oldAge = year - parseInt(p.birth.slice(0, 4), 10), newAge = year - parseInt(ov.birth.slice(0, 4), 10);
  const caps = ov.recon?.caps ?? 0;
  const gpg = ov.recon?.apps ? (ov.recon.goals ?? 0) / ov.recon.apps : null;
  const h2 = ov.heightCm ?? p.heightCm;            // U21: optional height override (heading term + look.height)
  const opts = (age, heightCm = p.heightCm) => ({ goalsPerGame: gpg, heightCm, age });
  const seed = /^Q\d+$/.test(key) ? key : null;
  const dO = deltaO(oldAge, newAge, caps, lf);
  let attrs, potential, info;
  if (seed) {
    const fits = [];
    for (let i = 0; i <= 70000; i++) {
      const O = 2 + i / 10000;                       // overallReal clamps O to 2..9
      const a = attrsFrom(O, p.pos, seed, opts(oldAge));
      if (!same(ATTRS.map((k) => a[k]), p.attrs) || potentialOf(O, oldAge, caps) !== p.potential) continue;
      fits.push(O);
    }
    if (!fits.length) throw new Error(`${p.id}: no overall reproduces the shipped attributes (seed ${seed})`);
    const outcome = (O) => {
      const O2 = clamp(O + dO, 2, 9);
      const a = attrsFrom(O2, p.pos, seed, opts(newAge, h2));
      return { attrs: ATTRS.map((k) => a[k]), potential: potentialOf(O2, newAge, caps) };
    };
    const outs = new Map();
    for (const O of fits) { const o = outcome(O); outs.set(JSON.stringify(o), o); }
    const lo = fits[0], hi = fits[fits.length - 1];
    ({ attrs, potential } = outcome((lo + hi) / 2));
    info = { method: 'seed', O: [lo, hi].map((x) => +x.toFixed(4)), dO: +dO.toFixed(3), outcomes: outs.size };
  } else {
    // unknown seed: shift each attribute by ΔO and its own age-term change (keeper rules as attrsFrom)
    const a = {};
    ATTRS.forEach((k, i) => { a[k] = Math.round(clamp(p.attrs[i] + dO + ageTerm(k, newAge) - ageTerm(k, oldAge), 1, 10)); });
    if (p.pos !== 'GK' && h2 && p.heightCm) a.heading = Math.round(clamp(a.heading + clamp((h2 - 180) / 6, -1.5, 1.5) - clamp((p.heightCm - 180) / 6, -1.5, 1.5), 1, 10));
    if (p.pos === 'GK') { a.shooting = Math.min(a.shooting, 4); a.tackling = Math.min(a.tackling, 5); a.heading = 3; a.dribbling = 3; } else a.keeping = 1;
    attrs = ATTRS.map((k) => a[k]);
    // O estimate: the position mean the build's profile implies (attrMean of the shipped attrs ≈ O + small offset)
    const keys = p.pos === 'GK' ? ['keeping', 'positioning', 'speed', 'endurance'] : ATTRS.filter((k) => k !== 'keeping');
    const O2 = clamp(keys.reduce((s, k) => s + a[k], 0) / keys.length, 2, 9);
    potential = potentialOf(O2, newAge, caps);
    info = { method: 'shift', dO: +dO.toFixed(3) };
  }
  const src = { ...p.src, birth: 'override', ...(ov.heightCm ? { height: 'override' } : {}) };
  const look = ov.heightCm ? { ...p.look, height: h2 < 175 ? 0 : h2 < 185 ? 1 : 2 } : p.look;   // squad.mjs lookOf
  const base = { ...p, birth: ov.birth, heightCm: h2, attrs, potential, look, src };
  const nm = { ...base, attrs: named(attrs) };
  const rec = { ...base, contract: contractOf(nm, p.club), value: valueOf(nm) };
  const order = Object.keys(p);
  return { rec: Object.fromEntries(order.map((k) => [k, rec[k]])), info: { ...info, oldAge, newAge } };
}

function main() {
  const a = process.argv.slice(2);
  const year = +(a.includes('--year') ? a[a.indexOf('--year') + 1] : 1990);
  const dry = a.includes('--dry');
  const file = path.join(ROOT, 'data/manager', String(year), 'players.json');
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const clubs = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/manager', String(year), 'clubs.json'), 'utf8')).clubs;
  const leagueOf = new Map(clubs.map((c) => [c.id, c.league]));
  const table = JSON.parse(fs.readFileSync(path.join(HERE, 'birth-overrides.json'), 'utf8'));
  for (const [key, ov] of Object.entries(table)) {
    if (key === '_doc') continue;
    const i = data.players.findIndex((p) => p.id === ov.id);
    if (ov.drop) {   // U21: a duplicate record — removed (the other ids are kept; old saves forget the id on load)
      if (i < 0) console.log(`${ov.id} ${ov.note}: already removed`);
      else { data.players.splice(i, 1); console.log(`${ov.id} ${ov.note}: removed (${ov.dropWhy ?? ov.why})`); }
      continue;
    }
    if (i < 0) throw new Error(`${key}: no player ${ov.id}`);
    const p = data.players[i];
    if (p.birth === ov.birth && p.src?.birth === 'override' && (ov.heightCm == null || p.heightCm === ov.heightCm)) { console.log(`${p.id} ${p.name}: already patched`); continue; }
    const { rec, info } = rerate(p, key, ov, { year, league: leagueOf.get(p.club) });
    data.players[i] = rec;
    console.log(`${p.id} ${p.name} (${p.club}): ${p.birth} → ${rec.birth}; age ${info.oldAge} → ${info.newAge}; ${info.method}${info.O ? ` O ${info.O.join('..')} (${info.outcomes} outcome${info.outcomes > 1 ? 's' : ''})` : ''} ΔO ${info.dO}`);
    console.log(`   attrs ${p.attrs.join(',')} → ${rec.attrs.join(',')}; pot ${p.potential} → ${rec.potential}; contract ${JSON.stringify(p.contract)} → ${JSON.stringify(rec.contract)}; value ${p.value} → ${rec.value}`);
  }
  const bad = validateAges(data.players, year);
  console.log(`ages in ${year}: ${bad.length ? bad.map((b) => `${b.id} ${b.birth}`).join(', ') : 'all valid'}`);
  if (!dry) fs.writeFileSync(file, shippedText(data, 'players'));
  if (bad.length) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
