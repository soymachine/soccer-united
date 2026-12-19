# U34 — calidad del pase, ritmo y penaltis restantes (R9)

Elección del dueño: «Lo recomendado» = P25 A, P26 A, P24 B (esperar).
Datos: `docs/tracking/rounds/U34/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Las pruebas intermedias se hicieron con 32–64 partidos de 2 × 10 min y 16 de 2 × 45 min.

## P25 A: por qué fallan los pases
La sonda ahora clasifica cada pase fallado. Para cada uno anota:
- el tipo de pase;
- qué pasó: lo toca un rival, lo gana un rival, sale fuera, falta o fuera de juego;
- dónde: junto al pasador, a mitad de camino o en el receptor;
- si el receptor estaba marcado y si el pasador estaba presionado.

**Lo que se vio:**
- El 82 % de los pases de la CPU salían con un rival a menos de 3 m, y de esos solo llegaba el 66 %.
- **Los globos eran ~40 % de los fallos**: un rival los tocaba en el aire, a mitad de camino.
- Causa: bajo presión, el balón largo tenía un "descuento" (`longPressRelief` 0,5). Al verse presionada, la CPU levantaba el balón.

**Cambios (solo en SIMULACIÓN):**
- El balón largo cuesta más (`longCost` 0,12) y ya no tiene descuento bajo presión. Los pases completados pasan de 0,70 a 0,82 en partidos cortos.
- Con pases que llegan, ya se puede encarecer el pase para bajar el ritmo sin romper el juego (lo que en U33 no funcionaba): `passCost` 0,06 → 0,1.
- Con el pase más caro, despejar ganaba más a menudo y salían el triple de despejes a banda. Por eso el despeje cuesta más (-0,03 → -0,13), y los saques de banda vuelven a su nivel.
- Más regate significa más contactos. El árbitro baja de ×0,13 a ×0,09; aun así hay más faltas (ver abajo).

## P26 A: penaltis restantes
- ARCADE tiene `boxSlideMul` 4: la CPU se tira al suelo cuatro veces más dentro de su área. En SIMULACIÓN pasa a 1, y las entradas que acaban en penalti bajan de 0,45 a 0,13 por partido.
- Con más juego llegando al área, las cargas y agarrones en el área volvían a subir. Por eso:
  - la prudencia en el área propia baja de 0,15 a 0,06 y ahora cubre también la falta al disputar la recepción;
  - el robo torpe en el área baja al 2 %;
  - la salida del portero que acaba en falta baja al 8 %.

**Descartado:**
- Lanzar menos globos sin anularlos (`longCost` 0,08): los pases completados volvían a 0,72.
- Un modelo de líneas de pase más pesimista: peor.
- Decidir antes de que llegue el presionador (6 m): sin efecto.
- Abrir la puerta al tiro (0,6–0,65): los goles por intento subían a 0,15–0,17.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U33 | U34 | Real |
|---|---|---|---|
| Goles | 3,08 | 3,35 | 2,6–2,9 |
| Intentos | 27,4 | 29,3 | 25–30 |
| Goles por intento | 0,102 | 0,106 | 0,09–0,13 |
| Pases | 1402 | 1076 | 850–945 |
| Pases por minuto real | 15,6 | **12,0** | ~10 |
| Pases completados | 0,70 | **0,77** | 0,78–0,86 |
| Balón largo | 8 % | 5 % | 8–16 % |
| Posesiones | 591 | 526 | — |
| Penaltis | 1,25 | **0,95** | ~0,3 |
| Goles a balón parado | 59 % | 55 % | 15–30 % |
| Faltas | 31 | **40** | 21–30 |
| Faltas por amarilla | 8,8 | 12,0 | 4,5–7,5 |
| Amarillas | 3,5 | 3,3 | 3–5 |
| Rojas | 0,25 | 0,15 | ~0,1–0,2 |
| Saques de banda | 86 | 82 | 35–45 |
| Córneres | 10,0 | 8,6 | ~10 |

- **Puerta de realismo: 2/8.** Varias medidas se quedan justo fuera: pases completados 0,771 (desde 0,78), tiros a puerta 0,41 (hasta 0,40) y paradas 0,78 (hasta 0,75).
- **Lo bueno:**
  - el pase por fin funciona: completados 0,77 y ritmo 12 por minuto;
  - los penaltis bajan un 24 %.
- **Lo que sale mal:**
  - Las faltas suben a 40. Son casi todas cargas y agarrones en el centro del campo, porque ahora se regatea más.
  - Faltas por amarilla 12, porque muchas faltas son leves.
  - Balón largo 5 %.
  - Saques de banda 82.

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U35 (R10), a elegir
- **P21/P27, faltas (40; real 21–30):**
  - A (recomendada): medir qué faltas son (carga de frente, por detrás, agarrón táctico) y en qué situación. Luego que el defensor CPU en SIMULACIÓN acompañe al regateador en vez de chocar.
  - B: bajar el árbitro otra vez, aunque bajarían también las amarillas.
- **P28, balón largo (5 %) y saques de banda (82):**
  - A: un balón largo solo hacia un compañero libre, cuando no hay presión.
  - B (recomendada): esperar a P27.
- **P29, puerta casi cumplida (completados 0,77, tiros a puerta 0,41, paradas 0,78):**
  - A (recomendada): pequeño ajuste de puntería del pase y del tiro en SIMULACIÓN.
  - B: esperar.
