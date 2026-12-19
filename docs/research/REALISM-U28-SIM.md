# U28 — portero, selección de tiro y cómo contamos los tiros (R3)

Elección del dueño: «Haz lo recomendado en todas» = P7 A, P8 A, P9 A (docs/research/REALISM-U27-SIM.md).
Datos: `docs/tracking/rounds/U28/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).

## Qué se hizo
- **P7, solo SIMULACIÓN (portero):** en el overlay `gameplay.keeper`:
  - aceleración de colocación ×3,6 (`accelMul`, nuevo, solo lo lee `moverParams` para porteros);
  - estirada 9,5 m/s;
  - reacción 0,12 s;
  - `edgeMiss` 0,65.
- **P8, solo SIMULACIÓN (cuándo tira la CPU):**
  - cono abierto mínimo 0,4;
  - tiro obligado solo a menos de 6 m;
  - coste del tiro 0,06;
  - menos centros (0,02 por compañero en el área);
  - solo cabecea a puerta a menos de 14 m.
- **P9 A:** ARCADE conserva el error de golpeo de U27 (sin cambios en ARCADE).
- **Sonda de realismo (D-U28-3):** ahora cuenta los «intentos» como la estadística real:
  - un intento es todo golpeo que va hacia la portería y cruzaría la línea a menos de 7 m del palo;
  - tiros y vaselinas cuentan hasta 40 m;
  - voleas, hasta 25 m;
  - cabezazos, solo dentro del área.
  
  Antes contábamos solo lo que iba a ±2 m de la boca. Eso dejaba fuera los tiros desviados y metía cabezazos lejanos. La cuenta vieja sigue como `simShots`.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U27 | U28 | Real |
|---|---|---|---|
| Goles | 17,6 | 11,7 | 2,6–2,9 |
| Intentos (cuenta real) | — | 51 | 25–30 |
| Tiros (cuenta vieja del sim) | 98 | 76 | — |
| Paradas sobre tiros a puerta | 0,59 | 0,69 | 0,65–0,75 |
| Conversión en el área | 30 % | 25 % | ~15 % |
| Pases | 1254 | 1266 | 850–945 |
| Pases completados | 0,75 | 0,76 | 0,78–0,86 |
| Balón en juego (min) | 62 | 62 | 55–59 |
| Faltas | 48 | 52 | 21–30 |
| Amarillas | 4,0 | 4,5 | 3–5 |
| Rojas | — | 1,45 | ~0,1–0,2 |
| Córneres | 14 | 15 | ~10 |

- Puerta de realismo: 1/8. Ahora las paradas del portero entran en banda.
- Pruebas del portero (24 partidos × 2 × 10 min):

  | Variante | Paradas | Conversión en el área |
  |---|---|---|
  | Base | 0,59 | 31 % |
  | Solo estirada y reacción | 0,65 | 26 % |
  | Elegida | 0,78 | 18 % |

  La pieza clave es la aceleración de colocación: el portero llegaba tarde a ponerse delante. Con `edgeMiss` 0,65 en vez de 0,6, las paradas quedan en 0,69 en los partidos largos.
- Selección de tiro (16 partidos × 2 × 10 min):

  | Variante | Intentos | Goles |
  |---|---|---|
  | Base | 13,1 | 2,6 |
  | Elegida | 11,0 | 2,0 |
  | Más estricta | 9,0 | 2,75 |

  Pedir más hueco quita intentos, pero apenas quita goles.

## Lo que aprendemos
Los goles bajan sobre todo por el portero. Quitar intentos casi no los mueve. La causa es que las ocasiones son demasiado claras:
- de cada intento, 0,6 van a puerta (en el fútbol real, ~0,33);
- el 25 % de los remates en el área es gol.

El problema ya no es cuánto se tira. Es que la defensa de la CPU llega tarde con el tiempo real:
- la presión, las coberturas y el marcaje en el área se diseñaron para el ritmo ARCADE, que es 18 veces más rápido;
- en SIMULACIÓN, los delanteros rematan solos.

## ARCADE
- Sin cambios en el juego.
- Con la nueva cuenta de intentos, la puerta da 4/8. Antes daba 6/8, pero era la misma simulación con otra regla de medir.
- Goles por intento 0,14; goles por tiro con la cuenta vieja 0,107.
- 1,3 goles por partido.

## Propuestas para U29 (R4), a elegir
- **P10, defensa en tiempo real en SIMULACIÓN:**
  - A (recomendada): presión, coberturas y marcaje en el área con tiempos reales. Los defensores se pegan al rival en el área y cierran la línea de tiro. Objetivo: ~4–5 goles y ~0,4 a puerta por intento.
  - B: solo el marcaje en el área.
- **P11, tarjetas en SIMULACIÓN:**
  - A: que la gravedad dependa del tipo de falta. Objetivo: amarilla cada ~6 faltas y menos rojas (hoy 11,7 faltas por amarilla y 1,45 rojas).
  - B: dejarlo para después de P10.
- **P12, puntería de la CPU:**
  - A: más error lateral en los remates en el área, en todos los modos.
  - B: solo en SIMULACIÓN.
