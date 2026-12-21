# U54 / R29 — Línea defensiva, sprint de la CPU y control del receptor

Ronda pedida por el dueño con tres ajustes de comportamiento:
1. La línea defensiva rival se mete demasiado en su portería («como mucho hasta el final del área grande»).
2. Los rivales no esprintan.
3. La selección de jugador: con un balón suelto, el compañero que lo va a recibir no se puede seleccionar. Juega la CPU por él (pase largo o chut inmediato).

Todo se midió con sondas sin navegador en el campo HUGE (×1,95), además de las sondas de realismo de siempre.

## 1. Línea defensiva

### Qué pasaba
- `prepareShape` coloca la línea según la profundidad del balón, con un mínimo fijo de 6 m (`minLineDepth_m`).
- En HUGE el campo mide 214 m, y con el balón a 30–60 m de la portería la línea pedía 6–7 m.
- Los cuatro defensas estaban dentro del área el 52–77 % del tiempo en esos tramos.
- En total, el 22–25 % del tiempo defendiendo tenía el balón a más de 30 m y los cuatro defensas dentro del área. Igual en el campo clásico y en SIMULACIÓN.

### Qué se hizo
- Nuevo suelo de línea en `ai.formations`:
  - `boxFloor_m`: la línea no baja de ese punto, normalmente 16,5 m, el borde del área;
  - `floorGap_m`: el suelo se suelta cuando el balón está a menos de esa distancia por delante, para que la línea pueda defender el área de verdad.
- Medido en HUGE (8 partidos, `docs/tracking/rounds/U54/line-huge-*.txt`):

| | Sin suelo (enviado) | Suelo 16,5 m |
|---|---|---|
| Balón a >30 m y los cuatro defensas dentro del área | 21,9 % | 1,1 % |

### Por qué se envía APAGADO (`boxFloor_m: 0`)
Con la línea en el borde del área, el ataque de la CPU ya no encuentra espacio:
- el pase al hueco necesita 40 m libres (`utility.throughMinSpace_m`);
- nadie llega al área;
- los remates dentro del área bajan de 2,85 a 1,6–1,95.

| Métrica de diversión (60 × 2×150 s) | Goles por partido |
|---|---|
| Antes de U54 | 1,62 |
| Suelo 16,5 m / hueco 12 m | 0,65 |
| Suelo 16,5 / hueco 22 | 0,97 |
| Suelo 16,5 / hueco 40 | 1,30 |
| Suelo 13 / hueco 14 | 0,88 |
| Suelo 11 / hueco 12 | 1,22 |
| Suelo 9 | 1,12 |
| **Enviado: sin suelo, con turbo** | **1,50** |

- La banda aceptada para los goles es 1,5–8.
- Arcade (40 partidos): con suelo, 0,8 goles; sin suelo, 1,3.
- SIMULACIÓN (40 partidos): con suelo, la puerta cae de 8/8 a 4–5/8, los fueras de juego suben de 9 a 14–15 y los remates bajan de 25 a 20.

**Conclusión:** el suelo funciona, pero hay que enseñar antes a la CPU a atacar un bloque bajo. Queda listo para encenderlo con un solo número; lo decide el dueño (P69).

## 2. Sprint de la CPU

### Qué pasaba
- Antes de U54, la CPU solo usaba el turbo en la carrera del extremo (`runSprint`): el 0,2–0,9 % del tiempo.
- Al perseguir al conductor, nunca.

### Qué se hizo
Nuevo `ai.roles.turbo`, con la misma energía de sprint que el humano (`p.spr`, multiplicador de velocidad punta):
- `chase_m` 4: persigue el balón suelto o presiona al conductor a toda velocidad si le quedan más de 4 m;
- `run_m` 10: al marcar o al correr a su sitio a toda velocidad, si le quedan más de 10 m;
- `carryFree_m` 6: el conductor esprinta hacia delante si no tiene rival a menos de 6 m;
- en dificultad FÁCIL la CPU no usa el turbo (`levels.easy.turbo 0`);
- en SIMULACIÓN está apagado, porque ese modo ya tiene su sprint de repliegue (U30). Con el turbo en SIMULACIÓN, los goles pasaban de 2,96 a 3,18 y había más goles al principio que al final (puerta 7/8). Sin él, 2,88 y puerta 8/8.

### Resultado (HUGE, 8 partidos)
- La CPU esprinta el 19 % del tiempo de juego.
- Persiguiendo al conductor a menos de 12 m: 32 % en sprint (antes 0 %).
- Métrica de diversión: 1,50 goles, un tiro cada 21,4 s, paradas 0,68. Pasa.

## 3. Control del receptor de un balón suelto

### Qué pasaba
- El cambio automático (`autoSwitch`) solo daba el control al compañero que **ya** tenía el balón.
- Con un balón suelto, el compañero que iba a llegar primero seguía en manos de la CPU.
- La CPU remataba o jugaba de primeras antes de que el jugador pudiera hacer nada.

### Qué se hizo (`control.js`, `looseHandOver`)
Con el balón suelto, el control pasa al compañero que llega primero si se cumple todo esto:
- llega en 0,5 s o menos (`looseTake_s`);
- llega antes que cualquier rival;
- llega claramente antes que el jugador que ya controlas, al menos 0,15 s antes (`looseMargin_s`).

No cambia el control cuando:
- tu jugador está en mitad de un gesto: entrada, cabezazo, estirada o golpeo;
- tu jugador va a recibir tu propio pase;
- tu jugador tiene un remate en plancha a su alcance;
- acabas de cambiar (0,6 s, `looseHold_s`);
- el jugador acaba de golpear el balón (0,4 s, `looseKickGap_s`); así el pase no vuelve al que lo dio.

Además, un balón suelto que tocó el rival pero que tu equipo alcanza antes **ya no cuenta como defender**. Así el selector no prefiere al defensa más retrasado.

### Resultado (bot humano contra CPU, HUGE, 6 partidos)
Remates o golpeos de primeras en juego hechos por compañeros que el humano NO controlaba: **60 → 3**.

## Sondas finales (configuración enviada)

- SIMULACIÓN, 120 × 2×45 (`docs/tracking/rounds/U54/realism-sim.md`): puerta 8/8 y 2,96 goles, idéntico a U53. Con el turbo y el suelo apagados en ese modo, y el cambio de control solo con humanos, la CPU contra CPU no cambia.
- Arcade, 40 partidos: `docs/tracking/rounds/U54/realism-arcade.md`.
  - 1,3 goles (U53: 1,275).
  - Puerta 5/8 (U53: 6/8), con ruido de 40 partidos: goles por tiro 0,137, paradas 0,637, faltas por amarilla 4,26.

## Pregunta al dueño (P69)

¿Encender la línea en el borde del área?
- **A.** Antes, una ronda U55 que enseñe a la CPU a romper un bloque bajo (desmarques y centros al área, pases al hueco en poco espacio); después, encenderla.
- **B.** Encenderla ya, aceptando menos goles (~0,65–0,9 por partido arcade).
- **C.** Término medio: suelo solo con el balón lejos (≥ ~56 m), con 1,3 goles.
