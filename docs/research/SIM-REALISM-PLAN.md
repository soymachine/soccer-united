# Soccer United — plan de simulación realista

_Escrito el 2026-12-18 tras las pruebas del dueño en la 0.9.0._

**Fuentes:** `docs/research/sim-realism-sources.md`, un estudio de otros juegos y de estadísticas reales con un enlace junto a cada dato. Lo no verificado está marcado UNVERIFIED. Las fuentes de juegos son sobre todo material oficial o guías de aficionados, así que cuentan qué pretende hacer cada función, no si funciona bien.

## 0. Objetivo y reglas del plan

- **El objetivo cambia.** Ya no es "divertido y con muchos goles" (el fun gate) sino que un partido **se parezca estadísticamente y en comportamiento a uno real**, tanto en el partido como en el modo mánager.
- **Se mantiene el método de siempre:**
  1. Medir primero.
  2. Proponer 1–2 opciones por punto y que el dueño elija.
  3. Poner los valores en `data/tuning/*.json` con su `_doc`.
  4. Mantener la sim determinista: si cambia el hash golden, se explica.
- **Cambia la puerta de control.** El fun gate se sustituye por una **puerta de realismo** (fase R0). El fun gate queda solo como control de que nada se rompe: partidos que no se atascan y que terminan.
- **Ritmo:** cada fase son 1–3 rondas U (U24, U25…). El orden es el recomendado; cada fase se puede probar y desplegar por separado.

## 1. Dónde estamos: línea base medida

Datos de `tools/qa/fun.mjs`: 20 partidos CPU contra CPU, partes de 150 s, campo ×1,5. Los saques de banda salen de una medición aparte de U24 (20 partidos).

| Métrica | Soccer United hoy | Fútbol real | Nota |
|---|---|---|---|
| Goles por partido | 2,40 | 2,6–2,9 (hoy); ~2,1–2,5 en 1990 (UNVERIFIED) | Cerca |
| Goles por tiro | **0,157** | 0,10–0,12 | Se marca demasiado fácil |
| Tiros por partido (los dos equipos) | 15,2 | 25–30 | Ver el modelo de tiempo (§2) |
| Paradas por tiro a puerta | — (3,5 paradas por partido) | ~0,70 | R0 lo medirá |
| Pases por partido | 150 | 850–945 | Ver §2 |
| **Acierto en el pase** | **0,91** | 0,80–0,84 | Demasiado fácil |
| Balones largos (≥ 32 m) | sin medir | ~11 % de los pases | R0 |
| **Faltas por partido** | **5,5** | 21 (Premier) – 26–30 (Liga, Serie A) | Muy pocas incluso en proporción |
| Faltas por amarilla | **3,8** | 5–7 | Se saca tarjeta demasiado fácil |
| Rojas por partido | 0,05 | 0,10–0,20 | |
| Fueras de juego | 1,0 | ~3–4 | |
| **Saques de banda** | **0,7 por partido** (14 en 20) | 35–45 | El balón casi no sale por la banda |
| Saques de esquina | ~1,1 | 9,5–10,6 | |
| Goles a balón parado | sin medir | 20–27 % | R0 |
| Tiempo con el balón en juego | sin medir | 55–59 de 90 min | R0 |
| Minuto de los goles | sin medir | más goles al final (76–90 es el tramo de más goles) | R0 |
| Distancia por jugador | sin medir | 10–11,5 km por 90 min | R0 (escalado por el tiempo) |
| Velocidad punta | parámetro por jugador | 32–35 km/h (máx. ~37) | R1 |
| Ventaja de local | quicksim 45,6 / 24,8 / 29,6 % | ~45 / 25 / 30 %; +0,2–0,3 goles | El partido jugado no tiene ventaja de local |

**Dos problemas de base que condicionan todo lo demás:**

1. **El reloj va comprimido unas 18 veces.** Una parte dura 150 s reales y se muestra como 45 minutos. Por minuto real, el juego genera el doble de pases y unas seis veces más tiros que el fútbol real, pero unas 5 veces menos saques de banda (y en el total del partido, 50 veces menos). Es un ritmo arcade.
2. **El campo es 1,5 veces más grande que uno real.** Mide 102 × 165 m (`pitchScale` 1,5, D-U1-1), frente a los ~68 × 105 m reales. Las distancias de pase y de tiro, las velocidades y los fueras de juego están ajustados a ese campo.

## 2. Decisiones de base para el dueño (antes de R1)

| # | Decisión | Opción A | Opción B | Recomendación |
|---|---|---|---|---|
| **D1** | Modelo de tiempo | **Modo SIMULACIÓN** con partes largas: 10, 20 o 45 min reales (FIFA usa 4–10 min con reloj comprimido). Los totales por partido se acercan a los reales. | Mantener partes cortas y calibrar solo **proporciones** (goles por tiro, acierto en el pase, faltas por amarilla…). | **A + B.** Las proporciones son la puerta siempre (no dependen de la duración), y el modo SIMULACIÓN además apunta a los totales. |
| **D2** | Tamaño del campo | Campo real (`pitchScale` 1,0, 68 × 105 m) en el modo SIMULACIÓN, con velocidades reales. | Mantener ×1,5 y escalar los objetivos de distancia. | **A.** Con el campo real, las distancias del juego coinciden con las reales: un pase de 20 m, un tiro desde 25 m o una línea de fuera de juego a 35 m. Hay que revisar la cámara y el códec de red (PITCH_SCALE_MAX). |
| **D3** | Época de referencia | Fútbol de ~1990 (coherente con el mánager, que empieza en 1990–91): menos goles y más balones largos. | Fútbol moderno (2020–25): más pase y presión. | **A** como base, con objetivos por época (las reglas históricas ya existen). |
| **D4** | Ayudas en los pases | Por defecto **SEMI** (dirección libre y algo de ayuda) para A, B e Y por separado (modelo FC: Asistido / Semi / Manual). | Todo manual. | **A**, con la opción MANUAL en OPCIONES. |
| **D5** | Fun gate | Se retira como objetivo y queda solo como control de estabilidad. | Se mantienen las dos puertas. | **A.** |

## 3. Fases

Esfuerzo: S = una ronda, M = 2–3 rondas, L = más.

### R0 — Medir el realismo (S, primero)

- **`tools/qa/realism.mjs`:** N partidos CPU contra CPU (y con el bot humano). Devuelve cada fila de la tabla §1 como:
  - totales por partido;
  - tasas por minuto de juego (los 90 min mostrados);
  - proporciones.
- **Lo que hay que añadir a la medición:**
  - balón en juego, saques de banda, córners, goles a balón parado;
  - tiros por zona (área pequeña, área, fuera del área) con la conversión de cada una;
  - porcentaje de balones largos y acierto en el pase por distancia y por presión;
  - minuto de los goles en tramos de 15 min y la distribución de resultados (0-0, empates);
  - distancia, sprints y velocidad punta por jugador;
  - minuto de los cambios, lesiones por partido y diferencia local/visitante.
- **Puerta de realismo:** bandas sobre las proporciones de la fuente §C, por ejemplo:
  - goles por tiro 0,09–0,13; tiros a puerta / tiros 0,30–0,40; paradas por tiro a puerta 0,65–0,75;
  - acierto en el pase 0,78–0,86; balones largos 8–16 %;
  - faltas por amarilla 4,5–7,5; goles a balón parado 15–30 %;
  - más goles en el último tercio del partido que en el primero.
  
  Con el modo SIMULACIÓN, también los totales.
- **"Academias" deterministas** (idea de Google Research Football): escenas fijas como 3 contra 1, contraataque, córner o saque de banda en tu campo. Sirven como tests de regresión del comportamiento.

### R1 — Tiempo, campo y física (S–M)

- **Modo SIMULACIÓN** (D1, D2): partes de 10, 20 o 45 min y campo real. El cansancio ya se calcula por minuto de juego.
- **Velocidades reales:** carrera, sprint (más de 25 km/h) y punta de 32–35 km/h por atributo. La aceleración es lo que más pesa (según la comunidad de FM, la velocidad y la aceleración valen unas 3 veces más que cualquier otro atributo; UNVERIFIED).
- **Balón:**
  - velocidades de pase y de tiro reales (un pase de 20 m sale a ~12–16 m/s; un tiro fuerte, 25–30 m/s);
  - efecto limitado a valores físicos (~3–5 m de desvío en 30 m; UNVERIFIED);
  - campo mojado (el balón resbala) y campo pesado (frena) con efectos medidos.
- **Reanudaciones con su tiempo real:** el tiempo que se tarda en sacar una banda, una falta o un córner, y el añadido calculado a partir de las interrupciones. Objetivo: balón en juego ~60 %.

### R2 — Control humano realista (M; en parte ya en U24)

- **Pases libres con línea de puntos** para Y y B (U24 5a). La línea muestra dónde se para o cae el balón de verdad (U24 1a/1b).
- **Ayudas por tipo de pase:** Asistido, Semi o Manual (D4).
- **Cono de error según la situación,** también en los pases libres. Error de dirección y de fuerza según:
  - el atributo de pase o de tiro;
  - la presión (rival a menos de 2 m, tiempo desde el control);
  - la pierna mala (`foot` ya existe), el ángulo del cuerpo respecto al pase y el cansancio.
  
  Sin esto, los atributos dejan de importar (lección de PES).
- **Tiro:** el mismo cono, más el efecto de la carrera, del balón en el aire y de rematar de primeras. Es lo que lleva los goles por tiro hacia 0,10–0,12.
- **Conducción:** toques más largos al sprintar y en giros cerrados (lección de Kick Off y Sensible Soccer; ya existe en parte). El control con el pecho o el muslo ya existe (U22).

### R3 — IA de partido (M–L)

- **Elección de pase por control del espacio** ("pitch control" barato: tiempo de intercepción en una rejilla de 16 × 10, ampliando `ai/intercept.js` y `ai/lanes.js`). Cada pase se puntúa como probabilidad de que llegue × valor de la zona.
  - Da sola una mezcla real de pases cortos y largos y una pérdida de balón por presión.
  - Lleva el acierto en el pase de la CPU de 0,91 a ~0,83.
- **Tiro según la calidad de la ocasión (xG):** la CPU tira si el xG supera un umbral que depende del rol, del marcador y del minuto. Reparte de forma realista los tiros dentro y fuera del área.
- **Bloque y presión:** el equipo se mueve como un bloque compacto (la gran mejora de FIFA 22 fue la forma colectiva). La presión salta con señales concretas (pase atrás, mal control, banda). La altura de la línea fija los fueras de juego (~3–4 por partido).
- **Comportamiento según el marcador y el minuto:**
  - el que gana se repliega y pierde tiempo;
  - el que pierde arriesga y juega en largo a partir del 70'.
  
  De aquí salen los goles al final y en rachas. Ya hay bandas de marcador y minuto desde U5.
- **Saques de banda:** cortos, largos y profundos. Nunca directos fuera (fallo corregido en U24).
- **Córners y faltas:** al primer palo, al segundo palo, en corto; barrera a 9,15 m y libres indirectos.

### R4 — Reglas, árbitro y partido (M)

- **Modelo de faltas** con agarrones, empujones, faltas tácticas en contraataques y choques en balones aéreos, además de las entradas. Objetivo: ~21–27 faltas por 90 min (escaladas en partes cortas). Ahora hay 5,5.
- **Ley de la ventaja** con revisión de ~3 s: si la ventaja no sirve, se pita la falta original.
- **Tarjetas** según la gravedad, la zona y la intención (falta táctica = amarilla; ocasión manifiesta = roja). **Rigor del árbitro** por liga y por árbitro, del muy permisivo al muy estricto (como FIFA).
- **Lesiones durante el partido** a ritmo real: ~0,45 lesiones con baja por equipo y partido, con un tipo y unos días de baja.
- **Cambios de la CPU** con tiempos reales: el primero hacia el 57–60', la media hacia el 70', y antes si va perdiendo. Se respeta el límite de cambios de cada época.
- **Añadido** calculado a partir de goles, cambios, lesiones y tarjetas.

### R5 — Jugadores (S–M)

- **Cansancio que afecta a las decisiones y a la técnica:** al final, ~20 % menos carrera intensa y más errores. Hoy el cansancio solo resta velocidad y entrada.
- **Forma semanal con 5 flechas** (estilo PES), de ±5 a 10 % en todo, visible en la plantilla. Hoy la forma solo existe en la copa.
- **Atributos ocultos:** regularidad (variación de un partido a otro), partidos grandes, propensión a lesiones y profesionalidad (desarrollo). Se generan con los datos de 1990.
- **0–2 rasgos por jugador** (como los PlayStyles de FC o las habilidades especiales de PES): saque largo, tiro potente, colocado, regate, robador, portero que sale, organizador. Cuestan poco y hacen a los jugadores distintos.

### R6 — Mánager realista (M–L)

- **Cansancio, carga de partidos y lesiones para todos los clubes,** no solo en la copa, con el ritmo de lesiones real y la recuperación por tipo. Las rotaciones pasan a ser necesarias.
- **Entrenamiento:** intensidad semanal (forma física frente a riesgo de lesión y frescura) y un atributo a mejorar por jugador. Alimenta la progresión, que ya depende de la edad, el potencial y los minutos.
- **Ojeadores con atributos ocultos** (estilo CM 01/02): los jugadores desconocidos muestran rangos hasta que se les ojea, y un buen ojeador los estrecha. Hoy el mercado enseña los valores reales.
- **Moral y minutos:**
  - la moral depende de las victorias, de los minutos frente al estatus y de las renovaciones;
  - con la moral baja, el jugador pide el traspaso y rinde un poco menos.
- **Informe del rival** (formación, estilo, jugadores clave) e **instrucciones durante el partido** (mentalidad y gritos). Se aplican igual al partido jugado y al simulado.
- **Calibrar el partido simulado** con los mismos objetivos:
  - corrección Dixon–Coles para los resultados cortos (0-0, 1-1);
  - ventaja de local de +0,25;
  - goles según la época.
  
  Hoy el simulado da 2,45 goles y el jugado 2,4; tienen que medirse igual.
- **Mundo vivo:** la CPU cambia de entrenadores (y sus clubes de táctica) y llegan ofertas de trabajo según los resultados (SWOS). Las ofertas ya estaban pendientes como M6.
- **Bajo para el realismo:** ruedas de prensa y redes sociales. Aportan ambiente, no realismo.

## 4. Orden recomendado y rondas

| Ronda | Contenido | Puerta |
|---|---|---|
| U24 | Lo ya pedido: línea de pase exacta, banda nunca fuera, marcador fijo, pase A más rápido, B libre con línea, controles en el mánager y botones del mando | Tests + sondas de pase |
| U25 | **R0** sonda de realismo + academias; decisiones D1–D5 | Informe de la línea base |
| U26–U27 | **R1** modo SIMULACIÓN, campo real, velocidades y reanudaciones | Balón en juego, distancias y velocidades |
| U28–U29 | **R2** conos de error, ayudas, tiro | Acierto en el pase, goles por tiro, tiros a puerta |
| U30–U32 | **R3** IA de pase, tiro, bloque y marcador | Balones largos, fueras de juego, minuto de los goles |
| U33 | **R4** faltas, ventaja, tarjetas, lesiones, cambios | Faltas, faltas por amarilla, lesiones |
| U34 | **R5** cansancio, forma, atributos ocultos, rasgos | Final de partido, variación entre partidos |
| U35+ | **R6** mánager | Lesiones y rotaciones en la temporada, partido simulado = jugado |

Cada ronda acaba con su entrada en el CHANGELOG, sus DECISIONS, el bloque de STATUS y, si el dueño lo aprueba, el despliegue.

## 5. Riesgos

- **El juego será más lento y "más difícil".** Con menos goles, más faltas y más errores, el modo arcade puede dejar de gustar. Mitigación: modo SIMULACIÓN frente a modo ARCADE (los valores actuales) como opción de partida, en lugar de sustituirlo.
- **Red:**
  - el campo real cambia la escala del códec, que está atado a PITCH_SCALE_MAX 1,5;
  - las partes largas alargan los partidos online;
  - cada estado nuevo (forma, rasgos) va en el hash y en el FULL.
- **Rendimiento:** el control del espacio en la rejilla tiene que caber en el presupuesto de la IA (~0,02 ms por tick hoy). Se calcula escalonado: cada equipo cada 4 ticks.
- **Datos:** los atributos ocultos y los rasgos de los jugadores de 1990 se generan, no son reales. Hay que mantener coherente la regla de los nombres alterados (D-CUP-1).
