# U5 tactics critic (2026-12-08)

Sources: `tools/qa/tactics-metrics.mjs --n 40` (presets vs EQUILIBRADO, offside ON, normal, LARGE), `--attr` ×5 (n 30),
`--auto`, plus critic probes `tools/qa/u5-critic-{thirds2,strip,duty,bands2}.mjs`, and Playwright frames at the
farthest zoom (`strip-*.png`, 1280×720). T0/T1/T2 = ball in the tested side's own / middle / attacking third.

## Per dynamic (pass/fail)

| Dynamic | Verdict | Numbers |
|---|---|---|
| High block defends high & compact | PASS | PRESION ALTA line +22 m; DF–MF gap 10.8/17.9 m (EQUI 22.7/26.2) |
| Press triggers & swarms where it should | FAIL | ball in opp. third (T2): nearest presser 11.1 m vs EQUI 9.5; players ≤10 m 0.66 vs 0.79. engageDepth 0.75 = no press on the opponent's back line/goal kicks; the swarm happens in T0 (1.88 vs 1.35) |
| Press has a cost (space behind) | FAIL | PRESION ALTA shots against −60 % (2.58 vs 6.43), pts 83 %; ASFIXIA 87 %; ATAQUE TOTAL shots against −21 %, pts 75 % |
| Mid block | FAIL | line +2.7 m (target −2..−8); length +1.4 (≤ −4); gap 27.5 m in T1 (EQUI 26.2) |
| Low block deep with small gaps | FAIL | line −4.3 m overall (≤ −10), −10.7 m in T1; DF–MF gap 27.5 m T1 (EQUI 26.2); width 58.6 m (design NARROW ≤ 52) |
| CERROJO | FAIL | line −8 (≤ −14); length +9.3 (≤ −8, conflicts with fwHold 1); far shots against no change |
| Offside trap catches runners | PASS (rel.) / FAIL (abs.) | provoked 0.68 vs 0.33 (2.1×); whole game 0.64/match < §10.4 floor 0.8 |
| Attackers time runs (positioning) | PASS team / not visible per player | team POS 9 vs 1: committed 0.10 vs 0.37; one FW POS 1→10: 2→3 offsides in 30 matches (too rare to matter) |
| Possession builds short | PARTIAL | poss 57.5 %, passes +45 %, len 0.88×, long 0.54×, but shots −52 % and 1.08 goals/match (< 1.6): sterile |
| Direct goes long | PARTIAL | long % 1.69×, poss 47 %, pass len 1.10× (< 1.15) |
| Counter | FAIL | FW depth +6.5 (≥ 8), line −0.6 (≤ −5), rec→shot not faster |
| Role instructions visible | PASS | IFB |x| 26.4→17.6 m in poss; F9 depth −11.8 m; WB +24 m; REG −20 m; POA +6.6 m out; SW −5.3 m |
| CPU picks sensible tactics | PARTIAL | weak vs strong → BLOQUE BAJO (SCO–BRA, POL–GER); EQUILIBRADO 16/24 without rival (≤ 8), 321/552 with rival; difficulty changes nothing; ASFIXIA 0/552 even on hard; BLOQUE MEDIO 8/552 |
| Adapts when trailing / leading late | PASS | in-window: ahead ≥65' line 42.5→32.0 m; behind ≥60' shots/min 0.94→1.32 (+40 %). The tool's `--bands` table (whole-match) hides this (−0.6 m) |
| New stats used (A/B) | PASS (4/5) | endurance stamina 0.855 vs 0.348; vision pts 59 vs 32; dribbling shots 7.7 vs 4.8; heading: no outcome change (pts 44 vs 48), one FW HEA 1→10 headers 80→93 |
| Team screen readable | PARTIAL | detail panel with units is good; grid "6▮4▮5▮5▮9▮" reads as decimals, two-row staggered header, GK column for outfielders; Spanish preset names in an English UI; at the farthest zoom (1280×720) only ~¼ of the pitch is visible, so a block/press cannot be seen except on the 40×50 px radar |

Tally §10.4 at n 40 (with the real goals check): 33/52, presets fully passing 0/9.
