# Pitch boards by country and standing (U67)

Files: `engine/render/board-brands-world.js` (brands and looks), `game/ads.js` (sets), `game/manager/boards.js` (rules),
screen BUSINESS → BOARDS and EUROPE. All brands are invented; a web search of the main names found no company using them.

## 1. The ladder
ENG, ESP, ITA, GER, FRA: four steps of six brands, in the country's language. LOCAL (bars, garages; hand-painted look) →
REGIONAL (a small mark) → NATIONAL (colour, patterns) → TOP (banks, airlines; big type). Other countries keep the international set.

**Standing** 0–100, shown with its parts: 7 × reputation; the table against what is expected (±9, from matchday 3); supporters
(±9); in Europe +8 / +5. Steps at 0, 28, 46, 60. Offers come from the club's step (70 %) or one up or down (15 % each).
Price: ±12 % a step against the usual step of the club's reputation, so the money is neutral on average.

A ground shows its own step plus two brands from the one below, and the user's sponsors in between. Away matches show the
home club's country; national teams of the five countries show their national and top brands.

## 2. European nights
Ten English-only luxury brands with a thin gold frame. Only at home in a European cup and only with **prestige**:
6 × reputation + up to 15 for the best 14 players + up to 25 for the European record of three seasons (taking part, rounds, title;
older seasons weigh less). Each brand asks for a minimum, 56 to 90. Below 56 the ground shows its country's boards, also in Europe.
Reputation alone reaches 60 and the squad 15: the last three brands need a record in Europe.

**European partner**: one a season, two offers (fixed, or 55 % plus 22 % per round won), about a tenth of a big club's
commercial income. The board signs the fixed one by itself at matchday 3. CPU clubs show the set by the same rule, with a record
estimated from their reputation.

## 3. Colours
Previews draw with the match's code (`drawPanel`). The menu's renderers register four more colours (`BOARD_RGB`); a match does
not, so kits keep the palette. With a full palette the attract match falls back to the old slots.
