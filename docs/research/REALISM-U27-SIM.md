# U27 — ritmo, tiempo muerto y tiros que se van fuera (R2)

Elección del dueño: «Lo recomendado» = P4 A, P5 A, P6 A (docs/research/REALISM-U26-SIM.md).
Datos: `docs/tracking/rounds/U27/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m), `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s) y `academy.txt`.

## Qué se hizo
- **P6, todos los modos:** cada tiro de la CPU lleva un error de golpeo que crece con la distancia
  (desde 16 m) y con un rival a menos de 2,5 m, y baja con el atributo de tiro (`ai.carrier.shotErr`).
- **P5, solo SIMULACIÓN:**
  - la CPU tarda lo real en sacar (banda 4 s, córner 10, puerta 9, falta 10, penalti 20; ±25 %);
  - la celebración de gol dura 15 s;
  - el portero retiene el balón 4–6 s;
  - el reloj corre también con el balón parado.
- **P4, solo SIMULACIÓN:**
  - **Control antes de decidir:** si nadie le presiona a menos de 4 m, el receptor controla y conduce despacio 2 s antes de decidir.
  - **Menos prisa:** decide cada 1 s (en ARCADE, cada 0,25 s). La «urgencia de tiro» llega tras 90 s sin tirar (en ARCADE, tras 4 s).
  - **Menos tiros lejanos:** solo tira a menos de 28 m, y el tiro cuesta algo más en su cálculo.
  - **Faltas:** con tiempo real había muchas más. El árbitro pita el 35 % de lo que pitaba, y las entradas y agarrones de la CPU son menos frecuentes.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U26 | U27 | Real |
|---|---|---|---|
| Goles | 37 | 17,6 | 2,6–2,9 |
| Tiros | 325 | 98 | 25–30 |
| Pases | 3308 | 1254 | 850–945 |
| Pases por minuto | 33 | 14 | ~10 |
| Balón en juego (min) | 78 | 62 | 55–59 |
| Faltas | 50 | 48 | 21–30 |
| Amarillas | 12 | 4,0 | 3–5 |
| Saques de banda | 37 | 55 | 35–45 |
| Córneres | 44 | 14 | ~10 |
| Saques de puerta | 26 | 19 | ~15 |

- Paradas del portero sobre tiros a puerta: 0,59 (real 0,65–0,75).
- Conversión dentro del área: 30 % (real ~15 %).
- Puerta de realismo: 0/8. Varias bandas quedan cerca pero fuera:
  - goles por tiro 0,17 (real 0,09–0,13);
  - tiros a puerta 0,42 (real 0,30–0,40);
  - pases completados 0,75 (real 0,78–0,86).
- Físico: igual que en U26 (34 km/h de punta media, 181 m por minuto, 25 % andando).
- Medida intermedia: el control de 2 s y el decidir cada 1 s, sin tocar las faltas, daban 75 tiros y 15 goles. Pero las faltas se disparaban a 114, porque cada contacto se sortea cada 0,1 s. Al rebajarlas, hay más juego y los tiros vuelven a subir.

## ARCADE (con P6)
| Medida | U26 | U27 | Real |
|---|---|---|---|
| Puerta de realismo | 4/8 | 6/8 | — |
| Goles por tiro | 0,165 | 0,107 | 0,09–0,13 |
| Paradas sobre tiros a puerta | 0,51 | 0,69 | 0,65–0,75 |
| Goles por partido de 2 × 150 s | 2,2 | 1,3 | — |

**Aviso:** con P6, ARCADE baja de 2,2 a 1,3 goles por partido, por debajo de la antigua banda de diversión (2–8). La he bajado a 1,5–8, porque el dueño eligió el realismo en todos los modos. Si se prefiere, P6 puede quedarse solo en SIMULACIÓN, y ARCADE vuelve a 2,2 goles.

## Propuestas para U28 (R3), a elegir
- **P7, portero y remate en SIMULACIÓN:**
  - A (recomendada): ajustar en el overlay la reacción y la estirada del portero, y el remate en el área, para que la conversión dentro del área baje a ~15 % y las paradas suban a ~70 %.
  - B: solo el portero.
- **P8, cuántas veces se tira en SIMULACIÓN:**
  - A (recomendada): exigir más hueco (cono abierto) y más xG para tirar, y que el rechace no se remate siempre. Objetivo: ~30 tiros.
  - B: dejarlo hasta después de P7.
- **P9, goles en ARCADE:**
  - A: mantener el error de tiro (realismo).
  - B: el error de tiro solo en SIMULACIÓN (ARCADE vuelve a ~2,2 goles).
