# U52 — tiros a puerta, centros y amarillas (R27)

Elección del dueño: «P63 A y P64 A».
- P63 A: menos tiros a puerta: medir de dónde sobran y que la CPU centre o remate de cabeza algo peor.
- P64 A: más amarillas en faltas tácticas y entradas por detrás.

Datos: `docs/tracking/rounds/U52/realism-sim.md/.json` (120 partidos CPU contra CPU, 2 × 45 min reales)
y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 40 partidos de 2 × 45 min (semilla 501).

## P63 A: de dónde sobran los tiros a puerta
Datos de U51 (120 partidos):
- **Cabezazos:** eran unos 5 de los 9,8 intentos a puerta por partido (real ~1,5–2), salidos de 16 cabezazos por partido (real ~5).
- **Su origen:** los centros. La CPU centra demasiado y remata de cabeza con demasiada puntería.

**Cambio (solo SIMULACIÓN):**
- el valor de centrar por cada compañero en el área baja de 0,04 a 0,03: la CPU centra menos;
- el error de puntería del cabezazo sube de 14° a 20°. En ARCADE sigue en 4°.

## P64 A: amarillas
- **La causa:** la amarilla «táctica» (cortar un ataque prometedor) se daba con una probabilidad de `spaP` × el factor del árbitro. En SIMULACIÓN ese factor es 0,07–0,12, así que solo se amonestaba el ~9 % de esas faltas: 0,27 amarillas tácticas por partido.
- **Cambio (solo SIMULACIÓN):** `spaP` sube de 1 a 4. Es el mismo sorteo aleatorio; en ARCADE sigue en 1.
- **No hice la segunda parte del P64 A** (más amarillas en entradas por detrás). Con las tácticas bastó para entrar en la banda real.

## Variantes probadas (40 partidos de 90 minutos)
| Variante | Goles | Tiros a puerta | Cabezazos | Intentos | Amarillas | Faltas por amarilla |
|---|---|---|---|---|---|---|
| U51 | 2,98 | 11,1 | 16,4 | 26,8 | 2,75 | 8,35 |
| centros 0,03 + tácticas ×4 | 2,73 | 10,95 | 14,9 | 26,2 | 3,68 | 6,25 |
| centros 0,02 + error 20° + tácticas ×4 | 3,00 | 10,0 | 11,8 | 23,1 | 3,8 | 6,43 |
| **centros 0,03 + error 20° + tácticas ×4 (elegida)** | 2,93 | 10,8 | 13,3 | 24,3 | 3,88 | 6,14 |

La variante con 0,02 dejaba muy pocos intentos (23) y córneres (8,8).

## SIMULACIÓN, partido de 90 minutos reales (120 partidos)
| Medida | U51 | U52 | Real |
|---|---|---|---|
| Faltas por amarilla | 8,9 | **5,9** | 4,5–7,5 |
| Amarillas (tácticas) | 2,6 (0,3) | **3,9 (1,55)** | 3–5 |
| Cabezazos (a puerta) | 16 (5,0) | 14,6 (4,8) | ~5 |
| Tiros a puerta (recuento del simulador) | 11,4 | 11,0 | 8–10 |
| Intentos a puerta (recuento de la sonda) | 9,8 | 9,4 | 8–10 |
| Intentos | 27,2 | 25,2 | 25–30 |
| Goles | 3,11 | 2,96 | 2,6–2,9 |
| Goles por intento | 0,110 | 0,110 | 0,09–0,13 |
| Paradas por tiro a puerta | 0,736 | 0,742 | 0,65–0,75 |
| Proporción de goles a balón parado | 0,284 | 0,268 | 0,15–0,30 |
| Córneres | 9,55 | 9,46 | 9,5–10,6 |
| Penaltis | 0,40 | 0,375 | ~0,28 |

- **Puerta de realismo: 8/8 por primera vez en toda la serie, con 120 partidos.** Pasan las ocho medidas:
  - goles por intento;
  - tiros a puerta por intento;
  - paradas;
  - pases completados;
  - balones largos;
  - faltas por amarilla;
  - proporción de goles a balón parado;
  - más goles al final del partido.
- **Quedan un poco fuera:**
  - goles: 2,96, frente a 2,6–2,9;
  - córneres: 9,46, frente a 9,5–10,6;
  - cabezazos: siguen siendo muchos, 14,6 por partido frente a ~5.

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios.

## Siguiente (U53), opciones
- **P65, cabezazos (14,6, real ~5):**
  - A: medir de qué balones salen (centros, rechaces, balones largos, córneres). Que en SIMULACIÓN el atacante controle el balón con el pecho o el pie cuando no hay rival encima, en vez de rematar de cabeza.
  - B: esperar: la puerta ya está en 8/8.
- **P66, siguiente paso del proyecto:**
  - A: revisar la SIMULACIÓN a la vista, en partidos reales en el navegador, para detectar lo que las cifras no ven (posiciones, ritmo, animaciones).
  - B: seguir solo con cifras.
