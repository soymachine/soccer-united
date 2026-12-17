// U17/M1 — native-language Wikipedia parsers (tools/data/manager/parse-native.mjs) and native club matching.
// Fixtures are small invented wikitext snippets (invented players and clubs) shaped like the real fr/de/it/es layouts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNativePlayer, parseNativeDate, parseNativeHeight, nativePos, parseNativeYears, parseAppsGoals, parseItSeason } from '../tools/data/manager/parse-native.mjs';
import { clubMatches, atClubNative, looseKey, parseNativeSquad } from '../tools/data/manager/native.mjs';

const FR = `{{Infobox Footballeur
 | nom                 = Gaspard Lemoulin
 | date de naissance   = {{date de naissance|14|3|1966|en football}}
 | taille              = {{Taille|m=1.82}}
 | position            = [[Défenseur (football)|Défenseur central]]
 | parcours senior     = {{trois colonnes
    |[[1985 en football|1985]]-[[1989 en football|1989]]|{{FRA-d}} [[Union sportive de Valbonne|US Valbonne]]|{{0}}98 {{0}}(4)
    |[[1989 en football|1989]]-[[1992 en football|1992]]|{{nobr|{{FRA-d}} [[Stade olympique de Montbrac]]}}|{{0}}87 {{0}}(2)
    |[[1992 en football|1992]]|{{FRA-d}} [[FC Rivelle]]|{{0}}12 {{0|00}}(0)
    | '''1985-1992''' |'''Total''' | '''197 (6)'''
}}
 | sélection nationale = {{trois colonnes
    |[[1986 en football|1986]]-[[1987 en football|1987]]|{{FRA-d}} [[Équipe de France espoirs de football|France espoirs]]|{{0}}{{0}}6 {{0}}(0)
    |[[1990 en football|1990]]-[[1991 en football|1991]]|{{FRA football}} |{{0}}{{0}}3 {{0}}(0)
    }}
}}`;

const FR_OLD = `{{Infobox Footballeur
 | nom = Rémi Talbouet
 | date de naissance = 2 février 1964
 | taille = 1,77 m
 | poste = [[Milieu de terrain]]
 | années = 1983-1988<br>1988-1993
 | clubs = [[AS Corvenne]]<br>[[Stade olympique de Montbrac]]
 | matchs (buts) = 120 (11)<br>140 (17)
}}`;

const DE = `{{Infobox Fußballspieler
| langname                   = Holger Brinkwerth
| geburtstag                 = [[7. September]] [[1962]]
| größe                      = 186 cm
| position                   = [[Torwart]]
| vereine_tabelle =
{{Team-Station|1981–1987|[[SV Hollerbach]]|140 (0)}}
{{Team-Station|1987–1993|[[FC Wendlingen 05]]|176 {{0}}(0)}}
{{Team-Station|1993|→ [[TuS Oberkamp]] (Leihe)|10 {{0}}(0)}}
| nationalmannschaft_tabelle =
{{Team-Station|1982|[[Deutsche Fußballnationalmannschaft (U-21-Männer)|Deutschland U21]]|4 {{0}}(0)}}
{{Team-Station|1989–1991|[[Deutsche Fußballnationalmannschaft|Deutschland]]|2 (0)}}
}}`;

const IT = `{{Sportivo
|Nome = Ottavio Brembilla
|Ruolo = [[Centrocampista]]
|Altezza = 175
|Squadre = {{Carriera sportivo
 |sport = calcio
 |1984-1987|{{Calcio Valsorda|G}}|60 (5)
 |1987-1991|[[Associazione Calcio Montenero|Montenero]]|110 (9)
 |1991-gen. 1992|→ [[Lucenza]]|12 (1)
}}
|SquadreNazionali = {{Carriera sportivo
 |1985-1986|{{NazU|CA|ITA|M|21}}|5 (1)
 |1990|{{Naz|CA|ITA|M}}|1 (0)
}}
}}
{{Bio
|Nome = Ottavio
|Cognome = Brembilla
|GiornoMeseNascita = 30 ottobre
|AnnoNascita = 1965
}}`;

const ES = `{{Ficha de deportista
|deporte = Fútbol
|nombre = Íñigo Zuloarte
|fechadenacimiento = 9 de mayo de 1967 ({{edad|9|05|1967}})
|altura = {{altura|m=1.79}}
|posición = [[Delantero]] centro
|veces internacional = 4
|goles internacional = 1
|selección = {{bandera|ESP}} {{sel|España}}
|equipos =
* [[Club Deportivo Arranbide]]<div style="float:right">(1985-88)</div>
* [[Real Club Valdemora]]<div style="float:right">(1988-92)</div>
}}`;

test('fr infobox: trois colonnes career, birth template, height, position, senior caps only', () => {
  const p = parseNativePlayer('fr', FR);
  assert.equal(p.isFootballer, true);
  assert.equal(p.birthDate, '1966-03-14');
  assert.equal(p.heightCm, 182);
  assert.equal(p.pos, 'DF');
  assert.equal(p.career.length, 3); // total row skipped
  assert.deepEqual(p.career[1].years, { from: 1989, to: 1992, open: false });
  assert.equal(p.career[1].club, 'Stade olympique de Montbrac');
  assert.equal(p.career[1].caps, 87);
  assert.equal(p.career[1].goals, 2);
  assert.equal(p.national.caps, 3); // espoirs excluded
});

test('fr infobox, older <br> columns', () => {
  const p = parseNativePlayer('fr', FR_OLD);
  assert.equal(p.birthDate, '1964-02-02');
  assert.equal(p.heightCm, 177);
  assert.equal(p.pos, 'MF');
  assert.equal(p.career.length, 2);
  assert.equal(p.career[1].club, 'Stade olympique de Montbrac');
  assert.equal(p.career[1].caps, 140);
});

test('de infobox: Team-Station rows, linked date, loan arrow, U21 excluded', () => {
  const p = parseNativePlayer('de', DE);
  assert.equal(p.birthDate, '1962-09-07');
  assert.equal(p.heightCm, 186);
  assert.equal(p.pos, 'GK');
  assert.equal(p.career.length, 3);
  assert.equal(p.career[1].club, 'FC Wendlingen 05');
  assert.equal(p.career[1].caps, 176);
  assert.equal(p.career[2].loan, true);
  assert.equal(p.national.caps, 2);
});

test('it Sportivo + Bio: Carriera sportivo triplets, {{Calcio X|G}} club names, month-abbreviated years', () => {
  const p = parseNativePlayer('it', IT);
  assert.equal(p.birthDate, '1965-10-30');
  assert.equal(p.heightCm, 175);
  assert.equal(p.pos, 'MF');
  assert.equal(p.career[0].club, 'Valsorda');
  assert.deepEqual(p.career[2].years, { from: 1991, to: 1992, open: false });
  assert.equal(p.career[2].loan, true);
  assert.equal(p.national.caps, 1);
});

test('es Ficha: date in words, equipos list with short years, caps fields', () => {
  const p = parseNativePlayer('es', ES);
  assert.equal(p.birthDate, '1967-05-09');
  assert.equal(p.heightCm, 179);
  assert.equal(p.pos, 'FW');
  assert.equal(p.career.length, 2);
  assert.deepEqual(p.career[1].years, { from: 1988, to: 1992, open: false });
  assert.equal(p.career[1].club, 'Real Club Valdemora');
  assert.equal(p.national.caps, 4);
});

test('no infobox → not a footballer', () => {
  assert.equal(parseNativePlayer('fr', "'''Montbrac''' est une commune.").isFootballer, false);
});

test('small native helpers', () => {
  assert.equal(parseNativeDate('de', '[[3. Januar]] [[1970]]'), '1970-01-03');
  assert.equal(parseNativeDate('it', '1 gennaio 1969'), '1969-01-01');
  assert.equal(parseNativeDate('es', '{{fecha de nacimiento|1968|11|2}}'), '1968-11-02');
  assert.equal(parseNativeHeight('1,90 m'), 190);
  assert.equal(parseNativeHeight('172'), 172);
  assert.equal(parseNativeHeight('90'), null);
  assert.equal(nativePos('[[Portiere]]'), 'GK');
  assert.equal(nativePos('Abwehrspieler, Mittelfeld'), 'DF');
  assert.equal(nativePos('[[Attaccante]]'), 'FW');
  assert.equal(nativePos('Lateral izquierdo'), 'DF');
  assert.deepEqual(parseNativeYears('1990–'), { from: 1990, to: null, open: true });
  assert.deepEqual(parseNativeYears('1986-92'), { from: 1986, to: 1992, open: false });
  assert.deepEqual(parseAppsGoals('{{0}}33 {{0}}(15)'), { caps: 33, goals: 15 });
});

test('it season page: Rosa + Statistiche (league apps, sold players in italics)', () => {
  const page = `== Rosa ==
{{Calciatore in rosa/inizio}}
{{Calciatore in rosa|n=|ruolo=P|nazione=ITA|nome=[[Aldo Ferrazzi]]}}
{{Calciatore in rosa|n=|ruolo=D|nazione=ITA|nome=''[[Bruno Colletta]]''}}
{{Calciatore in rosa|n=|ruolo=A|nazione=ARG|nome=[[Ramiro Quintal (calciatore)|Ramiro Quintal]]}}
{{Calciatore in rosa/fine}}
=== Statistiche dei giocatori ===
| {{Sortname|A.|Ferrazzi|Aldo Ferrazzi}} {{Sommastat|C=no |30|-31|?|? |2|-1|?|? }}
| {{Sortname|''B.''|''Colletta''|Bruno Colletta}} {{Sommastat|C=no |4|0|?|? |1|0|?|? }}
| {{Sortname|R.|Quintal|Ramiro Quintal (calciatore)}} {{Sommastat|C=no |27|11|?|? |3|2|?|? }}
| {{Sortname|D.|Pirotta|Dino Pirotta|nolink=1}} {{Sommastat|C=no |1|0|?|? |0|0|?|? }}`;
  const rows = parseItSeason(page);
  assert.equal(rows.length, 4);
  const q = rows.find((r) => r.name === 'Ramiro Quintal');
  assert.equal(q.pos, 'FW'); assert.equal(q.apps, 27); assert.equal(q.goals, 11); assert.equal(q.nat, 'ARG');
  assert.equal(rows.find((r) => r.name === 'Aldo Ferrazzi').goals, 0); // conceded goals are not scored goals
  assert.equal(rows.find((r) => r.name === 'Bruno Colletta').sold, true);
  const d = rows.find((r) => r.name === 'Dino Pirotta');
  assert.equal(d.title, null); assert.equal(d.apps, 1);
});

test('native club matching: token subsets and season placement', () => {
  assert.equal(looseKey('Associazione Calcio Montenero'), 'montenero');
  assert.ok(clubMatches('Montenero', ['Montenero F.C.', 'Associazione Calcio Montenero']));
  assert.ok(!clubMatches('Sporting Lucenza', ['Montenero']));
  const career = [
    { years: { from: 1987, to: 1991, open: false }, club: 'Montenero', clubText: 'Montenero' },
    { years: { from: 1991, to: 1992, open: false }, club: 'Lucenza', clubText: 'Lucenza' },
  ];
  assert.equal(atClubNative(career, 1990, ['Associazione Calcio Montenero']).sure, true);
  assert.equal(atClubNative(career, 1990, ['Lucenza']).sure, false); // joined in 1991: edge
  assert.equal(atClubNative(career, 1985, ['Lucenza']), null);
});

test('native squad SPARQL rows parse', () => {
  const rows = parseNativeSquad({ results: { bindings: [
    { player: { value: 'http://www.wikidata.org/entity/Q1' }, nat: { value: 'Gaspard Lemoulin' }, label: { value: 'Gaspard Lemoulin' },
      minSure: { value: '0' }, from: { value: '1989' }, to: { value: '1992' }, birth: { value: '1966-03-14T00:00:00Z' }, pos: { value: 'defender' }, country: { value: 'France' } },
  ] } });
  assert.equal(rows[0].qid, 'Q1');
  assert.equal(rows[0].sure, true);
  assert.equal(rows[0].birth, '1966-03-14');
  assert.equal(rows[0].pos, 'DF');
  assert.equal(rows[0].en, null);
});

test('es "Clubes" table (rowspan country cell) when the infobox has no team list; reserve rows never match', async () => {
  const { esClubTable } = await import('../tools/data/manager/parse-native.mjs');
  const { RESERVE } = await import('../tools/data/manager/native.mjs');
  const page = `{{Ficha de deportista
|deporte = Fútbol
|nombre = Telmo Arruabide
|fechadenacimiento = 4 de junio de 1964
|posición = [[Defensa (fútbol)|Defensa]]
|equipos =
}}
== Clubes ==
{|align="center" border="1"
|- align=center
!Club
!País
!Año
|-align=center
|[[Club Deportivo Valdemora "B"]]
| rowspan="3" |{{ESP}}
|1982-1985
|-align=center
|[[Club Deportivo Valdemora|C. D. Valdemora]]
|1985-1991
|-align=center
|Real Unión de Arranbide
|1991-1993
|}`;
  const p = parseNativePlayer('es', page);
  assert.equal(p.career.length, 3);
  assert.deepEqual(p.career[1].years, { from: 1985, to: 1991, open: false });
  assert.equal(p.career[1].club, 'Club Deportivo Valdemora');
  assert.equal(p.career[2].club, 'Real Unión de Arranbide');
  assert.equal(esClubTable('== Clubes ==\n{|\n!Nombre\n|-\n|x\n|}').length, 0);
  assert.ok(RESERVE.test('Club Deportivo Valdemora "B"'));
  assert.ok(!RESERVE.test('Club Atlético Valdemora'));
  assert.equal(atClubNative(p.career, 1982, ['Valdemora']), null); // only the B-team row covers 1982
  assert.equal(atClubNative(p.career, 1990, ['Valdemora']).sure, true);
});
