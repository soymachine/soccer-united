#!/usr/bin/env node
// prospects.mjs — U91: data/manager/prospects.json, the youngsters of the seasons after 1990 (runtime side:
// src/game/manager/prospects.js). Input: the cache of prospects-fetch.mjs and, for the best known ones, the potentials of
// prospect-ratings.json (keyed by Wikidata id, `note` = the shipped name; written from the cache's tiers.json with --tiers).
//   node tools/data/manager/prospects.mjs [--tiers] [--check]
// Real names never leave the cache: the shipped names are altered (names.mjs) and checked against every real one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alterName, alterIsDifferent, splitName, fnv1a, rng32 } from './names.mjs';
import { fold } from './wikitext.mjs';
import { lookOf, genFoot, genHeight, natCode } from './squad.mjs';
import { ATTRS, attrsFrom, ovrOfAttrs } from './ratings.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../../..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const OUT = path.join(ROOT, 'data/manager/prospects.json'), RAT = path.join(HERE, 'prospect-ratings.json');
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), t1 = (x) => Math.round(10 * x) / 10;
const norm = (s) => fold(s).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

// ---- clubs: the real title → a club of the game
const STOP = new Set('fc cf ac as sc ssc us club cd rc ud sv vfb vfl tsv 1 de calcio the sd ss afc real olympique football e v ogc rcd ca 04 05 09 ec bsc tsg acf aj stade sporting cfc b ii atletic atletico castilla mestalla futbol futebol c reserves academy under 23 united city town'.split(' '));
const RESERVE = /\b(castilla|mestalla|atl[eè]tic$|\bB$|\bII$|reserves|academy|under-23)/i;
const SAME = {
  'inter milan': 'internazionale', 'ac milan': 'milan', 'real madrid club de futbol': 'real madrid', 'real madrid cf': 'real madrid', 'real madrid c': 'real madrid', 'real madrid castilla': 'real madrid', 'rcd espanyol de barcelona': 'espanol', 'rcd espanyol b': 'espanol',
  'parma calcio 1913': 'parma', 'olympique lyonnais': 'lyon', 'uc sampdoria': 'sampdoria', 'deportivo de a coruna': 'deportivo de la coruna', 'stade rennais fc': 'rennes', 'real betis balompie': 'real betis', 'lille osc': 'lille', 'atalanta bc': 'atalanta', 'hellas verona fc': 'verona',
  'fc girondins de bordeaux': 'bordeaux', 'bologna fc 1909': 'bologna', 'delfino pescara 1936': 'pescara', 'as reggina 1914': 'reggina', 'acr messina': 'messina', 'ascoli calcio 1898 fc': 'ascoli', 'montpellier herault sport club': 'montpellier', 'montpellier hsc': 'montpellier', '1 fsv mainz 05': 'mainz 05',
  'albacete balompie': 'albacete bp', 'fc sochaux montbeliard': 'sochaux', 'stade brestois 29': 'brest', 'us salernitana 1919': 'salernitana', 'bilbao athletic': 'athletic bilbao', 'athletic club': 'athletic bilbao', 'fc bayern munich': 'bayern munich', 'fc barcelona atletic': 'barcelona', 'fc barcelona c': 'barcelona',
  'paris saint germain fc': 'paris saint germain', 'queens park rangers fc': 'queens park rangers', 'as monaco fc': 'monaco', 'juventus fc': 'juventus',
};
const words = (s) => norm(s).replace(/\b([a-z]) (?=[a-z]\b)/g, '$1').split(' ');
const core = (s) => { const w = words(s), u = w.filter((x) => !STOP.has(x)); return (u.length ? u : w).join(' '); };
const COUNTRY = { England: 'eng', 'United Kingdom': 'eng', Spain: 'esp', Italy: 'ita', Germany: 'ger', France: 'fra', Monaco: 'fra' };
export function clubIndex() {
  const names = rd('tools/data/manager/club-names.json'), C = rd('data/manager/1990/clubs.json').clubs, by = new Map(), full = new Map();
  for (const [lg, T] of Object.entries(names)) if (typeof T === 'object') for (const [real, m] of Object.entries(T)) {
    const c = C.find((x) => x.league === lg && x.name === m.name); if (!c) continue;
    full.set(words(real).join(' '), c); const k = `${c.country}:${core(real)}`; by.set(k, by.has(k) ? null : c);   // two clubs of a town: only the full name counts
  }
  return (title, country) => {
    const t = SAME[words(title).join(' ')] || SAME[words(title.replace(RESERVE, ' ')).join(' ')] || title.replace(RESERVE, ' ');
    const w = words(t).join(' '), cc = (COUNTRY[country] || '').toUpperCase();
    if (!cc) return null;
    for (const x of [w, w.replace(/ (fc|afc|cf)$/, ''), w.replace(/^(fc|afc|cf) /, ''), `${w} fc`]) if (full.get(x)?.country === cc) return full.get(x);
    return by.get(`${cc}:${core(t)}`) || null;
  };
}

// ---- the 2005-06 national teams of the game: the same men (altered names) with their attributes and looks
function sim(a, b) { // 1 - edit distance / length
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[m][n] / Math.max(m, n, 1);
}
const lineOf = (p) => (/goal(keeper|tender)/.test(p) ? 'GK' : /forward|winger|striker/.test(p) ? 'FW' : /back|defender|sweeper/.test(p) ? 'DF' : 'MF');
const SENIOR = (x) => !/under|olympic|U-?\d|\bB\b|youth|futsal|beach|amateur/i.test(x.t);

export function build({ ratings }) {
  const raw = rd('data/manager-cache/prospects/raw.json'), P90 = rd('data/manager/1990/players.json').players, T = rd('data/teams.json').teams;
  const club = clubIndex(), known = new Map();
  for (const p of P90) if (p.src !== 'gen') known.set(p.birth, [...(known.get(p.birth) || []), p]);
  const real = new Set(raw.flatMap((p) => { const { first, surname } = splitName(p.name); return [fold(p.name), ...(first ? [fold(`${first[0]}. ${surname}`)] : [])]; })), used = new Set(), names = new Set(P90.map((p) => p.name)), L = [], drop = {};
  const no = (w) => { drop[w] = (drop[w] || 0) + 1; };
  for (const p of raw) {
    const by = +p.birth.slice(0, 4), nt = p.nt.filter(SENIOR).sort((a, b) => (b.games || 0) - (a.games || 0))[0], caps = nt?.games || 0;
    const nat = natCode(nt?.t.replace(/ (men's )?national.*$/, '')) || natCode(p.nat) || p.cit.map(natCode).find(Boolean), rat = ratings[p.qid];
    const cl = p.clubs.filter((c) => c.from).map((c) => ({ ...c, c: club(c.t, c.k), age: c.from - by })), games = p.clubs.reduce((s, c) => s + (c.games || 0), 0);
    const ours = cl.filter((c) => c.c);
    if (!nat || !p.pos.length) { no('facts'); continue; }
    if (games < 150 && caps < 10 && !rat) { no('hardly played'); continue; }
    if ((known.get(p.birth) || []).some((q) => q.nat === nat || sim(norm(splitName(q.name).surname), norm(splitName(p.name).surname)) > 0.6)) { no('in 1990'); continue; }
    if (!ours.length && caps < 40 && !rat) { no('never near'); continue; }
    // the same man in data/teams.json
    let pos = lineOf(p.pos[0]), best = null;
    const { first, surname } = splitName(p.name), sn = norm(surname);
    for (const q of T.find((t) => t.code === nat)?.players || []) {
      const s = splitName(q.name), v = Math.max(sim(norm(s.surname), sn), s.first ? 0 : sim(norm(q.name), norm(first || p.name))), k = `${nat}:${q.num}`;
      if (v < (sn.length <= 5 || !s.first ? 0.6 : 0.7) || used.has(k) || (s.first && first && fold(s.first)[0] !== fold(first)[0]) || (q.pos === 'GK') !== p.pos.some((x) => lineOf(x) === 'GK')) continue;
      if (!best || v > best.v) best = { v, q, k };
    }
    if (rat?.team) { const q = T.find((t) => t.code === nat).players.find((z) => z.name === rat.team); best = { v: 1, q, k: `${nat}:${q.num}` }; }
    if (best) { used.add(best.k); pos = best.q.pos; }
    // when and where he comes
    const y17 = by + (+p.birth.slice(5, 7) >= 9 ? 18 : 17), y = Math.max(1991, y17);
    const young = cl.find((c) => c.age <= 19 && (c.c || COUNTRY[c.k])), firstCl = cl[0];
    let home = null, to = null, ty = null;
    if (young && (firstCl === young || cl.indexOf(young) <= 1 && young.age <= 18 || COUNTRY[firstCl.k])) home = young.c ? young.c.id : cl.find((c) => c.c && c.age <= 20)?.c.id || COUNTRY[young.k];
    if (home === 'eng' && ['SCO', 'NIR', 'IRL', 'WAL'].includes(nat)) home = null;   // a Scottish or Irish club also says United Kingdom
    if (!home && ours.length) { const f = ours.find((c) => c.from >= y) || ours[0]; to = f.c.id; ty = Math.max(y + 1, f.from); }
    L.push({ p, nat, caps, pos, best, y, home, to, ty, rat, by });
  }
  // potential: the hand-made one, else by rank of what is known about him
  const score = (x) => 0.55 * Math.min(1, Math.log1p(x.caps) / Math.log1p(100)) + 0.25 * clamp((x.p.links - 40) / 30, 0, 1) + (x.home || x.to ? 0.12 : 0) + (x.best ? 0.3 * clamp((ovrOfAttrs(x.best.q, x.pos) - 5) / 3, 0, 1) : 0) + 0.0001 * (fnv1a(x.p.qid) % 100);
  const rest = L.filter((x) => !x.rat).sort((a, b) => score(b) - score(a));
  rest.forEach((x, i) => { const u = i / rest.length; x.pot = u < 0.12 ? 8 - 3 * u : 7.6 - 1.5 * (u - 0.12) / 0.88; });
  for (const x of L) if (x.rat) x.pot = x.rat.potential;
  const out = [], notes = {};
  let n = 0;
  for (const x of L.sort((a, b) => a.y - b.y || (a.p.birth < b.p.birth ? -1 : a.p.birth > b.p.birth ? 1 : a.p.qid < b.p.qid ? -1 : 1))) {
    const { p, nat, pos, best, y, home, to, ty, pot } = x;
    if (!home && !to && pot < 7.6) { no('abroad for ever'); continue; }
    const seed = p.qid, r = rng32(fnv1a(`prospect:${seed}`));
    let nm = best && alterIsDifferent(p.name, best.q.name) && !names.has(best.q.name) ? { name: best.q.name, short: best.q.short, shortAscii: best.q.shortAscii } : alterName(p.name, seed, nat);
    for (let k = 2; (names.has(nm.name) || real.has(fold(nm.name)) || !alterIsDifferent(p.name, nm.name)) && k < 30; k++) nm = alterName(k < 9 ? p.name : `${p.name}${'eahoi'[k % 5]}`, `${seed}:${k}`, nat);
    if (names.has(nm.name) || real.has(fold(nm.name)) || !alterIsDifferent(p.name, nm.name)) throw new Error(`no name for ${seed}`);
    names.add(nm.name);
    const heightCm = p.height > 150 && p.height < 210 ? p.height : genHeight(pos, r);
    const target = clamp(4.05 + 0.45 * (pot - 6) + (x.rat?.early ? 1.2 : 0) + (r() - 0.5) * 0.5 - (pos === 'GK' ? 0.2 : 0) + (y > x.by + 18 ? 0.3 : 0), 3.2, 7.6);
    // his strengths: those of the grown man, brought down to a boy's level
    const G = p.clubs.reduce((s, c) => [s[0] + (c.games || 0), s[1] + (c.goals || 0)], [0, 0]);
    const base = best ? Object.fromEntries(ATTRS.map((k) => [k, best.q[k]])) : attrsFrom(6, pos, seed, { goalsPerGame: G[0] > 50 ? G[1] / G[0] : null, heightCm });
    let a = null;
    for (let lo = -9, hi = 5, i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      a = Object.fromEntries(ATTRS.map((k) => [k, k === 'keeping' && pos !== 'GK' ? 1 : t1(clamp(base[k] + d * (k === 'speed' ? 0.6 : 1), 1, 9.5))]));
      if (ovrOfAttrs(a, pos) < target) lo = d; else hi = d;
    }
    const look = best ? { ...best.q.look } : lookOf(nat, seed, heightCm);
    if (x.rat?.skin != null) { const L2 = lookOf(nat, seed, heightCm); if (look.skin !== x.rat.skin) { look.skin = x.rat.skin; if (look.skin >= 3 && look.hairStyle !== 'bald') look.hairColor = 'black'; else if (look.skin < 3 && L2.hairColor === 'black' && ['ENG', 'NED', 'GER'].includes(nat)) look.hairColor = 'brown'; } }
    const foot = /left/i.test(p.foot || '') ? 'L' : /right/i.test(p.foot || '') ? 'R' : genFoot(r);
    out.push({ id: `w${String(++n).padStart(3, '0')}`, y, club: home, ...(to ? { to, ty } : {}), name: nm.name, short: nm.short, ...(nm.shortAscii && nm.shortAscii !== nm.short ? { shortAscii: nm.shortAscii } : {}),
      nat, birth: p.birth, pos, foot, heightCm, attrs: ATTRS.map((k) => a[k]), potential: t1(pot), look });
    if (x.rat) notes[seed] = { note: nm.name, ...x.rat };
  }
  return { data: { year: 1991, attrs: ATTRS, players: out }, notes, drop, matched: L.filter((x) => x.best).length };
}

function fromTiers() {
  const raw = rd('data/manager-cache/prospects/raw.json'), tiers = rd('data/manager-cache/prospects/tiers.json'), skin = rd('data/manager-cache/prospects/skin.json'), out = {}, miss = [];
  const find = (n) => raw.filter((p) => fold(p.name) === fold(n)).sort((a, b) => b.links - a.links)[0];
  for (const [pot, s] of Object.entries(tiers)) for (const x of s.split(', ')) {
    const n = x.replace('*', ''), p = find(n);
    if (!p) { miss.push(n); continue; }
    out[p.qid] ??= { potential: +pot, ...(x.endsWith('*') ? { early: 1 } : {}) };
  }
  for (const [k, s] of Object.entries(skin)) for (const n of s.split(', ')) { const p = find(n); if (p && out[p.qid]) out[p.qid].skin = +k; }
  for (const [n, t] of Object.entries(rd('data/manager-cache/prospects/teams.json'))) out[find(n).qid].team = t;   // too short to be matched by their letters
  console.log('not in the list:', miss.join(', '));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const tiers = process.argv.includes('--tiers'), ratings = tiers ? fromTiers() : JSON.parse(fs.readFileSync(RAT, 'utf8'));
  const { data, notes, drop, matched } = build({ ratings });
  const text = `{"year":${data.year},"attrs":${JSON.stringify(data.attrs)},"players":[\n${data.players.map((p) => JSON.stringify(p)).join(',\n')}\n]}\n`;
  if (process.argv.includes('--check')) { if (fs.readFileSync(OUT, 'utf8') !== text) { console.error('data/manager/prospects.json differs'); process.exit(1); } }
  else fs.writeFileSync(OUT, text);
  if (tiers) fs.writeFileSync(RAT, `${JSON.stringify({ _doc: 'U91 hand-made potentials (tool-side): key = Wikidata id, note = the shipped name, early = good at 17, skin = look index. See prospects.mjs.', ...notes }, null, 1)}\n`);
  const P = data.players, n = (f) => P.filter(f).length;
  console.log(P.length, 'players', text.length, 'bytes; matched', matched, 'dropped', drop, '\nclub', n((p) => p.club?.length > 3), 'country', n((p) => p.club?.length === 3), 'abroad with a club', n((p) => p.to), 'without', n((p) => !p.club && !p.to));
  console.log('pot 9+/8.5+/8+/7+', n((p) => p.potential >= 9), n((p) => p.potential >= 8.5), n((p) => p.potential >= 8), n((p) => p.potential >= 7));
  console.log(Array.from({ length: 13 }, (_, i) => 1991 + i).map((y) => `${y}:${n((p) => p.y === y)}(${n((p) => p.y === y && p.potential >= 8)})`).join(' '));
}
