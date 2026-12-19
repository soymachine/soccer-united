# U38 — córneres y goles a balón parado (R13)

Elección del dueño: «Lo recomendado» = P34 A, P35 A, P36 B (esperar).
Datos: `docs/tracking/rounds/U38/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Las pruebas intermedias se hicieron con 16–24 partidos de 2 × 45 min.

## P35 A: qué jugadas a balón parado marcaban
La sonda separa ahora los goles a balón parado por tipo de reanudación y por la distancia del lanzamiento a la portería.

- **Antes**, un gol contaba «a balón parado» si llegaba menos de 10 s después de cualquier falta o saque de banda, aunque se lanzara desde el centro del campo.
- **Casi tres cuartas partes de los goles «de falta»** (0,46 de 0,63 por partido) venían de faltas lanzadas a más de 25 m de la portería, y 0,17 de faltas a más de 40 m. Eso es juego abierto: el equipo saca rápido en el centro del campo y ataca.
- **Corrección de la sonda:** una falta o un saque de banda solo cuenta como balón parado si se lanza a menos de 40 m de la portería (escalado con el largo del campo), como en las estadísticas reales.
- Con esa corrección, los goles a balón parado pasan a ser el 27–29 % del total, **dentro de la banda real**. El juego no ha cambiado; cambia lo que se mide.

## P34 A: de dónde salen los córneres
La sonda ahora clasifica cada córner por cómo salió el balón. No hay una causa principal: desvíos del portero, centros y tiros que tocan un defensor, y algún despeje.

**Cambios (solo en SIMULACIÓN):**
- La CPU centra algo más: valor base del centro de 0 a 0,03, y de 0,02 a 0,06 por cada compañero en el área.
- El portero desvía a córner el 60 % de los balones que no atrapa (antes el 30 %).

**Resultado:** los córneres suben de 4,5–5,2 a 5,7–7,2 por partido. La mayoría de los córneres reales salen de tiros bloqueados y despejes de defensas, algo que la CPU casi no hace.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U37 | U38 | Real |
|---|---|---|---|
| Goles | 3,03 | 3,43 | 2,6–2,9 |
| Intentos | 26,7 | 31,9 | 25–30 |
| Goles por intento | 0,107 | 0,104 | 0,09–0,13 |
| Tiros a puerta por intento | 0,42 | **0,39** | 0,3–0,4 |
| Paradas | 0,76 | 0,755 | 0,65–0,75 |
| Córneres | 5,2 | **7,2** | ~10 |
| Penaltis | 0,45 | 0,33 | ~0,3 |
| Goles a balón parado | 39 %* | **29 %** | 15–30 % |
| Faltas | 22,1 | 21,2 | 21–30 |
| Rojas | 0,10 | 0,03 | ~0,1–0,2 |
| Saques de banda | 45 | 45 | 35–45 |
| Balón en juego (min) | 63 | 63 | 55–59 |
| Pases completados | 0,76 | 0,75 | 0,78–0,86 |

\* U37 usaba la medición antigua de balón parado (cualquier falta o saque de banda, desde cualquier distancia).

- **Puerta de realismo: 4/8**, la mejor hasta ahora: goles por intento, tiros a puerta, balón parado y más goles al final.
- Las paradas se quedan justo fuera (0,755, el máximo real es 0,75).
- **Sigue mal:**
  - Goles 3,43: con más centros hay más intentos (31,9). En la prueba de 24 partidos daban 2,7; la diferencia es en parte ruido.
  - Pases completados 0,75.
  - Balón largo 6 %.
  - Faltas por amarilla 8,1.
  - Córneres 7,2.

## ARCADE
- La jugabilidad no cambia (1,3 goles por partido) y la puerta sigue en 6/8.
- La nueva medición de balón parado deja la proporción de ARCADE en 0,16, justo dentro de la banda.

## Propuestas para U39 (R14), a elegir
- **P37, goles e intentos (3,4 y 32):**
  - A (recomendada): medir con 80 partidos para separar el ruido del efecto de los centros. Si los centros suben los intentos, bajar un poco su valor.
  - B: dejarlo.
- **P38, bloqueos y despejes (córneres 7,2):**
  - A: que los defensores se tiren a bloquear tiros y centros dentro del área en SIMULACIÓN.
  - B (recomendada): esperar a P37.
- **P39, pases completados (0,75):**
  - A (recomendada): que el receptor CPU vaya hacia el balón cuando un rival se acerca (la causa principal de los pases fallidos, U34–U35).
  - B: esperar.
