// parse-player.mjs — player article → infobox facts and senior career table.
import { findTemplates, parseLinks, plain, stripComments, fold } from './wikitext.mjs';
import { normPos } from './parse-club.mjs';

const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const pad = (n) => String(n).padStart(2, '0');

/** Birth date from infobox value → 'YYYY-MM-DD' | 'YYYY' | null. */
export function parseBirthDate(raw) {
  const s = stripComments(String(raw ?? ''));
  const t = findTemplates(s, /^(birth date and age|birth date|bda|dob|birth-date and age|birth-date|birth year and age|birth based on age as of date)$/)[0];
  if (t) {
    if (/^birth-date/.test(t.key)) return parseBirthDate(t.positional[0] ?? '');
    const [y, m, d] = t.positional.map((v) => parseInt(v, 10));
    if (y > 1800 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return `${y}-${pad(m)}-${pad(d)}`;
    if (y > 1800) return String(y);
  }
  const p = plain(s);
  let m = p.match(/(\d{1,2})\s+([A-Z][a-z]+)\s+(\d{4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(+m[1])}`;
  m = p.match(/([A-Z][a-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[3]}-${pad(MONTHS[m[1].toLowerCase()])}-${pad(+m[2])}`;
  m = p.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[0];
  m = p.match(/\b(1[89]\d\d|20\d\d)\b/);
  return m ? m[1] : null;
}

/** Height from infobox value → centimetres | null. Handles {{height|m=1.83}}, {{convert|1.80|m}}, '1.76 m', '183 cm', {{height|ft=5|in=11}}. */
export function parseHeight(raw) {
  const s = stripComments(String(raw ?? ''));
  const t = findTemplates(s, /^(height|convert|cvt)$/)[0];
  if (t) {
    if (t.key === 'height') {
      if (t.named.m) return Math.round(parseFloat(t.named.m) * 100) || null;
      if (t.named.cm) return Math.round(parseFloat(t.named.cm)) || null;
      if (t.named.ft) return Math.round((parseFloat(t.named.ft) * 12 + (parseFloat(t.named.in) || 0)) * 2.54) || null;
    } else {
      const [v, u, v2, u2] = t.positional;
      const x = parseFloat(v);
      if (u === 'm') return Math.round(x * 100);
      if (u === 'cm') return Math.round(x);
      if (u === 'ft' && u2 === 'in') return Math.round((x * 12 + parseFloat(v2)) * 2.54);
      if (u === 'ft') return Math.round(x * 30.48);
    }
  }
  const p = plain(s.replace(/\{\{[^{}]*\}\}/g, (m) => (/^\{\{(height|convert|cvt)/i.test(m) ? '' : m)));
  let m = p.match(/(\d\.\d{1,2})\s*m\b/);
  if (m) return Math.round(parseFloat(m[1]) * 100);
  m = p.match(/(\d{3})\s*cm/);
  if (m) return +m[1];
  m = p.match(/(\d)\s*ft\s*(\d{1,2})\s*in/);
  if (m) return Math.round((+m[1] * 12 + +m[2]) * 2.54);
  return null;
}

/** '1988–1992' → {from:1988,to:1992}; '1990–' → {from:1990,to:null (open)}; '1991' → {from:1991,to:1991}. */
export function parseYears(raw) {
  const p = plain(String(raw ?? '')).replace(/[‒–—−-]/g, '–');
  let m = p.match(/(\d{4})\s*–\s*(\d{4}|\d{2})?/);
  if (m) {
    let to = m[2] ? +m[2] : null;
    if (to != null && to < 100) to = Math.floor(+m[1] / 100) * 100 + to;
    return { from: +m[1], to, open: !m[2] };
  }
  m = p.match(/(\d{4})/);
  return m ? { from: +m[1], to: +m[1], open: false } : null;
}

/** Senior career rows from infobox yearsN/clubsN/capsN/goalsN. Loan rows are kept with loan:true. */
export function parseCareer(box) {
  const out = [];
  for (let i = 1; i <= 40; i++) {
    const years = box[`years${i}`], clubs = box[`clubs${i}`];
    if (years == null && clubs == null) { if (i > 3 && box[`years${i + 1}`] == null) break; continue; }
    const link = parseLinks(clubs ?? '')[0];
    const caps = parseInt(plain(box[`caps${i}`] ?? '').replace(/[()]/g, ''), 10);
    const goals = parseInt(plain(box[`goals${i}`] ?? '').replace(/[()]/g, ''), 10);
    out.push({
      years: parseYears(years), club: link?.target ?? (plain(clubs ?? '') || null), clubText: link?.text ?? plain(clubs ?? ''),
      loan: /loan|→/i.test(clubs ?? ''), caps: Number.isFinite(caps) ? caps : null, goals: Number.isFinite(goals) ? goals : null,
    });
  }
  return out;
}

/** Senior national-team caps/goals from nationalteamN/nationalcapsN (or national_teamN/national_capsN) (youth, B and Olympic teams skipped). */
export function parseNational(box) {
  let caps = 0, goals = 0, team = null;
  const get = (f, i) => box[`national${f}${i}`] ?? box[`national_${f}${i}`];
  for (let i = 1; i <= 12; i++) {
    const t = get('team', i);
    if (t == null) continue;
    const label = plain(t);
    if (!label || /under|u-?\d\d|\bb\b|olympic|youth|amateur|semi-pro|futsal|beach/i.test(label)) continue;
    const c = parseInt(plain(get('caps', i) ?? ''), 10), g = parseInt(plain(get('goals', i) ?? '').replace(/[()]/g, ''), 10);
    if (Number.isFinite(c)) { caps += c; if (Number.isFinite(g)) goals += g; team = team ?? (parseLinks(t)[0]?.target ?? label); }
  }
  return { team, caps, goals };
}

/** Player article → { birthDate, heightCm, pos, posRaw, fullName, career, national, isFootballer } */
export function parsePlayer(wikitext) {
  const text = stripComments(String(wikitext ?? ''));
  const box = findTemplates(text, /^infobox (football biography|footballer|soccer player)/)[0]?.named ?? null;
  if (!box) {
    return { isFootballer: false, birthDate: parseBirthDate(text.slice(0, 3000).match(/\(([^)]*\d{4}[^)]*)\)/)?.[1] ?? ''), heightCm: null, pos: null, career: [] };
  }
  return {
    isFootballer: true,
    fullName: plain(box.full_name ?? box.fullname ?? '') || null,
    birthDate: parseBirthDate(box.birth_date ?? ''),
    heightCm: parseHeight(box.height ?? ''),
    posRaw: plain(box.position ?? '') || null,
    pos: normPos(box.position ?? ''),
    career: parseCareer(box),
    national: parseNational(box),
  };
}

const CLUB_NOISE = /\b(f ?c|a ?f ?c|c ?f|s ?c|a ?s|o ?s ?c|a ?j|u ?s|s ?m|f ?c ?g|ogc|hsc|club|football|de|del|calcio|association|sporting|olympique|stade|racing)\b/g;
/** Comparable key for a club title/label: 'Leeds United A.F.C.' → 'leeds united'. */
export function clubKey(s) {
  return fold(String(s ?? '').replace(/\([^)]*\)/g, '')).replace(CLUB_NOISE, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Was the player at `club` during the season starting `year` (e.g. 1990 for 1990–91)?
 * Returns null (no) or { sure, row } where sure=false for edge spells (joined in year+1 or left in year).
 * `aliases`: extra titles/labels that denote the same club.
 */
export function atClubInSeason(career, year, aliases) {
  const keys = new Set(aliases.map(clubKey).filter(Boolean));
  let best = null;
  for (const row of career) {
    if (!row.years) continue;
    if (!keys.has(clubKey(row.club)) && !keys.has(clubKey(row.clubText))) continue;
    const from = row.years.from, to = row.years.open ? 9999 : row.years.to;
    if (from > year + 1 || to < year) continue;
    const sure = from <= year && to >= year + 1;
    if (!best || (sure && !best.sure)) best = { sure, row };
  }
  return best;
}
