# Línea base de realismo (U25 / R0)

_2026-12-18. Fase R0 del plan `docs/research/SIM-REALISM-PLAN.md`. Valores reales: `docs/research/sim-realism-sources.md`._

## Cómo se mide

- **`tools/qa/realism.mjs`**:
  - Juega N partidos CPU contra CPU, con los mismos emparejamientos y semillas que el fun gate.
  - Devuelve totales por partido, tasas por minuto real y proporciones.
  - La **puerta de realismo** (D-SIM-5) comprueba solo las proporciones, porque no dependen de la duración del partido.
  - Informe: `docs/tracking/rounds/U25/realism.md` y `.json`.
- **`tools/qa/academy.mjs`**:
  - Cuatro escenas fijas con las dos IAs en marcha: 3 contra 1, contraataque, córner y saque de banda en campo propio.
  - Los tests de regresión están en `tests/u25-academy.test.mjs`.
  - Informe: `docs/tracking/rounds/U25/academy.md`.
- **Condiciones de la medición:**
  - 40 partidos.
  - Partes de 150 s; el reloj va comprimido ×18.
  - Campo ×1,5 (102 × 165 m); las áreas mantienen su tamaño real.

## Puerta de realismo: 3 de 8

| Proporción | Soccer United | Real | ¿Pasa? |
|---|---|---|---|
| Goles por tiro | 0,162 | 0,09–0,13 | no |
| Tiros a puerta / tiros | 0,374 | 0,30–0,40 | sí |
| Paradas / tiros a puerta | 0,567 | 0,65–0,75 | no |
| Acierto en el pase | 0,817 | 0,78–0,86 | sí |
| Balones largos (≥ 32 m) | 10,7 % | 8–16 % | sí |
| Faltas por amarilla | 4,4 | 4,5–7,5 | no (por poco) |
| Goles a balón parado | 40 % | 15–30 % | no |
| Más goles al final | 24 goles en 60–90' frente a 33 en 0–30' | más en el último tercio | no |

El acierto en el pase sale aquí en 0,82, frente al 0,91 del fun gate. Esta sonda cuenta todos los envíos (pases, globos, centros, saques) y los da por buenos solo si el siguiente toque es de un compañero. Los balones largos salen bien también contando con que el campo es ×1,5.

## Lo que más se aleja de lo real

1. **Casi ningún tiro sale fuera.**
   - En 6 partidos, solo 5 de 111 tiros salieron del campo.
   - El 38 % chocaron con un cuerpo; el resto fueron paradas o goles.
   - Por eso hay 0,3 saques de puerta por partido (reales: unos 15), muy pocos córners (1,1 frente a ~10) y un 76 % de balón en juego (real 55–59 %).
   - → R2 (conos de error en el tiro).
2. **Dentro del área se marca demasiado.**

   | Zona | Soccer United | Real |
   |---|---|---|
   | Dentro del área | 44 % | 14,7 % |
   | Fuera del área | 5,2 % | 4,2 % |
   | Área pequeña | 50 % | — |

   - El 72 % de los tiros son desde fuera del área, así que el total de goles por partido (2,3) parece razonable por compensación.
   - → R2 y R3.
3. **Los jugadores van siempre a tope.**

   | Medida | Soccer United | Real |
   |---|---|---|
   | Distancia por minuto real | 475 m | 110–128 m |
   | Tiempo por encima de 25 km/h | 75 % | 1–4 % de la distancia en esprint |
   | Tiempo andando | 6 % | — |
   | Punta media | 44 km/h | — |
   | Punta máxima | 57 km/h | 32–35 (máx. ~37) |

   - La velocidad base es 11,05 m/s (40 km/h), además del ×1,3 de U8 y el esprint.
   - → R1.
4. **Saques de banda:** 0,75 por partido frente a 35–45. El balón casi no sale por la banda.
5. **Faltas:** 6,3 por partido frente a 21–30.
6. **Partido sin curva en el tiempo:** no hay más goles al final. Además, el cansancio no se nota, porque todos corren siempre al máximo.
7. **No se juegan cambios ni lesiones** en el partido CPU contra CPU; solo existen en la capa del mánager. → R4 y R6.
8. **Ventaja de local:** los locales ganan el 32,5 % y los visitantes otro 32,5 %; 1,10 goles frente a 1,18. En el partido jugado no hay ventaja de local. → R1.

## Academias (12 semillas)

| Escena | Resultado |
|---|---|
| 3 contra 1 a 28 m | tiro 58 %, gol 42 %, pérdida 8 % |
| Contraataque 3 contra 2 desde campo propio | llega al área 25 %, gol 17 %, pérdida 58 % |
| Córner | balón al área 100 %; primer toque de la defensa en el 92 % de los casos; tiro en el segundo balón 92 %, gol 8 % |
| Saque de banda en campo propio | lo conserva el 92 % (antes 60 %); fuera sin que nadie lo toque 8 % (antes 30 %) |

## Arreglo hecho en esta ronda: el saque de banda de la CPU

- **Lo que descubrió la academia:** es el fallo que el dueño señaló en U24.
  - El saque a un compañero salía siempre a 16 m/s, sin importar la distancia: la tabla de pase lo dejaba en el máximo.
  - El balón llegaba a la altura del pecho y no se podía controlar, así que rebotaba en el cuerpo y salía otra vez por la banda.
- **Arreglo:** la velocidad depende de la distancia, `kicks.throwIn.toMate` = 7 m/s + 0,3 por metro.
  - Antes, en 30 semillas: 30 % fuera sin que nadie lo tocara y el 60 % lo conservaba el equipo que sacaba.
  - Después: 17 % fuera y el 83 % lo conserva.
- **El 17 % que queda tiene otra causa:** el receptor corre hacia el balón a toda velocidad, así que choca con él a unos 20 m/s de velocidad relativa.
  - Es el comportamiento de todos los receptores CPU (el rol RECEIVE), no solo en los saques. Por eso lo propongo para R1 en vez de cambiarlo aquí (ver P3).

## Propuestas para U26 (R1): decide el dueño

| # | Punto | Opción A | Opción B | Recomendación |
|---|---|---|---|---|
| P1 | Velocidades | En el modo SIMULACIÓN: punta real de 32–35 km/h según el atributo; el jugador trota cuando no hace falta correr y esprinta solo cuando importa. El modo ARCADE se queda como está. | Cambiar las velocidades en todos los modos. | **A** |
| P2 | Modo SIMULACIÓN (D-SIM-1/2) | Una opción de partido: partes de 10, 20 o 45 min, campo real 68 × 105 y velocidades reales; la puerta de realismo se mide en ese modo. | Sólo las partes largas y el campo ×1,5. | **A** |
| P3 | Receptor CPU | Llega al punto de encuentro frenando (trote) cuando el balón viene hacia él, en todos los modos. | Solo en el modo SIMULACIÓN. | **A**: también arregla los rebotes en saques y pases |

R2 (conos de error en el tiro y el pase) se encargará de los tiros que nunca salen fuera y de la conversión dentro del área.
