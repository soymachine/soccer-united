# U47 — tiros a puerta y paradas (R22)

Elección del dueño: «Lo recomendado» = P54 A (dónde van los tiros a puerta, remates a las esquinas), P55 A (esperar con los goles).
Datos: `docs/tracking/rounds/U47/realism-sim.md/.json` (80 partidos CPU contra CPU, 2 × 45 min reales)
y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 64 partidos de 2 × 10 min (semilla 401) y 40 de 2 × 45 min (semilla 501).

## P54 A: dónde van los tiros a puerta
Repasé los 80 partidos de U46. Para cada tiro a puerta medí la distancia del balón al centro de la portería al cruzar la línea, y la distancia del portero a ese punto.

- **Los tiros con el pie ya iban a las esquinas.** 2,8 por partido cruzaban a 3 m o más del centro, con el portero a 3 m o más, y el 44 % acababa en gol.
- **Los cabezazos iban al centro.**
  - De 6,6 cabezazos a puerta por partido, 3,5 cruzaban a menos de 1 m del centro, justo donde está el portero.
  - Solo marcaban el 7 %.
  - La causa está en el código: el cabezazo a puerta apuntaba siempre al centro exacto de la portería.

**El cambio (solo SIMULACIÓN):**
- el cabezazo a puerta apunta al punto libre de la portería más alejado del portero, la misma regla que ya usaban los tiros;
- el error de puntería del cabezazo pasa de 4° a 14°, escalado por el atributo de cabeza (con cabeza 10 es exacto);
- en ARCADE el error sigue en 4° y el sorteo aleatorio es el mismo, así que nada cambia.

Variantes probadas (40 partidos de 90 minutos):

| Variante | Goles | Tiros a puerta por intento | Paradas por tiro a puerta | Puerta |
|---|---|---|---|---|
| U46 | 2,88 | 0,43 | 0,78 | 4/8 |
| apuntar al punto libre | 3,35 | 0,41 | 0,75 | 5/8 |
| a medio camino entre el centro y el punto libre | 3,48 | 0,42 | 0,75 | 5/8 |
| punto libre, error 8° | 3,28 | 0,44 | 0,75 | 4/8 |
| **punto libre, error 14° (elegida)** | 3,30 | 0,40 | 0,73 | **6/8** |

## SIMULACIÓN, partido de 90 minutos reales (80 partidos)
| Medida | U46 | U47 | Real |
|---|---|---|---|
| Tiros a puerta | 14,6 | **11,7** | 8–10 |
| Paradas por tiro a puerta | 0,80 | **0,73** | 0,65–0,75 |
| Tiros a puerta por intento | 0,45 | 0,41 | 0,30–0,40 |
| Intentos | 29,1 | 25,6 | 25–30 |
| Goles por intento | 0,099 | 0,126 | 0,09–0,13 |
| Goles | 3,03 | **3,36** | 2,6–2,9 |
| Cabezazos (a puerta / goles) | 16,9 (6,7 / 0,47) | 14,3 (4,4 / 0,64) | — |
| Proporción de goles a balón parado | 0,31 | 0,305 | 0,15–0,30 |
| Pases completados | 0,785 | 0,786 | 0,78–0,86 |
| Córneres | 10,8 | 9,2 | 9,5–10,6 |
| Faltas por amarilla | 8,8 | 8,2 | 4,5–7,5 |

- **Puerta de realismo: 5/8, la mejor de la serie.**
  - Entran las paradas.
  - Los tiros a puerta por intento quedan a un pelo de la banda (0,407).
- **Los cabezazos se parecen más a los reales.**
  - Ahora casi no van al centro: 0,8 a puerta por el centro, frente a 3,5 antes.
  - Marcan el 4,5 % (antes 2,8 %); el real es ~10 %.
- **Los goles suben a 3,36**, por encima de la banda real (2,6–2,9). Es el siguiente punto.
  - El portero ya para en una proporción real.
  - Sobran ocasiones claras: la CPU llega mucho al área (unas 39 entradas por partido).

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios.

## Siguiente (U48), opciones
- **P55, goles (3,36):**
  - A: medir de dónde salen los goles (juego abierto: tipo de remate, distancia, presión) y quitar en SIMULACIÓN la ocasión que sobre. Lo probable: remates en el área pequeña sin defensa cerca.
  - B: bajar un poco la calidad de los remates de la CPU dentro del área.
- **P56, faltas por amarilla (8,2):**
  - A: esperar.
  - B: algo más de amarillas en faltas tácticas (cortar un contraataque).
