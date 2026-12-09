// U6 (D-U6-game-7): Wikipedia squad parser. Pure functions over wikitext; no network here
// (tools/teams/import-wiki.mjs and the FRONT menu fetch; tests run on saved fixtures).
//
// Understands:
//  - en "nat fs player" family: {{nat fs player|no=|pos=|name=|age=|caps=|goals=|club=|clubnat=}},
//    {{nat fs g player ...}} (national-team pages), {{nat fs r player ...}} (recent call-ups),
//    {{football squad player ...}} / {{fs player ...}} (club and older pages);
//  - wikitables (en and es) whose header names a player column and a position column
//    ("No. / Pos. / Player / Date of birth (age) / Caps / Goals / Club",
//     "N.º / Pos. / Jugador / Fecha de nacimiento / PJ / Goles / Club").
// Players are grouped by the deepest heading above them (one squad per heading: the World Cup
// "squads" pages have one heading per country; a national-team page has "Current squad").

/** Language + title from a URL ("https://es.wikipedia.org/wiki/Selección_de_fútbol_de_España"), "en:Title" or a bare title. */
export function parseWikiRef(s, defLang = 'en') {
  const str = String(s ?? '').trim();
  if (!str) return null;
  const m = /^https?:\/\/([a-z]{2,3})(?:\.m)?\.wikipedia\.org\/(?:wiki\/([^?#]+)|w\/index\.php\?(?:.*&)?title=([^&#]+))/i.exec(str);
  let lang = defLang, title = str;
  if (m) { lang = m[1].toLowerCase(); title = m[2] ?? m[3]; }
  else {
    const p = /^([a-z]{2,3}):(.+)$/.exec(str);
    if (p) { lang = p[1]; title = p[2]; }
  }
  try { title = decodeURIComponent(title); } catch { /* keep raw */ }
  title = title.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!title || !/^[a-z]{2,3}$/.test(lang)) return null;
  return { lang, title };
}

/** MediaWiki action API URL returning the page's wikitext (JSON, formatversion 2, follows redirects, CORS-open). */
export function wikiApiUrl(ref) {
  const t = encodeURIComponent(ref.title.replace(/ /g, '_'));
  return `https://${ref.lang}.wikipedia.org/w/api.php?action=parse&page=${t}&prop=wikitext&format=json&formatversion=2&redirects=1&origin=*`;
}

/** Wikitext out of an API reply (formatversion 1 or 2) or the text itself. */
export function wikitextOf(reply) {
  if (typeof reply === 'string') {
    const s = reply.trimStart();
    if (s.startsWith('{"')) { try { return wikitextOf(JSON.parse(s)); } catch { return reply; } }
    return reply;
  }
  const w = reply?.parse?.wikitext;
  return typeof w === 'string' ? w : (w?.['*'] ?? '');
}

// ---------------------------------------------------------------------------
// text cleanup
// ---------------------------------------------------------------------------

/** Plain text of a wikitext fragment: links → label, sortname → "First Last", refs/comments/markup out. */
export function plain(s) {
  let t = String(s ?? '');
  t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/gi, '').replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '');
  t = t.replace(/\{\{\s*(?:sortname|sort name)\s*\|([^|}]*)\|([^|}]*)(?:\|[^}]*)?\}\}/gi, '$1 $2');
  t = t.replace(/\{\{\s*(?:sort|sortsp)\s*\|[^|}]*\|([^}]*)\}\}/gi, '$1');
  t = t.replace(/\{\{\s*(?:abbr|abbrlink|tooltip)\s*\|([^|}]*)(?:\|[^}]*)?\}\}/gi, '$1');
  t = t.replace(/\{\{\s*(?:nowrap|nobreak|small|nobr)\s*\|([^}]*)\}\}/gi, '$1');
  t = t.replace(/\{\{\s*(?:flagicon|flag|fb|fbicon|bandera|bandera2|bandera icono)\s*\|[^}]*\}\}/gi, '');
  for (let k = 0; k < 4 && /\{\{[^{}]*\}\}/.test(t); k++) t = t.replace(/\{\{[^{}]*\}\}/g, '');
  t = t.replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[https?:[^\s\]]+\s*([^\]]*)\]/g, '$1');
  t = t.replace(/'{2,}/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  t = t.replace(/\((?:captain|capitán|c)\)/gi, '').replace(/\s+/g, ' ').trim();
  return t;
}

/** Split the body of a template / table row at top-level separators (ignores ones inside {{ }} and [[ ]]). */
export function splitTop(s, sep = '|') {
  const out = [];
  let depthT = 0, depthL = 0, start = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i], d = s[i + 1];
    if (c === '{' && d === '{') { depthT++; i++; continue; }
    if (c === '}' && d === '}' && depthT > 0) { depthT--; i++; continue; }
    if (c === '[' && d === '[') { depthL++; i++; continue; }
    if (c === ']' && d === ']' && depthL > 0) { depthL--; i++; continue; }
    if (depthT === 0 && depthL === 0 && s.startsWith(sep, i)) { out.push(s.slice(start, i)); start = i + sep.length; i += sep.length - 1; }
  }
  out.push(s.slice(start));
  return out;
}

/** Template body (without the braces) → { name (lower-case, single spaces), pos: [...], named: {k: v} }. */
export function parseTemplate(body) {
  const parts = splitTop(body);
  const name = parts[0].replace(/_/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const pos = [], named = {};
  for (let k = 1; k < parts.length; k++) {
    const q = parts[k], e = q.indexOf('=');
    const lead = e > 0 ? q.slice(0, e) : '';
    if (e > 0 && !/[{[]/.test(lead)) named[lead.trim().toLowerCase()] = q.slice(e + 1).trim();
    else pos.push(q.trim());
  }
  return { name, pos, named };
}

// ---------------------------------------------------------------------------
// fields
// ---------------------------------------------------------------------------

const POS_WORDS = [
  ['GK', /^(gk|g|po|por|pt|arq|goalkeeper|keeper|portero|guardameta|arquero|guardavallas)$/],
  ['DF', /^(df|d|def|dfc|dc?d|li|ld|lb|rb|cb|lwb|rwb|sw|defender|defence|defensa|defensor|lateral|central|libero|líbero|carrilero|centre-back|center-back|full-back|left-back|right-back|zaguero)$/],
  ['MF', /^(mf|m|med|mc|mcd|mco|mi|md|cm|dm|am|lm|rm|cdm|cam|midfielder|midfield|centrocampista|mediocampista|medio|volante|interior|pivote|mediocentro|defensive midfield|attacking midfield|central midfield|left midfield|right midfield)$/],
  ['FW', /^(fw|f|del|dc|ei|ed|st|cf|lw|rw|ss|forward|striker|winger|delantero|extremo|atacante|ariete|punta|centre-forward|center-forward|left winger|right winger|second striker)$/],
];
/** Position text (en/es, abbreviations, "1GK" sort keys, Transfermarkt words) → 'GK'|'DF'|'MF'|'FW'|null. */
export function normPos(s) {
  const t = plain(s).toLowerCase().replace(/^\d+\s*/, '').replace(/[.()]/g, '').trim();
  if (!t) return null;
  for (const [p, re] of POS_WORDS) if (re.test(t)) return p;
  for (const [p, re] of POS_WORDS) for (const w of t.split(/[\s/,-]+/)) if (re.test(w)) return p;
  return null;
}

function int(s) { const m = /-?\d+/.exec(plain(s)); return m ? parseInt(m[0], 10) : null; }

/** Birth date out of an age cell ({{birth date and age(2)|...}}, {{fecha de nacimiento|...}}, "5 April 1960 (aged 26)"). */
export function parseBirth(s) {
  const str = String(s ?? '');
  const m = /\{\{([^{}]*)\}\}/.exec(str);
  if (m) {
    const nums = parseTemplate(m[1]).pos.map((x) => x.trim()).filter((x) => /^\d{1,4}$/.test(x)).map(Number);
    // a triple is y|m|d (en) or d|m|y (es); with two triples the earlier date is the birth
    const tri = (k) => (nums[k] > 1800 ? { y: nums[k], m: nums[k + 1], d: nums[k + 2] } : nums[k + 2] > 1800 ? { y: nums[k + 2], m: nums[k + 1], d: nums[k] } : null);
    const a = nums.length >= 3 ? tri(0) : null, b = nums.length >= 6 ? tri(3) : null;
    if (a && b) {
      const ka = a.y * 400 + a.m * 32 + a.d, kb = b.y * 400 + b.m * 32 + b.d;
      const [bi, rf] = ka <= kb ? [a, b] : [b, a];
      return { y: bi.y, m: bi.m, d: bi.d, ref: rf };
    }
    if (a) return a;
  }
  const y = /\b(1[89]\d\d|20\d\d)\b/.exec(plain(str));
  return y ? { y: +y[1], m: 7, d: 1 } : null;
}

const HEAD = {
  num: /^(no|nº|n\.º|n°|núm|num|número|dorsal|#|shirt|squad no|kit no)$/,
  pos: /^(pos|position|posición|pos\.|demarcación|posicion)$/,
  name: /^(player|players|name|jugador|jugadores|nombre|futbolista)$/,
  birth: /^(date of birth|date of birth \(age\)|dob|age|born|fecha de nacimiento|fecha de nacimiento \(edad\)|edad|nacimiento|f\. nacimiento)$/,
  caps: /^(caps|apps|pj|partidos|part|internacionalidades|int|pj\/goles)$/,
  goals: /^(goals|goles|gol|g)$/,
  club: /^(club|club team|team|equipo|club actual)$/,
};
function headKey(cell) {
  const t = plain(cell).toLowerCase().replace(/[.:]+$/, '').replace(/\s+/g, ' ').trim();
  for (const k in HEAD) if (HEAD[k].test(t)) return k;
  return null;
}

// ---------------------------------------------------------------------------
// page scan
// ---------------------------------------------------------------------------

const PLAYER_TPL = /^(nat fs (g |r )?player|national football squad player|football squad player|fs player|nat fs player2)$/;
const COACH = /^(?:\*\s*)?(?:'''\s*)?(head coach|manager|coach|trainer|entrenador|seleccionador|director técnico|dt)\s*:?\s*(?:''')?\s*:?\s*(.+)$/i;

function playerFromTemplate(tp) {
  const g = (k) => tp.named[k] ?? '';
  const name = plain(g('name'));
  if (!name) return null;
  const birth = parseBirth(g('age') || g('dob') || g('born'));
  return {
    num: int(g('no')), pos: normPos(g('pos')), name,
    caps: int(g('caps')), goals: int(g('goals')),
    club: plain(g('club')), clubnat: plain(g('clubnat')).toUpperCase(),
    birth, captain: /captain|capit/i.test(g('other')), recent: tp.name.includes(' r '),
  };
}

function parseTable(block) {
  // block: text between "{|" and "|}" (exclusive)
  const rows = block.split(/\n\|-[^\n]*/);
  let cols = null;
  const players = [];
  for (const row of rows) {
    const cells = [];
    let isHead = false;
    for (const line of row.split('\n')) {
      const l = line.trim();
      if (!l || l.startsWith('|+') || l.startsWith('{|')) continue;
      if (l[0] !== '|' && l[0] !== '!') { if (cells.length) cells[cells.length - 1] += ' ' + l; continue; }
      if (l[0] === '!') isHead = true;
      const sep = l[0] === '!' ? (l.includes('!!') ? '!!' : '||') : '||';
      for (let c of splitTop(l.slice(1), sep)) {
        const parts = splitTop(c, '|');           // "style=..| value"
        if (parts.length > 1 && /=/.test(parts[0]) && !/\[\[|\{\{/.test(parts[0])) c = parts.slice(1).join('|');
        cells.push(c.trim());
      }
    }
    if (!cells.length) continue;
    if (!cols && isHead) {
      const keys = cells.map(headKey);
      if (keys.includes('name') && keys.includes('pos')) cols = keys;
      continue;
    }
    if (!cols) continue;
    const at = (k) => { const j = cols.indexOf(k); return j >= 0 && j < cells.length ? cells[j] : ''; };
    const name = plain(at('name'));
    const pos = normPos(at('pos'));
    if (!name || !pos) continue;
    const cg = at('caps');
    let caps = int(cg), goals = int(at('goals'));
    if (goals === null && /\d+\s*\/\s*\d+/.test(plain(cg))) goals = int(plain(cg).split('/')[1]);   // "PJ/Goles" = "45/3"
    players.push({ num: int(at('num')), pos, name, caps, goals, club: plain(at('club')), clubnat: '', birth: parseBirth(at('birth')), captain: /\(c\)|capit|captain/i.test(at('name')), recent: false });
  }
  return players;
}

/**
 * Parse a page's wikitext into squads: [{ heading, path: [h2, h3, ...], coach, players: [...] }].
 * Player: { num|null, pos 'GK'|'DF'|'MF'|'FW'|null, name, caps|null, goals|null, club, clubnat,
 * birth {y,m,d,ref?}|null, captain, recent }. o.title (page title) and o.year are passed through.
 */
export function parseWikitext(text, o = {}) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '');
  const squads = [];
  const path = [];
  let cur = null, coach = '';
  const squadFor = (recent = false) => {
    const h0 = path.length ? path[path.length - 1] : (o.title ?? '');
    const heading = recent && !/recent|reciente/i.test(h0) ? `${h0} (recent call-ups)` : h0;
    if (!cur || cur.heading !== heading || cur.closed) {
      cur = { heading, path: path.slice(), coach, players: [], closed: false };
      squads.push(cur);
    }
    return cur;
  };
  let i = 0;
  const n = src.length;
  let lineStart = true;
  while (i < n) {
    if (lineStart) {
      const e = src.indexOf('\n', i), line = src.slice(i, e < 0 ? n : e);
      const h = /^(={2,6})\s*(.*?)\s*\1\s*$/.exec(line);
      if (h) {
        const lv = h[1].length - 2;
        path.length = Math.min(path.length, lv);
        while (path.length < lv) path.push('');
        path.push(plain(h[2]));
        coach = ''; cur = null;
        i = e < 0 ? n : e + 1; continue;
      }
      const c = COACH.exec(line.trim());
      if (c && c[2].length < 200) { coach = plain(c[2]); if (cur) cur.coach = coach; }
      if (line.startsWith('{|')) {
        let depth = 0, j = i, end = -1;
        while (j < n) {                              // nested tables: match "{|" / "|}" at line starts
          const le = src.indexOf('\n', j), ln = src.slice(j, le < 0 ? n : le).trim();
          if (ln.startsWith('{|')) depth++;
          if (ln.startsWith('|}')) { depth--; if (depth === 0) { end = le < 0 ? n : le; break; } }
          j = le < 0 ? n : le + 1;
        }
        if (end < 0) end = n;
        const ps = parseTable(src.slice(i + 2, end));
        if (ps.length) { const sq = squadFor(); for (const p of ps) sq.players.push(p); }
        i = end; lineStart = false; continue;
      }
    }
    if (src[i] === '{' && src[i + 1] === '{') {
      let depth = 0, j = i;
      for (; j < n - 1; j++) {
        if (src[j] === '{' && src[j + 1] === '{') { depth++; j++; } else if (src[j] === '}' && src[j + 1] === '}') { depth--; j++; if (depth === 0) break; }
      }
      const body = src.slice(i + 2, j - 1);
      const tp = parseTemplate(body);
      if (PLAYER_TPL.test(tp.name)) {
        const p = playerFromTemplate(tp);
        if (p) squadFor(p.recent).players.push(p);
      } else if (/^nat fs (g |r )?end$/.test(tp.name) && cur) cur.closed = true;
      i = j + 1; lineStart = false; continue;
    }
    lineStart = src[i] === '\n';
    i++;
  }
  for (const s of squads) delete s.closed;
  return { title: o.title ?? '', squads: squads.filter((s) => s.players.length) };
}

/** Tournament / reference year: o.year, else the first 19xx/20xx in the title, else null. */
export function yearOf(title, heading) {
  const m = /\b(18[6-9]\d|19\d\d|20\d\d)\b/.exec(`${title ?? ''} ${heading ?? ''}`);
  return m ? +m[1] : null;
}
