# U48 — goles (R23)

Elección del dueño: «Lo recomendado U48» = P55 A (medir de dónde salen los goles y quitar la ocasión que sobra), P56 A (esperar con las amarillas).
Datos: `docs/tracking/rounds/U48/realism-sim.md/.json` (80 partidos CPU contra CPU, 2 × 45 min reales)
y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 40 partidos de 2 × 45 min (semilla 501).

## P55 A: de dónde salen los goles
U47 daba 3,36 goles por partido. Analicé los 80 partidos remate a remate:

| Origen (por partido) | Remates | Goles | Conversión |
|---|---|---|---|
| Tiros con el pie dentro del área, en juego abierto | 4,9 | **1,37** | 28 % (real ~12–15 %) |
| … de ellos, a menos de 9 m | 1,9 | 0,76 | ~40 % (real ~20–25 %) |
| Penaltis | 0,6 | 0,44 | 74 % |
| Cabezazos | 14,3 | 0,64 | 4,5 % |
| Tiros desde fuera del área | 3,0 | 0,13 | 4 % |
| Goles en propia | — | 0,14 | — |

- El exceso está en los **tiros con el pie dentro del área**.
- **La presión de un defensor no les afectaba.**
  - Con un defensor a 1–2 m marcaban el 31 %; con él a 2–4 m, el 26 %. En el fútbol real, un tiro presionado entra más o menos la mitad de veces.
  - En SIMULACIÓN la presión solo empezaba a contar con el defensor a menos de 2,5 m, y añadía como mucho 10° de error.

**El cambio (solo SIMULACIÓN):**
- la presión cuenta desde 4 m y añade hasta 22° de error al tiro de la CPU;
- es el mismo sorteo aleatorio que antes, así que ARCADE no cambia.

Variantes probadas (40 partidos de 90 minutos):

| Variante | Goles | Intentos | Paradas por tiro a puerta |
|---|---|---|---|
| U47 | 3,30 | 27,0 | 0,73 |
| presión hasta 16°, desde 4 m | 2,98 | 24,7 | 0,75 |
| **presión hasta 22°, desde 4 m (elegida)** | **2,78** | 24,8 | 0,77 |

## SIMULACIÓN, partido de 90 minutos reales (80 partidos)
| Medida | U47 | U48 | Real |
|---|---|---|---|
| Goles | 3,36 | **2,95** | 2,6–2,9 |
| Goles por intento | 0,126 | 0,111 | 0,09–0,13 |
| Intentos | 25,6 | 25,7 | 25–30 |
| Tiros a puerta | 11,7 | 12,0 | 8–10 |
| Tiros a puerta por intento | 0,407 | 0,407 | 0,30–0,40 |
| Paradas por tiro a puerta | 0,728 | **0,771** | 0,65–0,75 |
| Proporción de goles a balón parado | 0,305 | 0,305 | 0,15–0,30 |
| Pases completados | 0,786 | 0,784 | 0,78–0,86 |
| Córneres | 9,2 | 9,5 | 9,5–10,6 |
| Faltas por amarilla | 8,2 | 8,8 | 4,5–7,5 |

- **Los goles bajan de 3,36 a 2,95**, en el borde de la banda real.
- **A cambio, las paradas suben a 0,77 y se salen de la banda.** Un tiro presionado con más error también va más a menudo hacia el portero, no solo fuera.
- **Puerta de realismo: 3/8** (en U47, 5/8).
  - Las paradas se salen de verdad.
  - Otras dos se salen por ruido: goles al final del partido (79 frente a 80) y balón parado (0,305 frente a 0,30).
- **P56 A (esperar):** las faltas por amarilla se mueven entre 8,2 y 8,8.

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios.

## Siguiente (U49), opciones
- **P57, paradas (0,77):**
  - A: que el error del tiro presionado lo mande más fuera y no hacia el portero. Por ejemplo, la mitad del error siempre hacia el palo al que apunta.
  - B: que el portero de SIMULACIÓN llegue algo peor a los tiros presionados a media altura.
- **P58, ruido:**
  - A: subir la medición final a 120 partidos para separar el ruido de los cambios reales.
  - B: seguir con 80.
