# U21 / E-ENG — match side of the historical rules (maxSubs, back pass)

## Cost note — back-pass rule (written before implementing)

_2026-12-18, before any engine change._

**Where the keeper handles the ball today** (all in `src/game/actions.js`): `keeperSaves` (catch / parry of a loose ball whose path meets him in his box), `keeperSmother` (diving at an opponent's feet: never a team-mate's ball, unaffected), and the keeper branch of `possession` (a loose ball within 1 m / below 2 m in his box → `catchBall`). Every path ends in `catchBall` (HELD).

**Plan (fits the cost gate):**
- State: new aux fields, *not* in `AUX_KEYS` (hashed / copied like the U11 conditions block, only when a rule is set): `rSubs` (per-match max subs, 0 = tuning), `bpRule` (1 = rule on), `bpBan` (team + 1 whose keeper may not handle the current ball, 0 none), `bpBy` (the kicker), `bpT` (s the keeper has had the ball at his feet). `makeAux` / `copyMatch` / `hashState` in `state.js`.
- `actions.kick`: with `bpRule`, a kick by an outfield player of type pass / lob / chip / cross / clear / punt-like foot kicks (not shot / volley / header / penalty / throw-in) sets `bpBan = team + 1, bpBy = i`; any other kick clears it. The ban holds only while the last touch is that kicker or his own keeper (any other body touch — a deflection, an opponent, a team-mate's chest — changes `lastTouch` and lifts it). No new per-tick work with the rule off (one integer test).
- `keeperSaves`: a banned ball is skipped for that keeper (no catch, no parry; the body still blocks it through the existing player contacts). `possession`: a banned keeper traps it like an outfield team-mate (trap distance / height / relative speed) → `gain` (owner, no HELD).
- CPU keeper (`ai/keeper.js keeperThink`): (a) a banned ball is never a "threat" (no dive at a back pass): he moves to its intercept point; (b) with the ball at his feet (rule on only): settle `keeper.bpSettle_s`, then pass on the ground to the best lane-safe team-mate (the `distribute` scoring, ground-pass speed) or, if none / pressed / after `bpMax_s`, clear upfield (`REQ.CLEAR`). A pressing opponent can steal it (existing auto-steal).
- Human keeper: `control.js` already gives the outfield controls to an owner without HELD; nothing new expected (verify the auto-switch does not leave the ball dead).
- Tuning keys (`gameplay.keeper.bp*`, 4–5 keys).

**Risks:** goldens / determinism — none with the rule off if every new branch is behind `aux.bpRule` (the new aux fields are outside `AUX_KEYS` and hashed only when set; verified by a before/after hash of 6 full CPU matches plus the golden/determinism tests). Fun metrics with the rule on: more keeper touches at his feet, possible own goals from a misplaced back pass (realistic), and a risk of a keeper being robbed in his box (goals against). No new animations (the keeper uses the outfield dribble / kick acts, as the U17 J2 sweeper does), no rewrite of keeper decisions (one new branch), no behaviour change with the rule off.

**Verdict:** within the gate → implement.

## U21/E-ENG — 2026-12-18

**Entry point (for the orchestrator):** `createPlay({ …, cfg })` in `src/scenes/play.js` reads `cfg.rules = { maxSubs?: 1..11, backPass?: bool }` → `teams.matchSetup(teams, { …, rules })` normalises it (`teams.normRules`: only the keys that are set; none → no `setup.rules` key) → `state.createMatch(setup)` → `state.aux.rSubs` (0 = `gameplay.match.maxSubs`) and `state.aux.bpRule` (1 = back-pass rule). Wire it from game.js `matchCfg.rules = matchRules(c)` (E-MGR `season.js`). Online / cup / friendly matches pass nothing → today's behaviour.

- **What changed**
  - `src/game/state.js`: `RULE_AUX_KEYS` (`rSubs`, `bpRule`, `bpBan`, `bpBy`, `bpT`) appended to the aux literal after the U11 conditions (not in `AUX_KEYS`), `hasRules`; `makeAux` fills them from `setup.rules`; `copyMatch` copies them; `hashState` hashes them (tag 21) only when a rule is set — matches without rules hash exactly as before.
  - `src/game/teams.js`: `normRules`, `maxSubsOf(T, state)` (match rule, else `gameplay.match.maxSubs`), `subsLeft` uses it (so `squadCheck` / `applySquadChange` 'limit' follow); `matchSetup` takes `o.rules`.
  - `src/scenes/play.js`: `cfg.rules` → the setup (the U5 pass-through object).
  - `src/game/view/tactics-api.js`: `subInfo().max` = the match's limit (`maxSubsOf` / `aux.rSubs`, else the tuning). `view/squad.js` needed no change: its BENCH line shows `cfg.subs.left`, which menus.js fills from `subInfo`.
  - `src/game/actions.js`: `bpMark` (in `kick`, only with `aux.bpRule`): an outfield player's kick of any type but shot / volley / header / penalty / throw-in / keeper throw bans his keeper's hands (`bpBan = team + 1`, `bpBy = kicker`); any other kick lifts it. `bpBanned(state, t)`: ban live while the ball's last touch is the kicker or the keeper himself (any other touch — opponent, team-mate deflection — lifts it). `keeperSaves` skips a banned keeper (no catch / parry; the body still blocks through the player contacts); `possession` lets a banned keeper trap like an outfield team-mate (+ `keeper.bpTrapBonus_mps`) → `gain` (owner, no HELD).
  - `src/game/ai/keeper.js`: `bpKeeper` / `bpFeet` (only with `aux.bpRule`): no dive at a banned ball, he runs to its intercept point when it lies in his box + 4 m (else holds his arc); with it at his feet he settles `bpSettle_s` (none when an opponent is within `bpPress_m`), then a ground pass to the best lane-safe team-mate (distribute's score, CPU pass error by his passing), else / after `bpMax_s` a clearance toward the wing.
  - `data/tuning/gameplay.json`: `keeper.bpTrapBonus_mps 4, bpSettle_s 0.5, bpPress_m 7, bpMax_s 2.5, bpPassMax_m 35, bpPassMinP 0.75` + doc.
  - Human keeper: no code — `control.js` already gives the outfield controls to an owner without HELD, and the auto-switch hands the human his team's ball owner (the keeper included).
  - **Outside my file list (needed by the new aux keys, mechanical):** `src/net/codec.js` FULL keyframe: rules tail after the conditions tail (written only when a rule key is off its default; the conditions tail is then always written so the order is unambiguous; no version bump, as the knockout / conditions tails) — without it `critic-b2-net` "codec fuzz … FULL is bit-exact" failed (the fuzz randomises every aux key). `tests/state.test.mjs` "§4.3 shape": expected aux keys + `...S.RULE_AUX_KEYS`.
  - New `tests/u21-match-rules.test.mjs` (7 tests).
- **Why:** MANAGER-EVENTS.md §4 (owner U21 §2: 1992–93 back-pass rule, 2 → 3 substitutions in 1995).
- **How verified**
  - Byte-identical with the rule off: 6 full CPU matches (90 s halves, auto tactics, seeds 100–105) — the 10-s hash trail and final `hashState` identical before / after the change, with `rules` absent, `{}`; one of them is pinned in the new test (BRA v ENG seed 100: 0-1, hash 2622139361, also with `rules: {}` and `{ maxSubs: 0, backPass: false }`). Golden / determinism / replay / sim tests pass; `browser-match` + `browser-determinism` 2/2 pass.
  - Rule ON vs OFF, 100 CPU v CPU matches each (150 s halves, `fun.mjs` pairs, seeds 1–100; script in the session scratchpad, `bpmeasure.mjs`): goals/match 2.22 OFF → 2.11 ON (same seeds; within noise, σ≈0.15); back passes reaching the keeper ≈ 0.3/match OFF (all caught); keeper feet receptions 0.73/match ON, of which 0.70 passed on and 0.03 cleared; longest ball at a keeper's feet 0.52 s (0 cases > 6 s); keeper robbed at his feet 0; own goals 0.05 → 0.04; stuck states (fun.mjs, > 8 s still) 0 / 0; shots 13.65 → 13.38, on target 4.78 → 4.65, save rate 0.538 → 0.551. The first 40-match run gave 2.42 → 2.08 goals, same other numbers (noise: the 100-match run closes the gap). CPU carriers never aim a pass at their own keeper (`choosePass` skips keepers): every back pass is a loose clearance / misplaced ball, plus the single-player keeper's CALL.
  - Tests: maxSubs 2 / 3 / 5 (default, `{}` and backPass-only), BENCH `subInfo` 2 vs 5; pass / clearance / lofted back pass → owner without HELD, never HELD, released (pass or clear) within `bpMax_s`; a team-mate's header, a slow shot, the opponents' pass, rule off, maxSubs-only → caught (HELD); a deflection lifts the ban, the keeper's kick ends it; a human single-player keeper gets it at his feet and FIRE plays a pass.
  - Non-browser suite (854 tests at the time, other streams adding files in parallel): 844 pass / 7 fail / 3 todo under a load average of ~13 (other streams' runs). Failures: the 2 pre-existing (knockout "winner after 90", match-view "22 figures"); 5 that passed when re-run alone once the load dropped: `ai.test` AI cost, `critic-b3-net` sim step time + malicious-guest E2E (timing), `manager-m4-cpu` 5 seasons and `manager-m4-pack` Luton seed 7 (time budgets; E-MGR's area). `browser-match` + `browser-determinism`: 2/2 pass.
- **Open issues**
  - Online matches do not carry `rules` in the room config (`net/room.js buildMatch` not touched; the manager is offline only). If cup / online ever needs it: `config.rules` → `matchSetup` + a PROTO bump.
  - No indirect free kick (owner rule); no "throw-in to the keeper" rule (1997). The quick sim ignores both rules (E-MGR).
  - A human who receives the back pass with his keeper keeps it as long as he likes (like any carrier); only the CPU keeper has the `bpMax_s` release.
  - The CPU does not pass back less with the rule on: it never aims a pass at its keeper anyway (0 deliberate back passes per match).

### D-U21-E-ENG-1: per-match rules live in `state.aux` (tail keys, hashed only when set)
The sim reads only the state (and the tuning), and the back-pass ban is dynamic per-tick state that rewinds / copies / hashes with the match; the knockout and conditions blocks set the precedent (keys outside `AUX_KEYS`, hashed and sent in the FULL keyframe only when used), so every existing golden, replay and determinism hash stays byte-identical. `setup.rules` itself is normalised in `matchSetup` (`normRules`) and the key is omitted when no rule is set.

### D-U21-E-ENG-2: what is a back pass
A kick by an outfield player of any type except shot / volley / header / penalty / throw-in (and the keeper's own throw): passes, through balls, lobs, chips, crosses, clearances and long free kicks count as deliberate foot kicks. The ban stays only while the last touch is the kicker or the keeper himself; any other touch (opponent, a team-mate's deflection or chest — the sim's body contacts set `lastTouch`) lifts it, which matches "deflections / blocks / opponent touches → he may catch". The kicker's own body rebound keeps it (still his deliberate kick).

### D-U21-E-ENG-3: the keeper never handles a banned ball — no parry, no dive
`keeperSaves` simply ignores a banned ball for that keeper (no catch or parry roll: hands are not allowed), and the CPU keeper does not treat it as a shot threat: he runs to its intercept point and traps it with the outfield rule (+ `bpTrapBonus_mps`: he is set for it). His body still stops it through the normal player contacts. Measured: own goals unchanged (0.05 → 0.04 a match).

### D-U21-E-ENG-4: CPU keeper with the ball at his feet: settle, short pass, else clear
A new small branch in `keeperThink`, only with `aux.bpRule`, rather than reusing `carrier.js` (its decisions — shots, dribbles, crosses, through balls — make no sense for a keeper in his box and would risk a dribbling keeper): settle `bpSettle_s` 0.5 s (none under pressure within 7 m), ground pass to the best team-mate with lane chance ≥ 0.75 within 35 m (the `distribute` score; normal CPU pass error), else / after `bpMax_s` 2.5 s a hoof toward the wing. Measured: 96 % passes, 4 % clears, longest 0.52 s at his feet, never robbed.

### D-U21-E-ENG-5: maxSubs — the match rule overrides the tuning
`maxSubsOf(T, state)` = `aux.rSubs` when 1..11, else `gameplay.match.maxSubs` (5). `subsLeft` → `squadCheck` / `applySquadChange` ('limit'), tactics-api `subInfo().max/left` and the SQUAD BENCH line ("SUBS LEFT n") all follow. Swaps stay unlimited.
