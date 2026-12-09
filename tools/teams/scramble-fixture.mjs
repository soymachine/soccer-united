#!/usr/bin/env node
// scramble-fixture.mjs — U6-fix-game (D-U6-fix-game-5): turn a saved Wikipedia squad page into a
// small parser TEST fixture with invented names.
//
// The parser tests need the page STRUCTURE (headings, {{nat fs player}} templates, es wikitables,
// birth-date templates, caps/goals, clubs), not the real people. This tool
//   1. keeps only the squad sections asked for (--keep "Argentina,Brazil"; default: every squad
//      section) and, inside them, only headings, squad templates and coach lines (no prose, no refs);
//      --no-trim keeps every line (the small synthetic es pages);
//   2. replaces every player and coach name the parser finds with a deterministic invented name
//      (FNV hash of the real name → syllables), the same real name → the same invented name in every
//      file, so cross-file fixtures stay consistent;
//   3. checks no parsed real name survives, and writes the result (API-reply JSON stays JSON).
//
//   node tools/teams/scramble-fixture.mjs <in> <out> [--keep "A,B"] [--no-trim] [--map]
//
// --map prints "real → invented" for the names a test asserts on (to stdout only; never saved).
import fs from 'node:fs';
import { parseWikitext, wikitextOf } from '../../src/game/teamimport/wiki.js';

const FIRST = ['Adrin', 'Belo', 'Corvan', 'Dario', 'Elmo', 'Fabin', 'Gaspo', 'Halvor', 'Ilan', 'Joaro', 'Kesto', 'Lauri',
  'Marek', 'Nilo', 'Osvin', 'Palmo', 'Quino', 'Rasmo', 'Sauro', 'Tavin', 'Ulmo', 'Valen', 'Wendo', 'Yago', 'Zorin',
  'Andrés', 'Iñaki', 'Josué', 'Mírko', 'Tomé'];
const SYL = ['ba', 'ce', 'do', 'fa', 'gu', 'la', 'mi', 'no', 'pe', 'ra', 'si', 'to', 'vu', 'za', 'ler', 'mon', 'tes', 'vor',
  'rin', 'dal', 'ñez', 'quí', 'sko', 'ber'];

function fnv(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }

/** Deterministic invented name for a real one (single-word names stay single-word). */
export function inventName(real, salt = 0) {
  let h = fnv(real + '#' + salt);
  const pick = (arr) => { const v = arr[h % arr.length]; h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0; return v; };
  const last = () => { const n = 2 + (h % 2); let s = ''; for (let k = 0; k < n; k++) s += pick(SYL); return s[0].toUpperCase() + s.slice(1); };
  return /\s/.test(real.trim()) ? `${pick(FIRST)} ${last()}` : last();
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function scramble(text, { keep = null, trim = true } = {}) {
  let src = text;
  if (trim) {
    const lines = src.split('\n'), out = [];
    const H = /^(=+)\s*(.*?)\s*\1\s*$/;
    // sections: [start, end) by heading lines; keep squad sections (+ their parent headings)
    const heads = [];
    lines.forEach((l, i) => { const m = H.exec(l); if (m) heads.push({ i, lvl: m[1].length, name: m[2] }); });
    const SQUAD = /^\{\{\s*(nat fs|national football squad|football squad|fs player)/i;
    const COACH = /^(head coach|manager|coach)\s*:/i;
    const keepSet = keep ? new Set(keep) : null;
    for (let h = 0; h < heads.length; h++) {
      const a = heads[h].i, b = h + 1 < heads.length ? heads[h + 1].i : lines.length;
      const body = lines.slice(a + 1, b);
      if (!body.some((l) => /^\{\{\s*(nat fs (g |r )?player|national football squad player|football squad player|fs player)/i.test(l))) continue;
      if (keepSet && !keepSet.has(heads[h].name)) continue;
      // parent headings (nearest heading of each lower level before this one), once
      const parents = []; let lvl = heads[h].lvl;
      for (let p = h - 1; p >= 0 && lvl > 1; p--) if (heads[p].lvl < lvl) { parents.unshift(lines[heads[p].i]); lvl = heads[p].lvl; }
      for (const l of parents) if (!out.includes(l)) out.push(l);
      out.push(lines[a]);
      for (const l of body) if (SQUAD.test(l.trim()) || COACH.test(l.trim())) out.push(l);
    }
    src = out.join('\n') + '\n';
  }
  src = src.replace(/<ref[^>]*\/>/g, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/g, '');
  // names the parser sees (players + coaches)
  const parsed = parseWikitext(src);
  const real = new Set();
  for (const s of parsed.squads) { if (s.coach) real.add(s.coach); for (const p of s.players) real.add(p.name); }
  const map = new Map(), used = new Set();
  for (const n of [...real].sort()) {
    let salt = 0, v = inventName(n, salt);
    while (used.has(v) || real.has(v)) v = inventName(n, ++salt);
    used.add(v); map.set(n, v);
  }
  // links whose display (or target) is a real name → [[Invented]]
  src = src.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, target, disp) => {
    const d = (disp ?? target).trim();
    if (map.has(d)) return `[[${map.get(d)}]]`;
    if (map.has(target.trim())) return `[[${map.get(target.trim())}]]`;
    return m;
  });
  // bare occurrences (unlinked names), longest first
  for (const n of [...map.keys()].sort((a, b) => b.length - a.length)) {
    src = src.replace(new RegExp(`(^|[^\\p{L}])${esc(n)}(?=$|[^\\p{L}])`, 'gmu'), (m, pre) => pre + map.get(n));
  }
  const left = [...map.keys()].filter((n) => new RegExp(`(^|[^\\p{L}])${esc(n)}($|[^\\p{L}])`, 'mu').test(src));
  return { text: src, map, left, squads: parsed.squads.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [inp, outp, ...rest] = process.argv.slice(2);
  if (!inp || !outp) { console.error('usage: scramble-fixture.mjs <in> <out> [--keep "A,B"] [--no-trim] [--map]'); process.exit(2); }
  const ki = rest.indexOf('--keep');
  const keep = ki >= 0 ? rest[ki + 1].split(',').map((s) => s.trim()) : null;
  const raw = fs.readFileSync(inp, 'utf8');
  const isJson = raw.trimStart().startsWith('{');
  const r = scramble(wikitextOf(isJson ? JSON.parse(raw) : raw), { keep, trim: !rest.includes('--no-trim') });
  if (r.left.length) { console.error(`real names left: ${r.left.join(', ')}`); process.exit(1); }
  const head = '<!-- TEST FIXTURE (U6-fix-game): structure from a Wikipedia page (CC BY-SA 4.0, Wikipedia contributors); every person name replaced by an invented one with tools/teams/scramble-fixture.mjs. -->\n';
  const body = isJson ? JSON.stringify({ parse: { title: JSON.parse(raw).parse?.title, wikitext: head + r.text } }) : head + r.text;
  fs.writeFileSync(outp, body);
  console.log(`${outp}: ${Buffer.byteLength(body)} B, ${r.squads} squads, ${r.map.size} names replaced`);
  if (rest.includes('--map')) for (const [a, b] of r.map) console.log(`${a}\t${b}`);
}
