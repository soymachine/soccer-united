# U46 — intentos y paradas (R21)

Elección del dueño: «Sigue lo recomendado» = P52 A (menos intentos de poca probabilidad), P53 A (esperar con las amarillas).
Datos: `docs/tracking/rounds/U46/realism-sim.md/.json` (80 partidos CPU contra CPU, 2 × 45 min reales)
y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 64 partidos de 2 × 10 min (semilla 401) y 40 de 2 × 45 min (semilla 501).

## P52 A: qué intentos sobran
Repasé los 80 partidos de U45, intento por intento:
- **20 de los 32 intentos por partido eran cabezazos.** Marcaban alrededor del 1 %. En el fútbol real los cabezazos son un 15–25 % de los intentos y marcan cerca del 10 %.
- **10 de esos cabezazos se daban a 12 m o más de la portería.** Marcaban 0,04 goles por partido y solo iban a puerta un 20 % de las veces.

| Cabezazos (por partido) | Veces | Goles | A puerta |
|---|---|---|---|
| a menos de 9 m | 5,5 | 0,38 | 55–97 % |
| de 9 a 12 m | 4,5 | 0,06 | ~40 % |
| de 12 m o más | 10,2 | 0,04 | ~20 % |

**La causa.** Más allá de 10 m, la CPU cabeceaba el balón recto hacia delante. Dentro del área, esa línea pasa por la portería, así que contaba como intento: un intento flojo que el portero siempre tenía. Además alargaba las cadenas de cabezazos en el área.

**El cambio (solo SIMULACIÓN):**
- dentro del área rival, a 15 m o más de la portería, el cabezazo ya no va recto;
- va al compañero más libre a menos de 12 m, siempre que su rival más cercano esté a más de 2,5 m;
- si no hay ninguno, lo abre 40° hacia su banda;
- no hay ningún sorteo aleatorio nuevo, así que ARCADE no cambia.

Variantes probadas (40 partidos de 90 minutos):

| Variante | Intentos | Goles | Tiros a puerta por intento | Paradas por tiro a puerta |
|---|---|---|---|---|
| U45 | 31,2 | 3,05 | 0,43 | 0,80 |
| todo cabezazo en el área a más de 10 m | 19,8 | 2,90 | 0,54 | 0,77 |
| cabezazo a puerta hasta 13 m, el resto se pasa | 23,6 | 3,23 | 0,58 | 0,80 |
| solo a partir de 13 m | 23,0 | 2,78 | 0,49 | 0,79 |
| **solo a partir de 15 m (elegida)** | **27,2** | 2,88 | 0,43 | 0,78 |

Las variantes más fuertes dejan muy pocos intentos, y casi todos los que quedan van a puerta. Por eso elegí la de 15 m.

## SIMULACIÓN, partido de 90 minutos reales (80 partidos)
| Medida | U45 | U46 | Real |
|---|---|---|---|
| Intentos | 32,1 | **29,1** | 25–30 |
| Cabezazos | 20,2 | 16,9 | ~5–7 |
| Goles | 2,76 | 3,03 | 2,6–2,9 |
| Goles por intento | 0,080 | **0,099** | 0,09–0,13 |
| Tiros a puerta por intento | 0,41 | 0,45 | 0,30–0,40 |
| Paradas por tiro a puerta | 0,817 | 0,80 | 0,65–0,75 |
| Proporción de goles a balón parado | 0,258 | 0,31 | 0,15–0,30 |
| Pases completados | 0,783 | 0,785 | 0,78–0,86 |
| Córneres | 10,7 | 10,8 | 9,5–10,6 |
| Faltas por amarilla | 7,7 | 8,8 | 4,5–7,5 |

- **Puerta de realismo: 4/8.**
  - Entran los goles por intento.
  - Se sale la proporción de goles a balón parado, por poco y con ruido: los goles de falta siguen en 0,2 por partido.
- **Los intentos entran en la banda real.**
- **Las paradas casi no cambian.** Los cabezazos que quité eran sobre todo tiros fuera, así que sube la proporción de tiros a puerta.
  - Lo que queda es que el portero para demasiado los tiros a puerta: 14,6 a puerta frente a 8–10 reales, y para el 80 %.
  - Hay muchos remates a puerta flojos o centrados.
- **P53 A (esperar):** las faltas por amarilla (8,8) se mueven entre 7,7 y 8,8 por ruido.

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios: la clave nueva solo existe en el ajuste de SIMULACIÓN.

## Siguiente (U47), opciones
- **P54, tiros a puerta y paradas** (14,6 a puerta, paradas 0,80).
  - A: medir dónde van los tiros a puerta (velocidad, distancia al portero, colocación). En SIMULACIÓN, que los remates de la CPU vayan más a las esquinas: más goles y más fuera, menos al portero.
  - B: que el portero de SIMULACIÓN pare algo menos los tiros colocados.
- **P55, goles (3,03):**
  - A: esperar a que P54 los ajuste.
  - B: bajar algo los cabezazos cercanos que entran.
