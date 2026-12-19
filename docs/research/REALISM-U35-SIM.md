# U35 — faltas y puerta casi cumplida (R10)

Elección del dueño: «Lo recomendado» = P27 A, P28 B (esperar), P29 A.
Datos: `docs/tracking/rounds/U35/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Las pruebas intermedias se hicieron con 32–64 partidos de 2 × 10 min.

## P27 A: qué faltas son (hecho)
La sonda ahora separa las faltas de pie por tipo y por tercio del campo:
- carga de frente, de lado o por detrás;
- agarrón;
- disputa de la recepción.

**Resultado: el 81 % de las faltas eran agarrones de la CPU.**
- Un defensor superado, al lado o por detrás del conductor y en su propio campo, le agarra.
- La tirada se hace cada 0,1 s. A ritmo real, con regates más largos, saltaba casi siempre.

**Cambio (solo en SIMULACIÓN):**
- La probabilidad de agarrón (fácil, normal, difícil) pasa de 0,05 / 0,08 / 0,09 a 0,02 / 0,03 / 0,035.
- El defensor superado acompaña al regateador en vez de agarrarle.
- En 32 partidos de 2 × 10 min, las faltas bajan de 9,7 a 5,0 por cada 20 minutos.

## P29 A: puntería (medida, sin cambios)
- **Pase más preciso** (error 3° → 2°): los pases completados siguen en 0,77. Los pases no fallan por puntería, sino porque un rival llega antes al receptor.
- **Más error en el tiro y un portero menos seguro:** los tiros a puerta solo bajan de 0,43 a 0,41–0,43, y los goles por intento suben a 0,11–0,13.
- **Modelo de líneas de pase más prudente** (receptor disputado, probabilidad base o alcance del rival): los pases completados bajan a 0,74–0,75.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U34 | U35 | Real |
|---|---|---|---|
| Goles | 3,35 | **3,05** | 2,6–2,9 |
| Intentos | 29,3 | 27,5 | 25–30 |
| Goles por intento | 0,106 | 0,100 | 0,09–0,13 |
| Faltas | 40 | **24,6** | 21–30 |
| Faltas por amarilla | 12,0 | 9,1 | 4,5–7,5 |
| Amarillas | 3,3 | 2,7 | 3–5 |
| Rojas | 0,15 | 0,10 | ~0,1–0,2 |
| Penaltis | 0,95 | **0,45** | ~0,3 |
| Goles a balón parado | 55 % | 50 % | 15–30 % |
| Pases por minuto real | 12,0 | 12,5 | ~10 |
| Pases completados | 0,77 | 0,76 | 0,78–0,86 |
| Saques de banda | 82 | 88 | 35–45 |
| Córneres | 8,6 | 9,3 | ~10 |
| Balón en juego (min) | 67 | 71 | 55–59 |

- **Puerta de realismo: 2/8.** Tiros a puerta (0,41), paradas (0,79) y pases completados (0,76) se quedan cerca.
- **Lo bueno:**
  - faltas, intentos, goles por intento, rojas y córneres ya están en banda;
  - los goles se acercan (3,05);
  - los penaltis bajan a la mitad (0,45).
- **Sigue mal:**
  - Saques de banda (88).
  - Balón largo (5 %).
  - Goles a balón parado (50 %): el juego abierto marca poco.
  - Balón en juego: 71 min, porque hay menos faltas y por tanto menos parones.

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U36 (R11), a elegir
- **P28, saques de banda (88) y balón largo (5 %):**
  - A (recomendada): medir por qué sale el balón por la banda (despeje, conducción, pase desviado) y corregir la causa principal en SIMULACIÓN. Por ejemplo, la conducción pegada a la banda o el despeje sin dirección.
  - B: dejarlo.
- **P30, juego abierto (los goles a balón parado son el 50 %):**
  - A (recomendada): medir cómo acaban las jugadas que llegan al área (entradas ~50 por partido) y por qué marcan tan poco.
  - B: esperar a P28.
- **P31, balón en juego (71 min):**
  - A: más tiempo en reanudaciones de SIMULACIÓN (saques de banda y de puerta).
  - B (recomendada): esperar, porque bajará solo si hay menos saques de banda.
