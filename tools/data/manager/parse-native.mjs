// parse-native.mjs — U17/M1: player articles on the French, German, Italian and Spanish Wikipedias.
// Each language has its own infobox and career-table layout:
//   fr  {{Infobox Footballeur | date de naissance = {{date de naissance|14|3|1966}} | taille = {{Taille|m=1.82}}
//        | position = [[Attaquant (football)|Attaquant]] | parcours senior = {{trois colonnes |1984-1985|[[Club]]|33 (15) …}}
//        | sélection nationale = {{trois colonnes …}} }}   (older pages: années / clubs / matchs (buts) with <br>)
//   de  {{Infobox Fußballspieler | geburtstag = [[7. September]] [[1962]] | größe = 186 cm | position = …
//        | vereine_tabelle = {{Team-Station|1981–1987|[[Club]]|140 (3)}} … | nationalmannschaft_tabelle = … }}
//        (older pages: jahre / vereine / spiele (tore) with <br />)
//   it  {{Sportivo | Ruolo = [[Difensore (calcio)|Difensore]] | Altezza = 180
//        | Squadre = {{Carriera sportivo |1984-1991|Club|110 (9) …}} | SquadreNazionali = … }} + {{Bio |GiornoMeseNascita = 30 ottobre |AnnoNascita = 1965}}
//   es  {{Ficha de deportista | fechadenacimiento = 9 de mayo de 1967 | altura = {{altura|m=1.79}} | posición = [[Delantero]]
//        | equipos = * [[Club]] <div…>(1983-95)</div> … | veces internacional = 4 | goles internacional = 1 }}
// All return the same shape as parse-player.mjs parsePlayer: { isFootballer, birthDate, heightCm, pos, career, national }.
import { findTemplates, parseLinks, plain, stripComments, splitTopLevel, fold, sections, wikitables } from './wikitext.mjs';

const pad = (n) => String(n).padStart(2, '0');
const MONTHS = {
  fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
  de: ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'],
  it: ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'],
  es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'],
};
const monthOf = (lang, w) => {
  const f = fold(w);
  const i = MONTHS[lang].findIndex((m) => fold(m) === f || (f.length >= 3 && fold(m).startsWith(f.replace(/\.$/, ''))));
  return i >= 0 ? i + 1 : null;
};

/** '5 novembre 1963' (fr/it), '21. März 1961' (de), '22 de julio de 1963' (es) → 'YYYY-MM-DD' | 'YYYY' | null. */
export function parseNativeDate(lang, raw) {
  const s = stripComments(String(raw ?? ''));
  // date templates: fr {{date de naissance|d|m|y}}, {{date|d|m|y}}; es {{fecha de nacimiento|y|m|d}}; de {{Geburtsdatum|…}} rare
  const t = findTemplates(s, /^(date de naissance|date|date de naissance-|naissance|fecha de nacimiento|fecha|edad|geburtsdatum)$/)[0];
  if (t) {
    const nums = t.positional.map((v) => v.trim());
    if (/^fecha|^edad/.test(t.key)) {
      // es {{fecha de nacimiento|1963|7|22}} (y m d); {{edad|22|07|1963}} (d m y)
      const [a, b, c] = nums.map((v) => parseInt(v, 10));
      if (t.key === 'edad' && c > 1800) return `${c}-${pad(b)}-${pad(a)}`;
      if (a > 1800 && b >= 1 && b <= 12 && c >= 1) return `${a}-${pad(b)}-${pad(c)}`;
    } else {
      const d = parseInt(nums[0], 10), y = parseInt(nums[2], 10);
      const m = /^\d+$/.test(nums[1] ?? '') ? parseInt(nums[1], 10) : monthOf(lang, nums[1] ?? '');
      if (y > 1800 && m >= 1 && m <= 12 && d >= 1 && d <= 31) return `${y}-${pad(m)}-${pad(d)}`;
      if (y > 1800) return String(y);
    }
  }
  const p = plain(s).replace(/\s+/g, ' ');
  let m = p.match(/(\d{1,2})(?:er|º|°)?\.?\s+(?:de\s+)?([A-Za-zÀ-ÿ]+)\.?\s+(?:de\s+)?(\d{4})/);
  if (m) { const mo = monthOf(lang, m[2]); if (mo) return `${m[3]}-${pad(mo)}-${pad(+m[1])}`; }
  m = p.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[0];
  m = p.match(/\b(19\d\d|20\d\d)\b/);
  return m ? m[1] : null;
}

/** Height → cm: {{Taille|m=1.76}}, {{altura|m=1.68}}, '1,80 m', '174 cm', '180' (it, cm). */
export function parseNativeHeight(raw) {
  const s = stripComments(String(raw ?? ''));
  const t = findTemplates(s, /^(taille|altura|height|größe|groesse|convert)$/)[0];
  if (t) {
    if (t.named.m) return okCm(parseFloat(t.named.m.replace(',', '.')) * 100);
    if (t.named.cm) return okCm(parseFloat(t.named.cm));
    const v = parseFloat((t.positional[0] ?? '').replace(',', '.'));
    if (Number.isFinite(v)) return okCm(v < 3 ? v * 100 : v);
  }
  const p = plain(s).replace(',', '.');
  let m = p.match(/(\d\.\d{1,2})\s*m\b/);
  if (m) return okCm(parseFloat(m[1]) * 100);
  m = p.match(/(\d{3})\s*(cm)?/);
  if (m) return okCm(+m[1]);
  return null;
}
const okCm = (v) => (Number.isFinite(v) && v > 140 && v < 215 ? Math.round(v) : null);

/** Native position label → GK|DF|MF|FW|null (first role named wins). */
export function nativePos(raw) {
  const t = fold(plain(String(raw ?? '')));
  if (!t) return null;
  const rules = [
    ['GK', /gardien|torwart|torhuter|tormann|portiere|portero|guardameta|arquero|goalkeeper/],
    ['DF', /defenseur|defense|arriere|lateral|libero|verteidiger|abwehr|innenverteidiger|aussenverteidiger|difensore|terzino|stopper|defensa|defensor|zaguero|central defens|vorstopper/],
    ['MF', /milieu|mittelfeld|centrocampista|mediano|regista|trequartista|mediocampista|centrocampist|medio|interior|volante|pivote|mezzala|ala\b|ailier/],
    ['FW', /attaquant|avant.centre|sturm|sturmer|angriff|mittelsturmer|attaccante|punta|centravanti|delantero|extremo|ariete/],
  ];
  // first role by position in the text
  let best = null, at = Infinity;
  for (const [pos, re] of rules) { const m = t.match(re); if (m && m.index < at) { at = m.index; best = pos; } }
  return best;
}

/** Years label → { from, to, open }: '1984-1985', '1990–gen. 1991', '1986-92', '1998', '1990–'. */
export function parseNativeYears(raw) {
  const p = plain(String(raw ?? '')).replace(/[‒–—−-]/g, '–').replace(/\s+/g, ' ').trim();
  const ys = [...p.matchAll(/\b(\d{4})\b/g)].map((m) => +m[1]);
  if (!ys.length) return null;
  const from = ys[0];
  if (ys.length > 1) return { from, to: ys[ys.length - 1], open: false };
  const short = p.match(/\d{4}\s*–\s*(\d{2})\b/);
  if (short) return { from, to: Math.floor(from / 100) * 100 + +short[1], open: false };
  if (/\d{4}\s*–\s*$/.test(p) || /\d{4}\s*–\s*(heute|oggi|présent|actualidad|presente)/i.test(p)) return { from, to: null, open: true };
  return { from, to: from, open: false };
}

/** '{{0}}33 {{0}}(15)', '110 (9)<ref…>' → { caps, goals }. */
export function parseAppsGoals(raw) {
  const p = plain(stripComments(String(raw ?? ''))).replace(/\s+/g, ' ');
  const m = p.match(/(\d+)\s*\(\s*-?(\d+)\s*\)/);
  if (m) return { caps: +m[1], goals: +m[2] };
  const n = p.match(/^\s*(\d+)/);
  return { caps: n ? +n[1] : null, goals: null };
}

/** Club cell → { club (link target or text), clubText, loan }. Italian {{Calcio Juventus|G}} → 'Juventus'. */
function clubCell(raw) {
  let s = stripComments(String(raw ?? ''));
  const loan = /→|prestito|prêt|leihe|leihgabe|cedido|\(loan\)/i.test(s);
  s = s.replace(/\{\{\s*Calcio\s+([^|}]+)(?:\|[^}]*)?\}\}/gi, '$1');
  s = s.replace(/\{\{\s*(?:nobr|nowrap)\s*\|/gi, '{{x|');
  // unwrap the nobr-like wrapper keeping content
  s = s.replace(/\{\{x\|([\s\S]*)\}\}/, '$1');
  const link = parseLinks(s)[0];
  const text = plain(s).replace(/^→\s*/, '').trim();
  return { club: link?.target ?? (text || null), clubText: link?.text ?? text, loan };
}

/** Rows from triplet templates: {{trois colonnes|y|club|apps|y|club|apps…}} and {{Carriera sportivo|y|club|apps…}}. */
function tripletRows(tplRaw) {
  const tpl = findTemplates(tplRaw, /^(trois colonnes|3 colonnes|carriera sportivo)$/)[0];
  if (!tpl) return [];
  const vals = splitTopLevel(tpl.raw.slice(2, -2)).slice(1)
    .filter((v) => !/^\s*(sport|pos|ruolo)\s*=/.test(v)).map((v) => v.trim());
  const out = [];
  for (let i = 0; i + 1 < vals.length; i += 3) {
    const years = parseNativeYears(vals[i]);
    if (!years || /total/i.test(plain(vals[i + 1] ?? ''))) continue;
    out.push({ years, ...clubCell(vals[i + 1]), ...parseAppsGoals(vals[i + 2] ?? ''), raw: vals[i + 1] });
  }
  return out;
}

/** de {{Team-Station|years|club|apps (goals)}} rows. */
function teamStationRows(text) {
  return findTemplates(text, /^team-station$/).map((t) => {
    const [y, c, a] = t.positional;
    return { years: parseNativeYears(y), ...clubCell(c), ...parseAppsGoals(a ?? ''), raw: c ?? '' };
  }).filter((r) => r.years);
}

/** Parallel <br>-separated columns: années / clubs / matchs (buts) (fr), jahre / vereine / spiele (tore) (de). */
function brColumns(yearsRaw, clubsRaw, appsRaw) {
  const split = (s) => stripComments(String(s ?? '')).split(/<br\s*\/?>|\n\s*\*|\n/i).map((x) => x.trim()).filter(Boolean);
  const Y = split(yearsRaw), C = split(clubsRaw), A = split(appsRaw);
  const out = [];
  for (let i = 0; i < Math.min(Y.length, C.length); i++) {
    const years = parseNativeYears(Y[i]);
    if (!years) continue;
    out.push({ years, ...clubCell(C[i]), ...parseAppsGoals(A[i] ?? ''), raw: C[i] });
  }
  return out;
}

/** es "equipos" bullet list: * [[Club]] <div…>(1983-95)</div> */
function esTeams(raw) {
  const out = [];
  for (const line of stripComments(String(raw ?? '')).split('\n')) {
    if (!/^\s*\*/.test(line)) continue;
    const ym = line.match(/\((\d{4}\s*[-–]\s*(?:\d{2,4})?|\d{4})\)/);
    const years = ym ? parseNativeYears(ym[1]) : null;
    if (!years) continue;
    const c = clubCell(line.replace(/<div[^>]*>[\s\S]*?<\/div>/gi, '').replace(/^\s*\*/, ''));
    out.push({ years, ...c, caps: null, goals: null, raw: line });
  }
  return out;
}

const NOT_SENIOR = /espoir|olympi|junior|u-?\d\d|\bu\d\d\b|under|\bb\b|amateur|militaire|jugend|junioren|olimpica|nazu|giovanil|sub-?\d\d|juvenil|futsal|beach|plage|ostdeutsch|ddr-?b/i;

function nationalFromRows(rows) {
  let caps = 0, goals = 0, team = null;
  for (const r of rows) {
    if (NOT_SENIOR.test(r.raw) || NOT_SENIOR.test(r.clubText ?? '')) continue;
    if (Number.isFinite(r.caps)) { caps += r.caps; goals += r.goals ?? 0; team = team ?? r.clubText ?? null; }
  }
  return { team, caps, goals };
}

const field = (box, ...names) => { for (const n of names) if (box[n] != null && box[n] !== '') return box[n]; return null; };

function parseFr(text) {
  const box = findTemplates(text, /^infobox (footballeur|football joueur|sportif)/)[0]?.named;
  if (!box) return null;
  let career = tripletRows(field(box, 'parcours_senior', 'parcours_pro', 'parcours') ?? '');
  if (!career.length) career = brColumns(box['années'] ?? box.annees, box.clubs ?? box.club, box['matchs_(buts)'] ?? box['m._(b.)']);
  const natRows = tripletRows(field(box, 'sélection_nationale', 'selection_nationale') ?? '');
  const national = natRows.length ? nationalFromRows(natRows)
    : { team: null, caps: parseInt(plain(box['sélections'] ?? '') || '0', 10) || 0, goals: 0 };
  return {
    isFootballer: true,
    birthDate: parseNativeDate('fr', field(box, 'date_de_naissance') ?? ''),
    heightCm: parseNativeHeight(field(box, 'taille') ?? ''),
    pos: nativePos(field(box, 'position', 'poste') ?? ''),
    career, national,
  };
}

function parseDe(text) {
  const box = findTemplates(text, /^infobox fußballspieler|^infobox fussballspieler/)[0]?.named;
  if (!box) return null;
  let career = teamStationRows(field(box, 'vereine_tabelle') ?? '');
  if (!career.length) career = brColumns(box.jahre, box.vereine, box['spiele_(tore)']);
  let natRows = teamStationRows(field(box, 'nationalmannschaft_tabelle') ?? '');
  if (!natRows.length && box.nationalmannschaft) natRows = brColumns(box.nationaljahre, box.nationalmannschaft, box['länderspiele_(tore)']);
  return {
    isFootballer: true,
    birthDate: parseNativeDate('de', field(box, 'geburtstag', 'geburtsdatum') ?? ''),
    heightCm: parseNativeHeight(field(box, 'größe', 'groesse') ?? ''),
    pos: nativePos(field(box, 'position') ?? ''),
    career, national: nationalFromRows(natRows),
  };
}

function parseIt(text) {
  const box = findTemplates(text, /^sportivo$|^calciatore$/)[0]?.named;
  if (!box) return null;
  const bio = findTemplates(text, /^bio$/)[0]?.named ?? {};
  const career = tripletRows(field(box, 'squadre') ?? '');
  const natRows = tripletRows(field(box, 'squadrenazionali') ?? '').map((r) => ({ ...r, raw: r.raw.replace(/\{\{Naz\|[^|}]*\|([A-Z]{3})\|[A-Z]?\|?\}\}/, 'NAZ $1') }));
  const birth = bio.annonascita ? parseNativeDate('it', `${bio.giornomesenascita ?? ''} ${bio.annonascita}`) : null;
  return {
    isFootballer: true,
    birthDate: birth,
    heightCm: parseNativeHeight(field(box, 'altezza') ?? ''),
    pos: nativePos(field(box, 'ruolo') ?? bio.postnazionalità ?? ''),
    career, national: nationalFromRows(natRows),
  };
}

/**
 * es "== Clubes ==" (or "Trayectoria") wikitable: Club | País | Año [| PJ | Goles]. The País cell often has a rowspan, so
 * columns are found per row: the first cell with a 4-digit year is the years cell, the club is the first earlier cell
 * that is not a flag; pure numbers after the years cell are apps and goals.
 */
export function esClubTable(text) {
  const out = [];
  for (const sec of sections(text)) {
    if (!/^(clubes|trayectoria|carrera|equipos)$/i.test(sec.title.trim())) continue;
    for (const t of wikitables(sec.body)) {
      const head = (t.rows.find((r) => r.some((c) => c.header)) ?? []).map((c) => fold(c.text)).join(' ');
      if (!/club|equipo/.test(head) || !/ano|temporada|periodo/.test(head)) continue;
      for (const row of t.rows) {
        if (row.every((c) => c.header)) continue;
        const yi = row.findIndex((c) => /\b\d{4}\b/.test(c.text) && !/\[\[/.test(c.raw));
        if (yi < 0) continue;
        const years = parseNativeYears(row[yi].text);
        const clubC = row.slice(0, yi).find((c) => c.text && !/^\{\{[A-Z]{3}\}\}$/.test(c.raw.trim()) && !/^\{\{(bandera|flag)/i.test(c.raw.trim()));
        if (!years || !clubC) continue;
        const nums = row.slice(yi + 1).map((c) => c.text.trim()).filter((x) => /^\d+$/.test(x)).map(Number);
        out.push({ years, ...clubCell(clubC.raw), caps: nums[0] ?? null, goals: nums[1] ?? null, raw: clubC.raw });
      }
    }
  }
  return out;
}

function parseEs(text) {
  const box = findTemplates(text, /^ficha de (deportista|futbolista)/)[0]?.named;
  if (!box) return null;
  const caps = parseInt(plain(field(box, 'veces_internacional', 'partidos_internacional') ?? ''), 10);
  const goals = parseInt(plain(field(box, 'goles_internacional') ?? ''), 10);
  const sel = plain(field(box, 'selección', 'seleccion') ?? '');
  return {
    isFootballer: /f[uú]tbol/i.test(box.deporte ?? 'fútbol') || !box.deporte,
    birthDate: parseNativeDate('es', field(box, 'fechadenacimiento', 'fecha_de_nacimiento', 'nacimiento') ?? ''),
    heightCm: parseNativeHeight(field(box, 'altura') ?? ''),
    pos: nativePos(field(box, 'posición', 'posicion') ?? ''),
    career: (() => { const c = esTeams(field(box, 'equipos', 'clubes') ?? ''); return c.length ? c : esClubTable(text); })(),
    national: { team: sel || null, caps: Number.isFinite(caps) && !NOT_SENIOR.test(sel) ? caps : 0, goals: Number.isFinite(goals) && !NOT_SENIOR.test(sel) ? goals : 0 },
  };
}

const PARSERS = { fr: parseFr, de: parseDe, it: parseIt, es: parseEs };

/** Native player article → parsePlayer-compatible record. */
export function parseNativePlayer(lang, wikitext) {
  const text = stripComments(String(wikitext ?? ''));
  const r = PARSERS[lang]?.(text);
  if (!r) return { isFootballer: false, birthDate: null, heightCm: null, pos: null, career: [], national: { caps: 0, goals: 0 } };
  for (const row of r.career) { row.club = row.club ?? row.clubText; delete row.raw; }
  return r;
}

export const NATIVE_LANG = { fra1: 'fr', ger1: 'de', ita1: 'it', esp1: 'es', eng1: null, esp2: 'es', ita2: 'it', ger2: 'de' };

const IT_ROLE = { P: 'GK', D: 'DF', C: 'MF', A: 'FW' };
/**
 * it.wikipedia club season page ("<Club> 1990-1991"): "Rosa" {{Calciatore in rosa|ruolo=P|nazione=ITA|nome=[[…]]}} and
 * "Statistiche dei giocatori" {{Sortname|I.|Surname|Full}} {{Sommastat|C=no |apps|goals|…}} (first competition = league).
 * → [{ title, name, pos, nat, sold, apps, goals }]  (sold = italic name: left during the season)
 */
export function parseItSeason(wikitext) {
  const text = stripComments(String(wikitext ?? ''));
  const out = new Map();
  for (const t of findTemplates(text, /^calciatore in rosa$/)) {
    const raw = t.named.nome ?? '';
    const link = parseLinks(raw)[0];
    const name = link?.text ?? plain(raw);
    if (!name) continue;
    const key = fold(link?.target ?? name);
    out.set(key, { title: link?.target ?? null, name, pos: IT_ROLE[(t.named.ruolo ?? '').trim().toUpperCase()] ?? null,
      nat: (t.named.nazione ?? '').trim() || null, sold: /''/.test(raw), apps: null, goals: null });
  }
  // statistics: a Sortname followed by a Sommastat on the same line
  for (const line of text.split('\n')) {
    const sn = findTemplates(line, /^sortname$/)[0];
    const ss = findTemplates(line, /^sommastat$/)[0];
    if (!sn || !ss) continue;
    const full = (sn.positional[2] ?? `${sn.positional[0]} ${sn.positional[1]}`).replace(/''/g, '').trim();
    const vals = ss.positional.map((v) => v.trim());
    const apps = parseInt(vals[0], 10), goals = parseInt(vals[1], 10);
    const key = fold(full);
    const cur = out.get(key) ?? [...out.values()].find((p) => fold(p.name) === fold(full.replace(/\s*\(.*\)$/, '')));
    const rec = cur ?? { title: /nolink/.test(sn.raw) ? null : full, name: full.replace(/\s*\(.*\)$/, ''), pos: null, nat: null, sold: /''/.test(sn.raw), apps: null, goals: null };
    if (Number.isFinite(apps)) rec.apps = apps;
    if (Number.isFinite(goals)) rec.goals = Math.max(0, goals); // keepers: goals conceded are negative
    if (!cur) out.set(key, rec);
  }
  return [...out.values()];
}
