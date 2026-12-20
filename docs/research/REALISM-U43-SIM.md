# U43 — córneres y balones largos (R18)

Elección del dueño: «Lo recomendado U43» = P45 A, P46 A, P47 B (esperar).
Datos: `docs/tracking/rounds/U43/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 64 partidos de 2 × 10 min (semilla 401).

## P45 A: córneres
En el fútbol real, la mayoría de los córneres salen de defensas que despejan un centro o un balón al área y lo mandan por la línea de fondo. La CPU siempre cabeceaba hacia arriba.

**Cambio (solo SIMULACIÓN):** un defensor que cabecea dentro de su área con un rival a menos de 3 m lo manda, una de cada cuatro veces, hacia su línea de fondo, 6 m por fuera del poste más cercano.

| Variante (64 partidos de 20 min) | Córneres |
|---|---|
| Sin cambio | 1,52 |
| **25 %** | **2,56** |
| 35 % | 2,80 |
| 60 % con rival a 4 m | 4,98 |

## P46 A: balones largos
- La sonda no contaba los saques de puerta ni los despejes con la mano o el pie del portero, y Opta sí los cuenta como pases y como balones largos. **Corrección de la medida:** ahora cuentan.
  - En SIMULACIÓN, la proporción de balones largos sube de 0,047 a 0,067 y los pases completados pasan de 0,804 a 0,800.
  - En ARCADE la puerta sigue en 6/8.
- Probé que la CPU juegue más en largo (menor coste del balón largo):
  - con coste 0,06, la proporción llega a 0,105, pero los pases completados caen a 0,736;
  - con coste 0, la proporción llega a 0,143 y los completados caen a 0,667.
- **El motivo:** los balones largos de la CPU solo llegan el 31 % de las veces; los reales, cerca del 50 %. **No se incluye.** La precisión del balón largo queda como propuesta.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U42 | U43 | Real |
|---|---|---|---|
| Córneres | 5,9 | **9,5** | 9,5–10,6 |
| Saques de banda | 38,8 | 37,0 | 35–45 |
| Pases completados | 0,808 | 0,802 | 0,78–0,86 |
| Proporción de balones largos | 0,048 | 0,067 (medida nueva) | 0,08–0,16 |
| Goles | 2,98 | 3,00 | 2,6–2,9 |
| Intentos | 30,6 | 29,6 | 25–30 |
| Goles por intento | 0,094 | 0,097 | 0,09–0,13 |
| Tiros a puerta por intento | 0,39 | 0,44 | 0,30–0,40 |
| Proporción de goles a balón parado | 0,31 | 0,35 | 0,15–0,30 |
| Faltas por amarilla | 8,8 | 7,1 | 4,5–7,5 |

- **Los córneres entran por primera vez en la banda real.** Cada córner acaba en gol algo menos que antes: 0,03 por córner, frente a 0,039 en U42.
- **Puerta de realismo: 3/8.** Pasan goles por intento, pases completados y faltas por amarilla.
- **Se salen:**
  - tiros a puerta por intento, 0,44;
  - goles a balón parado, 0,35. Hay más córneres, y los goles de falta de 25–40 m saltan de 0,05 a 0,23, en parte por ruido.

## ARCADE
- Sin cambios en el juego: 1,275 goles por partido y puerta 6/8, con la medida nueva de pases.

## Propuestas para U44 (R19), a elegir
- **P48, precisión del balón largo (31 % de acierto, el real es ~50 %):**
  - A (recomendada): medir dónde cae el balón respecto al receptor (error de puntería, anticipación de su carrera) y corregirlo en SIMULACIÓN; luego la CPU podrá jugar más en largo.
  - B: esperar.
- **P49, goles a balón parado (0,35) y tiros a puerta (0,44):**
  - A: medir de qué jugadas a balón parado salen los goles y cuántos remates de córner van a puerta.
  - B (recomendada): medir con 80 partidos antes de cambiar nada, porque parte es ruido.
- **P47, faltas por amarilla:** ya está en banda (7,1); se deja.
