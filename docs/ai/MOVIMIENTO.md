# Cómo se mueven y deciden los jugadores (estado del código en U3)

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
| aimSigma_deg | 4 | **2.5** | 2 | Error de puntería del tiro |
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
| **Tiro** | xG × shootMul − shotCost + urgencia × dryShotBonus | Solo a ≤ `carrier.shootRange_m` 34 m y si la parte libre de la portería ≥ `shootOpenCone` 0.24 × (1 − ½·urgencia), o siempre a < `alwaysShoot_m` 10 m. Ver la fórmula del xG debajo de la tabla |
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
- **Urgencia:** tras `dryAfter_s` 6 s sin tirar, sube de 0 a 1 en
  `dryRamp_s` 15 s. `dryShotBonus` vale 0.3.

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
  (`gameplay.aftertouch`).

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
