# Cómo se mueven y deciden los jugadores (estado del código en U6)

Documento para el propietario. Está escrito leyendo el código actual
(`src/game/`, 2026-12-08, ronda U3), no de memoria. Cada apartado indica:

- la función que lo hace (`archivo:función`);
- las claves de `data/tuning/ai.json` o `data/tuning/gameplay.json` que lo
  ajustan, con su valor actual;
- cómo medir un cambio.

Las claves se escriben como `ai.sección.clave` o `gameplay.sección.clave`.

Para comparar, estas son las cifras actuales del juego (IA contra IA, nivel
normal, campo LARGE, 100 partidos de 2 × 150 s, `docs/tracking/rounds/U3/verify/fun-normal.json`):

| Medida | Valor por partido |
|---|---|
| Goles | 2.09 |
| Tiros | 12.95, uno cada 22.2 s; 34 % a puerta |
| Paradas del portero | 66 % de los tiros a puerta |
| Pases | 156, 90 % completados |
| Balones largos | 8.3 completados de 18.7 intentados |
| Centros | 2.7, 40 % completados |
| Faltas | 4.43 |
| Amarillas | 1.10 |
| Rojas | 0.09 |
| Cambios de posesión | 43 |

---

## 0. Cómo medir un cambio

```
node --test                                              # todos los tests (≈ 6 min)
node tools/qa/fun.mjs --matches 100                      # goles, tiros, paradas, pases, faltas, tarjetas (campo LARGE)
node tools/qa/fun.mjs --matches 30 --pitch classic       # otro tamaño: classic | medium | large | huge
node tools/qa/fun.mjs --matches 30 --set ai.roles.pressRange_m=10   # probar un valor sin tocar el JSON
node tools/qa/u3-keeper-probe.mjs --out <carpeta>/kp     # 244 disparos guionizados al portero: estiradas raras
node tools/qa/u3-player-critic-sim.mjs --matches 10 --near   # humano simulado: cambios de jugador, faltas, área del portero
```

- `fun.mjs` imprime una tabla de aceptación con objetivos:
  - goles de 2 a 8;
  - un tiro cada 25 s o menos;
  - paradas entre 0.45 y 0.75 (el objetivo del propietario es 0.60–0.72);
  - de 4 a 10 faltas, de 1 a 3 amarillas y de 0.05 a 0.2 rojas.

  Usa siempre 100 partidos para decidir. Con 30, los goles varían ±0.2.
- El juego es determinista: el mismo seed y los mismos datos dan el mismo
  partido. Algunos tests guardan un hash del partido (`GOLDEN_HASH_600` en
  `tests/sim.test.mjs`, `GOLDEN_AI_3600` en `tests/ai.test.mjs`). Si cambias
  la IA o el juego, esos tests fallan y hay que volver a grabar el hash a
  propósito.
- El código de simulación solo puede usar la matemática determinista
  (`src/engine/math/dmath.js`) y la PRNG del partido (`prng.js rand(state)`).
  Lo comprueba el test de lint.

---

## 1. Arquitectura de un tick (60 por segundo)

`src/game/sim.js:step` hace estos pasos en orden, una vez por tick:

1. **Bola prevista.** `ai/intercept.js:predictBall` calcula dónde estará la
   bola cada 0.05 s durante 3 s (gravedad, bote y frenado; sin efecto ni
   choques). Después, `timesToBall` calcula para cada jugador cuándo puede
   llegar a la bola. Ese tiempo (`ctx.ttb`) decide quién persigue la bola.
2. **Humanos.** `control.js:controlHumans` convierte el stick y FIRE en una
   velocidad deseada y una petición: pase, tiro, entrada, cabezazo o cambio
   de jugador. Ver el apartado 7.
3. **IA.** `ai/team.js:aiThink` hace lo mismo para cada jugador que no lleva
   un humano. Ver los apartados 2 a 6.
4. **Despeje del área.** Si el portero tiene la bola en las manos,
   `sim.js:clearKeeperBox` saca del área a los rivales. Ver el apartado 6.
5. **Movimiento.** `sim.js:movePlayers` y `engine/physics/kinematic.js`
   aplican aceleración y velocidad máxima según los atributos, y separan los
   cuerpos. Los expulsados salen andando (`walkOff`).
6. **Acciones.** `actions.js` ejecuta las patadas y entradas:
   - `executeRequests`: patadas y entradas;
   - `stepActs`: cómo avanza cada acción en curso;
   - `keeperSaves`: paradas;
   - `dribble`: conducción y robos.
7. **Bola y reglas.** Física de la bola, posesión y `rules.js` (fueras,
   goles, faltas, tarjetas, reanudaciones).
8. **Árbitro.** `ai/referee.js:stepReferee`.

La IA no guarda memoria entre ticks: los roles se recalculan en cada tick a
partir del estado y de la PRNG del partido. Por eso las repeticiones, la red y
el rollback reproducen exactamente lo mismo.

### Nivel de dificultad (`ai.levels`, el activo es `ai.difficulty` = "normal")

| Clave | easy | **normal** | hard | Qué hace |
|---|---|---|---|---|
| decisionInterval_s | 0.3 | **0.25** | 0.15 | Cada cuánto vuelve a decidir el portador |
| decisionNoise | 0.03 | **0.025** | 0.01 | Ruido en las utilidades: un CPU fácil elige peor |
| aimSigma_deg | 4 | **1.0** | 0.8 | Error de puntería del tiro (U5b: normal 1.5 → 1.0; U5c: hard 2 → 0.8, más fino que normal, D-U5c-game-6) |
| passSigma_deg | 3.5 | **3** | 1.5 | Error del pase |
| stealMul | 0.5 | **1.0** | 1.4 | Multiplicador del robo de pie |
| slideRate_perS | 1.0 | **4** | 5.6 | Frecuencia de entradas en plancha de la CPU |
| cpuSpeedMul | 0.96 | **1.0** | 1.03 | Velocidad de la CPU (solo en equipos sin humano) |
| keeperReaction_s | 0.26 | **0.18** | 0.12 | Tiempo de reacción del portero |
| keeperRead | 0 | **0.3** | 0.5 | 0 = se tira pronto (le engaña el efecto); 1 = se tira en el último momento |
| jockey_m | 2.5 | **1.8** | 0.9 | Distancia a la que el defensor acompaña al portador |
| challengeCommit | 0.25 | **0.5** | 0.6 | Cuántas veces se lanza a por la bola |
| tugP | 0.6 | **0.9** | 1.0 | Falta táctica (agarrón) de un defensor CPU superado |

Los compañeros de IA del humano usan el nivel `ai.matesLevel` = "normal"
(`ai/util.js:levelOf`), así que subir la dificultad de la CPU no mejora
también a tu equipo.

### Tamaño del campo (`ai/scale.js:scaledAi`)

`ai.json` está ajustado para el campo LARGE (`ai.pitchScaling.ref` = 4/3).

En otro tamaño, las claves listadas en `ai.pitchScaling.keys` se multiplican
por k^exponente, con k = pitchScale / (4/3):

| Exponente | Claves |
|---|---|
| 1 (distancias que cruzan el campo) | `formations.lineMax_m`, `minGap_m`, `maxSpan_m`, `forwardExtra_m`, `defendShift_m`; `roles.runDepth_m`, `returnSprintBeyond_m`; `carrier.passMax_m`, `backPassMax_m`, `longMaxDepth_m`, `longMinFwd_m`, `longMax_m`, `noTurnBackDepth_m`, `crossTouchline_m`, `switchMinDx_m`; `keeper.throwMax_m` |
| 1.5 | `formations.attackShift_m` |
| 0.5 | `roles.supportShift_m`, `utility.valueRange_m` |
| −1 | `carrier.shootOpenCone` |
| 0 | `utility.vProg` |

Las distancias ligadas a la portería, el área, la bola o el jugador no
cambian: rango de tiro, zona de centro, presión y marcaje.

La forma del equipo usa `PITCH_SCALE` directamente. Las posiciones de la
formación (`data/formations.json`, leídas en `teams.js:homeOf`) se escalan
con el campo.

---

## 2. Sin balón: roles por tick (`ai/roles.js:assignRoles`)

En cada tick, para cada equipo que no tiene la bola, se asignan estos roles:

| Rol | Quién | Qué hace (`ai/team.js:offBall`) | Claves |
|---|---|---|---|
| **CHASE** | El jugador de campo de IA que antes llega a la bola (`ctx.ttb`). En un equipo con humano, solo si llega antes que el jugador del humano | Corre al punto de intercepción previsto. Cerca del portador rival hace *jockey* (ver el apartado 5) | `roles.interceptStep_s` 0.05, `interceptHorizon_s` 3 |
| **RECEIVE** | El destinatario de un pase de su equipo (`aux.passTo`) | Va al punto donde llegará el pase. Si la bola viene alta, cabecea o la controla (`controlsHigh`): la controla salvo que esté a menos de `roles.headerShoot_m` 20 de la portería o un rival esté a menos de `receiveContest_m` 0 | `roles.headerGap_s` 0.3 (no cabecea una bola recién jugada) |
| **PRESS** | El segundo que antes llega, si está a menos de `roles.pressRange_m` 8 del portador rival. En equipo con humano, el primero de IA, si está a menos de 1.5 × 8 = 12 m | Se coloca `roles.pressGoalSide_m` 1.5 m entre el portador y su portería. Puede entrar en plancha | — |
| **MARK** | Al defender: los no delanteros cuya posición de formación está a menos de `roles.markRange_m` 18 de la bola | Cada uno toma al rival libre más cercano a su posición (a menos de `markPick_m` 12). Se pone `markGoalSide_m` 1.5 m del lado de su portería y se desplaza `markBallSide` 0.15 hacia la bola para cortar el pase | — |
| **Resto** | Todos los demás | Con posesión: `shape.js:supportTarget`. Sin posesión: `formationTarget` (apartado 3) | `roles.returnSpeedMul` 0.7 (trote), `returnSprintBeyond_m` 20 (esprinta si está más lejos), `attackSprint_m` 6 (esprinta si su punto de ataque está más de 6 m por delante) |

"Posesión" para la forma del equipo incluye un pase en vuelo hacia un
compañero (`sposs` en `aiThink`). Si no, los dos equipos volvían a la forma
neutra en cada pase.

---

## 3. Forma del equipo y formaciones (`ai/shape.js`)

Hay cinco formaciones: 4-4-2 (la de por defecto), 4-3-3, 5-3-2, 3-5-2 y
4-5-1 (`ai.formations.available`, posiciones en `teams.js`).

**Línea defensiva compartida** (`prepareShape`, una vez por tick y equipo).
Profundidad desde la propia portería:

```
línea = profMediaDefensas·pitchScale + (profBola − mitad)·follow[1]
        + attackShift_m·lineAttackMul   (con posesión)
        − defendShift_m                 (sin posesión)
```

La línea queda siempre `lineBehindBall_m` 3 m por detrás de la bola cuando
no tienes posesión, y entre `minLineDepth_m` 6 y `lineMax_m` 77.

Los valores actuales son:

- `follow` [0.45, 0.9]
- `attackShift_m` 30
- `lineAttackMul` 0.6
- `defendShift_m` −12 (negativo: al defender la línea **sube**)

**Posición de cada jugador** (`formationTarget`):

- **x (lateral):** posición base + (bola.x − centro) × 0.45. Se multiplica
  por `attackWidthMul` 1.05 en ataque y por `defendWidthMul` 1.0 en defensa.
- **Defensas:** sobre la línea. Los laterales quedan un poco más altos que
  los centrales (la mitad de la diferencia de su posición base).
- **Medios y delanteros:** profundidad base + (profBola − mitad) × 0.9.
  - Con posesión suman +30 m, y los delanteros +`forwardExtra_m` 12 más.
  - Sin posesión restan −(−12), es decir, suben 12 m.
  - Siempre entre línea + `minGap_m` 10 y línea + `maxSpan_m` 64.
- **Delanteros en ataque:** como mínimo hasta `fwOnLine_m` 0 m antes de la
  última línea rival.

**Apoyo en ataque** (`supportTarget`):

- Cada `roles.supportRunEvery_s` 4 s, un delantero o medio (por turnos,
  empezando por los delanteros, `runnerOf`) hace un desmarque de
  `runDepth_m` 16 m durante `runTime_s` 2 s.
- Después se prueban tres puntos (el suyo y ±`supportShift_m` 6 m de lado) y
  se elige el de línea de pase más abierta desde la bola
  (`lanes.js:laneMarginR`, velocidad `lanes.supportSpeed_mps` 14). Moverse
  tiene un pequeño coste (`supportStay_s` 0.15), para que no oscile.

**Con 10 jugadores** (`teams.js:applySendOffShape`): tras una roja, cada
jugador activo toma el rol de su posición reasignada (`state.slotOf`). La
línea de defensas sigue completa y se pierde un medio o un delantero.

---

## 4. Con balón: el portador (`ai/carrier.js:decide`)

El portador CPU decide en el primer tick con la bola y luego cada
`decisionInterval_s` (0.25 s en normal), escalonado por jugador.

Puntúa cada opción en la misma unidad, goles esperados de la posesión, y se
queda con la mejor. Cada utilidad lleva un ruido gaussiano ±`decisionNoise`.

**Valor de tener la bola en (x, y)** (`ai/util.js:posValueR`):

```
V = vBase + vProg·progreso + vMax·cerca²·(0.5 + 0.5·ángulo)
progreso = 0 en tu portería … 1 en la rival
cerca    = 1 − distPortería / valueRange_m        (solo si es > 0)
ángulo   = ángulo de la boca / mouthRef_rad        (limitado a 0..1)
```

Valores: vBase 0.02, vProg 0.067, vMax 0.45, valueRange_m 52,
mouthRef_rad 0.6.

**Presión:** `press` = (passIfPressed_m 3 − dist. al rival más cercano) / 3,
limitado a 0..1.

| Opción | Utilidad | Umbrales y claves |
|---|---|---|
| **Tiro** | xG × shootMul − shotCost + urgencia × dryShotBonus | Solo a ≤ `carrier.shootRange_m` 45 m (U5b) y si la parte libre de la portería ≥ `shootOpenCone` 0.24 × (1 − ½·urgencia), o siempre a < `alwaysShoot_m` 10 m. Ver la fórmula del xG debajo de la tabla |
| **Pase** a j | p·(V(destino) + openBonus·libre) − (1 − p)·V_rival(aquí)·lossMul − passCost | Ver el detalle del pase debajo de la tabla |
| **Conducción** | keep·V(5 m delante) − (1 − keep)·max(V_rival aquí, allí)·lossMul | Ver el detalle de la conducción debajo de la tabla |
| **Balón largo / cambio de orientación** | pL·V(él) − (1 − pL)·V_rival(él)·lossMul − longCost·(1 − 0.5·press) | Solo si la bola está a menos de `longMaxDepth_m` 73 m de tu portería. Destino a ≥ `longMinFwd_m` 26 m por delante, o un cambio de orientación de ≥ `switchMinDx_m` 28 m en horizontal con el compañero a no más de `switchBack_m` 5 m por detrás. Distancia ≤ `longMax_m` 62. pL = (dist. al rival − longFreeMin_m 2) / longFreeRange_m 8, en [0.1, 0.8]. longCost 0 |
| **Centro** | crossBase 0.04 + crossPerMate 0.04 × compañeros en el área (máx. 4) | Solo a < `crossZone_m` 36 m de la línea de fondo y a < `crossTouchline_m` 22 m de la banda |
| **Despeje** | clearValue −0.03 (fijo) | Solo en tu tercio. Es el último recurso |

**Tiro: xG** (`util.js:shotXGR`):

```
xG = clamp(xgAt0 − d/xgFalloff_m) × ángulo × (xgBlockedW + (1 − xgBlockedW)·libre)
```

- Valores: xgAt0 1.25, xgFalloff_m 23, xgBlockedW 0.25, shootMul 1.022,
  shotCost 0.
- Desde xgLongFrom_m 18 m, el xG se reduce linealmente hasta 0 en 20 m más
  (`xgLongFade_m`).
- **Urgencia:** tras `dryAfter_s` 4 s sin tirar, sube de 0 a 1 en
  `dryRamp_s` 10 s. `dryShotBonus` vale 0.4 (U5b, D-U5b-game-5).

**Pase: detalle**

- Compañeros entre `passMin_m` 5 y `passMax_m` 48 m, y como mucho
  `backPassMax_m` 18 m hacia atrás.
- Se apunta adelantado al movimiento del receptor (`lanes.js:leadTargetR`).
  Esto sirve también de pase al hueco: un compañero que corre recibe la
  bola en su carrera. No hay un "pase al hueco" aparte.
- **p (probabilidad de éxito):** pBase 0.566 + margen(s) × pPerS 1.5,
  limitado a [0.03, 0.97]. El margen viene de `lanes.js:laneMarginR`: el
  tiempo que le sobra a la bola frente al rival más rápido en cortarla,
  midiendo en el punto más cercano y en 4 puntos más adelante
  (`lanes.downstream`).
- **Parámetros del margen:**
  - reacción `lanes.react_s` 0.117;
  - alcance `reach_m` 0.8 (portero 1.4);
  - un jugador en el suelo reacciona 0.5 s más tarde;
  - la bola va a `ballSpeedFrac` 0.783 de la velocidad del pase;
  - si el receptor llega antes que el rival (`contest_s` −0.05), el pase
    cuenta como disputado, no como perdido.
- **libre** = (dist. del rival más cercano al destino − 1) / `freeRange_m` 6.
- **Otros valores:** openBonus 0.043, lossMul 1.5, passCost 0.037,
  pressPassRelief 0.

**Conducción: detalle**

- Se prueban `dribbleDirections` 7 direcciones en ±90° hacia delante.
- Con presión, también se prueba darse la vuelta, salvo cerca de tu
  portería (`noTurnBackDepth_m` 47).
- **keep** = keepBase 0.491 + margen × keepPerS 0.9, en [0.05, 0.95].
- Seguir en la dirección actual suma `dribbleStick` 0.034 (menos con
  presión: pressStickRelief 0.434).
- Girar más de 126° resta `turnCost` 0.02.
- La conducción mira 5 m por delante (`dribbleLook_m`).

**Ejecución**

- **Tiro:** potencia = shotPowerBase 0.45 + 0.02 × dist + 0.2 × aleatorio,
  limitada a 0.5–1.
- Apunta al punto más abierto de la boca, con error
  aimSigma × (shotNoiseBase 0.6 + shotNoisePerPow 1.0 × potencia).
- Desde `curlMin_m` 14 m, una parte de los tiros va con rosca:
  `curlChance` 0.4 × remate/5, `curlSpin` 0.8, curva máx. `curlMaxBend_m`
  3.5 m. Ver `util.js:curlAimR`.
- **Pase:** error `passSigma_deg`. El pase raso viaja a
  0.35·d + 13 m/s, entre 12 y 26 m/s (`gameplay.kicks.pass`).
- **Despeje:** hacia la banda más cercana, a 20–45° del eje.

**Mientras conduce**, el portador corre a 1.2 × su velocidad máxima en la
dirección elegida. A 3 m de una línea, gira hacia el centro (`carrier`).

---

## 5. Defender: presión, marcaje, entradas y faltas

- **Jockey** (`ai/team.js:jockey`):
  - Si el perseguidor está a menos de `roles.jockeyRange_m` 3.5 m del
    portador, se queda `level.jockey_m` (1.8 m en normal) del lado de su
    portería.
  - Solo se lanza a por la bola en ventanas de `roles.challengeWindow_s`
    0.5 s cuyo hash sea menor que `level.challengeCommit` (0.5).
  - Es una función sin estado: el momento varía sin memoria oculta.
- **Robo de pie** (`actions.js:autoSteal`, cada 0.1 s):
  - Cualquier rival a ≤ `tackle.autoStealRange_m` 0.6 m de la bola, o con
    contacto de cuerpo a ≤ `bodyStealRange_m` 1.0 m del portador, tira un
    dado.
  - Probabilidad: autoStealBase 0.12 + 0.025 × (entrada − pase del
    portador), en [0.03, 0.4]; × 0.6 por detrás; × `level.stealMul`
    (CPU).
  - Si roba dentro de su propia área, es penalti con `boxStealFoulP` 0.5
    (portero: `keeper.rushFoulP` 0.4).
- **Entrada en plancha de la CPU** (`ai/team.js:maybeSlide`):
  - Condiciones: bola rival por el suelo (z < 0.3), entre 0.5 y
    `roles.slideReach_m` 3.4 m, y de cara a la bola (coseno ≥
    `roles.slideFacing` 0.3).
  - Ocurre con una tasa de `level.slideRate_perS` 4 por segundo, × 4
    (`boxSlideMul`) si el portador está en tu área.
  - Apunta 0.12 s por delante de la bola.
- **Física de la plancha** (`gameplay.tackle`):
  - impulso `slideBoost_mps` 4.5 sobre la velocidad (mínimo
    `slideMinV_mps` 6);
  - frenada `slideDecel_mps2` 7;
  - duración `slideDuration_s` 0.5, más `downTime_s` 0.45 en el suelo.
  - Recorrido medido: 6.63 m corriendo (en U2 eran 3.67 m) y 5.10 m desde
    parado (en U2, 2.18 m).
- **Falta en la plancha** (`actions.js:slideContacts`):
  - Si la plancha toca la bola antes que el cuerpo, es limpia.
  - Si va a través de la bola, es falta solo con (foulBase 0.22 +
    foulThroughBehind 0.45 si es por detrás − 0.02 × entrada) × árbitro.
  - Si toca el cuerpo primero, la probabilidad de falta es (0.22 +
    foulBodyFirst 0.6 × (0.6 si es de lado) + foulBehind 0.25 por detrás
    − 0.02 × entrada) × árbitro.
  - `tackle.refereeMul` [0.7, 1.0, 1.3] es el árbitro permisivo, normal o
    estricto.
  - **Gravedad** = sevBase 0.1 + sevBehind 0.4 (por detrás) + sevLate 0.4
    (tarde: la bola ya no estaba) + velocidad/50 + sevRand 0.5 × aleatorio.
- **Falta de pie (carga)** (`actions.js:challengeFoul`):
  - Solo si el defensor *carga*: velocidad de acercamiento >
    `chMinClosing_mps` 3. Ir al lado o detrás del portador nunca es falta.
  - Probabilidad: ((chBase 0.2 + chBehind 0.5 + chSide 0.25 + chCharge 0.2)
    × fracción de carga − 0.02 × entrada) × árbitro.
  - Agarrón táctico: un CPU superado, al lado o por detrás, en su campo,
    con `level.tugP` (0.9 en normal).
  - Duelos por una bola dividida: `contestFoul` (ctBase 0.05, ctBehind 0.5,
    ctSide 0.2).
- **Tarjetas** (`rules.js:cardFor`, `gameplay.cards`). Una falta se castiga,
  por este orden, con:
  1. **Roja por ocasión manifiesta (DOGSO):** la víctima tenía la bola a
     menos de `dogsoDist_m` 25 m de la portería y como mucho
     `dogsoMaxDefenders` 1 rival entre ella y la portería. Si fue una
     plancha a la bola dentro del área, solo es amarilla, porque ya hay
     penalti.
  2. **Roja por juego brusco:** gravedad > `tackle.redSeverity` 1.9.
  3. **Amarilla temeraria:** gravedad > `yellowSeverity` 1.3. Si el jugador
     ya tiene amarilla, el umbral sube `secondYellowMargin` 0.3.
  4. **Amarilla táctica (corta un ataque prometedor):** en su propio campo,
     con ≤ `spaMaxDefenders` 3 defensores por delante, con probabilidad
     `spaP` 1.0 × árbitro (× 0.5 si ya tiene amarilla).
  5. **Segunda amarilla = roja.**

  Además:
  - El portero nunca es expulsado.
  - Un equipo nunca baja de `minPlayers` 7.
  - La severidad se multiplica por (1 + (árbitro − 1) × `strictnessSev`
    0.5).
- **Expulsión** (`rules.js:sendOff`): el jugador sale andando a ~2 m/s hacia
  la banda izquierda, a la altura del centro (`sim.js:walkOff`). El equipo se
  reorganiza (apartado 3). Si lo llevaba un humano, el control pasa al
  compañero más cercano a la bola.

---

## 6. El portero (`ai/keeper.js`)

### Colocación (`keeperPosition`)

- **Punto base:** sobre la bisectriz del ángulo de los postes vista desde la
  bola. Desde una posición abierta se inclina al primer palo:
  `nearPostBias` 0.4 × apertura, con apertura = (|x − centro| − semiancho)
  / `nearPostWide_m` 8.
- **Distancia a la línea:** min(`gameplay.keeper.posMax_m` 5.5,
  `posPerDist` 0.18 × distancia).
- **Bola abierta cerca de la portería** (< `nearPostRange_m` 24): se va
  hacia el primer palo con peso `nearPostCover` 2.
- **Uno contra uno:** portador rival a < `narrowDist_m` 22 m sin defensores
  en medio (`clearRun`). Sale a `narrowFrac` 0.35 de la distancia, máximo
  `narrowMax_m` 8.
- **Salida a por la bola:**
  - Bola suelta o rival a < `gameplay.keeper.rushDist_m` 16 m, sin un
    compañero más cerca.
  - Si la bola está conducida, solo sale a < `rushCarrier_m` 4 m, o a
    `rushWindup_m` 5 m si el rival está armando el tiro.
  - Una bola suelta y lenta (< `looseCollect_mps` 8 m/s) dentro de su área
    es suya, aunque la tocara él.
- **Velocidad:** `moveSpeed_mps` 6.5. Si está a más de `recoverDist_m`
  1.5 m de su sitio, esprinta.

### Disparo a puerta (`keeperThreat`, `tryDive`)

- **Qué cuenta como amenaza:** bola a > 8 m/s hacia su portería que cruzará
  la línea en < 2 s, entre los postes ± `wideMargin_m` 0.6 m y por debajo
  del larguero + `overMargin_m` 1 m. Si va fuera por más de eso, no se tira.
- **Reacción:** `level.keeperReaction_s` × (1.3 − 0.06 × atributo de
  portero) × `gameplay.keeper.reactionMul` 0.75, ± `reactJitter` 0.5 (un
  sorteo por disparo).
  - Si el tirador arma el tiro a < `readWindupDist_m` 25 m, el reloj ya
    corre a `readWindup` 0.5 del tiempo real.
  - Antes de reaccionar, solo se desplaza un 30 % hacia la trayectoria.
- **Punto de estirada:** el punto de la trayectoria más cercano a él, sin
  pasar la línea de gol. El tiempo hasta ese punto usa la velocidad media,
  porque la bola frena.
- **Cuándo se tira:** se estira solo si se cumplen todas estas condiciones:
  - la distancia está entre 0.8 × `bodyReach_m` 0.9 y bodyReach +
    `diveReach_m` 2.8 + 0.3;
  - la bola llega en menos de (dist − bodyReach) / `diveSpeed_mps` 8 +
    `diveSlack_s` 0.05 + (1 − keeperRead) × `earlyDive_s` 0.6, con un
    máximo de `diveLeadMax_s` 0.3;
  - la bola va por debajo de 2.2 m;
  - **no** la alcanza de pie (alcance × `standReachMul` 1.0);
  - **no** le da tiempo a llegar andando (`stepFrac` 0.7 × velocidad ×
    tiempo);
  - **no** se ha tirado ya a este disparo (`oneDivePerKick`);
  - **no** es el rechace de su propia parada.
- **Error de lectura:** el punto se desplaza N(0, `diveErr_m` 1.4 ×
  `gameplay.keeper.diveErrMul` 0.75 × (1 − ½ keeperRead)) a través de la
  trayectoria.
- **Velocidad de la estirada:** la justa para llegar con la bola, sin
  pasarse.
- **Atajar o despejar** (`actions.js:keeperSaves`):
  - Para la bola si pasa a su alcance (de pie hasta `jumpCatchZ_m` 2.9 m).
  - Probabilidad de blocarla = clamp(catchBase 1.0 − v/30 − desvío/3,
    0.1–0.95) × atributo. Si no, la despeja (0.5 v, a 20–50°).
  - Una bola en el borde de su alcance puede pasar: `edgeFrom` 0.5,
    `edgeMiss` 0.7, desde `edgeMinV_mps` 12.
  - En el primer palo puede ser batido: `nearPostBeat` 0.2.
- **Penalti:** elige un lado al patear (`match.penaltyKeeperAiGuess`
  1/3, 1/3, 1/3).

### Con la bola en las manos (`keeperThink`, `distribute`)

- Espera `hold_s` 1.2 s. Si aún hay rivales en su área, sigue esperando
  hasta `holdWait_s` 2.8 s.
- Mientras tanto, `sim.js:clearKeeperBox` saca a todos los rivales del área
  (± `gameplay.keeper.boxClearMargin_m` 1 m), a 0.8 × su velocidad máxima,
  por el borde más cercano. No pueden volver a entrar hasta que saca.
- **Saque:**
  - Con probabilidad `throwChance` 0.85, saca con la mano al mejor compañero
    con línea segura a 6–`throwMax_m` 38 m, si la utilidad supera
    `throwMinU` 0.8.
  - Si no, despeja en largo hacia los delanteros (±`puntSpread_deg`/2).
- El portero humano saca solo a los `holdAutoRelease_s` 3 s.

**Medir:** `u3-keeper-probe.mjs` lanza 244 casos y marca las estiradas
"raras": fuera, lenta, alcanzable, lado equivocado, ya pasada, demasiado
pronto, repetida, a su propio rechace, rendirse o rodar.

Resultado actual: 0 raras en 25 estiradas; 81 % de paradas en los casos a
puerta; 66 % de paradas en partidos IA contra IA.

---

## 7. Control humano y cambio de jugador (`control.js`)

### Con la bola

- **Toque corto de FIRE** (≤ `controls.tapMax_ticks` **9 ticks**, 0.15 s):
  pase raso al compañero más cercano en ±45° del stick.
- **Mantener FIRE:** chut o pase fuerte en la dirección del stick. La
  potencia crece hasta 0.6 s. Mientras se arma, el jugador corre a 0.5.
- **B:** globo.
- Tras patear, mover el stick al revés eleva la bola, y a 90° le da rosca
  (`gameplay.aftertouch`). Desde U6 esto solo vale para **tiros, despejes y
  pases sin receptor**: un pase que tiene receptor entrega el control (abajo)
  y el stick pasa a mover al receptor (`c.atKicker = -1`).

### Al pasar: el receptor es tuyo en el tick del golpeo (U6, `actions.handOver`)

Petición del dueño (U6): "cuando pasamos a un jugador, el receptor ha de pasar
a estar controlado por el usuario; a veces el receptor me devuelve la pelota".

- **Causa medida** (D-U6-game-1): un pase humano rápido (14–22 m/s relativos)
  superaba el umbral de control (`trapRelSpeedByAttr_mps` 10–17) y **rebotaba**
  en un receptor de la IA que esperaba parado, de vuelta hacia el pasador (46 de
  148 pases con el stick suelto). Además, hasta el cambio antiguo (al acabar la
  ventana de gesto de 0.45 s) el receptor seguía movido por la IA y podía jugar
  de primeras hacia atrás.
- **Regla actual:** todo golpeo humano con receptor previsto
  (`state.aux.passTo`, un compañero) — toque, pase fuerte, globo (B), vaselina,
  saque de banda, saque de puerta/falta en corto, saque del portero — pone
  `state.ctrlOf[slot]` en el receptor **en el mismo tick** que el evento
  `kick` (que lleva `to` = receptor, o −1). La IA nunca mueve a un jugador con
  `ctrl ≥ 0`, así que no hay devolución automática de primeras.
  - Pase fuerte: receptor = el compañero más cercano a la **línea** del golpeo
    dentro de ±`strongReceiverCone_deg` **22.5°** (medio sector de 8
    direcciones; antes 12°, y 6 de 16 pases fuertes de teclado no tenían
    receptor).
  - Globo / vaselina / saque de banda largo: el compañero más cercano al
    punto de caída, por delante del pasador, a ≤ `lobReceiver_m` **12 m**; si
    no hay ninguno, el más cercano a ≤ `lobReceiverFar_m` **30 m**.
  - El receptor humano controla pases más fuertes: umbral +
    `dribble.trapRcvBonus_mps` **9 m/s** (solo receptores humanos; aplicado a
    todos subía la posesión de la CPU).
  - Mientras la bola viaja hacia él, un toque de FIRE no cambia de jugador y
    mantener FIRE no hace entrada (`rcv` en `controlHumans`); con el stick
    suelto corre a su punto de intercepción (asistencia de recepción U1).
  - Si el pase lo intercepta el rival, sigue valiendo lo de abajo: nada cambia
    solo mientras defiendes; un toque te lleva al más cercano a la bola.
  - En co-op, si el receptor ya lo lleva el otro humano, se queda con él.
  - `controls.passSwitchAtKick: false` vuelve al cambio antiguo;
    `ai.switching.auto = true` (regla U1) también lo desactiva.
- **Medido** (U6-verify, teclado real, `node tools/qa/u6-player-critic.mjs
  --part pass`, 2 partidos): 30 de 30 golpeos humanos con receptor entregan el
  control en el tick del golpeo; 0 balones de la IA devueltos hacia el pasador
  tras un pase con receptor (el único visto fue un cabezazo tras un despeje
  del portero, sin receptor). Detalle en `docs/tracking/rounds/U6/U6.md`.

### Sin la bola: toque = cambio, mantener = entrada (U4, `controlHumans`)

Petición del dueño (U4): "un click corto de espacio = cambio de jugador, un
click mantenido = entrada". FIRE sin la bola se decide así, una sola acción
por pulsación (`ctl.nbT`):

1. **Al pulsar**, si la bola está en el aire entre 0.4 y 2.4 m y a ≤ 2.5 m:
   cabezazo o volea en ese mismo tick.
2. **Toque** (se suelta en ≤ `controls.tapNoBall_ticks` **11 ticks**, 0.18 s):
   el control pasa al **compañero más cercano a la bola que no sea el tuyo**
   (`tapSwitch`). Si tú ya eres el más cercano, pasa al segundo más cercano:
   cada toque cambia (`ai.switching.tapAlways` = **true**). Otro toque antes de
   `cooldown_s` **0.3 s** desde el último cambio no hace nada. Nunca cuenta un
   jugador expulsado ni uno que está en el suelo.
3. **Mantener** (sigue pulsado en el tick 12): **entrada en plancha al
   instante**, sin esperar a soltar (`holdTackle`). Dirección: la del stick; con
   el stick suelto, hacia la bola si está a ≤ `lungeMax_m` 7 m y no es de tu
   equipo; si no, hacia donde mira.
4. Una pulsación que empieza mientras tu jugador termina su propio pase o chut
   (`kick`) cuenta desde el final del gesto: mantener justo después de pasar
   también hace la entrada.
5. Durante `foul`, `sendoff` y `reset` (sección 9) se ignora todo lo que
   pulse el humano.

¿Por qué 11 ticks y no 9? Con teclado real los toques duran 40–140 ms (3–9
ticks) y un click deliberado de 150–160 ms caía justo en el límite de 9
(D-U4-fix-game-2). Con la bola el límite sigue en 9.

**B sin la bola:** cambia al compañero más cercano a la bola (sin contar el
tuyo). No funciona si el último cambio fue hace menos de 0.15 s.

### Cambios automáticos (`autoSwitch`), y solo estos

- Tú pasas con receptor previsto: el control pasa al receptor en el tick del
  golpeo (U6, apartado anterior).
- Un compañero gana la bola (recibe un pase, roba, o el portero la bloca):
  el control pasa a él.
- Tu equipo saca una jugada a balón parado: el control pasa al lanzador.
- Tu portero ha soltado la bola: el control pasa al compañero más cercano.
- Tu jugador es expulsado: el control pasa al compañero más cercano.

Mientras el rival tiene la bola, nunca cambia solo. Si tocas varias veces
seguidas, el control alterna entre los dos mejor colocados: es tu elección en
cada toque, no un cambio automático.

La regla antigua (U1: seguir al que antes llega, con histéresis
`hysteresis_s` 0.25 y `toReceiverAfterPass`) sigue en el código detrás de
`ai.switching.auto` = **false**. Con `tapAlways` = false vuelve la regla de U4
(solo cambia si el otro está `fireMargin_m` 1.5 m más cerca).

**Medir:**

```
node tools/qa/u4-player-critic.mjs --part keys
```

Juega con el teclado real (espacio pulsado 40–400 ms) y anota, para cada
pulsación, los ticks pulsados y si hubo cambio o entrada. Hoy (U4-verify):
toques de 40–140 ms 5/5 cambian y 0 entradas; 160 y 180 ms (10–11 ticks)
cambian; 220–400 ms 3/3 entradas en el tick 11 pulsado. La ronda U4-fix-game
midió 28/29 toques con cambio y 7/7 entradas.

---

## 8. Balón parado (`ai/setpiece.js:deadPhase`, `takeRestart`)

- **Lanzador:** espera `aux.takeT`: 0.9–1.5 s (penalti 1.2–1.8 s), sorteado
  con la PRNG del partido. El humano lanza cuando quiere; si no, se lanza solo
  a los `controls.autoTakeAfter_s` **4 s**.
- **Tras una falta (U4)** no hay teletransporte: la falta pasa antes por
  `foul` → (`sendoff`) → `reset` (sección 9). En `reset` cada jugador camina a
  su sitio (`ai/foulseq.js:resetTarget`):
  - el lanzador, 0.6 m detrás de la bola;
  - la barrera, en la línea bola–portería a `match.wallDistance_m` 9.15 m;
  - los rivales que estén más cerca de 9.15 m, hacia fuera;
  - en un penalti, los que estén en el área van al borde, fuera del arco, y
    el portero a su línea;
  - el resto sigue la forma del equipo para esa jugada, al trote.
  Velocidad máxima `foulSeq.resetSpeed_mps` **5 m/s**, o
  `resetFarSpeed_mps` 6.5 si está a más de `resetFar_m` 15 m. La bola vuelve
  rodando al punto a `ballReturn_mps` 15. `reset` termina cuando los que
  tienen sitio fijo están a ≤ `settleTol_m` 0.35 m y la bola en su punto
  (máximo `resetMax_s` 8 s). Entonces `award(..., walked)` abre la falta o el
  penalti con todos ya colocados, y se aplica el `takeT` de arriba.
- **Saque de banda:**
  - Los dos compañeros más cercanos se ofrecen a `throwOfferIn_m` 9 m hacia
    dentro y ±`throwOfferAlong_m` 7 m a lo largo de la banda.
  - Se saca al mejor compañero con línea segura (p ≥ `throwMinP` 0.6). Si no
    hay, se saca largo hacia delante.
- **Córner:** 4 atacantes y 4 marcadores en el área (`rules.setupCorner`).
  Se saca en corto con `shortCorner` 0.2 si hay un compañero libre; si no,
  centro al punto de penalti ± `match.cornerSpotSpread_m` 6.
- **Saque de puerta:** en corto a un defensa libre con `shortGoalKick` 0.5;
  si no, en largo (±`goalKickSpread_deg`/2).
- **Falta:**
  - A ≤ `freeKickShoot_m` 28 m, tiro directo con potencia `freeKickPower`
    0.85 y rosca. Si no, el mejor pase o un balón al área.
  - Barrera: los rivales a < `wallHold_m` 10.5 m se quedan.
  - Atacantes: si la falta está a < `freeKickBox_m` 40 m de la portería, los
    delanteros y medios entran al área.
  - Todos los rivales se quedan a `match.wallDistance_m` 9.15 m.
- **Penalti:** lo tira el mejor tirador a ≤ 30 m (para no esperar a uno que
  camina 70 m); a una esquina, con la mitad del error de puntería.
- **Medido (fun 100 partidos, LARGE, normal):** tiempo muerto mediano de los
  saques normales 1.07 s (máximo 1.77 s), 0 atascos.

---

## 9. Árbitro, faltas y tarjetas (`ai/referee.js`, `rules.js`, `ai/foulseq.js`)

- **Qué es:** no es un cuerpo físico. La bola y los jugadores lo atraviesan.
  Tampoco usa la PRNG, así que no cambia el partido. Su estado (posición,
  acción, objetivo) forma parte de la simulación: entra en el hash, va en el
  snapshot de red (215 B, sin crecer) y en el keyframe FULL v4.
- **Colocación en juego** (`target`). Sistema diagonal: un punto de la
  diagonal (0.2·ancho, 0) → (0.8·ancho, largo) a la altura de la bola, con
  estas correcciones:
  - tirado hacia el centro: `centrePull` 0.2, máximo `centrePullMax_m` 10;
  - como mucho a `diagMaxOff_m` 16 m de lado de la bola;
  - al menos a `keepAway_m` 9 m de ella (11 m con la bola parada);
  - se aparta `pathClear_m` 3.5 m de la trayectoria prevista de la bola.
- **Velocidad:** trota a `jog_mps` 4.2 y esprinta a `sprint_mps` 7.2 si su
  punto está a más de `sprintBeyond_m` 14 m. Aceleración `accel_mps2` 7.
- **Secuencia de una falta (U4, D-U4-game-1).** El reloj está parado en las
  tres fases. Las claves están en `gameplay.foulSeq` y `gameplay.referee`.
  1. **`foul`** (mínimo `freezeMin_s` **2 s**, máximo `foulMax_s` 12):
     - Silbato: el árbitro se para y mira al infractor `whistleHold_s` 0.6 s.
     - Los otros 20 frenan, se quedan quietos y giran para mirar
       (`watchTurn_degps` 240).
     - El que entró en plancha termina su plancha (velocidad × `slideStopMul`
       0.3 al pitar, para no pasar por encima de la víctima) y se levanta.
     - La víctima cae alejándose del infractor (`victimPush_m` 0.8 m), queda
       tendida `victimDown_s` **1.5 s** (acto `down`) y se levanta en
       `getup_s` **0.6 s** (acto `getup`).
     - La bola muerta frena a `ballDecel_mps2` 14 (velocidad máxima
       `deadBallMax_mps` 8 al pitar): se para a ~2 m.
     - **Con tarjeta:** el árbitro esprinta a `approach_mps` 7.5 hasta
       ~`cardDist_m` 2.2–2.5 m del infractor, por el lado contrario a la
       víctima, le mira y levanta la tarjeta solo si está a ≤
       `cardRaiseMax_m` 3 m y el infractor ya está de pie. La tarjeta se ve
       `cardShow_s` **1.8 s** (el evento `card` y el cartel del HUD salen en
       ese momento).
     - **Sin tarjeta:** señala la dirección de la falta.
     - La fase acaba cuando han pasado 2 s, los dos están de pie y la
       tarjeta, si la hay, se ha mostrado.
  2. **`sendoff`** (solo con roja): el expulsado **corre** a
     `sendOffRun_mps` **8 m/s** por la salida más corta (`sim.exitOf`): la
     banda en línea recta, o la línea de fondo al lado de la portería (a ≥
     `GOAL.halfWidth` + 6 m del centro). Todos los demás quietos. El
     `target` del árbitro es el expulsado y la cámara le sigue. Se sigue
     cuando está `sendOffClear_m` 1 m fuera del campo. Su equipo juega con 10
     (`applySendOffShape`).
  3. **`reset`**: todos vuelven caminando a sus sitios (sección 8).
- **Tiempos medidos (U4-verify):**
  - fun 100 partidos LARGE: del silbato al saque, mediana sin tarjeta
    **5.2 s** (máx 7.0), amarilla **8.6 s** (máx 10.6), roja **12.4 s**
    (máx 13.9; 4 rojas); 24.7 s por partido.
  - 13 faltas reales (semillas 3–11, `u4-player-critic --part fouls`): los
    demás ≤ 0.05 m/s tras 0.5 s; víctima en el suelo y levantándose 13/13;
    paso máximo por tick 0.18 m (sin teletransportes); árbitro a 2.38–2.5 m
    al levantar la tarjeta, 108 ticks (1.8 s).
  - Rojas forzadas: carrera 8 m/s, fuera del campo a 7.8–9.4 s, saque a
    9.9–11.2 s.
- **Medido en juego normal (6 partidos IA, LARGE, U3):** distancia a la bola
  mediana 18 m (p10 8 m, p90 30 m).
- **Faltas y tarjetas:** cuándo hay falta y qué tarjeta, apartado 5.
- **Medir:** `fun.mjs` (faltas, tarjetas y `foulStoppage_s` por partido);
  `u4-player-critic.mjs --part fouls [--forceRed 1]` (cada falta tick a
  tick); `u4-foul-frames.mjs` (capturas del juego real).

---

## 10. Puntos débiles conocidos e ideas

1. ~~**El árbitro no se acerca al infractor.**~~ Resuelto en U4: corre a
   ~2.4 m del infractor y la tarjeta se ve 1.8 s con él en pantalla (108/108
   ticks en las capturas de U4-verify). Queda: **una roja lejos de la banda
   para el juego 12–14 s** (la carrera de salida en el campo LARGE).
   - Idea: dejar que los demás vuelvan a sus sitios mientras sale (el dueño
     pidió que todo espere, por eso hoy no se hace).
2. **El árbitro va por detrás del juego en contraataques** (p90 30 m de la
   bola).
   - Idea: subir `sprint_mps` o bajar `sprintBeyond_m`, o apuntar al punto
     de la bola previsto dentro de 1 s en vez de a la bola actual.
3. **Pocos goles en campos pequeños** (CLASSIC ~1.7–1.8). Con el margen
   estrecho del portero se perdieron los goles de rechace.
   - Idea: escalar `keeper.wideMargin_m` o `edgeMiss` con el tamaño del
     campo.
4. **Disparos rasos y lentos al centro:** el portero aún encaja 4 de 23 en
   el probe.
5. **Sin pase al hueco explícito.** Se aproxima con el pase adelantado al
   receptor. Un pase a un espacio vacío (no a un jugador) daría más
   profundidad.
6. **Sin ley de la ventaja:** toda falta se pita.
7. **El texto de ayuda dice "1.5 M+ NEARER"**, pero más allá de 7 m basta con
   que el compañero esté más cerca (D-U3-fix-game-5).
8. **Equipos con pocos tiros:** en 12 de 100 partidos un equipo tira menos
   de 2 veces. Las claves que más influyen son `carrier.dryAfter_s` y
   `utility.dryShotBonus`.
9. **Un humano que pulsa FIRE sin parar acumula tarjetas** (2.9 amarillas y
   0.5 rojas por partido en el modo "hammer"). Es coherente con las reglas,
   pero puede frustrar.
   - Idea: una marca visual cuando la plancha va a llegar tarde.

## 11. U5-fix-game: pase al hueco, bloque compacto, jugador parado

- **Pase al hueco (`carrier.js` THROUGH, `actions.throughBall`).** Si entre
  la línea del fuera de juego rival y su línea de gol quedan ≥ 40 m
  (`utility.throughMinSpace_m`), el portador valora un pase raso al espacio
  para un FW/MF que está en la línea (habilitado). Prueba 6 puntos (dos
  profundidades, tres carriles) y se queda con el más vacío: carrera del
  receptor (con ventaja si ya corre hacia delante) contra el rival más
  cercano (los defensas tardan `throughTurn_s` en girarse). Resuelve en
  parte el punto 5 de §10.
- **Bloque compacto (`shape.formationTarget`, `team.js` MARK).** Con
  `formations.mfGapOut_m` > 0 los medios sin balón no se alejan más de esa
  distancia de la línea defensiva, y un medio que marca no sube más de
  `mfGapOut_m` + `markSlack_m` (2 m desde U5c; era 4): dos líneas juntas.
  En U5b estuvo apagado (D-U5b-game-3). **Desde U5c vuelve con COMPACT
  TIGHT**: `mfGapOut_m` 14 m y `mfGapZone` 0.67 (solo con el balón a
  < 0.67·L de nuestra portería; D-U5c-game-4). La salida del bloque bajo
  ya no son los medios: es el delantero en el hombro (`fwShoulder_m`).
- **Jugador humano parado (`roles.assignRoles`).** Un portador humano a
  menos de 2 m/s, tras 3 s de posesión de su equipo, siempre tiene un
  perseguidor, aunque el bloque rival sea bajo (`roles.stallEngage_s`).
- **Cansancio y cabeza (`actions.js`).** Un jugador cansado roba peor y es
  más fácil de robar; en un duelo aéreo gana más a menudo el de mejor
  `heading`.

---

## 12. Tácticas (U5)

Este apartado describe, leyendo el código de la ronda U5 (con los
arreglos de U5-fix-game, U5b y U5c), **qué cambia en el movimiento y en las
decisiones** cada parámetro de táctica, cada rol por puesto (*duty*) y cada
estadística de jugador, y cómo la CPU elige su táctica. El diseño completo
está en `docs/design/tactics.md`; las cifras medidas, en
`docs/tracking/rounds/U5/U5.md`.

Unidades: las distancias de `ai.json` y `tactics.json` son metros del campo
LARGE (146.6 m de largo, referencia de `ai.pitchScaling.ref`); en otros
tamaños `ai/scale.js` las escala. Para pasarlas a metros "reales" de un
campo de 105 m, multiplica por 0.72. "L" es el largo del campo.

### 12.1 De la táctica al código

1. **Qué se guarda.** Cada equipo tiene un `TacRec` en `state.tac[t]`:
   24 números pequeños, uno por clave de `data/tactics.json → keys`
   (`preset`, `auto`, `block`, `line`, … `corners`). Cada puesto (0..10)
   tiene un rol en `state.duty[t][k]` (índice de `dutyOrder`; 255 = el
   rol por defecto del puesto, `defaultDuty`). La formación está en
   `state.form[t]`. Todo esto va en el FULL de la red (v5).
2. **La vista de IA por equipo** (`tactics.js:buildAiView`). Copia las
   secciones de `ai.json` y aplica, en el orden de `keys`, las operaciones
   de cada eje según su nivel: `set` (pone el valor), `mul` (multiplica),
   `add` (suma). Después aplica la banda del marcador
   (`tactics.js:applyBand`, §12.6) y por último la escala del campo. El
   resultado es `ctx.AIt[t]`, y **todo** el código de IA lee de ahí
   (`ctx.AIt[t].roles`, `.formations`, `.carrier`, `.utility`, `.keeper`,
   `.setPieces`, `.offside`). Así cada equipo juega con su táctica.
3. **Los roles por puesto** (`tactics.js:compileDuties`) se compilan en una
   tabla de efectos `ctx.dutyFx` (11 filas × los campos de `DUTY_FX`); la
   IA la lee con `dutyRow(state, i)`.
4. **Cuándo se reconstruye.** `sim.js` calcula cada tick
   `tactics.js:tacSig(state, t)` (niveles, roles, banda). Solo si cambia,
   reconstruye la vista de ese equipo. No hay asignación de memoria por tick.
5. **Identidad.** EQUILIBRADO con los roles por defecto y sin banda da
   exactamente `ai.json` (`tests/tactics.test.mjs`): la IA de U4 es
   EQUILIBRADO.

### 12.2 Ejes sin balón (defender)

| Eje (niveles) | Claves que toca (valores por nivel) | Qué hace en el código |
|---|---|---|
| `block` BLOQUE (LOW, MID-LOW, **MID**, MID-HIGH, HIGH) | `formations.defendShift_m` += 11 / 8 / **0** / −5 / −10 (base −12; U5c: MID-LOW +8, era +5); `formations.followMulOut` = 0.67 / 0.83 / **1** / 1.05 / 1.11; `formations.lineMax_m` += −14 / −6 / **0** / +5 / +11 (base 77); `keeper.sweepPos_m` 0/0/**0**/1.5/3; `keeper.sweepRush_m` 0/0/**0**/3/6 | `shape.prepareShape`: sin balón la línea hace `line −= defendShift_m`, así que la base **sube** 12 m al defender; el bloque bajo solo 1 m y el alto 22 m. `lineMax_m` es el tope de la línea (63 m bajo, 88 m alto). `shape.formationTarget`: los MF/FW siguen la profundidad del balón con `follow[1] × followMulOut` (bajo: 0.67, se quedan más cerca de su sitio). `keeper.js`: el portero se adelanta y sale más lejos con el bloque alto |
| `line` ALTURA (−2 … **0** … +2) | `formations.lineOffset_m` = −8 / −4 / **0** / +4 / +8 | Se suma a la línea en `prepareShape`, siempre (con y sin balón) |
| `lineMode` LÍNEA (**HOLD**, DROP, TRAP) | `formations.dropOff_m` = **0** / 6 / 6; `formations.stepUp_m` = **0** / 0 / 8; `formations.trapHeadUp_m` = **0** / 0 / 6 | `prepareShape`, rival con la bola. *Cubierto* = un compañero a < `stepUpCover_m` (2.5 m) del portador o el portador mirando hacia su campo. **DROP**: portador no cubierto, mirando hacia delante y con el balón a < `dropZone` (0.6)·L de nuestra portería → la línea baja 6 m (`aiw.lineState = −1`). **TRAP** (solo con fuera de juego activado): la línea sube 8 m (`lineState = +1`) si el portador está cubierto, si el rival da un pase hacia atrás más rápido que `backPassVy_mps` (4 m/s), o (U5b) si el portador **levanta la cabeza**: lleva ≥ `trapAfter_s` 0.3 s conduciendo, nadie nuestro a < `trapHeadUp_m` 6 m, mira hacia delante y está a < `trapReach_m` 45 m de nuestra línea (en ese caso no se aplica DROP). Al subir, los DF esprintan y un DF que marca sube con la línea (deja al delantero en fuera de juego). Cada DF se retrasa `(1 − positioning/10)·trapLag_m` (3 m): un defensa que lee mal el juego deja a un rival en juego. Los atacantes leen tarde una línea que sube (ver `readLag_s` debajo de la tabla) |
| `compact` COMPACTO (LOOSE, **NORMAL**, TIGHT) | `formations.spanMulOut` = 1.15 / **1** / 0.75; `formations.gapMulOut` = 1.2 / **1** / 0.8; `formations.mfGapOut_m` = 0 / **0** / 14 y `formations.mfGapZone` = 1 / **1** / 0.67 (U5c; U5b: 0 en todos; U5: 16 con TIGHT) | `formationTarget`, solo sin balón: los MF/FW quedan entre `línea + minGap·gapMulOut` (10 m base) y `línea + maxSpan·spanMulOut` (64 m base); un FW que espera arriba (`fwHold`) no tiene este tope. TIGHT (U5c): con el balón a < 0.67·L de nuestra portería, ningún MF sin balón se queda a más de 14 m de su línea defensiva (el que marca, 16 m: `markSlack_m` 2); ver §11 |
| `widthOut` ANCHO SIN BALÓN (NARROW, **NORMAL**, WIDE) | `formations.defendWidthMul` × 0.86 / **1** / 1.08; `formations.follow[0]` = 0.52 / **0.45** / 0.42 | `formationTarget`: la x del sitio se aprieta hacia el centro (× `defendWidthMul`) y sigue más o menos al balón en lo ancho (`follow[0]`) |
| `press` PRESIÓN (NONE, LOW, **MID**, HIGH, ALL) | `roles.pressers` = 0 / 1 / **1** / 2 / 2; `roles.pressRange_m` += −3 / 0 / **0** / +3 / +6 (base 8); `roles.commitMul` = 0.7 / 0.85 / **1** / 1.15 / 1.3; `roles.jockeyMul` = 1.4 / 1.2 / **1** / 0.85 / 0.7; `roles.slideMul` = 0.8 / 0.9 / **1** / 1.1 / 1.2 | `roles.assignRoles`: además del más rápido (CHASE), los `pressers` siguientes más rápidos pasan a PRESS si están a menos de `pressRange_m` del portador. `team.js:jockey`: la probabilidad de entrar en cada ventana es `challengeCommit × commitMul`, y la distancia de espera `jockey_m × jockeyMul`. `team.js:maybeSlide`: la frecuencia de entradas en plancha × `slideMul` |
| `pressZone` PRESIONAR EN (OWN THIRD, MIDFIELD, HIGH, **EVERYWHERE**) | `roles.engageDepth` = 0.35 / 0.55 / 0.75 / **1.0** (× L) | `assignRoles`: si el portador está más lejos de nuestra portería que `engageDepth·L`, el más rápido no va a por él: pasa a **SCREEN** (`team.js`), se coloca en la línea portador–portería a esa profundidad y espera. Nadie hace PRESS |
| `afterLoss` TRAS PÉRDIDA (**REGROUP**, PRESS 3S, PRESS 5S) | `roles.counterPress_s` = **0** / 3 / 5; `roles.counterPressers` = **0** / 1 / 2 | `assignRoles`: durante esos segundos tras perder la bola (`aux.lossT0/1`), la zona de presión es todo el campo y hay 1–2 presionadores más (contrapresión) |
| `marking` MARCAJE (**ZONAL**, MIXED, MAN) | `roles.markRange_m` × **1** / 1.6 / 50 (base 18); `roles.markPick_m` × **1** / 1.3 / 2.5 (base 12); `roles.spareMan` = 0 / 0 / 1 | `assignRoles` MARK: marca el jugador cuyo sitio está a < `markRange_m` del balón, y elige al rival libre más cercano a su sitio dentro de `markPick_m × (0.8 + 0.04·positioning)`. MAN: todos marcan y el DF más retrasado queda libre (líbero) |
| `shadow` SOMBRA (**OFF**, SOME, FULL) | `roles.pressShadow` = **0** / 0.5 / 0.9 | `assignRoles` elige el receptor más peligroso (rival a < 25 m del portador, el más cercano a nuestra portería); `team.js` PRESS desplaza el punto de presión hacia la línea de pase a ese receptor (a 1.5 m del portador) en esa fracción: tapa el pase con el cuerpo |
| `cover` COBERTURA (**OFF**, ON) | `roles.coverDrop_m` = **0** / 4 | `roles.js:cover`: si un DF sale a presionar (CHASE/PRESS), el DF libre más cercano pasa a COVER y se pone 4 m detrás de él, hacia nuestra portería |
| `triggers` DISPARADORES (bits) | `roles.triggers` = máscara: 1 BACKPASS, 2 TOUCHLINE, 4 BACK TO GOAL, 8 HEAVY TOUCH, 16 KEEPER FEET | `roles.js:triggers`: pase atrás del rival; portador a < 6 m de la banda; portador de espaldas; balón a > 1.2 m del portador (mal control); pase al portero. Si salta uno: `engageDepth += triggerBoost` (0.2) y +1 presionador |

Además, sin depender de la táctica:

- **Lectura tardía de la línea (U5b, `offside.readLag_s` 0.6 s).** Cuando
  la línea rival sube como bloque (`lineState` > 0 del rival), cada
  atacante calcula su margen de fuera de juego con retraso:
  `holdMargin −= velocidad de la línea hacia él × readLag_s × (1.3 −
  0.1·positioning)` (`shape.holdMargin`). El portador elige receptores con
  el mismo error (`× (1.3 − 0.1·vision)`, `carrier.js`). Con una línea
  plana no se aplica (movía los objetivos y rompía la predicción online).
- **Desmarque a destiempo (U5c, `shape.holdLimit` y `shape.earlyGate`,
  D-U5c-game-2).** En cada ventana de desmarque (`supportRunEvery_s`), un
  hash del puesto y de la ventana decide si el FW o MF sale a destiempo, con
  probabilidad `earlyRun_pm`/1000 (1000)·(1.2 − 0.08·positioning): 0.8 con
  POS 5. No salta ni esprinta (U5 saltaba a la línea + 2.5 m y esprintaba):
  su límite de espera sube en triángulo 0 → 1 → 0 durante la ventana hasta
  `earlyDepth_m` (7 m) más allá de la **línea de forma** rival
  (`LENGTH − aiw.line[rival]`, la línea objetivo de su IA, no el defensa
  real). El peso del desmarque es una compuerta suave: rampa de la
  profundidad del balón desde nuestra portería entre 0.30·L y 0.40·L
  (0.35–0.45·L si el equipo espera atrás: `fwHold` o `defendShift_m` ≥
  base + 4 m) × rampa de la profundidad de formación del delantero entre
  línea − 12 m y línea − 4 m. Medido: 1.18 fueras de juego por partido en
  EQUILIBRADO contra EQUILIBRADO (U5b 0.63).
- **Regla de implicación (U5b, `gameplay.offside.involve_m` 2 m,
  `rules.offsideCheck`).** Si el receptor del pase estaba en fuera de juego
  y llega a < 2 m del balón suelto y bajo (z < 2.5 m), se pita aunque un
  defensa o el portero toque antes la bola.
- **Jugador humano parado** (`roles.stallEngage_s` 3 s, `stallSpeed_mps`
  2): un portador humano a menos de 2 m/s, 3 s después de que su equipo
  recupere, siempre tiene un perseguidor, aunque el bloque rival sea bajo.
- **Cansancio** (`roles.tiredStamina` 0.35, `tiredPress_s` 0.4): un jugador
  con menos de 0.35 de stamina cuenta 0.4 s más lento al elegir quién
  presiona.

### 12.3 Ejes con balón (atacar)

| Eje (niveles) | Claves (valores por nivel) | Qué hace en el código |
|---|---|---|
| `buildUp` SALIDA (SHORT, **MIXED**, LONG) | `setPieces.shortGoalKick` = 0.9 / **0.5** / 0.1; `keeper.throwChance` = 0.95 / **0.85** / 0.5; `utility.longCost` += 0.02 / **0** / −0.02; `carrier.longMaxDepth_m` × 0.8 / **1** / 1.2 | Saque de puerta corto o largo (`setpiece.js`); el portero saca con la mano o en largo (`keeper.js:distribute`); el balón largo cuesta más o menos y se permite desde más o menos lejos (`carrier.js`, opción "long ball") |
| `directness` VERTICALIDAD (0 … **2** … 4) | `utility.fwdBonus` = −0.006 / −0.0015 / **0** / 0.004 / 0.008 (U5b: nivel 1 era −0.003); `carrier.backPassMax_m` += 8 / 2 / **0** / −4 / −8 (U5c: nivel 1 era +4); `utility.longCost` += 0.02 / 0.01 / **0** / −0.01 / −0.02 | `carrier.decide`: cada metro hacia delante de un pase suma `fwdBonus·0.1` a su utilidad; el pase hacia atrás máximo crece o se acorta; el balón largo sale más o menos a cuenta. Desde U5c un `fwdBonus` negativo (niveles 0–1, POSESION) solo vale con el balón a ≤ `utility.fwdPatientTo` (0.55)·L de nuestra portería: más arriba el pase hacia delante no se penaliza. Desde U5b, en el balón largo el bonus hacia delante y un `longCost` negativo se cobran solo si llega (× pL) |
| `tempo` RITMO (SLOW … **2** … FAST) | `carrier.tempoMul` = 1.6 / 1.3 / **1** / 0.85 / 0.7; `roles.supportRunEvery_s` += 2 / 1 / **0** / −0.5 / −1 | `carrier.js:carrier`: el portador decide cada `decisionInterval_s × tempoMul` (0.25 s en normal → 0.4 s lento, 0.175 s rápido). Los desmarques de ruptura (`shape.supportTarget`) salen más o menos a menudo |
| `widthIn` ANCHO CON BALÓN (NARROW, **NORMAL**, WIDE) | `formations.attackWidthMul` × 0.85 / **1** / 1.12 | `formationTarget`: la x de cada sitio se abre o se cierra respecto al centro |
| `rest` DEFENSA DE REPLIEGUE (**AUTO**, 2, 3, 4, 5) | `formations.rest` = **−1** / 2 / 3 / 4 / 5 | `compileDuties` marca a N jugadores como `isRest` (AUTO = los DF de la formación; los roles SW/IFB/REG cuentan primero, WB nunca; luego DF, MF, FW por profundidad). Con balón, en `formationTarget`, un DF de repliegue se queda en la línea y un MF/FW de repliegue en `línea + minGap` (10 m); los demás suben |
| `switches` CAMBIOS DE ORIENTACIÓN (FEW, **NORMAL**, MANY) | `carrier.switchMinDx_m` += 20 / **0** / −6; `utility.switchBonus` = 0 / **0** / 0.02 | `carrier.decide`: un balón largo cruzado cuenta como cambio si recorre ≥ `switchMinDx_m` a lo ancho; MANY le suma 0.02 de utilidad. Solo lo intenta un portador con `vision ≥ 6` |
| `crossing` CENTROS (FEW, **NORMAL**, MANY) | `utility.crossBase` × 0.5 / **1** / 1.5; `utility.crossPerMate` × 0.7 / **1** / 1.3 | Utilidad del centro = `crossBase + crossPerMate·(compañeros en el área, máx. 4)·(su heading medio / 5) + bonus de TM` |
| `counter` CONTRAATAQUE (**OFF**, ON, MAX) | `carrier.counter_s` = **0** / 4 / 6; `utility.counterBonus` = **0** / 0.005 / 0.01; `roles.counterSprint` = **0** / 1 / 1; `formations.counterShift_m` = **0** / 14 / 22 (U5b) | Durante `counter_s` tras una pérdida del rival: el portador valora más ir hacia delante (`fwdBonus + counterBonus`), todos los que tienen su sitio por delante esprintan (`team.js`, rol SUPPORT) y (U5b) el sitio de los MF y FW sube `counterShift_m` (`formationTarget`): hay gente arriba a la que pasar |
| `fwHold` DELANTEROS ARRIBA (**OFF**, ON) | `formations.fwHold` = **0** / 1; `formations.fwShoulder_m` = **0** / 6 (U5b) | `formationTarget`: sin balón, un FW nunca baja de `fwHoldFrac·L − 5` (0.5·L − 5 m) desde su portería, y (U5b) se queda a 6 m de la línea del fuera de juego rival (menos la lectura tardía), en el hombro del último defensa; el tope de longitud del bloque no lo baja. Se queda esperando la contra |
| `corners` CÓRNERS (TO BOX, **MIXED**, SHORT) | `setPieces.shortCorner` = 0.05 / **0.2** / 0.5 | Probabilidad de sacar el córner en corto (`setpiece.js`) |

Además, sin depender de la táctica, **el pase al hueco**
(`carrier.js` opción 7, `actions.throughBall`, U5-fix-game) castiga una
línea alta: si detrás de la línea rival quedan ≥ `throughMinSpace_m` (40 m)
y el portador está a más de `throughMinDepth` (0.12·L, U5b; era 0.25·L) de
su portería, busca un FW/MF habilitado a < `throughNear_m` (20 m, U5b;
era 14) de la línea y le pasa al espacio si gana la carrera al defensa más
cercano (que tarda `throughTurn_s` = 0.35 s en girarse). Desde U5b el pase
va raso y fuerte (velocidad × `throughSpeedMul` 1.3), apunta más lejos
(`throughLeadFrac` 0.45 del espacio) y vale más (`throughBonus` 0.03).

### 12.4 Roles por puesto (*duties*)

Cada puesto tiene un rol; los valores por defecto (`defaultDuty`) no
cambian nada. Los efectos (`data/tactics.json → duties.*.effects`, campos
de `DUTY_FX`):

| Rol | Efecto en el código |
|---|---|
| GK portero | — |
| SK portero-líbero | se adelanta +2 m (`gkSweepPos_m`) y sale a cortar hasta +5 m más lejos (`gkSweepRush_m`) |
| CB central | — |
| SW líbero | sin balón 4 m detrás de la línea (`swDrop_m`); nunca marca (`noMark`); siempre de repliegue (`rest +1`) |
| FB lateral | — |
| WB carrilero | con balón pegado a la banda (a 3 m, `inEdge_m`) y 22 m más arriba (`inD_m`); nunca de repliegue |
| IFB lateral invertido | con balón un 55 % hacia el centro (`inX`) y 10 m más arriba; de repliegue |
| CM medio | — |
| REG regista | con balón 6 m más atrás, no hace desmarques (`runW 0`), de repliegue; los pases hacia él valen +0.012 cuando el balón está en campo propio (`regBonus`) |
| BWM recuperador | cuenta 0.3 s más rápido al elegir presionadores (`pressBonus_s`) y su radio de presión es ×1.3; no hace desmarques |
| B2B box to box | doble de desmarques (`runW 2`); vuelve esprintando en cuanto está a > 8 m de su sitio (`recSprint_m`) |
| IN interior | con balón al carril interior (0.22·ancho del centro, `inHalf`) y 14 m más arriba |
| WM medio de banda | — |
| W extremo | con balón a 2 m de la banda, 8 m más arriba, ×1.5 desmarques |
| WPM organizador de banda | con balón un 40 % hacia el centro y 4 m más arriba |
| ST delantero | — |
| POA cazagoles | se para 0.3 m más cerca de la línea del fuera de juego (`holdMargin_m −0.3`); no presiona (`noPress`); sin balón 8 m más arriba (`outD_m`) |
| TM delantero centro | los balones largos y centros hacia él valen +0.02 (`targetBonus`); con balón 4 m más atrás |
| F9 falso nueve | con balón 16 m más atrás y algo hacia el centro, sin desmarques; los W/IN de su equipo hacen desmarques 6 m más profundos |
| PF delantero presionador | cuenta 0.3 s más rápido para presionar cuando el portador rival está en nuestra mitad de ataque (`pressFwd_s`) |

El desmarque de ruptura de cada ventana (`shape.supportTarget`,
`runnerOf`) rota entre los FW/MF con peso `runW`.

### 12.5 Estadísticas de jugador (0–10) y dónde actúan

Cada jugador tiene 10 atributos (`state.ATTRS`, `data/teams.json`, generados
con `tools/data/gen-attrs.mjs`). "AI ONLY" = solo cambia algo cuando lo
mueve la IA.

| Atributo | Fórmula y sitio |
|---|---|
| `speed` SPD | Velocidad punta `8.5·(0.85 + 0.03·spd)` m/s (5 → 8.5; 9 → 9.5; 3 → 8.0) (`common.js`, `sim.js` mover). La usan el solver de intercepción (quién persigue), las líneas de pase (`lanes.js`) y la carrera del pase al hueco |
| `shooting` SHT | Velocidad del tiro `[24, 34] m/s × (0.8 + 0.04·sht)`; dispersión del tiro humano `× (1.2 − 0.04·sht)` (`actions.js`); probabilidad de tiro con efecto de la CPU; tira los penaltis el de más SHT (`rules.js`) |
| `passing` PAS | Error de pase de la CPU `σ = passSigma_deg (3°) × (1.5 − 0.1·pas)` (`carrier.js`) |
| `tackling` TCK | Robo automático: `p = clamp(0.12 + 0.025·(tck − dri del portador), 0.03, 0.4)`; falta `−0.02·tck` (`actions.js`) |
| `keeping` GK | Reacción del portero `× (1.3 − 0.06·k)`; alcance `× (0.92 + 0.016·k)`; velocidad de estirada `× (0.88 + 0.024·k)`; blocaje `× (0.8 + 0.04·k)` (`keeper.js`, `actions.js`) |
| `endurance` END | Fatiga (`sim.js:fatigue`, por minuto de juego): esprintar resta `0.021·f`, correr `0.005·f`, andar suma 0.006, el descanso +0.2; `f = 1.5 − 0.1·end`. La velocidad punta se multiplica por `1 − 0.1·(1 − stamina)`. Con stamina < 0.35 presiona más tarde (§12.2). Robo: `× (1 − 0.5·(1 − stamina del que roba))` y `× (1 + 0.5·(1 − stamina del portador))` |
| `heading` HEA | Alcance de cabeza `+0.04 m` por punto sobre 5; duelo aéreo `p = clamp(0.5 + 0.06·Δheading, 0.1, 0.9)`; error de dirección `±4°·(10 − hea)/5`; potencia `× (1 + 0.04·(hea − 5))` (`actions.js`). La CPU valora más un balón largo a un receptor bueno de cabeza (+0.03 por punto) y un centro según el heading del área |
| `dribbling` DRI | Velocidad con balón `× (0.96 + 0.008·dri)` (`sim.js`); la CPU valora conservar el balón `+0.02` por punto sobre 5 (`carrier.js`); umbral de control de un balón rápido 10 → 17 m/s; resiste el robo (fórmula de TCK) |
| `positioning` POS (AI ONLY) | Fuera de juego: margen `holdMargin = 0.4 − (5 − pos)·0.25 m` y oscilación `2·(1.2 − 0.08·pos)` m; desmarque a destiempo con probabilidad `1000‰·(1.2 − 0.08·pos)` por ventana (U5c; era 150‰), una deriva suave hasta 7 m más allá de la línea de forma rival; retraso en la trampa `(1 − pos/10)·3 m`; lectura tardía de una línea que sube `× (1.3 − 0.1·pos)` (U5b); radio para elegir a quién marcar `× (0.8 + 0.04·pos)` |
| `vision` VIS (AI ONLY) | Ruido de decisión del portador `× (1.4 − 0.08·vis)`; no pasa a compañeros más allá de `línea del fuera de juego + (10 − vis)·0.8 m` (más el error de una línea que sube `× (1.3 − 0.1·vis)`, U5b); cambio de orientación solo con `vis ≥ 6` |

**Aptitud por rol** (`tactics.js:roleSuitability`): media ponderada de
los atributos del rol (`duties.*.attrW`) × 10, × 0.6 si el rol no es de su
línea. Es la columna FIT y OVR de la pantalla SQUAD.

**Perfil del equipo** (`tactics.js:teamProfile`, columna derecha de
TACTIC): seis índices 0–10 de los titulares:

| Índice | Fórmula |
|---|---|
| LINE | 0.45·SPD de los CB + 0.2·POS de los DF + 0.2·SPD de laterales/carrileros + 0.15·SPD del GK |
| PRESS | 0.35·END + 0.25·SPD + 0.25·TCK de MF/FW + 0.15·END de los DF |
| POSS | 0.35·PAS de DF/MF + 0.25·VIS de los MF + 0.2·DRI de MF/FW + 0.2·PAS de los CB |
| LOW | 0.35·TCK + 0.25·POS de los DF + 0.25·HEA de los CB + 0.15·GK del portero |
| CNT | 0.5·SPD de FW/extremos + 0.25·VIS de los MF + 0.25·DRI de los FW |
| AIR | 0.6·el mejor HEA de los FW + 0.4·HEA medio de los DF |

**Ajuste de táctica** (`tactics.js:tacticFit`): la táctica pide unos
índices (bloque alto o TRAP → LINE; presión ≥ HIGH o contrapresión →
PRESS; salida corta o poca verticalidad → POSS; bloque bajo → LOW;
contraataque o FW arriba → CNT; muchos centros o TM → AIR). `FIT =
clamp(50 + 15·(media − 6))`; LIMIT es el titular que más baja el índice
más flojo. Ejemplo: con CB lentos (SPD 4–5) un PRESION ALTA tiene LINE
bajo y un FIT bajo: mejor un bloque medio o bajo.

### 12.6 Asignación automática (CPU) y cambios durante el partido

**Antes del partido** (`tactics.js:autoTactic`, para cada lado de la CPU):

1. Perfil del equipo (§12.5) y del rival. `z` = cada índice frente a la
   media y la desviación de los 24 equipos (`leagueNorms`); `zr` = `z` menos
   la media de sus seis `z` (en qué es **relativamente** mejor el equipo).
   Fuerza relativa `Δ` = media de los seis índices propios − la del rival;
   sin rival (U5b, D-U5b-game-4), − la media de la liga (`norms.mu`): un
   equipo flojo juega replegado aunque no se sepa el rival.
2. Para cada preset sin `never` (ATAQUE TOTAL y CERROJO no se eligen solos):
   - **puertas** (`gate`): p. ej. PRESION ALTA pide LINE ≥ 6 y PRESS ≥ 5.5,
     POSESION POSS ≥ 7, CONTRAGOLPE sin puerta desde U5b, BLOQUE BAJO solo si el rival
     (o la media de la liga) es más fuerte por > 1.2 (`underdog`), ASFIXIA solo en `hard` y con
     `z(PRESS) ≥ 0.3`;
   - **puntuación** = `bias` + `diffBias[dificultad]` + Σ `w·zr` +
     `vsStronger·clamp(−Δ/0.6, −1, 1)` (los presets de bloque puntúan más
     contra un rival más fuerte; U5b: CONTRAGOLPE 0.5, BLOQUE MEDIO 0.6).
3. Gana la puntuación más alta; si la segunda está a < 0.15, la semilla del
   partido decide (variedad).
4. Ajustes por el rival (`autoRules`): delanteros rivales rápidos (CNT ≥
   7.5) y nuestra línea lenta (< 7) → bloque −1 y TRAP → DROP; rival flojo
   con el balón (POSS ≤ 5.5) → presión +1; línea rival lenta (≤ 5) y
   nosotros rápidos (CNT ≥ 7) → verticalidad +1 y contraataque ON; rival
   fuerte por arriba (AIR ≥ 7.5) → compacto +1. En `hard`, contra el
   humano: si juega con bloque ≥ MID-HIGH → CONTRAGOLPE; si juega con
   bloque ≤ MID-LOW → verticalidad −1 y más cambios de orientación.
5. En `easy`: presión ≤ MID, sin contrapresión, sin TRAP.
6. Formación del preset; si cambia la formación, alineación por aptitud
   (`defaultLineup bySuitability`); roles del preset (`dutiesFor`).

Resultado medido (`tactics-metrics --auto`, normal, sin rival, U5b; igual en U5c): 7
presets distintos entre los 24 equipos (EQUILIBRADO 8, CONTRAGOLPE 5,
PRESION ALTA 4, JUEGO DIRECTO 3, POSESION 2, BLOQUE BAJO 1, BLOQUE MEDIO
1). Los seis equipos de nivel 3 juegan replegados (CONTRAGOLPE, BLOQUE
BAJO o BLOQUE MEDIO). En U5 eran 5 presets con EQUILIBRADO 14.

**Durante el partido** (`rules.js:adjustTick`, cada `eval_s` = 1 s, solo
equipos con `tac.auto = 1`, es decir la CPU):

| Banda | Cuándo | Cambio (pasos de nivel) |
|---|---|---|
| PROTECT | gana por 1 desde el 65' | bloque −1, presión −1, ritmo −1, repliegue +1 |
| CLOSE | gana por 2 desde el 60' (o por 3 siempre) | bloque −2, presión −1, ritmo −2, repliegue +1, contraataque +1 |
| CHASE | pierde por 1–2 desde el 60' | bloque +1, presión +1, verticalidad +1, repliegue −1, contrapresión 5 s |
| ALL IN | pierde desde el 82' | bloque +2, presión +2, verticalidad +2, ritmo +1, repliegue 2, muchos centros |
| con uno menos | expulsión propia | bloque −1, presión −1 (máx. MID), sin FW esperando arriba |
| rival con uno menos | expulsión rival | ritmo −1, cambios +1, presión +1 |

Histéresis: las bandas de minuto solo entran; se sale en cuanto cambia el
marcador o las rojas; si no, hay ≥ 8 minutos de juego entre cambios. En
`easy` la CPU solo persigue el partido (no hay PROTECT/CLOSE). Cada cambio
emite el evento `tactic` (aviso "ARG: CHASE" en el HUD) y cambia
`aux.adj`, que entra en `tacSig`: la vista del equipo se reconstruye ese
tick. Medido (`tactics-metrics --bands`, 60 partidos): un equipo que gana
desde el 65' baja la línea 8.6 m; uno que pierde desde el 60' tira ×1.38.

**Equipo humano.** La pantalla SQUAD/TACTIC (antes del partido, y en la
pausa → TACTICS) escribe el mismo `TacRec` y los mismos roles: un humano
y la CPU juegan con el mismo código. AUTO ADJ ON aplica también las bandas
a un equipo humano.

### 12.7 Presets retocados en U5c y lo que se mide hoy

- POSESION: `rest` 4 (cinco de repliegue: CB, CB, LB + IFB y REG) y sin
  `widthIn` 2. BLOQUE MEDIO: `line` 1 (−4 m) además del bloque MID-LOW
  (+8). CONTRAGOLPE: `compact` 1 (sin el tope de 14 m). JUEGO DIRECTO: sin
  `counter`. CERROJO: `tempo` 3.
- Los roles del preset (`dutiesFor`) se aplican de verdad en
  `tactics-metrics` desde U5c; en el juego ya se aplicaban.
- **Tiros con rosca (U5c, `actions.curledShotStat`).** Un tiro de la CPU
  con efecto se apunta fuera del palo y vuelve; ahora cuenta como tiro
  (estadística, urgencia de tiro y regla de bloqueo). Son 2.9 tiros por
  partido en el mundo con tácticas automáticas y 3.5 en EQUILIBRADO contra
  EQUILIBRADO (U5c-verify): las cifras de tiros de U4 y antes no los
  contaban.
- Medido por U5c-verify (`tactics-metrics --n 80`, contra EQUILIBRADO):
  todos los presets entre el 30 y el 70 % de los puntos con las semillas
  1–80 (con las semillas 1001–1080 BLOQUE BAJO baja al 26 %). Solo BLOQUE
  BAJO y CONTRAGOLPE cumplen todos sus umbrales. Hueco DF–medios
  (sin el medio que presiona, balón en el tercio central): base 26.1 m,
  PRESION ALTA 13.3, ASFIXIA 11.4, CERROJO 15.6, BLOQUE BAJO 20.6,
  BLOQUE MEDIO 22.5 m. Cifras completas en `docs/tracking/rounds/U5/U5.md`
  (apartado U5c).

### 12.8 Cómo medir una táctica

- `node tools/qa/tactics-metrics.mjs --n 40 --preset all` — cada preset
  contra EQUILIBRADO con las mismas semillas: línea, longitud, PPDA,
  recuperaciones por tercio, posesión, pases, tiros, fueras de juego,
  stamina, puntos.
- `--auto` (asignación de los 24 equipos), `--bands` (efecto del marcador),
  `--attr vision` (todo el equipo a 9 contra todo a 1).
- En el juego: pausa → Q/E = VISTA TÁCTICA (todo el campo, línea defensiva
  y forma de cada equipo, en metros de un campo de 105 m).

### 12.9 Órdenes por jugador (U6, `tactics.js:compileDuties` / `applyInstFx`)

Petición del dueño (U6): "elegir ciertas tácticas por jugador: un mediapunta
que se desmarque al espacio o que mantenga la posición, un lateral que suba
o que se quede atrás cuando atacamos".

1. **Qué se guarda.** `state.inst[t][k]`, un byte por puesto de la formación
   (como `state.duty`): `move | press << 3 | mark << 5` (0 = POR DEFECTO en
   los tres). Entra en el hash, en el FULL v6, en `pick`/`tac` online y en
   `su.tac.<CÓDIGO>` del navegador. Un cambio de formación las pone a 0.
2. **Grupo del puesto** (`instGroupOf`, por la etiqueta del hueco de la
   formación): GK, CB, FB, CM, AM, W, ST. La nueva formación `4-2-3-1` tiene
   un hueco AM.
3. **Cómo actúan.** Al construir la vista táctica del equipo
   (`buildAiView`), cada orden escribe en la fila `DUTY_FX` del puesto
   **después** del rol (§12.4): primero `set`, luego `add`. Refinan el rol y
   no cuestan nada por tick. Las opciones (`data/tactics.json →
   instructions`):

| Grupo | Orden | Efecto en `DUTY_FX` |
|---|---|---|
| GK | SWEEPER / STAY ON LINE | `gkSweepPos_m` +2 / −2.5, `gkSweepRush_m` +5 / −3 |
| CB | STEP OUT | `pressMe 1`, `pressBonus_s` +0.35, radio de presión ×1.5 |
| CB | COVER | `noPress 1`, `swDrop_m` +2.5 (se queda detrás) |
| FB | OVERLAP | sale del repliegue (`rest −1`), con balón +16 m (`inD_m`) |
| FB | STAY BACK | de repliegue (`rest 1`), con balón −7 m |
| FB | INVERTED | de repliegue, con balón +50 % hacia el centro (`inX`) y +8 m |
| CM | BOX TO BOX | +1 peso de desmarque, vuelve esprintando a > 8 m, +4 m |
| CM | HOLD | sin desmarques (`runW 0`), de repliegue, −6 m |
| CM | LATE RUNS | `runFree` (ventana de desmarque propia), +1 peso, desmarque 10 m más profundo |
| AM | RUN IN BEHIND | `runFree`, +1.5 peso, desmarque +8 m, se para 0.2 m más cerca de la línea |
| AM | BETWEEN LINES | sin desmarques, −5 m |
| AM | DRIFT WIDE | carril interior (`inHalf`), +0.5 peso |
| W | HUG LINE | a 1.5 m de la banda, sin `inX`/`inHalf` |
| W | CUT INSIDE | +35 % hacia el centro, +1 peso, desmarque +4 m |
| ST | RUN IN BEHIND | `runFree`, +1 peso, desmarque +6 m, 0.8 m más cerca de la línea |
| ST | DROP DEEP | sin desmarques, −12 m |
| ST | TARGET MAN | balones largos/centros hacia él +0.02 (`targetBonus`), −3 m |
| todos menos GK | PRESS | `pressMe 1` (presiona aunque un humano juegue en su equipo), +0.3 s en la carrera de presión, radio ×1.35 |
| todos menos GK | NO PRESS | `noPress 1`, `chaseDelay_s` 0.8 s (un compañero llega antes) |
| todos menos GK | TIGHT | `markTight 1`: marca a ×0.4/×0.3 de las distancias de lado de gol/balón y con radio ×1.5 |
| todos menos GK | ZONAL | `noMark 1`, sin balón −2.5 m, `chaseDelay_s` 0.3 s |

   `runFree` (nuevo en U6): además de la rotación compartida de
   desmarques (`runnerOf`), el jugador tiene su propia ventana cada dos
   ventanas, con fase por jugador (`shape.js`). `rest` decide si el jugador
   es de los que se quedan detrás cuando el equipo ataca (repliegue).
4. **Cuánto cambian** (`node tools/qa/tactics-inst.mjs --n 16`, 4-2-3-1, el
   mismo partido con y sin la orden en todos los puestos del grupo; cifras de
   U6-verify, metros del campo LARGE; 21 de 22 órdenes en la dirección
   esperada): FB OVERLAP +22.2 m más arriba con balón; FB STAY BACK pasa de
   4.2 a 1.5 m por encima de su línea defensiva; CM HOLD −20.0 m; AM RUN IN
   BEHIND +4.0 pp de tiempo ≥ 8 m por delante del balón (29.6 → 33.6 %), AM
   BETWEEN LINES −15.3 pp; W HUG LINE +9.8 m más abierto; PRESS: tiempo a
   ≤ 5 m del portador 0.86 → 1.93 %, NO PRESS 0.19 %; TIGHT +2.5 pp de
   marcaje cercano. ST RUN IN BEHIND es la excepción (−0.9 pp por delante
   del balón, +0.9 pp detrás de la línea): el delantero solo ya vive en la
   línea.
5. **En la pantalla.** TACTIC → `PLAYER ORDERS ▶` (o tocar una camiseta):
   panel con ROL, MOVIMIENTO, PRESIÓN y MARCAJE del jugador; las camisetas
   con órdenes llevan una flecha. En la pausa se envían con `setTactic`.

### 12.10 Cambios y sustituciones durante el partido (U6, `teams.js`)

- `squadCheck` / `applySquadChange`: **intercambio** (dos jugadores en el
  campo cambian de hueco de formación; cada uno corre a su nuevo sitio) en
  cualquier fase menos `end`; **sustitución** (un suplente entra en el mismo
  índice y hueco, stamina 1, sin tarjeta) **solo con el balón parado**
  (`phase !== 'play'`). Máximo `gameplay.match.maxSubs` **5** por equipo, sin
  reentrada (`aux.subOff0/1`), un expulsado no se cambia, en el hueco del
  portero solo entra un portero.
- Offline la escena guarda el cambio hasta la siguiente parada ("SUB AT NEXT
  STOPPAGE"); online lo valida y aplica el anfitrión (cola de hasta 120 s,
  ≤ 1 cada 0.5 s por equipo) y manda un FULL en ese tick (máx. 2727 B).
