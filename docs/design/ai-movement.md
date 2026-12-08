# Cómo se mueven los jugadores: decisiones de la IA (U3)

Este documento explica **qué decide cada jugador en cada tick y por qué**, y
qué parámetro tocar para cambiarlo. Es la base para mejorar la IA. Todo el
código está en `src/game/ai/`. Los parámetros están en `data/tuning/ai.json`
(IA) y `data/tuning/gameplay.json` (física y reglas). Si cambias un valor,
mide el efecto con:

```
node tools/qa/fun.mjs --matches 100 --pitch large          # goles, tiros, paradas, faltas, tarjetas
node tools/qa/fun.mjs --matches 30 --set ai.roles.pressRange_m=14   # probar un valor sin editar el JSON
node tools/qa/u3-keeper-probe.mjs --out docs/tracking/rounds/U3/game/keeper-probe-after   # estiradas del portero
```

Objetivos actuales por partido de 5 min (IA contra IA, nivel normal, campo
LARGE): goles de 2 a 8 (≈2.2), un tiro cada ≤ 25 s, paradas en 0.60–0.72,
faltas de 4 a 10, amarillas de 1 a 3 y rojas de 0.05 a 0.2.

## 1. El ciclo de un tick (60 por segundo), `sim.js`

1. **Controles humanos** (`control.js`). El stick se convierte en velocidad
   deseada y FIRE en una petición (pase, tiro, entrada, cambio de jugador).
2. **IA** (`ai/team.js aiThink`). Fija la velocidad deseada y una petición
   para cada jugador que no lleva un humano.
3. **Despeje del área** (U3). Si el portero tiene el balón en las manos, los
   rivales que están en su área salen.
4. **Acciones** (`actions.js`): pases, tiros, entradas, robos, faltas.
5. **Movimiento** (`physics/kinematic.js`). Aceleración y velocidad máxima
   según los atributos. La separación mantiene los cuerpos a ≥ 0.72 m.
6. **Balón** (`physics/`), **reglas** (`rules.js`: fueras, goles, faltas,
   tarjetas) y **árbitro** (`ai/referee.js`).

Las decisiones de la IA son funciones puras del estado y de la PRNG del
partido. No hay memoria oculta, así que las repeticiones y la red se
reproducen exactamente.

## 2. Roles: quién va a por el balón (`ai/roles.js`)

En cada tick, y para cada equipo:

| Rol | Quién | Qué hace | Parámetros |
|---|---|---|---|
| CHASE | El más rápido en llegar al balón, según la trayectoria predicha (`ai/intercept.js`: muestras de 0.05 s hasta 3 s) | Corre al punto de intercepción | `roles.interceptStep_s`, `interceptHorizon_s` |
| RECEIVE | El destinatario de un pase de su equipo | Va al punto donde llegará el pase | — |
| PRESS | El segundo más rápido, si está a menos de `pressRange_m` del portador rival | Se pone en el lado de la portería y cierra | `roles.pressRange_m`, `pressGoalSide_m` |
| MARK | Defendiendo: los defensores cuya posición está a menos de `markRange_m` del balón | Toman al rival libre más cercano y se ponen entre él y la portería | `roles.markRange_m`, `markPick_m`, `markGoalSide_m`, `markBallSide` |
| SUPPORT / RETURN | Todos los demás | Ocupan su posición en la formación (sección 3) | `roles.returnSpeedMul`, `returnSprintBeyond_m` |

En un equipo con humano, el compañero de IA solo persigue si llega antes que
el jugador del humano.

**Para mejorar:**
- Hay demasiados jugadores alrededor del balón: baja `pressRange_m`.
- Se defiende poco: sube `markRange_m`.

## 3. Forma del equipo (`ai/shape.js`, `data/formations.json`)

- **Posición base**: cada jugador tiene un hueco en la formación (4-4-2 y
  otras). La posición se desplaza con el balón:
  - lateralmente, `x = home.x + (balón.x − centro) · follow[0]`;
  - en profundidad, `depth = home.d + (profundidad del balón − 55) · follow[1]`.
- **Línea defensiva compartida**: los defensores comparten profundidad, nunca
  por debajo de `minLineDepth`. Medios y delanteros se quedan entre la línea
  más `minGap` y la línea más `maxSpan`, así que el equipo va compacto.
- **Apoyos**: entre tres candidatos (su sitio y ±`supportShift_m` a cada lado),
  el atacante elige el que tiene la línea de pase más abierta.
- **Desmarques**: cada `supportRunEvery_s` segundos un delantero o medio
  (rotando) corre `runDepth_m` metros por delante de su sitio.
- **Con 10 jugadores** (U3, tras una roja; `state.slotOf`,
  `teams.applySendOffShape`):
  - el hueco vacío lo ocupa el compañero con el índice más alto, que suele ser
    un delantero, así que la defensa queda completa;
  - los roles se recalculan;
  - si queda un solo delantero, se centra.

## 4. El portador del balón (`ai/carrier.js`)

Cada `levels.<nivel>.decisionInterval_s` (0.25 s en normal) evalúa todas sus
opciones en una sola unidad, los **goles esperados de la posesión**. El valor
de un punto, V(x, y) en `ai/util.js`, crece hacia la portería rival.

| Opción | Valor |
|---|---|
| Tiro | xG(distancia, ángulo, hueco abierto) − coste |
| Pase a j | p · V(destino) − (1 − p) · V_rival(aquí). La probabilidad p sale del margen de la línea de pase (`ai/lanes.js`: quién llega antes al balón) |
| Regate | Probabilidad de conservar × V(5 m más adelante), en `dribbleDirections` direcciones |
| Centro | Valor fijo más un extra por cada compañero en el área |
| Balón largo / despeje | Solo en campo propio |

Cada utilidad recibe un ruido de ±`decisionNoise`, de modo que la IA fácil
elige peor. Puntería: `aimSigma_deg` y `passSigma_deg`.

**Para mejorar:**
- Se tira poco: sube `carrier.shootRange_m` o baja el coste del tiro.
- Se pierde mucho el balón: sube los márgenes de seguridad en `lanes`.

## 5. Sin balón: defender y entrar (`ai/team.js`)

- **Jockey** (defensa de contención): el perseguidor que llega al portador
  se queda a `levels.jockey_m` (2.5 / 1.8 / 0.9 m) y entra después de
  `challengeWindow_s` con probabilidad `challengeCommit`.
- **Robo de pie** (`actions.autoSteal`): cada 0.1 s, si un defensor está a
  `tackle.autoStealRange_m` del balón, roba con la probabilidad de
  `autoStealBase` más los atributos.
- **Entrada en plancha** (U3: más alcance y más frecuencia). La IA se tira si:
  - está a menos de `roles.slideReach_m` (3.4 m);
  - mira hacia el balón (`slideFacing` 0.3);
  - pasa una tirada de `levels.slideRate_perS`.

  La plancha recorre más (`tackle.slideBoost_mps` 4.5, `slideDecel_mps2` 7).
  Corriendo recorre ≈6.5 m, antes 3.7 m.
- **Faltas** (U3, `actions.challengeFoul`, `slideContacts`):
  - Una carga a menos de `challengeRange_m` (1.5 m) es falta con probabilidad
    `chBase` + `chBehind` (por detrás) + `chSide` (de lado) + `chCharge`
    (velocidad de cierre) − entradas × `foulPerTackling`, todo × rigor del
    árbitro (`refereeMul`).
  - Una plancha es falta si llega antes al cuerpo que al balón.
  - La gravedad suma por detrás, tarde, velocidad y azar (`sev*`).

## 6. Tarjetas (`rules.js applyFoul`)

| Tarjeta | Cuándo | Parámetros |
|---|---|---|
| Roja directa | La gravedad supera `redSeverity` (2.0) | |
| Roja por ocasión manifiesta | Falta con posesión, a menos de `cards.dogsoDist_m` (25 m) de la portería, con como mucho `dogsoMaxDefenders` (1) defensor entre el balón y la portería | `cards.dogsoDist_m`, `cards.dogsoMaxDefenders` |
| Amarilla | La gravedad supera `yellowSeverity` (1.0) | |
| Amarilla táctica | Cortar un contraataque en campo propio con como mucho `spaMaxDefenders` defensores, con probabilidad `spaP` | `cards.spaMaxDefenders`, `cards.spaP` |

Reglas adicionales:
- La segunda amarilla es roja.
- El portero nunca ve roja.
- El expulsado sale andando por la banda y su equipo se reorganiza (sección 3).

## 7. Portero (`ai/keeper.js`, U3)

- **Colocación**: en un arco delante de la portería, sobre la bisectriz del
  ángulo de los postes. Está a `posPerDist` × distancia, como mucho
  `posMax_m`, y desde lejos se inclina al primer palo.
- **1 contra 1**: sale a cerrar el ángulo (`narrowDist_m`, `narrowFrac`).
- **Salida**: va a por un balón suelto si está cerca (`rushDist_m`).
- **Estirada**. Solo se tira si se cumplen todas estas condiciones:
  1. El balón va a portería: dentro del ancho + `keeper.wideMargin_m` (0.6 m)
     y por debajo del larguero + `overMargin_m` (1 m). Antes bastaba con
     1.5 m de margen y se tiraba a balones que salían fuera.
  2. Ha pasado su tiempo de reacción (nivel × atributo × `reactionMul`).
  3. El punto de cruce está fuera de su alcance de pie (`standReachMul`) y no
     llega dando pasos (`stepFrac`). Si llega andando, no se tira.
  4. Solo una estirada por disparo (`oneDivePerKick`).

  La sonda `tools/qa/u3-keeper-probe.mjs` lanza 244 disparos. Resultado:
  0 estiradas raras, frente a 23 de 73 en U2.
- **Con el balón en las manos**: espera hasta `holdWait_s` (2.8 s) mientras
  haya rivales en el área, que salen solos (`keeper.boxClearMargin_m`,
  `boxClearSpeedMul`). Después lanza a un compañero libre o despeja.
- **Probabilidad de parar**: en `gameplay.json`, `keeper.*`:
  - `edgeMiss` (balones a la punta de los dedos);
  - `reflexSaveP` (remates a quemarropa);
  - `diveErrMul` (error al leer la trayectoria);
  - `reactionMul`.

  Para que entren más goles, sube `edgeMiss` o `reactionMul` (ojo: por encima de 0.7 / 0.75 los tests de penalti y de primer palo fallan), o ensancha `ai.keeper.wideMargin_m` (más goles de rechace, pero vuelven estiradas a balones que salen).

## 8. Árbitro (`ai/referee.js`, U3)

- **Colocación**: sistema diagonal, de (0.2·ancho, 0) a (0.8·ancho, largo), a
  la altura del balón. Cumple tres condiciones:
  - como mucho a `diagMaxOff_m` del balón;
  - como poco a `keepAway_m`;
  - se aparta de la trayectoria predicha del balón (`pathClear_m`).

  Trota a `jog` y esprinta a `sprint` cuando está lejos de su punto.
- **En una falta**:
  1. Pita (`whistleHold_s`).
  2. Enseña la tarjeta (`cardShow_s`).
  3. Señala la dirección hasta que se saca la falta.
- No choca con nadie y no usa la PRNG, así que no cambia el partido.

## 9. Cambio de jugador controlado por el humano (`control.js`, U3)

| Situación | Qué pasa |
|---|---|
| Sin balón, en el alcance de entrada (`controls.slideTriggerDist_m`, 5 m) | FIRE hace una entrada |
| Sin balón, fuera de ese alcance | FIRE pasa el control al compañero más cercano al balón si está más cerca por más de `switching.fireMargin_m` (1.5 m). Si el más cercano es él mismo, hace una plancha hacia el balón (hasta `lungeMax_m`) |
| FIRE2 | Cambia siempre al compañero más cercano al balón |
| Cambio automático, solo tres casos | Cuando un compañero gana el balón, el control pasa a él. En jugadas a balón parado, al lanzador. Cuando el portero suelta el balón, al más cercano |

Defendiendo, el control nunca cambia solo. `ai.switching.auto = true` vuelve
al comportamiento U1, que seguía al más rápido en llegar al balón.

## 10. Ideas para mejorar (pendientes)

- **Coberturas**: cuando un defensor sale a presionar, el siguiente debería
  cerrar su hueco. Hoy la línea solo se desplaza con el balón.
- **Ventaja**: no pitar la falta si el equipo que la recibe conserva el balón
  y avanza.
- **Desmarques al espacio a la espalda de la defensa**: hoy son por turnos y
  no miran la línea rival.
- **Amarilla por acumulación de faltas**: hoy cada falta se evalúa sola.
- **Portero**: blocaje según la altura del balón. Hoy usa una probabilidad
  única por velocidad y distancia.
