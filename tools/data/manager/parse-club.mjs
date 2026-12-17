// parse-club.mjs — club season page → squad (name, position, nationality, apps/goals) + transfers.
// Club season pages on en.wikipedia use several layouts; we read all of them and merge by article title:
//   A) squad templates  {{fs player|nat=ENG|pos=DF|name=[[…]]}}, {{Extended football squad player|…|23+0|1|…}}
//   B) bulleted lists under "Goalkeepers/Defenders/…" sub-headings  * {{flagicon|ENG}} [[…]]
//   C) wikitables under squad/statistics sections with Pos / Name / Apps / Goals columns
import { findTemplates, parseLinks, plain, sections, wikitables, stripComments, parseTemplate } from './wikitext.mjs';

const SQUAD_TPL = /^(fs|fs2|football squad|fs mid|football squad mid|fs player2) player$|^fs player2?$|^football squad player2?$/;
const EXT_TPL = /^(extended football squad player|efs player|football squad player extended)$/;
const SQUAD_SEC = /squad|players?|appearances|statistics|first.team|team|line.?up|roster/i;
const NOT_SQUAD_SEC = /transfer|loan|result|match|fixture|table|standing|kit|award|reference|see also|staff|management|summary|background|events|recap|competitions?$/i;

/** 'GK' 'Goalkeeper' '[[Defender (association football)|DF]]' → GK|DF|MF|FW|null */
export function normPos(s) {
  const t = plain(String(s ?? '')).toLowerCase();
  if (!t) return null;
  if (/^gk|goal ?keeper|keeper|^g$/.test(t)) return 'GK';
  if (/^(df|d|cb|lb|rb|sw|wb|lwb|rwb)\b|defen|back|sweeper|libero/.test(t)) return 'DF';
  if (/^(mf|m|cm|dm|am|lm|rm)\b|midfield|winger|wing half|playmaker/.test(t)) return 'MF';
  if (/^(fw|f|st|cf|ss)\b|forward|striker|attack|centre.forward/.test(t)) return 'FW';
  return null;
}

/** Nationality code from {{flagicon|ENG}} / {{fb|ENG}} / {{flag|England}}; null if none. */
export function natFrom(raw) {
  const t = findTemplates(String(raw ?? ''), /^(flagicon|flag icon|fb|flag|flagathlete|fbicon|flagcountry)$/)[0];
  return t ? (t.positional[0] ?? '').trim() || null : null;
}

/** '29 (4)' → 33, '23+0' → 23, '12' → 12, '–' → null. */
export function parseApps(s) {
  const t = plain(String(s ?? ''));
  let m = t.match(/^(\d+)\s*\(\s*(\d+)\s*\)/);
  if (m) return +m[1] + +m[2];
  m = t.match(/^(\d+)\s*\+\s*(\d+)/);
  if (m) return +m[1] + +m[2];
  m = t.match(/^(\d+)/);
  return m ? +m[1] : null;
}
const parseGoals = (s) => { const m = plain(String(s ?? '')).match(/^(\d+)/); return m ? +m[1] : null; };

function playerLink(raw) {
  const l = parseLinks(raw).find((x) => !/national (football|under)|F\.C\.$|football club/i.test(x.target));
  if (l) return l;
  const name = plain(raw);
  return name ? { target: null, text: name } : null;
}

function fromTemplates(text) {
  const out = [];
  for (const t of findTemplates(text, (k) => SQUAD_TPL.test(k))) {
    const link = playerLink(t.named.name ?? '');
    if (!link) continue;
    out.push({ title: link.target, name: link.text, pos: normPos(t.named.pos), nat: (t.named.nat ?? '').trim() || null,
      no: t.named.no ? parseInt(t.named.no, 10) || null : null, other: plain(t.named.other ?? '') || null, via: 'template' });
  }
  for (const t of findTemplates(text, (k) => EXT_TPL.test(k))) {
    const link = playerLink(t.named.name ?? '');
    if (!link) continue;
    // positional values after the named ones: apps, goals per competition, first competition = league
    const vals = t.positional.filter((v) => v !== '');
    out.push({ title: link.target, name: link.text, pos: normPos(t.named.pos), nat: (t.named.nat ?? '').trim() || null,
      no: t.named.no ? parseInt(t.named.no, 10) || null : null,
      apps: vals.length >= 2 ? parseApps(vals[0]) : null, goals: vals.length >= 2 ? parseGoals(vals[1]) : null, via: 'template' });
  }
  return out;
}

const SUBPOS = [[/goal ?keepers?/i, 'GK'], [/defenders?/i, 'DF'], [/midfielders?/i, 'MF'], [/(attackers?|forwards?|strikers?)/i, 'FW']];

function fromLists(text) {
  const out = [];
  for (const s of sections(text)) {
    if (!s.title) continue;
    const sub = SUBPOS.find(([re]) => re.test(s.title));
    const inSquad = sub || (SQUAD_SEC.test(s.title) && !NOT_SQUAD_SEC.test(s.title));
    if (!inSquad) continue;
    // only the section's own lines, not those of deeper sub-sections
    const own = s.body.split(/^={2,6}/m)[0];
    for (const line of own.split('\n')) {
      if (!/^\s*[*#]/.test(line)) continue;
      const nat = natFrom(line);
      const link = parseLinks(line.replace(/\{\{[^{}]*\}\}/g, ''))[0];
      if (!link || (!nat && !sub)) continue;
      out.push({ title: link.target, name: link.text, pos: sub ? sub[1] : normPos(line.match(/\b(GK|DF|MF|FW)\b/)?.[1]), nat, via: 'list' });
    }
  }
  return out;
}

/** Expand header rows (colspan) into per-column labels. */
function columnLabels(rows) {
  const heads = [];
  for (const r of rows) { if (r.length && r.every((c) => c.header)) heads.push(r); else break; }
  if (!heads.length) return { labels: [], skip: 0 };
  const width = Math.max(...heads.map((r) => r.reduce((a, c) => a + c.colspan, 0)));
  const grid = heads.map(() => new Array(width).fill(null));
  heads.forEach((r, ri) => {
    let col = 0;
    for (const c of r) {
      while (col < width && grid[ri][col] !== null) col++;
      for (let k = 0; k < c.colspan; k++) for (let rr = 0; rr < c.rowspan && ri + rr < heads.length; rr++) {
        if (col + k < width) grid[ri + rr][col + k] = c.text;
      }
      col += c.colspan;
    }
  });
  const labels = [];
  for (let col = 0; col < width; col++) {
    const parts = grid.map((g) => g[col] ?? '').filter((v, i, a) => v && a.indexOf(v) === i);
    labels.push(parts.join(' ').toLowerCase());
  }
  return { labels, skip: heads.length };
}

function fromTables(text) {
  const out = [];
  for (const s of sections(text)) {
    if (!s.title || !SQUAD_SEC.test(s.title) || NOT_SQUAD_SEC.test(s.title)) continue;
    const own = s.body.split(/^={2,6}[^=]/m)[0];
    for (const t of wikitables(own)) {
      const { labels, skip } = columnLabels(t.rows);
      if (!labels.length) continue;
      const iName = labels.findIndex((l) => /name|player/.test(l));
      const iPos = labels.findIndex((l) => /^pos|position/.test(l));
      const iNat = labels.findIndex((l) => /^nat|nation|country/.test(l));
      const iNo = labels.findIndex((l) => /^(no|#|n°|number|squad no)/.test(l));
      const leagueApps = labels.findIndex((l) => /(league|division|d1|ligue|liga|serie|bundesliga)/.test(l) && /app|games|match|pld|played/.test(l));
      const anyApps = labels.findIndex((l) => /app|games|matches|pld|played/.test(l));
      const iApps = leagueApps >= 0 ? leagueApps : anyApps;
      const leagueGoals = labels.findIndex((l) => /(league|division|d1|ligue|liga|serie|bundesliga)/.test(l) && /goal|gls/.test(l));
      const anyGoals = labels.findIndex((l) => /goal|gls/.test(l));
      const iGoals = leagueGoals >= 0 ? leagueGoals : anyGoals;
      if (iName < 0 && iApps < 0) continue;
      for (const row of t.rows.slice(skip)) {
        if (row.every((c) => c.header)) continue;
        // expand colspans of data cells for alignment
        const cells = row.flatMap((c) => Array.from({ length: c.colspan }, () => c));
        const nameCell = iName >= 0 ? cells[iName] : cells.find((c) => parseLinks(c.raw).length);
        if (!nameCell) continue;
        const link = playerLink(nameCell.raw);
        if (!link || !link.text || /^total|^own goal/i.test(link.text)) continue;
        out.push({
          title: link.target, name: link.text,
          pos: normPos(iPos >= 0 ? cells[iPos]?.text : row.map((c) => c.text).find((x) => /^(GK|DF|MF|FW)$/.test(x))),
          nat: natFrom(iNat >= 0 ? cells[iNat]?.raw : nameCell.raw) ?? natFrom(row.map((c) => c.raw).join(' ')),
          no: iNo >= 0 ? parseInt(cells[iNo]?.text, 10) || null : null,
          apps: iApps >= 0 ? parseApps(cells[iApps]?.raw) : null,
          goals: iGoals >= 0 ? parseGoals(cells[iGoals]?.raw) : null,
          via: 'table',
        });
      }
    }
  }
  return out;
}

const keyOf = (p) => (p.title ?? `#${p.name}`).toLowerCase();

/** Merge records for the same player: first non-null value wins, apps/goals prefer table/template stats. */
export function mergePlayers(lists) {
  const map = new Map();
  for (const p of lists.flat()) {
    const k = keyOf(p);
    const cur = map.get(k);
    if (!cur) { map.set(k, { ...p, via: [p.via] }); continue; }
    for (const f of ['title', 'name', 'pos', 'nat', 'no', 'apps', 'goals', 'other']) if (cur[f] == null && p[f] != null) cur[f] = p[f];
    if (!cur.via.includes(p.via)) cur.via.push(p.via);
  }
  return [...map.values()];
}

/** Transfers: rows with a player link under a "Transfers" section; direction from sub-heading or From/To header. */
export function parseTransfers(wikitext) {
  const text = stripComments(wikitext);
  const out = [];
  for (const s of sections(text)) {
    if (!/transfer|loan|signings|departures|arrivals|^in$|^out$/i.test(s.title)) continue;
    const own = s.body.split(/^={2,6}[^=]/m)[0];
    let dirSec = /\bout\b|departures|released|sold/i.test(s.title) ? 'out' : /\bin\b|arrivals|signings/i.test(s.title) ? 'in' : null;
    for (const t of wikitables(own)) {
      const { labels, skip } = columnLabels(t.rows);
      const iFrom = labels.findIndex((l) => /^from|previous club|signed from/.test(l));
      const iTo = labels.findIndex((l) => /^to\b|new club|destination/.test(l));
      const iName = labels.findIndex((l) => /name|player/.test(l));
      const iFee = labels.findIndex((l) => /fee/.test(l));
      const iDate = labels.findIndex((l) => /date/.test(l));
      const dir = dirSec ?? (iFrom >= 0 && iTo < 0 ? 'in' : iTo >= 0 && iFrom < 0 ? 'out' : null);
      for (const row of t.rows.slice(skip)) {
        if (row.every((c) => c.header)) continue;
        const cells = row.flatMap((c) => Array.from({ length: c.colspan }, () => c));
        const nameCell = iName >= 0 ? cells[iName] : cells.find((c) => parseLinks(c.raw).length);
        const link = nameCell && playerLink(nameCell.raw);
        if (!link) continue;
        const other = cells[dir === 'in' ? iFrom : iTo];
        out.push({ dir, title: link.target, name: link.text,
          club: other ? (parseLinks(other.raw)[0]?.target ?? (other.text || null)) : null,
          fee: iFee >= 0 ? cells[iFee]?.text || null : null, date: iDate >= 0 ? cells[iDate]?.text || null : null });
      }
    }
  }
  return out;
}

/** Club season page → { squad: [...], transfers: [...], layouts: {template, list, table} } */
const NOT_FIRST_TEAM = /reserve|academy|youth|under.?\d\d|\bu-?\d\d\b|women|ladies|\bb team|second team|other teams/i;

/** Wikitext without the sections about reserves/academy/youth/women teams (their players are not the first-team squad). */
export function firstTeamText(text) {
  let out = text;
  const hit = sections(text).filter((s) => s.level > 0 && NOT_FIRST_TEAM.test(s.title));
  // keep only outermost ranges, last first so earlier offsets stay valid
  const drop = hit.filter((s) => !hit.some((o) => o !== s && o.start <= s.start && o.end >= s.end)).sort((a, b) => b.start - a.start);
  for (const s of drop) out = out.slice(0, s.start) + out.slice(s.end);
  return out;
}

export function parseClubSeason(wikitext) {
  const text = firstTeamText(stripComments(wikitext));
  const parts = [fromTemplates(text), fromLists(text), fromTables(text)];
  const squad = mergePlayers(parts);
  return {
    squad,
    transfers: parseTransfers(wikitext),
    layouts: { template: parts[0].length, list: parts[1].length, table: parts[2].length },
  };
}

export { parseTemplate };
