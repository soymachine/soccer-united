# U32 — pérdidas de balón y número de tiros (R7)

Elección del dueño: «Lo recomendado» = P19 A, P20 A, P21 B (esperar).
Datos: `docs/tracking/rounds/U32/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Las pruebas intermedias se hicieron con 32–64 partidos de 2 × 10 min (semilla 101).

## P19 A: dónde y cómo pierde el balón la CPU
La sonda (`tools/qa/realism.mjs`) ahora clasifica cada pérdida de posesión y cada saque de banda.
En un partido de 2 × 10 min, antes de U32:

| Cómo se pierde | Por partido |
|---|---|
| Robo (el rival le quita el balón al conductor) | 43 |
| Balón suelto | 42 |
| Pase interceptado o largo | 22 |
| Volea / globo / cabezazo | 24 |
| Control fallido tras un pase | 7 |

- Hay unas 150 posesiones y 22 saques de banda por cada 20 minutos.
- La CPU hacía unas **140 entradas por los suelos** en 20 minutos. En la realidad hay 35–40 entradas en 90 minutos.

**Dos causas:**
1. El conductor decide cada 1,5 s, el ritmo pausado de U31. Si le presionan, se queda quieto con el balón y se lo roban antes de volver a decidir.
2. La frecuencia de entradas, que es por segundo, era demasiado alta a ritmo real.

**Cambios (solo en SIMULACIÓN):**
- Con un rival a menos de 4 m, el conductor decide al ritmo normal del nivel en vez de esperar 1,5 s. Es una clave nueva (`pressedDecide_m`) que ARCADE no tiene.
- Entradas por segundo: fácil, normal y difícil pasan de 0,5 / 2,0 / 2,8 a 0,25 / 0,6 / 0,8.

**Resultado (2 × 10 min):**
- robos 43 → ~31;
- posesiones 150 → ~130;
- saques de banda 22 → ~18.

**Descartado:**
- Robar con menos frecuencia (cada 0,25 o 0,4 s): los robos no bajaban y solo caían las faltas.
- Bajar solo las entradas: subían los robos de pie y bajaban los pases completados.

## P20 A: menos intentos
Con menos pérdidas, la CPU llegaba más al área y tiraba más: de 9,2 a 11,3 intentos por cada 20 minutos.

**Cambios en la selección de tiro:**
- Tira solo con el 70 % de la portería libre (antes el 40 %).
- Distancia máxima de tiro: 22 m (antes 28).
- Coste del tiro: 0,14 (antes 0,06).
- Sin «tiros de urgencia»: la bonificación por llevar mucho sin tirar pasa a 0 y solo empieza a los 4 min.
- Cabezazo a puerta solo a menos de 10 m (antes 14).

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U31 | U32 | Real |
|---|---|---|---|
| Goles | 5,4 | **3,95** | 2,6–2,9 |
| Intentos | 44 | **27,4** | 25–30 |
| Goles por intento | 0,11 | 0,13 | 0,09–0,13 |
| Paradas por tiro a puerta | — | 0,76 | 0,65–0,75 |
| Posesiones | ~650 | 589 | — |
| Saques de banda | 98 | 85 | 35–45 |
| Pases completados | 0,71 | 0,70 | 0,78–0,86 |
| Pases | 969 | 1393 | 850–945 |
| Pases por minuto real | 10,8 | 15,5 | ~10 |
| Penaltis | 0,85 | **2,0** | ~0,3 |
| Córneres | 14,8 | 9,5 | ~10 |
| Faltas | 33 | 31 | 21–30 |
| Faltas por amarilla | 8,0 | 8,8 | 4,5–7,5 |
| Rojas | 0,05 | 0,33 | ~0,1–0,2 |
| Balón en juego (min) | 66 | 68 | 55–59 |

- Puerta de realismo: 2/8. Goles por intento (0,134) y paradas (0,76) se quedan justo fuera.
- **Lo bueno:**
  - los intentos ya están en banda (27);
  - los goles bajan un 27 %;
  - los córneres son reales;
  - los saques de banda y las posesiones bajan.
- **Lo que sale mal:**
  - **Penaltis: 2,0 por partido.** Son el 35 % de los goles (55 de 158). Casi todos vienen de agarrones o entradas de pie dentro del área (1,4 por partido). Con menos tiros lejanos, la CPU entra más en el área y allí comete más faltas. Por eso las jugadas a balón parado suman el 67 % de los goles (real 15–30 %).
  - El ritmo vuelve a subir: 15,5 pases por minuto. Si el conductor presionado decide más rápido, toca más el balón.
  - Siguen las entradas: ~190 por partido, aunque antes eran ~640.
  - Siguen los saques de banda (85): la mayoría son despejes que salen fuera.
  - Rojas 0,33: casi todas por ocasión manifiesta de gol (DOGSO), porque se llega más al área.

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U33 (R8), a elegir
- **P22, penaltis (2,0; real ~0,3):**
  - A (recomendada): las faltas dentro del área en SIMULACIÓN cuestan más y la CPU defensora es más prudente. Bajar `boxFoulMul` (0,4 → ~0,15) y los agarrones y robos de pie dentro del área. Esto debería bajar también los goles a ~3 y las rojas por DOGSO.
  - B: solo bajar la probabilidad de pitar penalti.
- **P23, ritmo (15,5 pases por minuto; real ~10):**
  - A (recomendada): que el conductor presionado decida antes, pero que el receptor libre siga esperando más. Por ejemplo, subir la espera sin presión (`decideMul` 6 → 8).
  - B: dejarlo; el ritmo de pase importa menos que goles y tiros.
- **P24, saques de banda (85) y entradas (~190):**
  - A: despejes hacia dentro del campo y menos entradas a ras de suelo en SIMULACIÓN.
  - B: esperar.
