# U40 — el pasador CPU evita los pases que se pueden cortar (R15)

Elección del dueño: «Sí» a lo recomendado = P40 A, P41 B (esperar), P38 B (esperar).
Datos: `docs/tracking/rounds/U40/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 64 partidos de 2 × 10 min (semilla 301).

## P40 A: pases cortados antes del receptor
La CPU elige cada pase según una probabilidad de éxito (`ai/lanes.js`). Para cada punto del recorrido del balón compara cuándo llegaría un rival con cuándo llegaría el balón. Un rival solo «corta» el pase si además llega antes que el receptor, por un margen (`contest_s`).

Variantes probadas (solo SIMULACIÓN):

| Variante | Pases completados | Pases ganados por el rival (20 min) | Pases por minuto |
|---|---|---|---|
| Actual (margen -0,05 s) | 0,752 | 17,9 | 10,8 |
| Rival sin tiempo de reacción | 0,722 | 10,6 | 9,2 |
| Margen -0,2 s | 0,761 | — | 10,2 |
| **Margen -0,3 s** | **0,772** | **11,7** | **9,8** |
| Margen -0,5 s | 0,761 | — | 9,1 |
| Probabilidad base más baja | 0,722 | 10,3 | 8,3 |
| Balón más lento en el modelo | 0,735 | 14,8 | 10,0 |

**Cambio (solo SIMULACIÓN):** `ai.lanes.contest_s` de -0,05 a -0,3. La CPU solo da un pase raso si el receptor llega claramente antes que el rival.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U39 | U40 | Real |
|---|---|---|---|
| Goles | 3,10 | **2,80** | 2,6–2,9 |
| Intentos | 30,0 | 29,4 | 25–30 |
| Pases | 982 | **889** | 850–945 |
| Pases completados | 0,758 | 0,760 | 0,78–0,86 |
| Pases rasos ganados por el rival | 93 | 66 | — |
| Goles por intento | 0,102 | 0,090 | 0,09–0,13 |
| Tiros a puerta por intento | 0,41 | 0,36 | 0,30–0,40 |
| Paradas por tiro a puerta | 0,782 | 0,776 | 0,65–0,75 |
| Faltas | 20,6 | 23,0 | 21–30 |
| Córneres | 6,8 | 5,8 | 9,5–10,6 |
| Proporción de goles a balón parado | 0,33 | 0,34 | 0,15–0,30 |

- **Goles y pases entran por primera vez en la banda real.**
- Los pases rasos ganados por el rival bajan casi un tercio (93 → 66).
- **Los pases completados apenas suben (0,760).** Hay menos pases rasos, así que pesan más los balones por alto que fallan:
  - pases elevados: unos 60 fallos por partido (34 los toca primero un rival, 26 los gana);
  - centros: unos 51 fallos.
- **Puerta de realismo: 3/8** (U39: 2/8). Pasan goles por intento, tiros a puerta y más goles al final.

## ARCADE
- Sin cambios: 1,275 goles por partido y puerta 6/8.

## Propuestas para U41 (R16), a elegir
- **P42, pases elevados que fallan (unos 60 por partido):**
  - A (recomendada): medir por qué fallan (receptor lejos, defensor debajo del balón, distancia) y aplicar al pase elevado de la CPU el mismo margen que al raso.
  - B: esperar.
- **P41, duelos junto al receptor:**
  - A: el receptor protege el balón o lo controla hacia el lado contrario al rival.
  - B (recomendada): esperar a P42.
- **P38, bloqueos y despejes (córneres 5,8):**
  - A (recomendada): los defensores se tiran a bloquear tiros y centros en el área, lo que también da más córneres.
  - B: esperar.
