# Soccer United — realism study: other football games and calibration targets

_Research for the "realistic simulation" plan. Written 2026-12-18. No repo files were edited._

**How to read this.** Every claim has a URL next to it. "UNVERIFIED" means the claim comes from memory or from a source I could not open. Most game-feature sources are publisher marketing (EA, SI, Konami) or fan guides, so they say what a feature is meant to do, not how well it works.

## 0. What Soccer United already has (quick look at the repo)

From `STATUS.md`, `src/game/**` and `src/game/manager/**`:

- **Match engine.** Deterministic 60 Hz sim. Ball has spin and curl, aftertouch, lob, through pass and "through lob" with charge bars. First touch is graded by skill (dribbling + 30 % vision). Dribble skills (step-over, drag-back, roulette, cut, knock-on).
- **Rules and referee.** Fouls and slides, a referee who walks to the player and shows cards, sendings-off, advantage (the word appears in the referee/foul code), offside with a trap step-up, back-pass rule, sub limits.
- **Players and tactics.** Stamina/fatigue per game minute plus a sprint energy bar, weather and pitch types, wind. `data/tactics.json` holds 24 team settings, 20 per-slot roles and 10 presets. Stats include endurance, positioning, vision, heading and dribbling. There is role suitability.
- **Manager mode (1990–91 onward, 10 leagues).** Quick Poisson sim, promotion/relegation, contracts and renewals, ageing and progression by age, potential and minutes, retirements, youth fill. Transfers, loans and the CPU market, finances (stadium, tickets, attendance, wages, prize money), board confidence, historical rule events (3+2, Bosman, 3 points, back pass, 3 subs).
- **Form, fatigue and injuries.** These exist in the cup (U15), and `form*` constants are in the code.
- **Not found in the code (keyword grep):** training, scouting or attribute masking, morale or dynamics, personalities or hidden attributes (consistency, big-match), staff, press, handball.
- **Measured rates are far below real football.** Only "per match" numbers are logged:
  - fouls 4–6 vs ~21 real
  - offsides ~1 vs ~3–4 real
  - shots ~10.5 vs ~25–27 real
  - pass completion 0.91 vs ~0.83 real
- **Key constraint: the clock is compressed ~18×.** A half lasts `halfLength_s` = 150 s, shown as 45 game minutes (`data/tuning/gameplay.json`, `src/game/rules.js`). Real per-match totals (40 throw-ins, 22 fouls, 26 shots, ~850 passes) cannot all happen in 5 real minutes. Realism needs one of two things:
  - **(a)** longer halves as an option (the options already offer 90/150/240/300 s; a "SIM" length of 10–45 real minutes would be needed), or
  - **(b)** calibrating on _rates per real minute of ball-in-play_ and on _ratios_ (shot conversion, on-target %, pass %, fouls per card, goals per shot by zone), not on raw match totals.

  I recommend (b) as the gate, plus an optional longer "full simulation" length.

---

## A. In-match gameplay: what each game does for realism

### A1. EA SPORTS FC / FIFA
- **HyperMotion (FIFA 22).** 11v11 motion capture of 22 pros in Xsens suits. An ML model trained on ~8.7 M frames writes animations in real time ([EA HyperMotion](https://ea.com/games/fifa/fifa-22/hypermotion); [80.lv](https://80.lv/articles/ea-uses-machine-learning-for-animations-in-fifa-22)).
- **FIFA 22 tactical AI.** It was rewritten so all 22 players act by "roles, personality and teamwork". They mark more zonally and keep their shape as a unit ([NME](https://www.nme.com/news/ea-details-over-40-improvements-for-fifa-2022-alongside-a-new-trailer-3007431); [Goal](https://www.goal.com/en-gb/news/fifa-22-gameplay-hypermotion-composed-ball-control-new/1jfof69v7he221ds37nkpkh476)).
  - **Realism lesson:** compact shape moving as a block matters more than individual brilliance.
- **FC IQ (FC 25).** Player Roles (31 roles, 1–3 "focuses" each, 52 combinations) govern _off-ball_ behaviour. Role Familiarity rewards specialists. Team Tactics and Smart Tactics complete the system. FC 25 removed Work Rates and Player Instructions ([EA Pitch Notes FC IQ](https://www.ea.com/en/games/ea-sports-fc/fc-25/news/pitch-notes-fc-25-fc-iq-deep-dive)).
- **PlayStyles (FC 24).** 34 traits in 6 groups (Scoring, Passing, Defending, Ball Control, Physical, Goalkeeping). A "+" tier gives a bigger boost and is based on what the real player is known for ([EA PlayStyles deep dive](https://www.ea.com/games/ea-sports-fc/pitch-notes/news/fc-24-playstyles-deepdive); [GamesRadar list](https://gamesradar.com/fc-24-playstyles-list)).
  - **Lesson:** a few discrete traits on top of numeric stats make players feel distinct cheaply. Soccer United's 1990 data could carry 0–2 traits per player.
- **Pass assistance.** Ground, through, lob and lobbed-through passes each have Assisted / Semi / Manual settings. In Manual, stick direction sets the target and hold time sets the power ([EA Help: how to pass](https://help.ea.com/en/articles/ea-sports-fc/how-to-pass/); [FIFA UT controller settings](https://fifauteam.com/fc-27-controller-settings/)).
  - **Lesson:** this matches the owner's request. B and Y should be "free" (manual) passes with a dotted aim line and power from the bar, with an optional assistance level per pass type.
- **Referee strictness.** The Rules tab offers Very Lenient … Very Strict (FIFA 23) ([Sporf](https://www.sporf.com/fifa-23-has-new-referee-setting-that-could-cause-huge-amount-of-red-cards); [EA forum](https://forums.ea.com/discussions/fc-25-game-modes-en/re-yellow-and-red-cards/7869237)).
- **Stamina.** Sprint energy and long-term stamina are separate. Soccer United already has both (U5/U10). UNVERIFIED: how FC "recovery" works between matches.

### A2. PES / Winning Eleven (PES 5–6 era) and eFootball
- **Condition / form arrows.** Five pre-match condition levels act as a mild multiplier across a player's stats and do not change during the match ([PES Mastery](https://pesmastery.com/pes-condition/); [gamemarket.gg](https://gamemarket.gg/news/efootball/efootball-condition-arrows-explained-how-player-form-works)). The official PES 5/6 guides cover "condition arrows and injuries" and stamina loss ([Piggyback PES5](https://www.piggyback.com/en/pes5_e_samplepages/), [PES6](https://www.piggyback.com/en/pes6_e_samplepages/)).
  - UNVERIFIED: the exact PES 6 percentages. They are not public.
  - **Lesson:** cheap and highly visible. Show 5 arrows on the squad screen, roll them weekly, and let them change stats by about ±5–10 %.
- **Manual pass and shot.** A community study (mainly PES 6, checked on PES 2008) claims the passing stat does not affect _manual_ pass accuracy; only the input does (secondary mention via [Scribd guide copy](https://www.scribd.com/document/635703533/Untitled)). UNVERIFIED.
  - **Lesson for us:** even on free passes, apply a stat-driven error cone (direction and power noise scaled by passing, pressure and weak foot). Otherwise stats stop mattering.
- **Player cards / special abilities.** PES 5/6 had binary skill cards (e.g. reaction, playmaker, dribbling, 1-touch pass, long throw) ([gry-online PES5 special attributes](https://www.gry-online.pl/poradniki/pro-evolution-soccer-5/atrybuty-specjalne/z2419d)). Same idea as PlayStyles.
- **Weak foot accuracy / frequency.** PES stats included "weak foot accuracy" and "weak foot frequency". UNVERIFIED (from memory). Soccer United already stores `foot` (genFoot).
- **Referee.** Players complain about over-strict refs and broken advantage in PES 2020/21 ([Steam](https://steamcommunity.com/app/996470/discussions/0/2518023667588674849)). A fan mod adds 4 strictness presets ([pesmodding](https://www.pesmodding.com/2026/05/pes-2021-referee-strictness-by-aoba.html)).
  - **Lesson:** advantage plus proportional punishment is the realism lever, not more whistles.

### A3. Football Manager match engine
- **Probabilistic actions.** Each action's success is a probability from attributes (1–20) against the opponent and the tactical context ([SI manual, players](https://community.sports-interactive.com/manual/football-manager-2021/players-r768); [Passion4FM attributes](https://www.passion4fm.com/football-manager-player-attributes/)).
- **Tick size.** A community reverse-engineering of FM27 reports a 0.25 s step (~24,000 steps a match). Attributes are converted into "effective" values before random rolls. Pace and Acceleration are worth ~3× any other attribute. The Quick Match Engine used at low detail gives different, much smaller effects ([ingenuityfantasy summary](https://ingenuityfantasy.com/?p=9287); [FM-Arena comment](https://fm-arena.com/find-comment/53193/)). Community claim, UNVERIFIED by SI.
  - **Lesson:** keep the full engine and the quick sim on the same calibration targets. Soccer United's Poisson quicksim (2.45 goals) and the real engine (~2.1–2.2) already differ.
- **Mentality.** Mentality sets under-the-hood values: press intensity, line of engagement, tempo, width, directness, time-wasting. Team instructions are sliding scales of "how often" ([SI manual tactics FM21](https://community.sports-interactive.com/manual/football-manager-2021/tactics-r770); [FM22](https://community.sports-interactive.com/manual/football-manager-2022/tactics-r982)). Roles and duties set in/out-of-possession shape, and a red indicator shows a player out of position.
  - Soccer United's `data/tactics.json` (24 settings, 20 roles) is already in this style.
  - **Missing:** in-match _mentality shifts_ by score and minute for the user and the CPU. CPU score/minute bands exist since U5.
- **Hidden attributes.** Consistency, Important Matches, Injury Proneness, Professionalism and similar are hidden ratings ([VideoGamer hidden attributes](https://www.videogamer.com/?p=1131692)).

### A4. Kick Off / Dino Dini / Sensible Soccer
- **Kick Off: the ball is not stuck to the feet.** The player steers around a free ball; shooting and swerve are "100 % under your control" (Dini quote) ([TechRadar](https://techradar.com/news/gaming/forget-fifa-the-king-of-soccer-games-is-making-a-comeback-1306758); [MobyGames KO2 trivia](https://www.mobygames.com/game/dos/kick-off-2/trivia)).
- **Sensible Soccer: looser dribbling.** Sharp turns at speed leave the ball behind. Aftertouch swerve is graded by how soon after the kick the stick moves. The idea comes from Tehkan World Cup (1985) ([Wikiwand Sensible Soccer](https://wikiwand.com/EN/Sensible_Soccer); [Retro Gamer via Readly](https://gb.readly.com/magazines/retro-gamer-uk/2023-09-01/64eca5464e8df5a067aa1d3f)).
- **Lesson.** Soccer United already uses a dribble spring and aftertouch. For realism the levers are:
  - heavier touches at sprint speed and on sharp turns (already partly there);
  - less extreme aftertouch: cap the curl to physically plausible Magnus values, ~3–5 m lateral over 30 m (UNVERIFIED rule of thumb).

### A5. Google Research Football and academic work
- **GRF.** An open-source 3D physics football environment with the full rules (kickoff, fouls, cards, corners, penalties, offside), 3 difficulty benchmarks and "Academy" scenarios ([arXiv 1907.11180](https://arxiv.org/abs/1907.11180); [Google blog](https://research.google/blog/introducing-google-research-football-a-novel-reinforcement-learning-environment/)).
  - **Lesson:** "academy" scenarios (3v1, counter-attack, corner) make good deterministic regression tests for AI realism.
- **Pitch control.** A Voronoi extension with player velocity, ball travel time and control time. **EPV** values a possession by its expected future outcome ([arXiv 2011.09426 (EPV)](https://arxiv.org/pdf/2011.09426); [arXiv 2303.13323](https://arxiv.org/pdf/2303.13323)). GRF-simulated tracking data was enough to fit pitch-control and xG models ([arXiv 2503.19809](https://arxiv.org/pdf/2503.19809)).
  - **Lesson:** a cheap "time-to-intercept" pitch control on a coarse grid (e.g. 16×10) can drive CPU pass choice (safe vs risky), support runs and pressing triggers. It also gives a realistic pass completion by distance and pressure for free. Soccer United already has `ai/intercept.js` and `ai/lanes.js`, which could be extended.
- **RL decision analysis.** Applied to StatsBomb data ([Pulis & Bajada, StatsBomb conf.](https://blogarchive.statsbomb.com/uploads/2022/09/Michael-Pulis-and-Josef-Bajada-%E2%80%93-Reinforcement-Learning-For-Football-Player-Decision-Making-Analysis-1.pdf)).

## B. Manager-mode features

| Game | Feature | Realism value | Source |
|---|---|---|---|
| Football Manager | **Dynamics**: hierarchy (influential players), cohesion, support for the manager; happiness split into Morale, Training, Treatment (praise / fines), Club, Management, Playing Time | High: playing time and promises drive unrest | [FM23 Dynamics](https://footballmanager.com/node/722); [SI manual](https://community.sports-interactive.com/manual/football-manager-2021/your-squad-team-report-and-dynamics-r766); [PC Gamer](https://www.pcgamer.com/football-manager-2018s-dynamics-system-lets-you-win-or-lose-the-dressing-room) |
| FM | **Training**: schedules, individual focus; heavier load → more injury risk; Match Load / Training Load / "Overall Risk of Injury" monitored by sports scientists and physios | High (rotation becomes necessary) | [sortitoutsi guide](https://sortitoutsi.net/content/67669/guide-fm24-how-to-reduce-injuries); [FM21 fatigue](https://footballmanager.com/node/474); [FMScout training](https://www.fmscout.com/a-fm24-training-guide-and-schedules-by-jonasmorais.html) |
| FM | **Youth intake**: CA/PA fixed on intake day; facilities and junior coaching matter; PA shown as stars, only as accurate as staff "Judging Player Potential" | High | [FM youth intake](https://www.footballmanager.com/node/477); [Passion4FM](https://www.passion4fm.com/youth-intake-guide-how-clubs-produce-newgens/); [Operation Sports](https://www.operationsports.com/football-manager-26-how-to-see-potential-ability) |
| FM | Mentality / team instructions / roles & duties; opposition instructions; pressing | High | see A3 |
| Championship Manager 01/02 | **Attribute masking**: stats of unknown players hidden until scouted; scouting the next opponent; hidden CA/PA | Very high for the money | [Wikipedia CM 01/02](https://www.wikipedia.org/wiki/Championship_Manager_01/02); [GameSpot user review](https://www.gamespot.com/championship-manager-season-01-02/user-reviews/2200-440012/) |
| CM 01/02 | First game with the Sept-2001 FIFA transfer system | Period rules (Soccer United already has rule events) | [Wikipedia](https://www.wikipedia.org/wiki/Championship_Manager_01/02) |
| Sensible World of Soccer | 20-season career; **job offers** from bigger clubs and the national team based on results; player values from skill | Medium (career arc) | [MobyGames](https://www.mobygames.com/game/2945); [Wikipedia](https://www.Wikipedia.org/wiki/SWOS) |
| PES Master League | Transfer market from real-world data (2020); youth team (2018); wage escalation of young stars at renewal; loyalty statuses ("Bandiera"/"Legend" boost team-mates) | Medium | [RealSport101 PES2020](https://realsport101.com/article/pes-2020-all-the-updates-to-master-league-maradona-cruyff-zico-likeness-contract-negotiations-realistic-transfers-customisable-sponsors-more-career-mode-scouting-messi-ronaldo-loan-signings-training-f); [Operation Sports PES2018](https://operationsports.com/pes-2018-master-league-review-everything-you-need-know); [PSU PES2016](https://psu.com/news/pes-2016-essential-master-league-tips) |
| FC 26 Career | **Manager market**: CPU clubs change managers, and their tactics change over time; **unexpected events** (injury crises, financial trouble) | Medium-high (living world) | [EA FC26 career deep dive](https://www.ea.com/en/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-career-mode-deep-dive) |

**Features that add the most realism, in my judgement:**
1. Rotation pressure from fatigue, match load and injury risk. Soccer United has fatigue and injuries only in the cup.
2. Imperfect information: attribute masking and scouting.
3. Playing time and morale consequences.
4. A living world: CPU managers changing tactics, job offers. M6 "job offers" is already on the backlog.
5. Hidden consistency and big-match attributes, so results vary realistically.

Press conferences and media add flavour, not realism.

## C. Calibration targets (real football)

Values are for top-flight men's football, mostly the Premier League (EPL). Use ranges; leagues differ by ±20 % (fouls especially).

| Metric | Target | Source / note |
|---|---|---|
| Goals per match | 2.6–2.9 (EPL: 2.82 in 2018/19 and 2021/22, 2.85 in 2022/23, 2.88 in 2024/25; outlier 3.26 in 2023/24 at mid-season) | [The Analyst 23/24](https://theanalyst.com/2023/12/goals-galore-how-the-premier-league-is-producing-more-goals-than-ever-before/); [Analyst 24/25](https://theanalyst.com/2024/11/premier-league-2024-25-data-trends-stats) |
| Home / away goals | ≈1.5 / 1.25 (+0.3 home) long run; edge shrinking, ~0.04 in 2024/25 | [Racing Post](https://racingpost.com/sport/opinion/is-the-decrease-in-home-wins-in-the-premier-league-the-new-normal-azHrZ0w3mly3); [SoccerStats](https://www.soccerstats.com/homeaway.asp?league=england); [FiveThirtyEight](https://fivethirtyeight.com/features/home-field-advantage-english-premier-league) |
| Home win / draw / away | ≈45 / 25 / 30 % (EPL home wins 46.4 % in 2009/10 → 42 % recently) | [Sky Sports](https://www.skysports.com/football/news/11095/13511444); draw ~25 % [dashee87 Poisson](https://dashee87.github.io/football/python/predicting-football-results-with-statistical-modelling). Soccer United's quicksim (45.6 / 24.8) matches. |
| 0-0 share | Long run ~8–9 %; 12.9 % in 1998/99; ~3 % in 2023/24; ~4 % (16/380) in 2024/25 | [The Analyst 0-0](https://theanalyst.com/articles/premier-league-changes-killing-off-0-0-draws); [soccer-blogger](https://www.soccer-blogger.com/2025/05/23/all-0-0-draws-in-the-2024-2025-epl-season-list-of-goalless-games-in-24-25) |
| Score model | Plain Poisson under-predicts 0-0 and 1-1 and over-predicts 1-0/0-1; Dixon-Coles correction (e.g. 0-0 7.3 → 9.0 %, 1-1 12.4 → 14.0 % in an even match) | [statsultra Dixon-Coles](https://statsultra.com/dixon-coles-model/); [soccermatics](https://soccermatics.readthedocs.io/en/latest/lesson5/DealingRandomness.html) |
| Shots per match (both teams) | 25–30 (27.2 in 2023/24; peak 29.1 in 2010/11) → ~12–14 per team | [Analyst goal explosion](https://theanalyst.com/articles/numbers-behind-premier-league-goal-explosion) |
| Conversion (goals/shots incl. blocked) | ~10.3 % average since 2003/04; 11.9 % in 2023/24 | same |
| Shots on target % | ~33–35 % of all shots (UNVERIFIED; EPL record 47 % in 2017/18 probably excludes blocked shots) | [Premier League](https://premierleague.com/news/2917776) |
| Conversion by zone | Inside box 14.7 %, outside box 4.2 % (2024/25 incl. free kicks); central outside box ~3 %; central inside box 20–25 %; penalty xG 0.79; corner shots in six-yard box 19.2 % vs 2.7 % outside box | [The Analyst shot data](https://theanalyst.com/eu/2025/03/premier-league-2024-25-shot-data); [StatsBomb long range](https://blogarchive.statsbomb.com/articles/soccer/mythbusting-is-long-range-shooting-a-bad-option/); [Analyst xG](https://theanalyst.com/articles/what-is-expected-goals-xG) |
| Share of shots from outside box | ~35–40 % now, falling for 15 years (UNVERIFIED exact; the trend is documented) | [Berkeley SAG](https://ocf.berkeley.edu/~sportsanalytics/articles/screamers-to-tap-ins.html) |
| Passes per match (both teams) | 850–945 (945.2 in 2020/21; 893.4 in 2024/25; 849.1 in 2025/26 so far) | [PL/Opta](https://www.premierleague.com/en/news/4426039/opta-analyst-on-long-balls-long-throws-key-tactical-trends-spotted-in-2025-26-season) |
| Pass completion | 82.9 % (2023/24), 83.7 % (2024/25); ~79 % in 2017/18; lower leagues and long balls lower | same; [PL 2165036](https://premierleague.com/news/2165036). **Soccer United 0.91 is too high.** |
| Long balls (≥32 m) | 10.5–11.5 % of passes now (19.4 % in 2006/07); ~93–100 per match | [The Analyst](https://theanalyst.com/articles/premier-league-long-balls-pressing-errors-stats); [PL trends](https://www.premierleague.com/en/news/4461793/what-are-the-biggest-trends-from-202526-so-far) |
| Possession | Mean 50/50; team-season averages range ~38–65 % (UNVERIFIED range, from memory of Opta tables) | — |
| Fouls per match (total) | EPL ≈ 21; La Liga ≈ 26–27; Serie A ≈ 26–30 | [CIES Observatory](https://football-observatory.com/Foul-analysis-at-big-5-league-level-from-2219); [Portugal News](https://theportugalnews.com/news/2023-06-13/portugal-leads-ranking-of-fouls-and-bookings/78525) |
| Yellow cards per match | EPL ≈ 3.1–4.2; La Liga ≈ 4.6–5.3; Serie A ≈ 4.6–4.9 | same; [Casino.org](https://www.casino.org/blog/europes-most-ruthless-referees-in-top-football-leagues/); [Analyst](https://theanalyst.com/2024/11/premier-league-2024-25-data-trends-stats) |
| Red cards per match | ~0.10–0.2 (UNVERIFIED for the current season; Soccer United's 0.12–0.16 is plausible) | — |
| Offsides per match | ~3–4 total; falling over 10 seasons and after VAR (18,259 team-match observations); top team 3.5 per team per game is a record | [Zhao 2021, Frontiers](https://frontiersin.org/articles/10.3389/fpsyg.2021.719270/full); [The Analyst](https://theanalyst.com/articles/arsenal-havertz-offside-stats-premier-league-record). Exact league average UNVERIFIED. |
| Corners per match | 9.5–10.6 (EPL 10.4 in 2024/25; UCL ~9.3–9.5) | [FootyStats](https://footystats.org/stats/average-corners) |
| Throw-ins per match | ~35–45 (Big-5 39; EPL 43; MLS 44; EPL 2023/24 ~35) | [Stone et al. 2025 (SHU)](https://shura.shu.ac.uk/35132/); [Hudl/StatsBomb](https://www.hudl.com/blog/measuring-throw-in-success); [SFU MLS](https://www.sfu.ca/~tswartz/papers/throwins.pdf) |
| Set-piece goals (non-penalty) | ~20–27 % of goals (all-time EPL 23.5 %; 19.8 % 2023/24; 20.6 % 2024/25; 27.4 % 2025/26) | [Premier League](https://premierleague.com/news/4193966); [The Analyst](https://theanalyst.com/2025/04/premier-league-teams-most-dangerous-set-pieces) |
| Ball in play | 54.5–58.6 min (55–59 % of the match); single matches 43–68 min | [PL 2023/24](https://www.premierleague.com/en/news/3860720); [The Analyst BIP](https://theanalyst.com/articles/premier-league-ball-in-play-are-we-seeing-less-football-2025-26) |
| Goal timing | Goals rise as the match goes on; 76–90 is the peak 15-min bin (one study 32.8 %, needs checking); goals cluster (scoring makes the next goal by the same team more likely soon after) | [arXiv 2501.18606](https://arxiv.org/html/2501.18606v1); [PMC World Cup study](https://pmc.ncbi.nlm.nih.gov/articles/PMC6815073) |
| Distance per outfield player | ~10–11.5 km per 90 (range 8.5 km CB to 12.9 km box-to-box mid) | [PL running stats](https://www.premierleague.com/news/4272290); [The Analyst](https://theanalyst.com/articles/premier-league-players-distance-run-fastest-slowest-sprints-walking) |
| High-intensity running | Wide mid 3.1 km, central mid 2.8, full-back 2.6, forward 2.3, CB 1.8 (2009); −20 % in the last 15 min vs first 15 min; 7–12 % of distance high-intensity, 1–4 % sprint | [Bradley et al. 2009 (PubMed later study)](https://pubmed.ncbi.nlm.nih.gov/25461429/); [Sunderland repo](https://sure.sunderland.ac.uk/3478) |
| Sprint threshold / top speed | Sprint > 25 km/h; typical max 32–35 km/h; league fastest ~36–37.3 km/h | [PL fastest 2025/26](https://www.premierleague.com/en/news/4673057/who-ran-fastest-and-furthest-in-202526-premier-league) |
| Sprints | Team ~100–120 per 90; individual record 38 in a match | [PL 2026/27](https://www.premierleague.com/en/news/4737123/who-are-the-fastest-premier-league-players-of-202627-season-so-far) |
| Substitutions | Mean sub minute ~69–71; first sub ~57–60'; losing teams sub earlier; 5-sub rule → +48 % subs | [Biology of Sport 2024 (PMC11167463)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11167463/) |
| Injuries | ~27.5–30.5 per 1000 match hours vs ~4–6 in training; ≈ 1 time-loss injury per team every ~2 matches (27.5 × 11 × 1.5 h / 1000 ≈ 0.45 per team-match); falling ~3 %/season | [Ekstrand BJSM 2009](https://bjsm.bmj.com/content/early/2009/06/23/bjsm.2009.060582.full.pdf); [PMC1725291](https://pmc.ncbi.nlm.nih.gov/articles/PMC1725291); [PMC8458074](https://pmc.ncbi.nlm.nih.gov/articles/PMC8458074) |
| 1990-era goals | Lower than today (Serie A late 80s/early 90s ~2.1–2.3); Soccer United's 1990 setting could target ~2.4–2.6 | UNVERIFIED, from memory: check RSSSF season tables |

**Derived ratios.** These do not depend on match length, so they are good gates for compressed halves:
- goals / shot ≈ 0.10–0.12
- on target / shot ≈ 0.33
- saves / on-target ≈ 0.70
- fouls / yellow ≈ 5–7
- corners / shot ≈ 0.4
- throw-ins ≈ 1.5 × shots
- long-ball share ≈ 11 %
- pass completion 80–85 %
- set-piece goals ≈ 22 %
- home goal edge +0.2–0.3
- per real ball-in-play minute: ~0.45 shots, ~15 passes, ~0.37 fouls, ~0.7 throw-ins

## D. Ranked: best realism per effort for a small deterministic top-down engine

Effort: S = days, M = 1–2 weeks, L = more. "Exists" = what I saw in the repo.

1. **Realism stats harness (S).** Probe N matches. Report every row of §C as rates per real ball-in-play minute and as ratios. Gate on them in place of the "fun" gate. _Exists partly_ (fun gate, u4-count, tactics-metrics).
2. **"Full simulation" match length option (S).** For example 10/20/45-minute halves, so totals become comparable. Fatigue already runs per _game_ minute. _Partly exists_ (90–300 s halves).
3. **Stat-driven pass and shot error cones on manual (free) passes (S–M).** Direction and power noise scales with passing or shooting, pressure (nearest opponent distance and time), weak foot, body angle and fatigue. Brings pass completion from 0.91 to ~0.83 and goals/shot to ~0.10. _Not found._
4. **Free long pass (B) with dotted aim line and bar = power (S).** Owner request; matches FC "manual lob" ([EA help](https://help.ea.com/en/articles/ea-sports-fc/how-to-pass/)). _Y already does this (U23)._
5. **Aim line = real landing point (S).** Predict with the same ball integrator (drag, spin, bounce) the sim uses. Owner bug report. _Exists but inaccurate._
6. **Per-pass-type assistance settings (S).** Assisted / Semi / Manual (FC model). _Not found._
7. **CPU decision via cheap pitch control / interception time (M).** Pass choice scored by P(complete) × value (zone xT), not "nearest free mate". Gives realistic pass mix, long-ball share and turnovers ([EPV paper](https://arxiv.org/pdf/2011.09426)). _Partly exists_ (intercept.js, lanes.js).
8. **Shot selection by xG (S).** CPU shoots when xG > threshold(role, score, minute). Fewer long shots and a realistic inside/outside-box share. _Not verified._
9. **Foul model to ~21–27 per match (rate-scaled) (M).**
   - Add non-slide fouls: holding, pushing, tactical fouls on counters, aerial challenges.
   - Advantage with a ~3 s look-back.
   - Card probability from foul severity, position and tactical intent.
   - Referee strictness per league and per referee.

   _Fouls, cards, referee and advantage exist; rate is 4–6 vs 21._
10. **Restart realism (S–M).**
    - Throw-in AI must never throw directly out (owner bug); add short and long options.
    - Corners ~10, with near/far post and short routines.
    - Indirect free kicks, wall distance.

    _Set pieces exist (`ai/setpiece.js`)._
11. **Offside realism (S).** Raise to ~3–4/match with deeper lines vs high lines, plus a linesman delay. _Exists (~1/match)._
12. **Fatigue → decision and skill decay (S).** Late-game −20 % high-intensity running (Bradley), more errors and more late goals (76–90 peak). _Fatigue reduces speed and tackling; not errors._
13. **Game-state behaviour (S).** Leading teams waste time and drop deeper; trailing teams push and use long balls after ~70'. Goal clustering emerges. _CPU score/minute bands exist since U5._
14. **Weekly condition arrows (S).** Five levels, ±5–10 % on all stats, shown on the squad screen (PES). _Form exists in the cup (±1); not shown as arrows in manager mode._
15. **Hidden attributes (S).** Consistency (match-day variance), Important Matches, Injury Proneness, Professionalism (development). Pairs with 1990 data generation. _Not found._
16. **Traits / PlayStyles (S–M).** 0–2 per player: long throw, power shot, finesse, flair, tackler, sweeper keeper, playmaker. Cheap distinctness. _Skill moves exist; no per-player traits found._
17. **Manager-mode fatigue, match load and injuries for all clubs (M).** Injury rate ~0.45 time-loss injuries per team-match; recovery days by type. Rotation becomes necessary. _Cup only (U15); `injur` appears in one manager file._
18. **Training (M).** Weekly intensity slider (fitness vs injury risk vs sharpness) and an individual focus attribute. Drives development already modelled by age, potential and minutes. _Not found._
19. **Scouting with attribute masking (M).** Unknown players show ranges until scouted; scout quality narrows them. CM 01/02 style. _Not found; the market search shows true stats._
20. **Morale and playing-time happiness (M).** Wins, minutes vs status, contract talks. Low morale → transfer request, slight performance penalty. _Board confidence exists; player morale not found._
21. **Match-day manager controls (S).** Shouts or mentality changes mid-match; up to 3 subs (rule events). Quicksim and the real engine take the same tactic inputs. _Tactic and subs at pause exist._
22. **Opponent scouting report (S).** Next opponent's formation, preset and key players, as in CM 01/02. _Not found._
23. **Calibrate quicksim to the same targets (S).** Use Dixon-Coles low-score correction and a home edge of +0.25 goals. Era-specific goals (1990 lower). _Poisson quicksim exists; 2.45 goals._
24. **Living world (M).** CPU manager changes alter CPU club tactics (FC 26); job offers after success or sacking (SWOS; M6 backlog). _Board and sacking exist; no job offers._
25. **Weather and pitch effects on ball physics (S).** Wet = skid and faster; heavy pitch = slower; wind already in. _Weather and wind exist; effect size not checked._

**Lower priority / not recommended for realism:** press conferences, media and social feeds (flavour only); full 3D/ML animation (out of scope).

## Open items / could not verify
- PES 5/6 exact condition-arrow percentages and pass-assistance options.
- Current-season league-wide offsides per match.
- Shots-on-target share including blocked shots.
- Possession range of team-season averages.
- 1990–91 league goal averages (use RSSSF).
- FM27 0.25 s tick: community finding, not SI.
- Red cards per match current figure.
- Soccer United's own ball-in-play time, throw-ins and corners per match: no probe output seen. Item 1 should measure them.
