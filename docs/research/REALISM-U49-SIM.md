# U49 — paradas y ruido de la medición (R24)

Elección del dueño: «P57 A y P58 A».
- P57 A: que el error de un tiro presionado vaya hacia fuera y no hacia el portero.
- P58 A: medición final con 120 partidos.

Datos: `docs/tracking/rounds/U49/realism-sim.md/.json` (**120** partidos CPU contra CPU, 2 × 45 min reales)
y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 40 partidos de 2 × 45 min (semilla 501).

## P57 A: el error del tiro presionado, hacia fuera
En U48, el error extra por presión podía desviar el tiro a cualquiera de los dos lados. La mitad de las veces lo apartaba de la esquina y lo llevaba hacia el portero.

**Cambio (solo SIMULACIÓN):**
- la parte del error que viene de la presión y apunta hacia dentro se gira hacia el palo al que se apunta;
- un tiro presionado se va fuera o sigue buscando la esquina, pero ya no se le regala al portero;
- es el mismo sorteo aleatorio, así que ARCADE no cambia.

| Variante (40 partidos de 90 minutos) | Goles | Tiros a puerta por intento | Paradas por tiro a puerta | Puerta |
|---|---|---|---|---|
| U48 | 2,78 | 0,405 | 0,766 | 3/8 |
| la mitad del error hacia dentro se gira | 3,03 | 0,40 | 0,75 | 6/8 |
| **todo el error hacia dentro se gira (elegida)** | 3,00 | 0,344 | 0,731 | 7/8 |

## P58 A: 120 partidos
- La medición final pasa a 120 partidos de 90 minutos, antes 80.
- **Ha servido.** Con 40 partidos la variante elegida daba puerta 7/8; con 120 da 4/8.
- La diferencia es ruido: con 40 partidos, los goles se mueven ±0,27 por partido y las paradas ±0,03.

## SIMULACIÓN, partido de 90 minutos reales (120 partidos)
| Medida | U48 (80) | U49 (120) | Real |
|---|---|---|---|
| Goles | 2,95 | **2,79** | 2,6–2,9 |
| Goles por intento | 0,111 | 0,102 | 0,09–0,13 |
| Intentos | 25,7 | 26,0 | 25–30 |
| Tiros a puerta | 12,0 | 11,5 | 8–10 |
| Tiros a puerta por intento | 0,407 | **0,378** | 0,30–0,40 |
| Paradas por tiro a puerta | 0,771 | 0,767 | 0,65–0,75 |
| Goles de penalti | 0,43 | **0,52** | ~0,25 |
| Goles de falta / córner | 0,26 / 0,19 | 0,22 / 0,22 | ~0,1–0,15 / 0,2–0,25 |
| Proporción de goles a balón parado | 0,305 | 0,34 | 0,15–0,30 |
| Córneres | 9,5 | 8,9 | 9,5–10,6 |
| Faltas por amarilla | 8,8 | 8,7 | 4,5–7,5 |

- **Puerta de realismo: 4/8.**
  - Entran los tiros a puerta por intento, y los goles quedan dentro de la banda real.
  - Las paradas no bajan (0,767). Los tiros presionados ya casi no van al portero, pero los demás tiros a puerta se paran igual. El exceso de paradas, por tanto, no venía de los tiros presionados.
- **Lo que más se sale ahora:**
  - **penaltis:** 0,52 goles por partido, el doble de lo real. Por eso la proporción de goles a balón parado es 0,34;
  - **córneres:** 8,9, un poco por debajo. Hay menos tiros desviados.

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios.

## Siguiente (U50), opciones
- **P59, penaltis (0,52 goles por partido, unos 0,7 penaltis):**
  - A: medir qué faltas en el área los provocan (entrada, carga, mano, en un balón aéreo) y bajar en SIMULACIÓN la que sobre.
  - B: esperar.
- **P60, paradas (0,77):**
  - A: medir qué tiros a puerta para el portero (distancia, altura, velocidad, a qué distancia de él) para saber si para demasiado los tiros colocados.
  - B: que el portero de SIMULACIÓN pare algo menos los tiros que van lejos de su cuerpo.
