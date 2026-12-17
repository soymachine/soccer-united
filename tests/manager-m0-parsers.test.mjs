// U16/M0 — manager-mode data probe parsers (tools/data/manager/). Fixtures are small invented
// wikitext snippets (invented clubs and players), shaped like the real en.wikipedia layouts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findTemplates, parseLinks, plain, sections, wikitables, splitTopLevel } from '../tools/data/manager/wikitext.mjs';
import { parseLeagueSeason, parseSportsTable } from '../tools/data/manager/parse-league.mjs';
import { parseClubSeason, normPos, parseApps, natFrom, firstTeamText } from '../tools/data/manager/parse-club.mjs';
import { parsePlayer, parseBirthDate, parseHeight, parseYears, atClubInSeason, clubKey } from '../tools/data/manager/parse-player.mjs';

const LEAGUE = `{{Infobox football league season
| name = [[Imaginary League]]
| champions = [[Northport Rovers F.C.|Northport]]
| top_goalscorer = [[Tam Quillby]]<br>(19 goals)<ref>{{cite web|url=x|title=y}}</ref>
}}
==League table==
<onlyinclude>{{#invoke:sports table|main|style=WDL
<!--Team positions-->
|team_order=NOR, VAL, EAS
|win_NOR=20|draw_NOR=5|loss_NOR=3|gf_NOR=60|ga_NOR=20
|win_VAL=15|draw_VAL=8|loss_VAL=5|gf_VAL=50|ga_VAL=30
|win_EAS=2 |draw_EAS=6|loss_EAS=20|gf_EAS=15|ga_EAS=70
|adjust_points_VAL=-1
|name_NOR=[[Northport Rovers F.C.|Northport Rovers]]
|name_VAL=[[Valley Town A.F.C.|Valley Town]]
|name_EAS=[[Eastham United F.C.|Eastham United]]
}}</onlyinclude>
==Top scorers==
{| class="wikitable"
! Rank !! Player !! Club !! Goals
|-
|align=center| '''1'''||{{flagicon|ENG}} '''[[Tam Quillby]]''' || [[Northport Rovers F.C.|Northport Rovers]] ||align=center| 19
|-
|align=center| 2||{{flagicon|SCO}} [[Rab Fennick (footballer)|Rab Fennick]] || [[Valley Town A.F.C.|Valley Town]] || 15
|}
`;

const LEAGUE_TEAMN = `{{#invoke:sports table|main|style=WDL|winpoints=2
|team1=AA |name_AA =[[Olympique Imaginaire|Imaginaire]]
|team2=BB|name_BB=[[FC Nulleville|Nulleville]]
|win_AA=10|draw_AA=2|loss_AA=1|gf_AA=30|ga_AA=9
}}`;

test('sports table: team_order, names, W/D/L, point adjustment', () => {
  const r = parseLeagueSeason(LEAGUE);
  assert.deepEqual(r.clubs.map((c) => c.title), ['Northport Rovers F.C.', 'Valley Town A.F.C.', 'Eastham United F.C.']);
  assert.equal(r.table[0].w, 20); assert.equal(r.table[1].adjust, -1); assert.equal(r.table[2].ga, 70);
  assert.equal(r.infobox.champions, 'Northport Rovers F.C.');
  assert.equal(r.infobox.topGoalscorer, 'Tam Quillby');
});

test('sports table: teamN=CODE layout and win points', () => {
  const t = parseSportsTable(LEAGUE_TEAMN);
  assert.deepEqual(t.map((x) => [x.code, x.title, x.name]), [['AA', 'Olympique Imaginaire', 'Imaginaire'], ['BB', 'FC Nulleville', 'Nulleville']]);
  assert.equal(t[0].winPoints, 2); assert.equal(t[0].w, 10); assert.equal(t[1].w, null);
});

test('top scorers table', () => {
  const r = parseLeagueSeason(LEAGUE).topScorers;
  assert.equal(r.length, 2);
  assert.deepEqual(r[1], { rank: 2, player: { title: 'Rab Fennick (footballer)', name: 'Rab Fennick' }, club: { title: 'Valley Town A.F.C.', name: 'Valley Town' }, goals: 15 });
});

const CLUB_TPL = `==Players==
===First-team squad===
{{fs start}}
{{fs player|nonumber=yes|nat=ENG|pos=GK|name=[[Olly Brankstone]]}}
{{fs player|no=4|nat=SCO|pos=DF|name=[[Fergus Moyle (footballer)|Fergus Moyle]]<ref>born elsewhere</ref>|other=captain}}
{{fs mid}}
{{fs player|nonumber=yes|nat=WAL|pos=FW|name=Unlinked Pryce}}
{{fs end}}
==Reserves and academy==
{{fs player|nonumber=yes|nat=ENG|pos=MF|name=[[Kid Reservist]]}}
==Transfers==
===In===
{| class="wikitable"
! Date !! Pos !! Name !! From !! Fee
|-
| 1 July 1990 || DF || [[Fergus Moyle (footballer)|Fergus Moyle]] || [[Valley Town A.F.C.|Valley Town]] || £100,000
|}
===Out===
{| class="wikitable"
! Date !! Name !! To !! Fee
|-
| 3 March 1991 || [[Gil Departa]] || [[Eastham United F.C.]] || Free
|}
`;

test('club season: squad templates, red-link names, reserves excluded, transfers in/out', () => {
  const r = parseClubSeason(CLUB_TPL);
  assert.deepEqual(r.squad.map((p) => [p.title, p.name, p.pos, p.nat]), [
    ['Olly Brankstone', 'Olly Brankstone', 'GK', 'ENG'],
    ['Fergus Moyle (footballer)', 'Fergus Moyle', 'DF', 'SCO'],
    [null, 'Unlinked Pryce', 'FW', 'WAL'],
  ]);
  assert.equal(r.squad[1].no, 4); assert.equal(r.squad[1].other, 'captain');
  assert.deepEqual(r.transfers.map((t) => [t.dir, t.title, t.club, t.fee]), [
    ['in', 'Fergus Moyle (footballer)', 'Valley Town A.F.C.', '£100,000'],
    ['out', 'Gil Departa', 'Eastham United F.C.', 'Free'],
  ]);
});

const CLUB_LIST_EXT = `==Squad==
===Goalkeepers===
* {{flagicon|ZIM}} [[Bram Kettering]]
===Defenders===
* {{flagicon|SWE}} [[Lars Imagin]]
===Attackers===
* {{flagicon|WAL}} [[Dai Notreal]]
==Squad statistics==
===Appearances and goals===
{{Extended football squad start|Division 1|FA Cup}}
{{Extended football squad player|no=	|nat=	WAL	|pos=	FW	|name=	[[Dai Notreal]]	|	37+1	|	16	|	7+0	|	5	}}
{{Extended football squad player|no=	|nat=	SWE	|pos=	DF	|name=	[[Lars Imagin]]	|	32+0	|	0	|	5+0	|	0	}}
|}
`;

test('club season: bulleted lists by position + extended stats template (league apps = first pair)', () => {
  const r = parseClubSeason(CLUB_LIST_EXT);
  const by = Object.fromEntries(r.squad.map((p) => [p.title, p]));
  assert.equal(r.squad.length, 3);
  assert.equal(by['Bram Kettering'].pos, 'GK'); assert.equal(by['Bram Kettering'].nat, 'ZIM'); assert.equal(by['Bram Kettering'].apps, undefined);
  assert.equal(by['Dai Notreal'].apps, 38); assert.equal(by['Dai Notreal'].goals, 16); assert.equal(by['Dai Notreal'].pos, 'FW');
  assert.equal(by['Lars Imagin'].apps, 32);
  assert.ok(by['Lars Imagin'].via.includes('list') && by['Lars Imagin'].via.includes('template'));
});

const CLUB_TABLE = `== Player details ==
{| class="wikitable" style="text-align:center"
|-
!rowspan="2"|Pos.
!rowspan="2"|Name
!colspan="2"|League
!colspan="2"|League Cup
|-
!Apps
!Goals
!Apps
!Goals
|-
|align="left"|DF||align="left"|{{flagicon|SCO}} [[Hamish Fabrice]]
|29 (4)||1||2||0
|-
|align="left"|GK||align="left"|{{flagicon|ENG}} [[Wes Gloveman]]
|38||0||3||0
|}`;

test('club season: two-row header stats table (rowspan/colspan, "29 (4)" apps)', () => {
  const r = parseClubSeason(CLUB_TABLE);
  assert.deepEqual(r.squad.map((p) => [p.title, p.pos, p.nat, p.apps, p.goals]), [
    ['Hamish Fabrice', 'DF', 'SCO', 33, 1],
    ['Wes Gloveman', 'GK', 'ENG', 38, 0],
  ]);
});

const PLAYER = `{{Short description|Invented footballer}}
{{Infobox football biography
| name = Tam Quillby
| full_name = Thomas Quillby
| birth_date = {{birth date and age|1964|3|9|df=y}}<ref>{{cite web|url=a|title=b}}</ref>
| height = {{convert|1.83|m|order=flip}}
| position = [[Forward (association football)|Striker]]
| years1 = 1982–1986 | clubs1 = [[Eastham United F.C.|Eastham]] | caps1 = 120 | goals1 = 41
| years2 = 1986–1992 | clubs2 = [[Northport Rovers F.C.|Northport Rovers]] | caps2 = 201 | goals2 = (88)
| years3 = 1989 | clubs3 = → [[Valley Town A.F.C.|Valley Town]] (loan) | caps3 = 5 | goals3 = 1
| years4 = 1992– | clubs4 = [[FC Nulleville]] | caps4 = 10 | goals4 = 2
| nationalyears1 = 1983–1985 | nationalteam1 = [[Imaginaria national under-21 football team|Imaginaria U21]] | nationalcaps1 = 9 | nationalgoals1 = 4
| national_years2 = 1986–1993 | national_team2 = [[Imaginaria national football team|Imaginaria]] | national_caps2 = 31 | national_goals2 = [[List of goals|12]]
}}
'''Tam Quillby''' (born 9 March 1964) is an invented footballer.`;

test('player article: infobox birth date, height, position, career', () => {
  const p = parsePlayer(PLAYER);
  assert.equal(p.isFootballer, true);
  assert.equal(p.birthDate, '1964-03-09'); assert.equal(p.heightCm, 183); assert.equal(p.pos, 'FW');
  assert.equal(p.fullName, 'Thomas Quillby');
  assert.equal(p.career.length, 4);
  assert.deepEqual(p.career[1], { years: { from: 1986, to: 1992, open: false }, club: 'Northport Rovers F.C.', clubText: 'Northport Rovers', loan: false, caps: 201, goals: 88 });
  assert.equal(p.career[2].loan, true);
  assert.deepEqual(p.career[3].years, { from: 1992, to: null, open: true });
  assert.deepEqual(p.national, { team: 'Imaginaria national football team', caps: 31, goals: 12 });
});

test('career: who was at club X in season 1990–91 (sure, edge, aliases, no)', () => {
  const { career } = parsePlayer(PLAYER);
  const r = atClubInSeason(career, 1990, ['Northport Rovers F.C.', 'Northport Rovers']);
  assert.equal(r.sure, true); assert.equal(r.row.caps, 201);
  assert.equal(atClubInSeason(career, 1990, ['Eastham United F.C.']), null);
  // joined in 1992 → edge for 1991–92, open-ended spell is current
  const e = atClubInSeason(career, 1991, ['FC Nulleville']);
  assert.equal(e.sure, false);
  assert.equal(atClubInSeason(career, 1993, ['Nulleville']).sure, true);
  assert.equal(clubKey('Leeds Imaginary A.F.C.'), clubKey('Leeds Imaginary F.C.'));
});

test('birth date / height / years / position helpers', () => {
  assert.equal(parseBirthDate('{{birth date|1960|11|30}}'), '1960-11-30');
  assert.equal(parseBirthDate('{{bda|1971|2|1}}'), '1971-02-01');
  assert.equal(parseBirthDate('30 November 1960'), '1960-11-30');
  assert.equal(parseBirthDate('November 30, 1960'), '1960-11-30');
  assert.equal(parseBirthDate('{{birth year and age|1958}}'), '1958');
  assert.equal(parseBirthDate('unknown'), null);
  assert.equal(parseHeight('{{height|m=1.76}}'), 176);
  assert.equal(parseHeight('1.76 m<ref>x</ref>'), 176);
  assert.equal(parseHeight('{{height|ft=5|in=11}}'), 180);
  assert.equal(parseHeight('183 cm'), 183);
  assert.equal(parseHeight(''), null);
  assert.deepEqual(parseYears('1988–92'), { from: 1988, to: 1992, open: false });
  assert.deepEqual(parseYears('1990-1991'), { from: 1990, to: 1991, open: false });
  assert.equal(normPos('[[Defender (association football)|Centre-back]]'), 'DF');
  assert.equal(normPos('Goalkeeper'), 'GK'); assert.equal(normPos('Winger'), 'MF'); assert.equal(normPos('Striker'), 'FW');
  assert.equal(parseApps('23+0'), 23); assert.equal(parseApps('–'), null);
  assert.equal(natFrom('{{flagicon|NIR}} [[X]]'), 'NIR'); assert.equal(natFrom('[[X]]'), null);
});

test('wikitext helpers: nested templates, links, plain text, sections, tables', () => {
  assert.deepEqual(splitTopLevel('a|{{b|c}}|[[d|e]]'), ['a', '{{b|c}}', '[[d|e]]']);
  const t = findTemplates('x {{outer|a={{inner|1}}|b}} y', 'inner');
  assert.equal(t.length, 1); assert.deepEqual(t[0].positional, ['1']);
  assert.deepEqual(parseLinks('[[File:x.png]] [[a_b|C]] [[D#e]]'), [{ target: 'A b', text: 'C' }, { target: 'D', text: 'D' }]);
  assert.equal(plain("'''[[A|B]]''' {{flagicon|ENG}} {{sortname|Jo|Bloggs}}<ref>r</ref>"), 'B Jo Bloggs');
  const s = sections('lead\n==One==\na\n===Sub===\nb\n==Two==\nc');
  assert.deepEqual(s.map((x) => [x.level, x.title]), [[0, ''], [2, 'One'], [3, 'Sub'], [2, 'Two']]);
  assert.match(s[1].body, /Sub/);
  const tb = wikitables('\n\n{| class="wikitable"\n! A !! B\n|-\n| 1 || [[x|2]]\n|}');
  assert.deepEqual(tb[0].rows.map((r) => r.map((c) => c.text)), [['A', 'B'], ['1', '2']]);
  assert.ok(!/Kid/.test(firstTeamText(CLUB_TPL)));
});
