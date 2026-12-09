# Wikipedia squad fixtures (U6, team import parser tests)

Parser test inputs for `tests/u6-game.test.mjs`, so the import is tested offline.

**Every person name in these files is invented.** U6-fix-game (D-U6-fix-game-5) cut the saved
MediaWiki API replies (`action=parse&prop=wikitext`, fetched 2026-12-09) down to a few squad
sections and replaced every player and coach name with a deterministic invented one using
`node tools/teams/scramble-fixture.mjs <in> <out> [--keep "A,B"] [--no-trim]`. The page structure
is unchanged: headings, `{{nat fs (g) player}}` templates, es wikitables, birth-date templates,
shirt numbers, positions, caps, goals and clubs. Prose and `<ref>`s are dropped. The parsed
numbers, positions, caps, clubs and birth years match the original pages.

| file | structure from | kept |
|---|---|---|
| en-1986-fifa-world-cup-squads.json | en "1986 FIFA World Cup squads" | Argentina, Brazil, Bulgaria, South Korea |
| en-1998-fifa-world-cup-squads.json | en "1998 FIFA World Cup squads" | Brazil, France, Norway, Japan |
| en-spain-national-football-team.json | en "Spain national football team" | `{{nat fs g player}}` current squad + recent call-ups |
| es-copa-mundial-1986-espana.synthetic.wikitext | **synthetic** es table layout (es.wikipedia was blocked from the build host) | all |
| es-seleccion-espana.synthetic.wikitext | **synthetic** es national-team layout ("Última convocatoria" wikitable) | all |

Structure derived from Wikipedia text, CC BY-SA 4.0 (attribution: Wikipedia contributors).
Imported real teams are user-local (localStorage / git-ignored `data/teams-custom/`), never shipped.
