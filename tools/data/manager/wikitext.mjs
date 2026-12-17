// wikitext.mjs — small, dependency-free helpers to read MediaWiki wikitext.
// Used by the manager-mode data probe (U16/M0). Pure functions, no I/O.

/** Remove <!-- comments -->, <ref>…</ref>, <ref …/> and <ref group> blocks. */
export function stripComments(text) {
  return String(text ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<ref\b[^>]*\/>/gi, '')
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '');
}

/** Index of the matching '}}' for a '{{' at `start` (handles nesting of {{ }} and [[ ]]). -1 if unbalanced. */
export function matchBraces(text, start) {
  let depth = 0;
  for (let i = start; i < text.length - 1; i++) {
    const two = text[i] + text[i + 1];
    if (two === '{{') { depth++; i++; continue; }
    if (two === '}}') { depth--; i++; if (depth === 0) return i + 1; continue; }
  }
  return -1;
}

/** Split template inner text on top-level '|' (not inside {{ }}, [[ ]] or tables). */
export function splitTopLevel(inner) {
  const parts = [];
  let cur = '', dB = 0, dL = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i], n = inner[i + 1];
    if (c === '{' && n === '{') { dB++; cur += '{{'; i++; continue; }
    if (c === '}' && n === '}') { dB--; cur += '}}'; i++; continue; }
    if (c === '[' && n === '[') { dL++; cur += '[['; i++; continue; }
    if (c === ']' && n === ']') { dL--; cur += ']]'; i++; continue; }
    if (c === '|' && dB === 0 && dL === 0) { parts.push(cur); cur = ''; continue; }
    cur += c;
  }
  parts.push(cur);
  return parts;
}

/** Parse one template string '{{Name|a=1|b}}' → { name, named, positional, raw }. */
export function parseTemplate(raw) {
  const inner = raw.slice(2, -2);
  const parts = splitTopLevel(inner);
  const name = parts.shift().trim();
  const named = {}, positional = [];
  for (const p of parts) {
    const eq = p.indexOf('=');
    // a '=' inside a nested template/link does not make a named param
    const head = eq >= 0 ? p.slice(0, eq) : '';
    if (eq >= 0 && !/[{[\]}]/.test(head) && /^[\s\p{L}\p{N}_\-.() ]+$/u.test(head)) {
      named[head.trim().toLowerCase().replace(/\s+/g, '_')] = p.slice(eq + 1).trim();
    } else positional.push(p.trim());
  }
  return { name, key: normName(name), named, positional, raw };
}

const normName = (n) => n.replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();

/** All templates (including nested ones) whose normalized name satisfies `test` (string, RegExp or fn). */
export function findTemplates(text, test) {
  const out = [];
  const ok = typeof test === 'function' ? test
    : test instanceof RegExp ? (k) => test.test(k) : (k) => k === normName(test);
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] !== '{' || text[i + 1] !== '{') continue;
    const end = matchBraces(text, i);
    if (end < 0) break;
    const raw = text.slice(i, end);
    const name = raw.slice(2).split(/[|}]/)[0];
    if (ok(normName(name))) out.push({ ...parseTemplate(raw), start: i, end });
  }
  return out;
}

/** Links [[Target|Text]] in order → [{ target, text }]. Skips File:/Category:/interwiki. */
export function parseLinks(text) {
  const out = [];
  const re = /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g;
  let m;
  while ((m = re.exec(text))) {
    const target = m[1].trim();
    if (/^(file|image|category|:?[a-z]{2,3}):/i.test(target)) continue;
    out.push({ target: normTitle(target.split('#')[0] || target), text: (m[2] ?? target.split('#')[0]).trim() });
  }
  return out;
}

/** Canonical article title: underscores → spaces, first letter upper-case. */
export function normTitle(t) {
  const s = String(t).replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

const SIMPLE_TPL = /\{\{\s*(?:sortname)\s*\|([^|}]*)\|([^|}]*)(?:\|[^}]*)?\}\}/gi;

/** Plain text: links → display text, templates removed (except a few that carry text), bold/italics removed. */
export function plain(text) {
  let s = stripComments(text);
  s = s.replace(SIMPLE_TPL, (_, a, b) => `${a.trim()} ${b.trim()}`);
  s = s.replace(/\{\{\s*(?:nowrap|small|nobr)\s*\|([^{}]*)\}\}/gi, '$1');
  // drop remaining templates (innermost first)
  for (let guard = 0; guard < 20 && /\{\{[^{}]*\}\}/.test(s); guard++) s = s.replace(/\{\{[^{}]*\}\}/g, '');
  s = s.replace(/\[\[(?:[^\]|]+\|)?([^\]]*)\]\]/g, '$1');
  s = s.replace(/\[https?:[^\s\]]+\s*([^\]]*)\]/g, '$1');
  s = s.replace(/'''?/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '');
  s = s.replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '–');
  return s.replace(/\s+/g, ' ').trim();
}

/** Sections: [{ level, title, start, end, body }] (body excludes the heading line). Level 0 = lead. */
export function sections(text) {
  const re = /^(={2,6})\s*(.*?)\s*\1\s*$/gm;
  const heads = [];
  let m;
  while ((m = re.exec(text))) heads.push({ level: m[1].length, title: plain(m[2]), at: m.index, bodyAt: m.index + m[0].length });
  const out = [{ level: 0, title: '', start: 0, end: heads[0]?.at ?? text.length }];
  heads.forEach((h, i) => {
    // a section runs until the next heading of the same or higher level
    let end = text.length;
    for (let j = i + 1; j < heads.length; j++) if (heads[j].level <= h.level) { end = heads[j].at; break; }
    out.push({ level: h.level, title: h.title, start: h.bodyAt, end });
  });
  for (const s of out) s.body = text.slice(s.start, s.end);
  return out;
}

/**
 * Wikitables → [{ start, end, rows: [[{ text, raw, header, colspan, rowspan }]] }].
 * Handles '||' and '!!' inline cells, cell attributes 'style=..|content', and nested templates.
 */
export function wikitables(text) {
  const tables = [];
  const re = /^\s*\{\|/gm;
  let m;
  while ((m = re.exec(text))) {
    // find the matching |} at line start (tables may nest; track depth)
    let depth = 0, end = -1;
    const lineRe = /^.*$/gm;
    lineRe.lastIndex = m.index;
    let lm;
    while ((lm = lineRe.exec(text))) {
      const line = lm[0].trim();
      if (line.startsWith('{|')) depth++;
      else if (line.startsWith('|}')) { depth--; if (depth === 0) { end = lm.index + lm[0].length; break; } }
      if (lm[0].length === 0) lineRe.lastIndex++;
    }
    if (end < 0) end = text.length;
    const body = text.slice(m.index, end);
    tables.push({ start: m.index, end, rows: parseTableRows(body) });
    re.lastIndex = end;
  }
  return tables;
}

function splitCells(line, sep) {
  // split on '||' or '!!' at top level
  const out = [];
  let cur = '', dB = 0, dL = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i], n = line[i + 1];
    if (c === '{' && n === '{') { dB++; cur += '{{'; i++; continue; }
    if (c === '}' && n === '}') { dB--; cur += '}}'; i++; continue; }
    if (c === '[' && n === '[') { dL++; cur += '[['; i++; continue; }
    if (c === ']' && n === ']') { dL--; cur += ']]'; i++; continue; }
    if (dB === 0 && dL === 0 && c === sep && n === sep) { out.push(cur); cur = ''; i++; continue; }
    cur += c;
  }
  out.push(cur);
  return out;
}

function makeCell(raw, header) {
  // 'attrs | content' — attrs contain '=' and no links/templates before the first top-level '|'
  const parts = splitTopLevel(raw);
  let content = raw, attrs = '';
  if (parts.length > 1 && /=/.test(parts[0]) && !/\[\[|\{\{/.test(parts[0])) { attrs = parts[0]; content = parts.slice(1).join('|'); }
  const num = (k) => { const mm = attrs.match(new RegExp(`${k}\\s*=\\s*"?(\\d+)`, 'i')); return mm ? +mm[1] : 1; };
  return { raw: content.trim(), text: plain(content), header, colspan: num('colspan'), rowspan: num('rowspan') };
}

function parseTableRows(body) {
  const lines = stripComments(body).split('\n');
  while (lines.length && !lines[0].trim().startsWith('{|')) lines.shift();
  const rows = [];
  let row = null;
  let inner = 0;
  for (let li = 1; li < lines.length; li++) {
    const line = lines[li];
    const t = line.trim();
    if (t.startsWith('{|')) { inner++; if (row && row.length) row[row.length - 1].raw += '\n' + line; continue; }
    if (inner > 0) { if (t.startsWith('|}')) inner--; if (row && row.length) row[row.length - 1].raw += '\n' + line; continue; }
    if (t.startsWith('|}')) break;
    if (t.startsWith('|-')) { if (row && row.length) rows.push(row); row = []; continue; }
    if (t.startsWith('|+')) continue;
    if (t.startsWith('!') || t.startsWith('|')) {
      row = row ?? [];
      const header = t[0] === '!';
      const cells = splitCells(t.slice(1), header ? '!' : '|');
      // '!a || b' is also valid in headers
      const flat = header ? cells.flatMap((c) => splitCells(c, '|')) : cells;
      for (const c of flat) row.push(makeCell(c, header));
    } else if (row && row.length) {
      row[row.length - 1].raw += '\n' + line;
      row[row.length - 1].text = plain(row[row.length - 1].raw);
    }
  }
  if (row && row.length) rows.push(row);
  return rows;
}

/** Strip diacritics and lowercase — for fuzzy club/name matching. */
export function fold(s) {
  return String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}
