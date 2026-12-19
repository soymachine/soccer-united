# U37 — remate cercano y balón en juego (R12)

Elección del dueño: «Lo recomendado» = P32 A, P33 B (esperar), P31 A.
Datos: `docs/tracking/rounds/U37/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Las pruebas intermedias se hicieron con 64 partidos de 2 × 10 min y 16 de 2 × 45 min.

## P32 A: por qué marcaban tanto los tiros cercanos (hecho)
Cada intento de tiro ahora guarda la velocidad del balón y la posición del portero: metros fuera de su línea, distancia lateral al punto por donde cruza el balón y qué estaba haciendo.

**Lo que se vio** (con la CPU tirando sin esperar desde 11 m):
- Desde 6–11 m marcaba el 31 % de los tiros y el 60 % de los que iban a puerta (real ~20 % y ~40 %).
- El portero estaba en su línea; no era un problema de colocación.
- El balón iba a **~33 m/s**. La CPU usa la tabla de golpeo de ARCADE (24–34 m/s × el atributo de tiro), que es un cañonazo desde cualquier distancia. Desde 8 m, un portero que reacciona en 0,12 s no llega.
- Por eso más error en el tiro o un portero más rápido no cambiaban nada (U36).

**Cambios (solo en SIMULACIÓN):**
- La CPU tira más suave: de 24–34 a 16–28 m/s. Las definiciones de cerca son colocadas y los tiros lejanos más lentos.
- Gol por distancia en juego abierto: menos de 6 m 28 %, 6–11 m 21 %, 11–16 m 4 %, más de 16 m 4 %. Ahora se parece al fútbol real.
- Con eso ya se puede dejar que el conductor **tire sin esperar a menos de 9 m** (antes 6) en vez de dejarse robar.

## P31 A: balón en juego (hecho)
Más tiempo en cada reanudación, con una variación de ±25 % en cada una:

| Reanudación | Antes | Ahora |
|---|---|---|
| Saque de banda | 4 s | 12 s |
| Saque de puerta | 9 s | 22 s |
| Falta | 10 s | 24 s |
| Córner | 10 s | 25 s |

Con tiempos aún mayores, el balón en juego bajaba a 61,7 min, pero solo quedaban 21 tiros por partido. Con menos tiempo de juego hay menos ataques.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U36 | U37 | Real |
|---|---|---|---|
| Goles | 3,33 | **3,03** | 2,6–2,9 |
| Intentos | 28,9 | 26,7 | 25–30 |
| Goles por intento | 0,111 | 0,107 | 0,09–0,13 |
| **Balón en juego** | 73 min | **63 min** | 55–59 |
| **Saques de banda** | 55 | **45** | 35–45 |
| Pases | 1126 | **993** | 850–945 |
| Pases por minuto real | 12,5 | 11,0 | ~10 |
| Faltas | 24,3 | 22,1 | 21–30 |
| Faltas por amarilla | 8,0 | **7,4** | 4,5–7,5 |
| Penaltis | 0,75 | 0,45 | ~0,3 |
| Goles a balón parado | 40 % | 39 % | 15–30 % |
| Córneres | 6,6 | 5,2 | ~10 |
| Pases completados | 0,76 | 0,76 | 0,78–0,86 |

- **Puerta de realismo: 2/8.**
  - Entran: goles por intento y faltas por amarilla.
  - «Más goles al final» falla por un gol (44 frente a 45).
  - Tiros a puerta 0,42 y paradas 0,76 quedan cerca.
- **Lo bueno:**
  - Casi todo el volumen ya es real: goles, intentos, faltas, saques de banda y pases.
  - La conversión por distancia se parece a la real.
  - El balón en juego baja 10 minutos.
- **Sigue mal:**
  - Córneres 5,2 (real ~10): los tiros más suaves acaban más en las manos del portero que en córner.
  - Goles a balón parado 39 %.
  - Pases completados 0,76.
  - Balón largo 5 %.

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U38 (R13), a elegir
- **P34, córneres (5,2; real ~10):**
  - A (recomendada): medir de dónde salen los córneres (despejes, desvíos, paradas) y por qué hay tan pocos. Por ejemplo, que el portero desvíe a córner los tiros que no puede atrapar en vez de atrapar casi todo.
  - B: dejarlo.
- **P35, goles a balón parado (39 %):**
  - A (recomendada): medir qué jugadas a balón parado marcan (penaltis 0,45, córneres, faltas) y ajustar la que sobre.
  - B: esperar a P34.
- **P36, balón en juego (63 min):**
  - A: un poco más de tiempo en las reanudaciones, compensando los tiros.
  - B (recomendada): dejarlo, porque ya está cerca.
