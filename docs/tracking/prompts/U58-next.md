# U58 — prompt para una sesión nueva: comentarios del dueño sobre 0.13.0 y después los pendientes

> Pega este archivo entero como primer mensaje de una sesión nueva de Claude Code sobre el repo
> `soymachine/soccer-united`. Escrito el 2026-12-21 al cerrar U57: la 0.13.0 está publicada y `main` = 2d7081e.
> **Antes de pegarlo, rellena la sección «Comentarios del dueño» de abajo.**

---

Continúas **Soccer United**, un juego de fútbol pixelado de los 90 con vista cenital para navegador. Está hecho
desde cero: módulos ES y WebGL2, sin librerías en tiempo de ejecución y sin paso de compilación. El dueño escribe
en castellano. **Respóndele siempre en castellano.**

## Comentarios del dueño tras probar la 0.13.0 (sus palabras; esta es la tarea principal)

<!-- PEGA AQUÍ TUS COMENTARIOS DE LA PRUEBA DE LA 0.13.0 (qué va bien, qué va mal, qué cambiarías) -->

-
-
-

<!-- FIN DE LOS COMENTARIOS -->

**Orden de trabajo:**
1. Para cada comentario:
   - busca la causa en el código;
   - si es de sensación o de equilibrio, mídela;
   - resúmelo en una línea en tu plan, con lo que vas a cambiar.
2. Si un comentario es ambiguo, pregunta una sola vez con opciones concretas. Hazlo antes de construir, no después.
3. Arréglalos en el orden en que los escribió el dueño. Después, la lista de pendientes del final, solo si el dueño
   lo pide.

## Reglas (léelas antes de tocar nada)

1. **Lee primero, en este orden:**
   - `CLAUDE.md`: restricciones duras.
   - `STATUS.md`: estado global; lee el bloque `U57 result`.
   - `docs/research/U57-CAMBIOS-JUEGO.md`: qué cambió en la 0.13.0.

   Las restricciones de `CLAUDE.md` que más pesan:
   - Nada de librerías externas en tiempo de ejecución; todo se dibuja por procedimiento.
   - No edites `ref/`.
   - `FAL_KEY` vive en `.env`: nunca la imprimas, la copies ni la subas.
   - Solo nombres de jugadores alterados, y ningún recurso de juegos existentes.
2. **Rama y versión:**
   - **Base:** parte de `main`, que tiene la 0.13.0 (2d7081e o posterior). Compruébalo con `git log --oneline -3`
     y `grep GAME_VERSION src/version.js`; debe decir 0.13.0. Si tu copia del repo es más antigua, ejecuta
     `git fetch origin main` y trabaja sobre esa base.
   - **Dónde subir:** haz commits en la rama de desarrollo que indican las instrucciones de sistema de esta sesión
     (`claude/...`) y sube solo ahí.
   - **Nunca fusiones a `main` ni despliegues (Firebase Hosting) sin preguntar antes al dueño.**
   - **Versión:** la actual es 0.13.0 en `src/version.js`. Súbela solo cuando el dueño apruebe un despliegue:
     0.13.x para arreglos y ajustes, 0.14.0 para funciones nuevas.
   - **Cómo desplegar:** con la herramienta MCP de Firebase (`firebase_deploy` con solo `hosting`).
   - **Después de desplegar,** comprueba en vivo tres cosas: que `version.js` sirve la versión nueva, que `/.env`
     da 404 y que un partido se juega sin errores en la consola.
3. **Protocolo de seguimiento** al terminar una ronda:
   - Añade una entrada a `docs/tracking/CHANGELOG.md` (`## U58/<etiqueta> — <fecha>`), con viñetas: qué cambió,
     por qué, cómo se verificó y qué queda abierto.
   - Apunta cada decisión con su razón en `docs/tracking/DECISIONS.md` como `D-U58-n`.
   - Añade un bloque `## U58 result` a `STATUS.md` y actualiza su línea `_Last updated_`.
   - Escribe un informe breve en castellano en `docs/research/`.
   - Añade un `tests/u58-*.test.mjs` y apúntalo en `nb.txt`.
   - Antes de hacer commit, ejecuta `git checkout docs/tracking/rounds/U18/J3/ docs/tracking/rounds/scratch/`:
     los tests y `fun.mjs` reescriben esos archivos.
4. **La simulación es determinista a 60 Hz y usa red con rollback.** Todo lo que lea la simulación cumple tres
   normas:
   - viene del frame de entrada o del estado de la simulación, nunca del reloj real ni de `Math.random`;
   - si es estado, entra en el hash, el clon y el codec;
   - no reserva memoria en cada tick.

   El render, el director de cámara, el HUD y las animaciones pueden usar `Math.*` libremente.

   Sobre la red:
   - Una fase, acción o bit de snapshot nuevo obliga a subir PROTO en `src/net/room.js` (ahora 12) y en
     `tests/critic-b3-net.test.mjs`.
   - Uso de los bits libres del snapshot:
     - jugadores 0–6, bits 6–7 de flags: la entrada del anfitrión;
     - árbitro: bits 6–7 del byte de animación de todos los jugadores, más los flags de los jugadores 7–12;
     - jugador 21, bits 6–7 de flags: el tipo de saque de `'out'`;
     - jugadores 13–20: siguen libres.
5. **Mide antes de ajustar.** Usa las sondas de `tools/qa/`:
   - `fun.mjs --matches 60 --tactics equilibrado`: IA contra IA.
   - `u22-feel.mjs`: pases y recepciones.
   - `u57-fk-setup.mjs`: faltas.
   - `u57-offside-replay.mjs`: repetición del fuera de juego, en navegador.
   - `realism.mjs --sim`: modo SIMULACIÓN.

   | Medida | Banda de diversión | 0.13.0 |
   |---|---|---|
   | Goles por partido | ≥ 0,7 | 1,12 |
   | Segundos por tiro | ≤ 28 | 20,8 |
   | Paradas | ≤ 0,82 | 0,74 |
6. **Tests:** `node --test tests/*.test.mjs`, unos 20 min con `--test-concurrency=4`.
   - **Fallos conocidos:**
     - `match view`, anterior a U57;
     - la prueba de sala en navegador «sub lands at a dead ball», que solo se pasa de tiempo con carga paralela
       de navegadores (sola pasa).
   - **Pendientes (todo):** 3, también anteriores.
   - **Hashes de referencia** (`tests/sim.test.mjs`, `tests/ai.test.mjs`, `tests/u21-match-rules.test.mjs`): solo
     cambian si cambia el comportamiento de la simulación. En ese caso, vuelve a grabarlos y explica el motivo en
     el comentario de historial del test.
7. **El modo SIMULACIÓN** guarda su propia calibración en `data/tuning/gameplay.json`, en `simulation.overlay`.
   - Cuando añadas un ajuste de juego al modo arcade, decide si SIMULACIÓN lo recibe.
   - U57 dejó ahí neutros todos los ajustes nuevos: potencia ×1, `outRun_s` 0, `fkSetupWait_s` 0,
     y `fkBox` / `fkZone` a null.
8. **Principio del dueño (D-U55-0):** «realismo» significa que el comportamiento en el campo permita hacer
   tácticas, más que cuadrar números.
9. Acaba cada turno con **una** pregunta concreta al dueño.

## Qué cambió en la 0.13.0 (para relacionar los comentarios con el código)

| # | Cambio | Dónde / ajustes |
|---|---|---|
| 1 | Al salir el balón, sigue rodando 3 s (fase `'out'`). Hay vallas a 2,5 / 3,5 m de la línea | `rules.js awardOut`, `match.outRun_s`, `outBoard_m`, `outBoardBounce` |
| 2 | Los pases rasos de compañero se amortiguan. Control al primer contacto: del 31 % al 85 % | `actions.js possession`, `dribble.trapGround_mps` 9 |
| 3 | Repetición del fuera de juego. Se congela 1,8 s en el pase, con la línea y las marcas PASE / FUERA DE JUEGO. La cámara se pone entre los dos jugadores y aleja el zoom si hace falta. El zoom aún no se ha visto en un navegador | `director.js`, `hud.js drawOffside`, `scenes/game.js replayZoom`, `camera.replay.offside` |
| 4 | Saque de centro libre: Y / B / tiro | `control.js`, `actions.restartKick`, `controls.freeKickoff` |
| 5 | B = entrada en plancha; X = solo cabezazo / volea (el modo de un botón no cambia) | `control.js`, `controls.tackleOnB` |
| 6 | Faltas cerca del área: rematadores en el área, marcajes y zonas, y la IA espera 4 s a colocarse | `ai/setpiece.js`, `ai.setPieces.fkMark/fkBox/fkZone`, `match.fkSetupWait_s` |
| 7 | FIRE sin balón cambia de jugador al pulsar; espera mínima entre cambios de 0,1 s | `control.js`, `controls.instantSwitch`, `ai.switching.cooldown_s` |
| 8 | Colores fijos del minimapa: césped verde, equipo propio blanco, rivales naranja | `hud.js RADAR_RGB` |
| 9 | +35 % de potencia en tiros, cabezazos a puerta, pases al hueco y faltas elevadas (no en penaltis). Ojo: los tiros cercanos al primer palo entran 9 de cada 10 | `kicks.shot/header/thruPass.powerMul`, `kicks.loftPass.freeKickMul` |

## Pendientes aplazados (se mantienen; solo si el dueño lo pide)
- Pared con el delantero que arrastra a su defensa.
- El delantero que baja a recibir se gira cuando su marcador no le sigue.
- Centros atrás desde la línea de fondo.
- Pases al hueco contra la defensa encerrada atrás: aún se cortan la mayoría (72 de 130).
- Llegadas desde atrás.
