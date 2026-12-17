// parse-league.mjs — league season page → clubs, final table, top scorers.
import { findTemplates, parseLinks, plain, sections, wikitables, stripComments } from './wikitext.mjs';

const num = (v) => { const n = parseInt(String(v ?? '').replace(/[^\d-]/g, ''), 10); return Number.isFinite(n) ? n : null; };

/**
 * Parse the {{#invoke:sports table|main|…}} block (Module:Sports table, style WDL).
 * Returns [{ code, pos, title, name, w, d, l, gf, ga, pts }] ordered by position.
 * Works with `team_order=A, B, …` and with `team1=A |team2=B …`.
 */
export function parseSportsTable(wikitext) {
  const text = stripComments(wikitext);
  const tpl = findTemplates(text, (k) => /^#invoke:\s*sports table/.test(k))[0];
  if (!tpl) return [];
  const p = tpl.named;
  let order = [];
  if (p.team_order) order = p.team_order.split(',').map((s) => s.trim()).filter(Boolean);
  else {
    const ks = Object.keys(p).filter((k) => /^team\d+$/.test(k)).sort((a, b) => +a.slice(4) - +b.slice(4));
    order = ks.map((k) => p[k].trim());
  }
  const winPts = num(p.winpoints) ?? null;
  return order.map((code, i) => {
    const link = parseLinks(p[`name_${code.toLowerCase()}`] ?? '')[0];
    const w = num(p[`win_${code.toLowerCase()}`]), d = num(p[`draw_${code.toLowerCase()}`]), l = num(p[`loss_${code.toLowerCase()}`]);
    const adj = num(p[`adjust_points_${code.toLowerCase()}`]) ?? 0;
    return {
      code, pos: i + 1,
      title: link?.target ?? null, name: link?.text ?? plain(p[`name_${code.toLowerCase()}`] ?? code),
      w, d, l, gf: num(p[`gf_${code.toLowerCase()}`]), ga: num(p[`ga_${code.toLowerCase()}`]),
      adjust: adj, winPoints: winPts,
    };
  });
}

/** Top scorers: first wikitable under a "Top (goal)scorers" section → [{ rank, player:{title,name}, club:{title,name}, goals }]. */
export function parseTopScorers(wikitext) {
  const sec = sections(wikitext).find((s) => /top (goal)?scorers?|goalscorers|leading scorers/i.test(s.title));
  if (!sec) return [];
  const t = wikitables(sec.body)[0];
  if (!t) return [];
  const out = [];
  for (const row of t.rows) {
    if (row.every((c) => c.header)) continue;
    const linked = row.map((c) => ({ c, link: parseLinks(c.raw)[0] })).filter((x) => x.link);
    if (linked.length < 1) continue;
    const goals = [...row].reverse().map((c) => num(c.text)).find((n) => n != null);
    const rank = num(row[0].text);
    out.push({
      rank,
      player: { title: linked[0].link.target, name: linked[0].link.text },
      club: linked[1] ? { title: linked[1].link.target, name: linked[1].link.text } : null,
      goals: goals ?? null,
    });
  }
  return out;
}

/** Everything the probe needs from a league season page. */
export function parseLeagueSeason(wikitext) {
  const table = parseSportsTable(wikitext);
  const box = findTemplates(stripComments(wikitext), /^infobox football league season/)[0]?.named ?? {};
  return {
    clubs: table.map((r) => ({ code: r.code, title: r.title, name: r.name })),
    table,
    topScorers: parseTopScorers(wikitext),
    infobox: {
      champions: parseLinks(box.champions ?? '')[0]?.target ?? null,
      topGoalscorer: parseLinks(box.top_goalscorer ?? '')[0]?.target ?? null,
    },
  };
}
