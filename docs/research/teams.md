# R1 research — Teams, kits, invented squads

> **Superseded for squads (International Cup round, 2026-12-10):** `data/teams.json` is now
> produced by `tools/data/import-pes5.mjs` from `tools/data/pes5-squads.json`: 53 national teams
> with mid-2000s (2005/06) squads, player names deliberately altered from the real ones, ratings
> scaled to 1..10 from their real level, plus a `region` field (EUR SAM NCA AFR ASI) for the cup
> draw. The 24 teams below keep their researched kits; the other 29 use era kit colours. The
> invented-squad method in §5 describes the previous data only. See DECISIONS D-CUP-1.

Data file: `data/teams.json` (generated; 24 teams × 16 players = 384 invented players).
Status: research data, ready to consume. Kit hexes are sourced or marked approximate (see §3). Names are fictional (see §5).

## 1. `data/teams.json` schema (v1)

```jsonc
{
  "version": 1,
  "generated": "2026-12-06",
  "gkCandidates": ["#30A030","#E0D020","#909090","#202020","#E04020","#7040B0"], // runtime GK fallback list (§4)
  "kitPalette": [{"name":"white","hex":"#F0F0F0"}, ... 16 entries],   // shared 90s "KIT16" master palette (§6)
  "teams": [{
    "code": "BRA",              // 3-letter code (FIFA-style), unique
    "name": "Brazil",           // display name (mixed case)
    "short": "BRAZIL",          // upper-case HUD name, <= 9 chars, ASCII
    "tier": 1,                  // 1 strong, 2 mid, 3 weaker (already baked into attributes)
    "wiki": "https://en.wikipedia.org/wiki/...", // colour source page
    "formation": "4-4-2",
    "kits": {
      "home": {
        "pattern": "plain|vstripes|hoops|sash|halves|checks|sleeves",
        "shirt":  "#RRGGBB",    // main body colour (source value)
        "shirt2": "#RRGGBB",    // secondary: trim (plain), stripe colour (vstripes/hoops),
                                //   sash colour (sash), 2nd half (halves), 2nd check (checks),
                                //   sleeve colour (sleeves)
        "shorts": "#RRGGBB",
        "socks":  "#RRGGBB",
        "src": "wiki-2026|approx",   // wiki-2026 = copied from Wikipedia infobox kit params; approx = traditional/flag colour estimate
        "note": "free text: what is traditional vs 2026",
        "q12":   {"shirt":"#F0E040", ...},  // each channel snapped to n*16, n in 0..15 (same grid as ref, see §6)
        "kit16": {"shirt":"yellow", ...}     // nearest KIT16 entry by OKLab distance
      },
      "away": { ...same... }
    },
    "gk": {"shirt":"#RRGGBB","q12":"#...","kit16":"green","shorts":"#000000","socks":"#RRGGBB",
           "alt":"#909090",   // simple fallback if primary clashes
           "src":"game-choice"},
    "players": [{
      "num": 1, "name": "Tiago Lacerda", "short": "LACERDA", "shortAscii": "LACERDA",
      "pos": "GK|DF|MF|FW", "role": "GK|RB|CB|LB|RM|CM|LM|ST",
      "starter": true,           // first 11 entries are the XI, last 5 are subs (12 GK,13 DF,14 MF,15 MF,16 FW)
      "speed": 1-10, "shooting": 1-10, "passing": 1-10, "tackling": 1-10, "keeping": 1-10, // keeping==1 for outfielders
      "look": {"skin": 0-4, "hairColor": "black|darkbrown|brown|blond|red|grey|none",
               "hairStyle": "short|long|bald|afro|ponytail|curly",
               "height": 0-2,       // 0 short, 1 medium, 2 tall
               "facialHair": false}
    }]
  }]
}
```

Player order in `players[]` (XI = 4-4-2): `[1 GK, 2 RB, 5 CB, 6 CB, 3 LB, 7 RM, 4 CM, 8 CM, 11 LM, 9 ST, 10 ST]` then subs `[12 GK, 13 CB, 14 CM, 15 RM, 16 ST]`.
`short` keeps diacritics (ÄÖØŁ etc.); `shortAscii` is the fold for a 90s pixel font without accents. Max `shortAscii` length = 12 chars, so budget a 12×(glyph width+1) px name label or truncate to 8–10.

## 2. Teams (24) and codes

BRA Brazil · ARG Argentina · GER Germany · FRA France · ITA Italy · ENG England · ESP Spain · NED Netherlands ("HOLLAND" as 90s HUD name) · POR Portugal · BEL Belgium · URU Uruguay · MEX Mexico · USA USA · JPN Japan · NGA Nigeria · CRO Croatia · DEN Denmark · SWE Sweden · SCO Scotland · CMR Cameroon · PER Peru · COL Colombia · IRL Rep. Ireland · POL Poland.

South Korea from the suggested list was swapped for **Peru** so the data includes the classic **sash** pattern (white shirt, red diagonal sash, worn "continuously since 1936" per Wikipedia). Pattern coverage: plain ×20 teams, `vstripes` (ARG), `checks` (CRO), `sash` (PER home + away), `sleeves` (NGA home). No current major national team wears hoops or halves as a home kit; the schema supports them for future club/custom teams (e.g. hoops: horizontal bands 1 px tall at the 12–13 px player scale; halves: split at body centre-line x).

Pattern rendering hints for a 12–13 px player with a ~4–5 px wide torso (from `ref-analysis.md`):
- `vstripes`: alternate shirt/shirt2 every 1 px in object-space x (period 2 px). At 4–5 px width this gives 2–3 stripes, which reads like the 90s games' 1-px stripes. Stripes must be computed in body space (not screen space), so they stay fixed when the player turns.
- `checks`: 1×1 px checker in body space (period 2 px both axes), so CRO reads as a red/white dither. A 2×2 checker is too coarse at 4 px width.
- `sash`: one diagonal band of 1–2 px from the left shoulder to the right hip (front), and mirrored on the back.
- `sleeves`: arm segments use shirt2 and the torso uses shirt.
- `plain`: shirt2 is used only for the collar/cuff pixel (optional; at this scale usually invisible, so treat it as a hint).

## 3. Kit colours

Sources and method:
- `wiki-2026` values were copied verbatim from the `{{Football kit}}` infobox params (`body1/shorts1/socks1` for home, `…2` for away) in the raw wikitext of each team's English Wikipedia article. They were fetched 2026-12-06 via `en.wikipedia.org/w/index.php?title=<page>&action=raw`. These describe the **2026 kits**. In the infobox they are base colours under pattern images, so they are not always the true visible shade.
- Where the 2026 kit departs from the team's traditional/90s identity, a **traditional colour** is used and marked `approx`. Examples: Germany's pink 2026 away became the classic green away; Netherlands has white shorts; Portugal has green shorts; Croatia has blue socks; Cameroon has the green/red/yellow of 1990. These approx values are flag colours or well-known kit colours estimated from the sources below. They are **not** official Pantone/hex specifications. The `note` field records the 2026 infobox value in each case.
- Traditional-colour statements cross-checked in the article text: Germany "traditionally a white shirt, black shorts, and white socks"; Portugal "traditional home kit has been red with green trim"; Nigeria "mostly-solid green … coupled with all-white … secondary kits"; Peru's sash; Croatia's chequerboard; Argentina's striped jersey "the team's defining uniform". Poland (white/red/white), Austria and the USA (white, usually with blue shorts) are confirmed by web search.
- GK colours are a **game choice**, not sourced. Keepers changed kits constantly in the 90s. Picks follow 90s convention (green, yellow, grey, black, orange-red) and are chosen to differ from the team's own kits. The ref image's keeper is green (`ref-analysis.md`).

| Code | Team | Kit | Pattern | Shirt | Shirt2 (trim/stripe/sash) | Shorts | Socks | Src | 12-bit (shirt/2/shorts/socks) | KIT16 names |
|---|---|---|---|---|---|---|---|---|---|---|
| BRA | Brazil | home | plain | `#FFE540` | `#009C3B` | `#4080FF` | `#FFFFFF` | wiki-2026 | #F0E040 #00A040 #4080F0 #F0F0F0 | yellow/green/sky/white |
| BRA | Brazil | away | plain | `#2A4A9F` | `#FFE540` | `#FFFFFF` | `#2A4A9F` | approx | #3050A0 #F0E040 #F0F0F0 #3050A0 | royal/yellow/white/royal |
| ARG | Argentina | home | vstripes | `#75AADB` | `#FFFFFF` | `#000000` | `#FFFFFF` | approx | #70B0E0 #F0F0F0 #000000 #F0F0F0 | sky/white/black/white |
| ARG | Argentina | away | plain | `#1B2A5A` | `#75AADB` | `#1B2A5A` | `#1B2A5A` | approx | #203060 #70B0E0 #203060 #203060 | navy/sky/navy/navy |
| GER | Germany | home | plain | `#FFFFFF` | `#000000` | `#000000` | `#FFFFFF` | wiki-2026 | #F0F0F0 #000000 #000000 #F0F0F0 | white/black/black/white |
| GER | Germany | away | plain | `#1E7B3A` | `#FFFFFF` | `#FFFFFF` | `#1E7B3A` | approx | #208040 #F0F0F0 #F0F0F0 #208040 | darkgreen/white/white/darkgreen |
| FRA | France | home | plain | `#17367F` | `#FFFFFF` | `#FFFFFF` | `#FF0000` | wiki-2026 | #103080 #F0F0F0 #F0F0F0 #F00000 | navy/white/white/red |
| FRA | France | away | plain | `#FFFFFF` | `#17367F` | `#17367F` | `#FFFFFF` | approx | #F0F0F0 #103080 #103080 #F0F0F0 | white/navy/navy/white |
| ITA | Italy | home | plain | `#0048BA` | `#FFFFFF` | `#FFFFFF` | `#0048BA` | wiki-2026 | #0040C0 #F0F0F0 #F0F0F0 #0040C0 | royal/white/white/royal |
| ITA | Italy | away | plain | `#FFFFFF` | `#0048BA` | `#0048BA` | `#FFFFFF` | wiki-2026 | #F0F0F0 #0040C0 #0040C0 #F0F0F0 | white/royal/royal/white |
| ENG | England | home | plain | `#FFFFFF` | `#000040` | `#000040` | `#FFFFFF` | wiki-2026 | #F0F0F0 #000040 #000040 #F0F0F0 | white/navy/navy/white |
| ENG | England | away | plain | `#FE080A` | `#FFFFFF` | `#000040` | `#FE080A` | wiki-2026 | #F00010 #F0F0F0 #000040 #F00010 | red/white/navy/red |
| ESP | Spain | home | plain | `#D71726` | `#F1BF00` | `#000066` | `#000066` | approx | #D01020 #F0C000 #000060 #000060 | red/amber/navy/navy |
| ESP | Spain | away | plain | `#FFFFFF` | `#D71726` | `#000066` | `#FFFFFF` | approx | #F0F0F0 #D01020 #000060 #F0F0F0 | white/red/navy/white |
| NED | Netherlands | home | plain | `#FF5533` | `#FFFFFF` | `#FFFFFF` | `#FF5533` | approx | #F05030 #F0F0F0 #F0F0F0 #F05030 | orange/white/white/orange |
| NED | Netherlands | away | plain | `#FFFFFF` | `#FF6600` | `#FF6600` | `#FFFFFF` | wiki-2026 | #F0F0F0 #F06000 #F06000 #F0F0F0 | white/orange/orange/white |
| POR | Portugal | home | plain | `#C8102E` | `#006600` | `#006600` | `#C8102E` | approx | #C01030 #006000 #006000 #C01030 | red/darkgreen/darkgreen/red |
| POR | Portugal | away | plain | `#FFFFFF` | `#C8102E` | `#FFFFFF` | `#FFFFFF` | wiki-2026 | #F0F0F0 #C01030 #F0F0F0 #F0F0F0 | white/red/white/white |
| BEL | Belgium | home | plain | `#EE3137` | `#000000` | `#000000` | `#EE3137` | approx | #F03030 #000000 #000000 #F03030 | red/black/black/red |
| BEL | Belgium | away | plain | `#8BDDF5` | `#000000` | `#FFFFFF` | `#FFFFFF` | wiki-2026 | #90E0F0 #000000 #F0F0F0 #F0F0F0 | sky/black/white/white |
| URU | Uruguay | home | plain | `#80BBFF` | `#FFFFFF` | `#0A0216` | `#0A0216` | wiki-2026 | #80C0F0 #F0F0F0 #100010 #100010 | sky/white/black/black |
| URU | Uruguay | away | plain | `#FFFFFF` | `#80BBFF` | `#0A0216` | `#FFFFFF` | approx | #F0F0F0 #80C0F0 #100010 #F0F0F0 | white/sky/black/white |
| MEX | Mexico | home | plain | `#006847` | `#FFFFFF` | `#FFFFFF` | `#DE0000` | approx | #006040 #F0F0F0 #F0F0F0 #E00000 | darkgreen/white/white/red |
| MEX | Mexico | away | plain | `#FFFFFF` | `#006847` | `#0D392D` | `#FFFFFF` | wiki-2026 | #F0F0F0 #006040 #104030 #F0F0F0 | white/darkgreen/navy/white |
| USA | USA | home | plain | `#FFFFFF` | `#BF0A30` | `#212D45` | `#FFFFFF` | wiki-2026 | #F0F0F0 #C01030 #203040 #F0F0F0 | white/maroon/navy/white |
| USA | USA | away | plain | `#1F2A44` | `#BF0A30` | `#1F2A44` | `#1F2A44` | approx | #203040 #C01030 #203040 #203040 | navy/maroon/navy/navy |
| JPN | Japan | home | plain | `#1E3C8C` | `#FFFFFF` | `#FFFFFF` | `#1E3C8C` | approx | #204090 #F0F0F0 #F0F0F0 #204090 | royal/white/white/royal |
| JPN | Japan | away | plain | `#FFFFFF` | `#1E3C8C` | `#000000` | `#FFFFFF` | wiki-2026 | #F0F0F0 #204090 #000000 #F0F0F0 | white/royal/black/white |
| NGA | Nigeria | home | sleeves | `#008751` | `#9FE773` | `#008751` | `#008751` | approx | #008050 #A0E070 #008050 #008050 | green/lime/green/green |
| NGA | Nigeria | away | plain | `#FFFFFF` | `#008751` | `#FFFFFF` | `#FFFFFF` | wiki-2026 | #F0F0F0 #008050 #F0F0F0 #F0F0F0 | white/green/white/white |
| CRO | Croatia | home | checks | `#FF0000` | `#FFFFFF` | `#FFFFFF` | `#171796` | approx | #F00000 #F0F0F0 #F0F0F0 #101090 | red/white/white/navy |
| CRO | Croatia | away | plain | `#1A2E9C` | `#FF0000` | `#1A2E9C` | `#1A2E9C` | approx | #2030A0 #F00000 #2030A0 #2030A0 | royal/red/royal/royal |
| DEN | Denmark | home | plain | `#C8102E` | `#FFFFFF` | `#FFFFFF` | `#C8102E` | approx | #C01030 #F0F0F0 #F0F0F0 #C01030 | red/white/white/red |
| DEN | Denmark | away | plain | `#FFFFFF` | `#C8102E` | `#C8102E` | `#FFFFFF` | approx | #F0F0F0 #C01030 #C01030 #F0F0F0 | white/red/red/white |
| SWE | Sweden | home | plain | `#FFF200` | `#006AA7` | `#006AA7` | `#FFF200` | approx | #F0F000 #0070A0 #0070A0 #F0F000 | yellow/royal/royal/yellow |
| SWE | Sweden | away | plain | `#006AA7` | `#FFF200` | `#006AA7` | `#006AA7` | approx | #0070A0 #F0F000 #0070A0 #0070A0 | royal/yellow/royal/royal |
| SCO | Scotland | home | plain | `#000040` | `#FFFFFF` | `#FFFFFF` | `#C8102E` | approx | #000040 #F0F0F0 #F0F0F0 #C01030 | navy/white/white/red |
| SCO | Scotland | away | plain | `#FFDD00` | `#C8102E` | `#000040` | `#FFDD00` | approx | #F0E000 #C01030 #000040 #F0E000 | yellow/red/navy/yellow |
| CMR | Cameroon | home | plain | `#007A3D` | `#FCD116` | `#CE1126` | `#FCD116` | approx | #008040 #F0D010 #D01020 #F0D010 | darkgreen/yellow/red/yellow |
| CMR | Cameroon | away | plain | `#FCD116` | `#007A3D` | `#007A3D` | `#FCD116` | approx | #F0D010 #008040 #008040 #F0D010 | yellow/darkgreen/darkgreen/yellow |
| PER | Peru | home | sash | `#FFFFFF` | `#D91023` | `#FFFFFF` | `#FFFFFF` | wiki-2026 | #F0F0F0 #E01020 #F0F0F0 #F0F0F0 | white/red/white/white |
| PER | Peru | away | sash | `#D91023` | `#FFFFFF` | `#D91023` | `#D91023` | approx | #E01020 #F0F0F0 #E01020 #E01020 | red/white/red/red |
| COL | Colombia | home | plain | `#F4E201` | `#005DA4` | `#005DA4` | `#FF0000` | wiki-2026 | #F0E000 #0060A0 #0060A0 #F00000 | yellow/royal/royal/red |
| COL | Colombia | away | plain | `#243561` | `#F4E201` | `#243561` | `#243561` | wiki-2026 | #203060 #F0E000 #203060 #203060 | navy/yellow/navy/navy |
| IRL | Rep. Ireland | home | plain | `#009A44` | `#FFFFFF` | `#FFFFFF` | `#009A44` | approx | #00A040 #F0F0F0 #F0F0F0 #00A040 | green/white/white/green |
| IRL | Rep. Ireland | away | plain | `#FFFFFF` | `#009A44` | `#001F4E` | `#FFFFFF` | wiki-2026 | #F0F0F0 #00A040 #002050 #F0F0F0 | white/green/navy/white |
| POL | Poland | home | plain | `#FFFFFF` | `#FF0000` | `#FF0000` | `#FFFFFF` | wiki-2026 | #F0F0F0 #F00000 #F00000 #F0F0F0 | white/red/red/white |
| POL | Poland | away | plain | `#FF0000` | `#FFFFFF` | `#C60000` | `#C60000` | wiki-2026 | #F00000 #F0F0F0 #C00000 #C00000 | red/white/red/red |

| Code | GK shirt | 12-bit | KIT16 | Notes per kit |
|---|---|---|---|---|
| BRA | `#404040` | #404040 | darkgreen | H: green collar/cuffs (approx #009C3B); A: traditional blue away, white shorts |
| ARG | `#30A030` | #30A030 | green | H: sky-blue/white vertical stripes; 2026 infobox has white shorts, black shorts are the long-standing 90s look; A: navy away (90s-2010s); 2026 away is black/pattern |
| GER | `#E0E030` | #E0E030 | yellow | H: traditional white/black/white; A: classic 70s-90s green away; 2026 away is pink #DD42AA/#241E76 |
| FRA | `#30A030` | #30A030 | green | H: bleu-blanc-rouge; A: white away; 2026 away is mint #BDE4D7 |
| ITA | `#202020` | #202020 | navy | H: azzurri; A: 2026 away shorts listed #0000FF; azzurro used |
| ENG | `#E0D020` | #E0D020 | yellow | H: white/navy/white; A: red away |
| ESP | `#202020` | #202020 | navy | H: shirt/shorts from 2026 infobox; navy/black socks are the 90s look (2026 socks red); yellow trim approx; A: white away approx; 2026 away white with burgundy #6A2335 shorts |
| NED | `#202020` | #202020 | navy | H: orange from 2026 infobox; white shorts are the classic 70s-90s look (2026 shorts black); A: white away |
| POR | `#E0E030` | #E0E030 | yellow | H: red shirt, green shorts (traditional per Wikipedia 'Kit' section); 2026 infobox red #A73737 all-red, green socks #2D7F7B; A: white away |
| BEL | `#E0D020` | #E0D020 | yellow | H: red with black trim; 2026 infobox socks black; A: light-blue away 2026 |
| URU | `#E04020` | #E04020 | red | H: celeste/black/black; A: white away approx; 2026 away all black |
| MEX | `#E0D020` | #E0D020 | yellow | H: green = flag green (2026 infobox #3A7257 is muted); shorts/socks per 2026; A: white away |
| USA | `#30A030` | #30A030 | green | H: white/navy/white, red trim approx (flag red); A: navy away approx; 2026 away near-black #090B02 |
| JPN | `#E0D020` | #E0D020 | yellow | H: 'samurai blue' approx; 2026 infobox much darker #001040; A: white/black/white 2026 away |
| NGA | `#E04020` | #E04020 | red | H: Super Eagles green (flag green approx); 2026 infobox: body #9FE773 with #00583C sleeves - modelled as contrasting sleeves; A: all-white away |
| CRO | `#30A030` | #30A030 | green | H: red/white chequerboard, white shorts, blue socks (classic 1998 look; 2026 socks white); A: dark-blue away; 2026 infobox #0000FF/#0000BC |
| DEN | `#E0E030` | #E0E030 | yellow | H: red/white/red classic (2026 all red #FF0000); A: white away |
| SWE | `#202020` | #202020 | navy | H: yellow from 2026 infobox; flag-blue shorts traditional (2026 navy #000040); A: blue away; 2026 #000040 |
| SCO | `#30A030` | #30A030 | green | H: navy shirt (2026 infobox); white shorts + red socks = classic 70s-90s; A: yellow away approx (90s change kit); 2026 away coral #FA4D4F |
| CMR | `#202020` | #202020 | navy | H: green/red/yellow = flag (classic 1990 kit); 2026 home white; A: yellow away approx |
| PER | `#E0D020` | #E0D020 | yellow | H: white with red diagonal sash (since 1936); 2026 socks red #EA0B1C; A: red with white sash away approx; 2026 away black |
| COL | `#30A030` | #30A030 | green | H: yellow/blue/red; A: navy away |
| IRL | `#E0D020` | #E0D020 | yellow | H: green/white/green 90s look (2026 all dark green #005F31); A: white away |
| POL | `#202020` | #202020 | navy | H: white/red/white; A: red away |

| Code | Starting XI (num short pos) |
|---|---|
| BRA | 1 VALADARES, 2 FIGUEIRÓ, 5 RABELO, 6 NOGUEIRA, 3 GALVÃO, 7 ESTEVES, 4 QUINTELA, 8 MACEDO, 11 ALBUQUERQUE, 9 TAVARES, 10 CAVALCANTI |
| ARG | 1 ECHAGÜE, 2 LARROSA, 5 TABORDA, 6 ZAPIOLA, 3 SARAVIA, 7 RIVADERO, 4 BIANCHINI, 8 VILLAFAÑE, 11 MENDIETA, 9 IBARRA, 10 GALARZA |
| GER | 1 TIEDEMANN, 2 LINDEMANN, 5 VOGELSANG, 6 DIETRICH, 3 EICHHORN, 7 KESSLER, 4 WENDLAND, 8 HARTWIG, 11 GRÜNEWALD, 9 MERTENS, 10 ZEITLER |
| FRA | 1 BELLANGER, 2 TISSIER, 5 NOIRET, 6 JACQUEMIN, 3 CHEVRIER, 7 ROUSSELOT, 4 ESNAULT, 8 MARCHAND, 11 DELACROIX, 9 AUBERTIN, 10 PERRAULT |
| ITA | 1 VANNUCCHI, 2 MANCUSO, 5 NARDELLA, 6 SCARPELLINI, 3 FERRANDI, 7 QUARANTA, 4 D'ALESSANDRI, 8 ORLANDINI, 11 PAGLIERINI, 9 TAGLIAFERRI, 10 GALLOTTI |
| ENG | 1 HOLLINSHEAD, 2 KETTERING, 5 PENNINGTON, 6 THISTLEWOOD, 3 LOWTHER, 7 CARTWRIGHT, 4 MARSDEN, 8 BRINDLE, 11 FAIRBROTHER, 9 OAKLEY, 10 DUNMORE |
| ESP | 1 DURÁN, 2 CASTAÑO, 5 ARANGUREN, 6 MARULANDA, 3 ECHEVARRÍA, 7 ORDÓÑEZ, 4 PEÑALVER, 8 REBOLLO, 11 SALCEDO, 9 LOZANO, 10 URRUTIA |
| NED | 1 BROUWER, 2 SCHAAP, 5 BAKEMA, 6 VAN KEMPEN, 3 HOFSTEDE, 7 TERPSTRA, 4 VAN RIEL, 8 VAN AALST, 11 OOSTERBAAN, 9 NOORDHUIS, 10 VELDKAMP |
| POR | 1 LOUREIRO, 2 BRITO, 5 SEIXAS, 6 QUINTAS, 3 VASCONCELOS, 7 DOMINGUES, 4 ESPINHO, 8 REBELO, 11 GOUVEIA, 9 CARREIRA, 10 ANTUNES |
| BEL | 1 LAMBRECHTS, 2 VANDEPUTTE, 5 EVERAERT, 6 RASKIN, 3 LEMAIRE, 7 PEETERS, 4 CLAESSENS, 8 AERTS, 11 DUBOIS, 9 VERSTRAETEN, 10 GOOSSENS |
| URU | 1 ZALAZAR, 2 BARREIRO, 5 VIDAL, 6 GADEA, 3 DA ROSA, 7 ROCHA, 4 ARBELO, 8 PIRIZ, 11 CABALLERO, 9 LACUESTA, 10 ETCHEVERRY |
| MEX | 1 ESQUIVEL, 2 VILLALOBOS, 5 NAVA, 6 LUGO, 3 AYALA, 7 ORTEGA, 4 CERVANTES, 8 FIERRO, 11 DELGADO, 9 BARRAGÁN, 10 JARAMILLO |
| USA | 1 SUTTON, 2 BECKETT, 5 PRESCOTT, 6 CALLOWAY, 3 MCALLISTER, 7 FITZGERALD, 4 HOLLOWAY, 8 THORNBURY, 11 KINCAID, 9 YANCEY, 10 EASTERLY |
| JPN | 1 SAKURAGI, 2 IKEGAMI, 5 OKABE, 6 TSUCHIDA, 3 WADA, 7 TAKEMURA, 4 NISHIKAWA, 8 NAGASAWA, 11 KANEMOTO, 9 FUJIKAWA, 10 UCHIYAMA |
| NGA | 1 EZEH, 2 IBEKWE, 5 UZODINMA, 6 OLATUNJI, 3 ONYEKACHI, 7 NWACHUKWU, 4 OKONKWO, 8 ADEWALE, 11 AKINOLA, 9 CHUKWUEKE, 10 NWOSU |
| CRO | 1 KOVAČEVIĆ, 2 DRAGIČEVIĆ, 5 GAŠPAROVIĆ, 6 ZELENIKA, 3 LOVRIĆ, 7 BARIŠIĆ, 4 HORVATIĆ, 8 GRGUREVIĆ, 11 ČOVIĆ, 9 VIDOVIĆ, 10 NOVAKOVIĆ |
| DEN | 1 BJERREGAARD, 2 RASMUSSEN, 5 LINDHOLM, 6 OVERGAARD, 3 GRAVGAARD, 7 NØRGAARD, 4 ENGELBRECHT, 8 SKOVBO, 11 DAMGAARD, 9 DALSGAARD, 10 THYGESEN |
| SWE | 1 LUNDGREN, 2 ÖBERG, 5 FRIDELL, 6 SANDAHL, 3 MALMBERG, 7 JÄRVHOLM, 4 BERGKVIST, 8 NYSTRÖM, 11 ÅKESSON, 9 WALLIN, 10 DAHLQVIST |
| SCO | 1 CAIRNS, 2 MCCULLOCH, 5 KINNAIRD, 6 FAIRLIE, 3 MACAULAY, 7 WEDDERBURN, 4 SILLARS, 8 MCTAVISH, 11 DRUMMOND, 9 MUNRO, 10 OGILVIE |
| CMR | 1 MBARGA, 2 NDONGO, 5 OWONA, 6 BIKOKO, 3 NGONO, 7 NLEND, 4 EWANE, 8 KAMDEM, 11 BEKONO, 9 ATEBA, 10 EBONGUÉ |
| PER | 1 TAPIA, 2 MENDOZA, 5 CHIRINOS, 6 YUPANQUI, 3 CISNEROS, 7 BALBÍN, 4 INGA, 8 RAMOS, 11 SALAZAR, 9 VALERA, 10 QUISPE |
| COL | 1 CIFUENTES, 2 CASTAÑEDA, 5 RESTREPO, 6 PALACIOS, 3 QUIÑONES, 7 BERMÚDEZ, 4 GAVIRIA, 8 ECHEVERRY, 11 VELÁSQUEZ, 9 ARBOLEDA, 10 DÍAZ |
| IRL | 1 SHEEHAN, 2 KAVANAGH, 5 MCGRATH, 6 QUINLAN, 3 O'DRISCOLL, 7 HENNESSY, 4 TIERNEY, 8 DUNPHY, 11 FLANAGAN, 9 LYNCH, 10 CULLINANE |
| POL | 1 KACZMAREK, 2 SZCZEPAŃSKI, 5 PIETRZAK, 6 ROGALSKI, 3 CICHOCKI, 7 LEWICKI, 4 DĄBROWSKI, 8 ZAWADZKI, 11 OSTROWSKI, 9 SADOWSKI, 10 ADAMCZYK |


## 4. Clash rules (validated on the data)

Use OKLab Euclidean distance `dE` (Björn Ottosson's OKLab, sRGB→linear→LMS→cbrt→Lab; formula in the generator and in `docs/research/webgl.md`).
- **Kit selection:** the home team always wears home. The away team wears home unless
  `dE(H.shirt, A.shirt) < 0.12  ||  (dE(H.shirt, A.shirt) < 0.20 && dE(H.shorts, A.shorts) < 0.12)`,
  in which case it switches to away. Across all 552 ordered pairs, 76 need the away kit, and **0** still clash after switching.
- **Goalkeeper:** collect the colours to avoid, which are both outfield kits in use (shirt, shirt2, shorts) plus the other GK's chosen shirt. If `min dE(gk.shirt, avoid) >= 0.12`, keep the primary. Otherwise pick the colour in `[gk.shirt] + gkCandidates` that maximises the minimum dE. With this search every one of the 552 fixtures gets a GK colour at least 0.10 away from everything else (verified). The simple `gk.alt` alone leaves 4 fixtures unresolved, so implement the search.
- Thresholds are tuned for the 12–13 px figures. Shirts are only about 4×4 px, so treat colours closer than about 0.12 OKLab as the same at a glance.

## 5. Invented players — method and fictionality check

- **Name pools:** per-country first-name and surname pools were written by hand (16 first names, 18 surnames each) in each country's naming style, including diacritics (č/ć, ø/å, ñ, ã). The generator samples them deterministically with Python `random.Random(1990 + i*7919)`.
- **Famous names removed by hand before generation:** surnames strongly tied to national-team stars of the same country, such as Recoba, Cuadrado, Ospina, Onana, Kameni, Šimunić, Bilić, Pagliuca, Dalgleish, Lapadula, Yotún, Forsberg, Shawcross, Mertens and Zieliński. Distinctive real first names (Hirving, Orbelín, Yerry, Davinson, Duván, Yoshimar, Josepmir, Paolo, Rigobert, …) were also dropped.
- **Automated check:** every generated full name was looked up as an exact title on English Wikipedia (`action=query&titles=…&redirects=1`, batched 40 per request). **Any** existing page, whether a person, a disambiguation page or a redirect, caused the name to be rejected and re-rolled. The loop ran until 0 hits. In total 75 names were rejected, for example "Uche Okafor" (a real Nigerian footballer), "Graeme Sinclair", "Juan Zuluaga", "Kevin Nolan", "Sebastián Sosa", "Jonathan Hendrickx", "Dries Wouters" and "Luis Llontop". The final 384 names are unique and none has an English Wikipedia article as of 2026-12-06.
  - **Limit:** this does not prove that no real person has the name. It proves only that no notable one (with an en.wikipedia article) exists. Surnames alone are common ones (e.g. PEREYRA, DÍAZ, OKAFOR) and are not unique to any star.
- **Attributes:** 1–10, starting from a per-position base:
  - GK: spd 4, sht 2, pas 4, tck 3, kee 7
  - DF: spd 6, sht 3, pas 5, tck 7
  - MF: spd 6, sht 5, pas 7, tck 5
  - FW: spd 7, sht 7, pas 5, tck 3
  On top of the base come a tier bonus (+1 / 0 / −1), a −1 penalty for subs, and jitter from {−1, 0, 0, +1, +1, +2} with a 15% extra −1. Values are clamped to 1..10, and `keeping` = 1 for outfielders.
  - Suggested gameplay mapping (a proposal, to be tuned in the mechanics round):
    - `runSpeed = base × (0.85 + 0.03·speed)`, a range of 0.88–1.15×.
    - `shotPower = base × (0.8 + 0.04·shooting)`.
    - Pass error angle = `(11 − passing) × 0.8°`.
    - Tackle success = `0.25 + 0.06·tackling − 0.03·opp.speed`.
    - GK dive reach = `(0.7 + 0.05·keeping) × base` and reaction delay = `(12 − keeping) × 15 ms`.
- **Appearance:** traits are sampled from per-team weights.
  - Skin tone index 0..4 (lightest to darkest) uses per-team weights that reflect each squad's typical mix. Every team has some spread except where historically uniform.
  - Hair colour weights come in families: light, nordic, celtic, latin, asian and african.
  - Hair style weights depend on skin: darker tones get more `afro`/`curly`/`bald`/`short`. Style `bald` sets `hairColor` to "none".
  - Height depends on role: GK and CB lean tall, wide players lean short.
  - Overall counts: short 202, long 68, curly 52, bald 26, ponytail 21, afro 15. Skin index 0:152, 1:102, 2:48, 3:43, 4:39.

### Suggested appearance → pixel mapping (for the procedural character renderer)
The ref uses 3-tone skin (light / mid / shadow) and a 5×5 px head (`ref-analysis.md`). These ramps are proposals on the ref's 12-bit grid. Ramp 1 is exactly the ref's skin colours.

| skin idx | light | mid | shadow |
|---|---|---|---|
| 0 | `#F0A070` | `#D07040` | `#A05020` |
| 1 (ref) | `#F07010` (240,112,16) | `#A04000` (160,64,0) | `#702010` (112,32,16) |
| 2 | `#C06020` | `#904010` | `#602010` |
| 3 | `#905020` | `#603010` | `#402010` |
| 4 | `#603010` | `#402000` | `#201000` |

Hair: black `#101010`, darkbrown `#402010`, brown `#703010`, blond `#F0D060`, red `#C04010`, grey `#A0A0A0`. At a 5×5 head, the hair occupies the top 1–2 rows and the back column when viewed from behind.
- `short`: the top row only.
- `long`: also adds 1 px below the head at the back.
- `ponytail`: 1 px trailing behind the head, which can swing with the run cycle.
- `afro`: the head silhouette grows to 6×6 or 7×6.
- `curly`: the top 2 rows with a 1-px dither against shadow.
- `bald`: skin on top, with a 1-px light highlight from the sun.

Height class: 0 = −1 px, 1 = 0, 2 = +1 px total height (with legs carrying the delta).

## 6. Palette quantization notes (90s 16-colour spirit)

- The ref's 11 colours all use channels that are multiples of 16 with a maximum of 240, for example (240,112,16) and (144,144,0). That is a 4-bit-per-channel (Amiga OCS-style 12-bit) grid displayed as `n·16`. Every kit colour was therefore snapped with `q = 16·clamp(round(c/16), 0, 15)` and stored in `q12`. Keep this grid for any colour that enters the final framebuffer.
- **KIT16 master kit palette.** All 24 teams' kits map onto these 16 entries; nearest by OKLab is stored in `kit16`:

  white `#F0F0F0`, black `#000000`, red `#F00000`, maroon `#901020`, orange `#F06020`, yellow `#F0E000`, amber `#F0B000`, sky `#70B0F0`, royal `#2050C0`, navy `#102050`, green `#00A040`, darkgreen `#006030`, grey `#909090`, purple `#6030A0`, pink `#E050A0`, lime `#90E070`.

  White, black, red and grey are the ref's own values. A team in a match uses only 2–4 of these colours (shirt, shirt2, shorts, socks), plus the GK colour. A 90s-style match palette is therefore: 11 ref colours + ≤4 kit colours for team A + ≤4 for team B + 2 GK colours ≈ 21 worst case, typically 15–17, since white, black and red are already shared with the ref.
- Kits are **flat**: the ref has no shading on kits, and lighting is a cast shadow only. If the renderer later adds a 1-step shade, derive it per kit colour as `q12(oklab L − 0.12)` rather than storing it.
- **Known quantization caveats:**
  - BRA home shorts (`#4080FF`, from the 2026 infobox) map to *sky*. The 90s Brazil shorts were darker royal blue, so consider forcing `royal`.
  - MEX and CMR greens map to *darkgreen*, which sits close to the grass ramp (ref grass (96,144,0)–(144,144,0) and shadow (0,48,0)). Test readability on the pitch, and if needed nudge them to `green` (`#00A040`), which is bluer than the grass.
  - NGA/IRL `green` is also near the grass hue. The OKLab hue differs (bluish green vs yellow-green grass), but check it in the first render.
  - USA red trim maps to *maroon*, which is invisible at this scale anyway.

## 7. Generator / reproduction
The data was generated by a throwaway Python script (name pools + kit table + quantizer + clash validator + Wikipedia name checker). It lives in the session scratchpad, not the repo, because this agent's write area is `data/` and `docs/research/` only. Open issue: if tooling wants it, port it to `tools/data/gen-teams.mjs`. Everything a port needs is in §1–§6: the kit table, KIT16, the thresholds and the attribute formula. The JSON itself is the canonical artifact; edit it directly for tweaks.

## Sources
- Wikipedia team articles (raw wikitext, infobox kit params + "Kit"/"Colours" sections), fetched 2026-12-06: https://en.wikipedia.org/wiki/Brazil_national_football_team, …/Argentina_national_football_team, …/Germany_national_football_team, …/France_national_football_team, …/Italy_national_football_team, …/England_national_football_team, …/Spain_national_football_team, …/Netherlands_national_football_team, …/Portugal_national_football_team, …/Belgium_national_football_team, …/Uruguay_national_football_team, …/Mexico_national_football_team, https://en.wikipedia.org/wiki/United_States_men%27s_national_soccer_team, …/Japan_national_football_team, …/Nigeria_national_football_team, …/Croatia_national_football_team, …/Denmark_national_football_team, https://en.wikipedia.org/wiki/Sweden_men%27s_national_football_team, …/Scotland_national_football_team, …/Cameroon_national_football_team, …/Peru_national_football_team, …/Colombia_national_football_team, …/Republic_of_Ireland_national_football_team, …/Poland_national_football_team
- Web search (2026-12-06), used to confirm traditional colours (Croatia chequerboard; Poland white/red/white; USA white with blue shorts; flag-colour basis of kits; Italy blue = House of Savoy; Netherlands orange = royal house):
  - [Kit (association football) – Wikipedia](https://en.wikipedia.org/wiki/Kit_(association_football))
  - [Away colours – Wikipedia](https://en.wikipedia.org/wiki/Away_colours)
  - [RSSSF National Teams – Team Colors](https://rsssf.org/colours/natteams.html) (snippet only; host blocked for direct fetch)
  - [FourFourTwo – Why do Italy play in blue?](https://www.fourfourtwo.com/us/features/why-do-italy-play-in-blue)
  - [FourFourTwo – best international kits](https://www.fourfourtwo.com/features/the-best-international-football-kits-ever)
- Name fictionality check: English Wikipedia API `https://en.wikipedia.org/w/api.php?action=query&titles=…&redirects=1`.
- OKLab: Björn Ottosson, "A perceptual color space for image processing" (https://bottosson.github.io/posts/oklab/) — formula as used in `docs/research/webgl.md`.
