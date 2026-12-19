# U33 — penaltis y ritmo (R8)

Elección del dueño: «Lo recomendado» = P22 A, P23 A, P24 B (esperar).
Datos: `docs/tracking/rounds/U33/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Las pruebas intermedias se hicieron con 32–64 partidos de 2 × 10 min (semilla 101).

## P22 A: menos penaltis (hecho)
- En U32, la mayoría de los penaltis eran cargas o agarrones al conductor dentro del área del defensor.
- Cambios, solo en SIMULACIÓN:
  - Las faltas de ese tipo dentro del área propia se multiplican por 0,15 (antes 0,4).
  - El robo torpe dentro del área que acaba en penalti baja del 10 % al 5 %.
- Con 64 partidos de 2 × 10 min, los penaltis bajan de 0,39 a 0,20 por partido. Las rojas por ocasión manifiesta de gol bajan a un tercio.

## P23 A: ritmo (no se cambió)
Nada de lo probado baja el ritmo sin estropear otra cosa:
- **Esperar más con el balón cuando no te presionan** (decidir cada 2–2,5 s, controlar 4,5–5 s): sigue en ~15,5 pases por minuto. Los pases salen del conductor presionado, el cambio de U32.
- **Que el presionado decida algo más despacio** (cada 0,5–0,75 s): vuelven los robos (38–48 por cada 20 minutos, antes ~31) y suben las faltas.
- **Encarecer el pase** (0,08–0,1): el ritmo baja a 11,5–13,4 pases por minuto. Pero los pases completados caen a 0,64–0,67, las faltas suben un 40–90 % (más regates, más contactos) y los goles por intento caen a 0,08–0,11.
- **Más miedo a perder el balón** (×3,5): sin efecto.

Por eso la tabla sigue en 15,5 pases por minuto. El ritmo y los pases completados van juntos: lo que falla es la calidad del pase. Ver P25.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U32 | U33 | Real |
|---|---|---|---|
| Goles | 3,95 | **3,08** | 2,6–2,9 |
| Intentos | 27,4 | 27,4 | 25–30 |
| Goles por intento | 0,134 | 0,102 | 0,09–0,13 |
| Paradas por tiro a puerta | 0,76 | 0,82 | 0,65–0,75 |
| Penaltis | 2,0 | **1,25** | ~0,3 |
| Rojas | 0,33 | 0,25 | ~0,1–0,2 |
| Goles a balón parado | 67 % | 59 % | 15–30 % |
| Córneres | 9,5 | 10,0 | ~10 |
| Faltas | 31 | 31 | 21–30 |
| Faltas por amarilla | 8,8 | 8,8 | 4,5–7,5 |
| Saques de banda | 85 | 86 | 35–45 |
| Pases completados | 0,70 | 0,70 | 0,78–0,86 |
| Pases por minuto real | 15,5 | 15,6 | ~10 |
| Balón en juego (min) | 68 | 68 | 55–59 |

- **Puerta de realismo: 3/8** (antes 2/8). Ahora entra goles por intento.
- **Lo bueno:**
  - los goles ya están casi en banda (3,1);
  - los penaltis bajan un 38 %;
  - los penaltis ya son el 18 % de los goles (antes el 35 %).
- **Sigue mal:**
  - Penaltis 1,25 por partido. Los que quedan son entradas por los suelos en el área (0,45) y cargas (0,57).
  - Las jugadas a balón parado suman el 59 % de los goles, porque el juego abierto marca poco.
  - El ritmo (15,6 pases por minuto) y los pases completados (0,70).
  - Los saques de banda (86).

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U34 (R9), a elegir
- **P25, calidad del pase (completados 0,70; ritmo 15,6):**
  - A (recomendada): medir por qué falla un pase (interceptado, mal control, demasiado fuerte o largo, receptor marcado) y corregir la causa. Si los pases llegan, bajar el ritmo con `passCost` dejaría de romper el juego.
  - B: subir solo la precisión del pase en SIMULACIÓN.
- **P26, penaltis restantes (1,25):**
  - A (recomendada): menos entradas por los suelos dentro del área propia en SIMULACIÓN.
  - B: esperar.
- **P24, saques de banda (86):**
  - A: despejes hacia dentro del campo.
  - B (recomendada): esperar a P25, porque muchos saques salen de pases y despejes fallados.
