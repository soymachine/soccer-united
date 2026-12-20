# U51 — paradas y córneres (R26)

Elección del dueño: «P61 A y P62 A».
- P61 A: que el portero llegue peor a los cabezazos y a los tiros colocados.
- P62 A: medir de dónde salen los córneres y ajustar.

Datos: `docs/tracking/rounds/U51/realism-sim.md/.json` (120 partidos CPU contra CPU, 2 × 45 min reales)
y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 40 partidos de 2 × 45 min (semilla 501).

## P61 A: por qué el portero lo paraba casi todo
- Cuando el balón pasa al alcance del portero, puede escaparse por la punta de sus dedos.
- La probabilidad de que se escape crece con la velocidad del balón, medida respecto a 30 m/s.
- Un cabezazo va a unos 17 m/s, así que casi nunca se escapaba. Por eso el portero paraba el 81–98 % de los cabezazos a puerta.

**Cambio (solo SIMULACIÓN):**
- la velocidad de referencia baja de 30 a 25 m/s;
- un balón lento se le escapa algo más a menudo;
- es el mismo sorteo aleatorio, así que ARCADE no cambia.

**Probado y descartado:** que el portero reaccione más tarde ante un cabezazo. No cambió nada (paradas 0,745 → 0,74).

## P62 A: de dónde salen los córneres
U50 daba 8,7 córneres por partido (banda real 9,5–10,6):

| Origen | Córneres por partido |
|---|---|
| Un defensor cabecea un centro por la línea de fondo | 2,9 |
| Toque o despeje del portero (sobre todo paradas a cabezazos y tiros) | 1,8 |
| Desvíos de centros, remates y pases | 2,5 |
| Pases o despejes de defensores | 0,8 |
| Balón suelto | 0,6 |

**Cambio (solo SIMULACIÓN):**
- cuando el portero no puede blocar el balón y lo despeja con la mano, ahora lo manda fuera a córner el 70 % de las veces (antes el 60 %);
- así hay más córneres y menos rechaces dentro del área.

Variantes probadas (40 partidos de 90 minutos):

| Variante | Goles | Paradas por tiro a puerta | Córneres |
|---|---|---|---|
| U50 | 2,85 | 0,745 | 11,5 |
| referencia 20 m/s | 3,45 | 0,696 | — |
| referencia 25 m/s | 3,23 | 0,721 | 10,9 |
| referencia 25 m/s y a córner el 85 % | 2,65 | 0,758 | 12,1 |
| **referencia 25 m/s y a córner el 70 % (elegida)** | 2,98 | 0,737 | 11,0 |

## SIMULACIÓN, partido de 90 minutos reales (120 partidos)
| Medida | U50 | U51 | Real |
|---|---|---|---|
| Paradas por tiro a puerta | 0,772 | **0,736** | 0,65–0,75 |
| Córneres | 8,7 | **9,55** | 9,5–10,6 |
| Goles | 2,66 | 3,11 | 2,6–2,9 |
| Goles por intento | 0,097 | 0,110 | 0,09–0,13 |
| Intentos | 26,0 | 27,2 | 25–30 |
| Tiros a puerta | 11,2 | 11,4 | 8–10 |
| Tiros a puerta por intento | 0,366 | 0,36 | 0,30–0,40 |
| Proporción de goles a balón parado | 0,279 | 0,284 | 0,15–0,30 |
| Penaltis | 0,41 | 0,40 | ~0,28 |
| Faltas por amarilla | 8,9 | 8,9 | 4,5–7,5 |

- **Puerta de realismo: 7/8, la mejor de toda la serie.** Solo se sale el número de faltas por amarilla.
- **Los goles suben a 3,11**, por encima de la banda real.
  - Si el portero para menos, entran más.
  - La causa de fondo sigue siendo que hay demasiados tiros a puerta: 11,4 por partido, frente a 8–10 en el fútbol real.

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios.

## Siguiente (U52), opciones
- **P63, tiros a puerta (11,4) y goles (3,11):**
  - A: medir de dónde vienen los tiros a puerta que sobran (sobre todo cabezazos tras centro) y hacer que la CPU centre algo peor o remate peor de cabeza en SIMULACIÓN.
  - B: esperar.
- **P64, faltas por amarilla (8,9), el único punto que falla en la puerta:**
  - A: más amarillas en faltas tácticas, como cortar un contraataque, y en entradas por detrás en SIMULACIÓN.
  - B: esperar.
