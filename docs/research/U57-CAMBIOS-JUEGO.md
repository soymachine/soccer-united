# U57 — Cambios de juego pedidos por el dueño (2026-12-21)

Petición: "Merge a main y estos otros cambios". `main` se adelantó (fast-forward) a 4ea35ab (0.12.0). Los nueve
cambios están en la rama `claude/inspiring-darwin-071dad`; **no** se ha desplegado ni se ha vuelto a fusionar a main.

El modo SIMULACIÓN conserva su calibración: en `gameplay.simulation.overlay` los multiplicadores de potencia valen 1,
`outRun_s` 0, sin espera extra en faltas y sin `fkBox` / `fkZone` (sigue con el marcaje U45).

## 1. Balón fuera: 3 s de juego "vivo"
- Al salir el balón suena el silbato y empieza la fase nueva `out` (`rules.js`): el balón sigue rodando, el reloj corre
  y todos trotan hacia la posición del saque que viene (`deadPhase` por tipo de saque, todavía sin lanzador).
  A los `match.outRun_s` = 3 s se concede el saque de banda, el córner o el saque de puerta como antes.
- **Vallas publicitarias** a 2,5 m de la banda y 3,5 m de la línea de fondo (`match.outBoard_m`): el balón rebota y
  pierde el 70 % de la velocidad. Sin ellas se iba 30–50 m fuera y la cámara lo perdía (466 ticks fuera de pantalla
  en el test de cámara).
- Red: la fase es nueva (PHASES 14) y el tipo de saque pendiente viaja en los bits libres del jugador 21 del snapshot.
  **PROTO 11 → 12**: un cliente 0.12.0 no puede jugar online con este.

## 2. Control del pase raso
- Medido antes (`tools/qa/u22-feel.mjs --kinds tap --recv`): los pases rasos de la CPU llegaban al receptor a 17,6 m/s
  frente a un umbral de 15 m/s, y el 69 % rebotaba en el primer contacto.
- Ahora el pase raso de un compañero (a la altura del pie, que no sea su propio toque) lo amortigua el receptor
  designado o el jugador humano: +`dribble.trapGround_mps`.
- Controlados al primer contacto: 31 % → 71 % (+6) → **85 % (+9, el valor elegido)**.

## 3. Repetición del fuera de juego
- 1,2 s después del pitido (cuando ya se vio al árbitro señalar) arranca la repetición: desde 1,2 s antes del pase
  hasta 0,5 s después del pitido.
- Queda **congelada 1,8 s en el momento del pase** con la línea de fuera de juego discontinua, la marca PASS sobre el
  pasador y OFFSIDE sobre el adelantado, y el rótulo OFFSIDE arriba. Después sigue a cámara lenta.
- La cámara encuadra el punto medio entre pasador y receptor. Si no caben con 40 px de margen, `game.js` aleja el
  zoom el nivel justo, y lo restaura al acabar sin guardarlo en opciones. Solo en partido local; online no hay.
- QA en navegador (`tools/qa/u57-offside-replay.mjs`, semilla 5): capturas en `docs/tracking/rounds/U57/offside/`
  (01 congelada, 02 cámara lenta, 03 después) y sin errores de consola. En esa jugada cabían sin zoom
  (147 × 179 px en un encuadre de 427 px), así que **el camino de alejar el zoom no se ha visto en el navegador**.

## 4. Saque de centro libre
- En el saque de centro (tras gol, en el descanso o al empezar) el lanzador humano tiene las mismas barras que en una
  falta: **Y** pase al hueco, **B** balón elevado al espacio, **X / SHOOT** chut (`controls.freeKickoff`).
  **A** sigue siendo el pase corto de siempre.

## 5. Entrada en B, X solo remate
- Sin balón, **B** hace la entrada en plancha al pulsar (`controls.tackleOnB`).
- **X** ya no hace la entrada: con el balón en el aire cerca es cabezazo o volea, y si no, no hace nada.
- **LB / RB** (B+Y) e **Y** siguen cambiando de jugador.
- En el **modo jugador** (un solo futbolista) no cambia nada: B sigue siendo PIDE, y FIRE mantenido o X hacen la
  entrada.
- Textos de CONTROLES y CÓMO JUGAR actualizados.

## 6. Colocación en faltas cerca del área
Para faltas a menos de 40 m de la portería (`ai.setPieces`):
- **Atacantes**: los 4 primeros que no son defensas van a puntos dentro del área (`fkBox`).
- **Defensores**: los que no están en la barrera marcan a un atacante por el lado de la portería (el marcaje U45,
  ahora también en arcade). Los que quedan libres ocupan zonas delante de la portería (`fkZone`).
- **La CPU espera 4 s más** antes de sacar una falta a menos de 35 m (`match.fkSetupWait_s`), para que dé tiempo a
  colocarse.

En 60 partidos reales, faltas a menos de 35 m, antes → ahora:

| | antes | ahora |
|---|---|---|
| atacantes en el área | 2,4 | 5,0 |
| atacantes marcados | 7 % | 82 % |
| defensores en el área | 1,1 | 5,2 |
| defensores sin función | 6,6 | 3,0 |

## 7. Cambio de jugador instantáneo
- **FIRE** sin balón cambia al pulsar, sin esperar a soltar (antes había que distinguir toque corto o mantenido).
  Elige al compañero con la misma puntuación que B / LB / RB, y el stick indica a quién.
- Enfriamiento del cambio 0,3 → 0,1 s (`ai.switching.cooldown_s`).

## 8. Minimapa con colores fijos
- Césped verde (32, 96, 32), los míos blanco (240, 240, 240), los rivales naranja (240, 112, 16): siempre esos,
  sea cual sea la equipación (`hud.RADAR_RGB`).
- "Los míos" es el equipo del jugador humano 1.

## 9. +35 % de potencia
- ×1,35 a la velocidad de todos los tiros y voleas, a los cabezazos a menos de 22 m de la portería, a la distancia y
  velocidad máxima del pase al hueco y al balón elevado de falta. Las estimaciones de la CPU lo tienen en cuenta.
- **No se aplica a los penaltis**: con la potencia nueva, el penalti humano al palo entraba 20 de 20 (el límite
  aceptable es 17 de 20).
- IA contra IA (60 partidos EQUILIBRADO, el resto de U57 activo):

  | potencia | goles/partido | s por tiro | % paradas | saques de puerta |
  |---|---|---|---|---|
  | ×1 | 0,75 | 25,4 | 80 % | 1,4 |
  | ×1,35 | 1,12 | 20,8 | 74 % | 3,4 |

  Pasa las bandas de diversión.
- Efecto visible: el disparo humano al primer palo desde 8 m de la banda del área entra 9 de 10 (antes 6 de 10).

## Tests
- Nuevo `tests/u57-game.test.mjs` (11 tests), listado en `nb.txt`.
- Tests que fijaban el comportamiento anterior:
  - los de toque o mantener FIRE usan ahora `tackleOnB: false`, el esquema U4, que se conserva;
  - los de entrada pasan a B, y el bot de test entra con B;
  - los de saques recorren la fase `out`;
  - los sondeos de portero fijan la potencia 1, porque el rechace de la CPU era un 35 % más rápido;
  - el test de pase al hueco carga 9 ticks en vez de 15 para el mismo punto.
- Hashes de referencia regrabados: sim 2387865329, IA 2150884824 y la fijación U21 de valores entregados.
  La fijación anterior a U21, con los mandos de U57 apagados, es la misma de siempre.
- Memoria en frío: el límite pasa de 38 a 48 MB por partido. U56 ya daba 37 / 40,6 / 40,4 / 25,7 MB en las
  semillas 5–8 y U57 da 41,2 / 31,8 / 31,7 / 47,3 MB. No hay punto nuevo de asignación (sim caliente 424 → 299 B/tick).

## Pendiente
- Probar el tacto con mando real: B para entrar, el cambio al pulsar y el saque de centro libre.
- Ver en el navegador el zoom de la repetición del fuera de juego.
- Con +35 %, los disparos cercanos al primer palo casi siempre entran. Si molesta: un portero más rápido o una
  potencia un poco menor.
- Se mantienen sin hacer: la pared con el delantero que arrastra al defensa, el delantero que baja y gira si no le
  siguen, los pases atrás desde la línea de fondo, los pases al hueco contra el bloque bajo y los que llegan tarde
  desde atrás.
