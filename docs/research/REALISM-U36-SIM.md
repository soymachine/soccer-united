# U36 — saques de banda y juego abierto (R11)

Elección del dueño: «Lo recomendado» = P28 A, P30 A, P31 B (esperar).
Datos: `docs/tracking/rounds/U36/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Las pruebas intermedias se hicieron con 32–64 partidos de 2 × 10 min.

## P28 A: por qué sale el balón por la banda (hecho)
La sonda ahora desglosa el «balón suelto» que sale fuera: cuánto hacía que alguien lo tenía, si hubo una entrada y de quién era.

- **La causa principal:** el equipo que ataca tenía el balón menos de 1 s antes, sin pase ni entrada, y el balón se iba fuera.
- **El origen:** una regla del motor dice que, si el conductor gira más de 135° yendo a más del 70 % de su velocidad, pierde el balón y este sigue a 1,4 veces su velocidad. A ritmo real, la CPU gira así a menudo cerca de la banda.
- **Comprobado:**
  - quitar los regates especiales no cambia nada;
  - alargar la distancia de control tampoco;
  - endurecer esa regla de giro (`loseReverse_deg`) reduce los saques de banda a casi la mitad.

**Cambio (solo en SIMULACIÓN):** solo se pierde el balón con un giro completo, de más de 175°.
- En 64 partidos de 2 × 10 min, los saques de banda bajan de 19 a 12 por cada 20 minutos.
- Las posesiones bajan de 130 a 104.

## P30 A: cómo acaban las llegadas al área (medido)
La sonda anota cómo termina cada entrada en el área: tiro, falta, fuera, fuera de juego o pérdida.

En un partido de 90 minutos hay unas 44 entradas:

| Cómo acaban | Por partido |
|---|---|
| Robo al conductor | 16 |
| Pase perdido | 11 |
| Balón suelto perdido | 4 |
| Control fallido | 2 |
| **Tiro o remate** | **7** |
| Falta o penalti a favor | 1,2 |
| Fuera, fuera de juego, otros | 3 |

- **Solo el 16 % de las llegadas acaba en tiro.** La CPU espera dentro del área a tener el 70 % de la portería libre y se la quitan.
- **Gol por distancia (juego abierto):**
  - más de 16 m: 11–13 % (real ~5 %); los tiros con efecto marcan el 13 % y los rectos el 6,5 %;
  - de 6 a 11 m: 30–40 % (real ~20 %).
- **Cambio:** menos tiros con efecto en SIMULACIÓN (probabilidad 0,4 → 0,12).

**Probado y no aplicado:**
- **Tirar sin esperar dentro de 9–11 m:** los goles a balón parado entran en banda (19–29 %), pero el total sube a ~5 goles por partido, porque esos tiros cercanos marcan demasiado. Más error en el tiro o un portero más fuerte no lo corrigieron.
- **El mismo cambio a 7 m:** 3,7 goles en la prueba de 90 min.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U35 | U36 | Real |
|---|---|---|---|
| Goles | 3,05 | 3,33 | 2,6–2,9 |
| Intentos | 27,5 | 28,9 | 25–30 |
| Goles por intento | 0,100 | 0,111 | 0,09–0,13 |
| **Saques de banda** | 88 | **55** | 35–45 |
| Córneres | 9,3 | 6,6 | ~10 |
| Posesiones | 557 | 454 | — |
| Goles a balón parado | 50 % | 40 % | 15–30 % |
| Penaltis | 0,45 | 0,75 | ~0,3 |
| Faltas | 24,6 | 24,3 | 21–30 |
| Faltas por amarilla | 9,1 | 8,0 | 4,5–7,5 |
| Pases completados | 0,76 | 0,76 | 0,78–0,86 |
| Pases por minuto real | 12,5 | 12,5 | ~10 |
| Balón en juego (min) | 71 | 73 | 55–59 |

- **Puerta de realismo: 2/8.** Faltas por amarilla (8,0) y paradas (0,79) quedan cerca.
- **Lo bueno:**
  - los saques de banda bajan un 37 %;
  - el balón cambia menos de manos;
  - los goles a balón parado bajan del 50 % al 40 %.
- **Sigue mal:**
  - Los goles suben un poco (3,3): con menos pérdidas hay más ataques.
  - Penaltis 0,75.
  - Córneres 6,6.
  - Balón en juego 73 min.

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U37 (R12), a elegir
- **P32, remate cercano (6–11 m marca el 30–40 %; real ~20 %):**
  - A (recomendada): medir por qué marcan tanto (dónde va el balón, posición y estirada del portero, defensor cerca). Con eso, la CPU podría tirar sin esperar dentro del área sin disparar los goles.
  - B: dejarlo.
- **P33, robos en el área (16 por partido):**
  - A: que el conductor en el área pase o tire antes si le presionan.
  - B (recomendada): esperar a P32, porque las dos cosas van juntas.
- **P31, balón en juego (73 min):**
  - A (recomendada): reanudaciones más lentas en SIMULACIÓN (saques de banda, de puerta y faltas), como en el fútbol real.
  - B: esperar.
