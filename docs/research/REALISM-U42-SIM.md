# U42 — bloqueos y saques de banda (R17)

Elección del dueño: «Lo recomendado U42» = P43 A, P44 A, P41 B (esperar).
Datos: `docs/tracking/rounds/U42/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 8–64 partidos de 2 × 10 min.

## P43 A: bloqueos de verdad
Se programó, solo en SIMULACIÓN, un bloqueo nuevo: cuando un tiro raso pasa al alcance de la pierna de un defensor, este tiene una probabilidad de bloquearlo. El balón sale a córner o vuelve al campo más lento.

- **Pocas ocasiones:** con 1,2 m de alcance hay 1,5 ocasiones por partido de 20 minutos, y con 2,5 m, 2,4. Más de la mitad de los intentos son cabezazos, por encima de la pierna.
- **Con 2,2 m y un 60 % de bloqueo:**
  - los tiros que rebotan en un defensor y salen a córner pasan de 0,02 a 0,17 por partido;
  - pero los desvíos del portero a córner bajan de 0,20 a 0,09, porque son los mismos tiros, que ya no le llegan;
  - los córneres no cambian;
  - los goles por intento bajan de 0,088 a 0,07, por debajo de la banda real.
- **No se incluye**; el código se ha retirado.
- En el fútbol real, la mayoría de los córneres salen de despejes de defensas a centros y balones al área. Es la siguiente propuesta (P45).

## P44 A: saques de banda
La sonda clasifica cada saque de banda por cómo salió el balón.

- De U40 a U41, los **despejes de la CPU directamente a la banda** subieron de 8,4 a 12,2 por partido. Al ser más arriesgado el balón largo, la CPU despeja más.
- La CPU despejaba con un ángulo de 20–45° hacia la banda más cercana.
- **Cambio (solo SIMULACIÓN):** el despeje sale a 5–20° de la línea recta hacia arriba. ARCADE mantiene 20–45° con el mismo número aleatorio.

| Variante (64 partidos de 20 min) | Despejes a la banda | Saques de banda |
|---|---|---|
| 20–45° | 2,27 | 10,3 |
| **5–20°** | **0,61** | **8,7** |
| 0–10° | 0,13 | 8,0 |

- La proporción de balones largos no cambia (0,048). Los despejes no cuentan como pases. Queda pendiente.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U41 | U42 | Real |
|---|---|---|---|
| Saques de banda | 51,4 | **38,8** | 35–45 |
| Pases completados | 0,807 | 0,808 | 0,78–0,86 |
| Goles | 2,58 | 2,98 | 2,6–2,9 |
| Intentos | 28,0 | 30,6 | 25–30 |
| Goles por intento | 0,084 | 0,094 | 0,09–0,13 |
| Tiros a puerta por intento | 0,37 | 0,39 | 0,30–0,40 |
| Pases | 860 | 866 | 850–945 |
| Córneres | 6,0 | 5,9 | 9,5–10,6 |
| Proporción de balones largos | 0,048 | 0,048 | 0,08–0,16 |

- **Los saques de banda entran en la banda real.**
- **Puerta de realismo: 3/8.** Pasan goles por intento, tiros a puerta y pases completados. El balón parado (0,31) se queda justo fuera.
- Los goles (2,98) suben algo, en parte por ruido. Con 40 partidos el error típico es de unos 0,25.

## ARCADE
- Sin cambios: 1,275 goles por partido y puerta 6/8.

## Propuestas para U43 (R18), a elegir
- **P45, córneres (5,9, el real es 9,5–10,6):**
  - A (recomendada): en SIMULACIÓN, un defensor que despeja un centro o un balón al área bajo presión lo manda más a menudo por la línea de fondo, como en el fútbol real.
  - B: esperar.
- **P46, balones largos (0,048, el real es 0,08–0,16):**
  - A (recomendada): medir qué pases cuenta la sonda como largos y si la CPU necesita un cambio de juego a la banda contraria más seguro.
  - B: esperar.
- **P47, faltas por amarilla (8,8, el real es 4,5–7,5):**
  - A: medir qué faltas no se castigan con tarjeta y ajustar la severidad.
  - B (recomendada): esperar.
