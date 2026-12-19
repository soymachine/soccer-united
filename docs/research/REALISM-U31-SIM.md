# U31 — ritmo de juego, penaltis aéreos y córneres (R6)

Elección del dueño: «Lo recomendado U31» = P16 A, P17 A, P18 B (esperar).
Datos: `docs/tracking/rounds/U31/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).

## Qué se hizo (todo solo en SIMULACIÓN)
- **P16 A, una CPU más pausada:**
  - El receptor controla y levanta la cabeza 3,5 s (antes 2 s) si nadie le presiona a menos de 3 m.
  - Decide cada 1,5 s.
  - Pasa menos y valora más no perder el balón: coste del pase 0,06 y miedo a perderlo ×2,5.
  - Con el balón más tiempo en los pies hay más contactos, así que bajé otra vez la frecuencia de faltas (árbitro ×0,13 y agarrones de la CPU 0,08).
- **P17 A:**
  - Falta aérea en el área (penalti): del 3 % al 1 %.
  - El portero desvía a córner el 30 % de sus paradas en vez del 50 %.
- **P18 B:** no se tocó. El tiempo de balón en juego depende del ritmo y se mide de nuevo abajo.

**Descartado:**
- Pase mínimo de 8 m: los pases completados bajaban a 0,70 y las faltas subían a 48.
- Pasar antes al estar presionado: sin efecto.
- Un portero que atrapa más los tiros fuertes: sin efecto.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U30 | U31 | Real |
|---|---|---|---|
| Goles | 6,5 | 5,4 | 2,6–2,9 |
| Intentos | 57 | 44 | 25–30 |
| Goles por intento | 0,11 | 0,11 | 0,09–0,13 |
| Pases | 1407 | 969 | 850–945 |
| Pases por minuto real | 15,5 | 10,8 | ~10 |
| Penaltis | 1,5 | 0,85 | ~0,3 |
| Córneres | 19,9 | 14,8 | ~10 |
| Faltas | 30 | 33 | 21–30 |
| Faltas por amarilla | 6,7 | 8,0 | 4,5–7,5 |
| Rojas | 0,08 | 0,05 | ~0,1–0,2 |
| Saques de banda | 63 | 98 | 35–45 |
| Pases completados | 0,75 | 0,71 | 0,78–0,86 |
| Balón en juego (min) | 68 | 66 | 55–59 |

- Puerta de realismo: 2/8. Entran goles por intento y más goles al final; faltas por amarilla queda justo fuera (8,0).
- **Lo bueno:** el ritmo ya es real (969 pases, 10,8 por minuto). Los intentos bajan un 24 %, los goles un 17 % y los penaltis casi a la mitad.
- **Lo nuevo que sale mal:**
  - los saques de banda casi se duplican (98; real 35–45): con más tiempo en los pies, la CPU pierde más balones por la banda;
  - los pases completados siguen bajos (0,71);
  - hay más cambios de posesión (~650 por 90).

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U32 (R7), a elegir
- **P19, pérdidas en SIMULACIÓN (saques de banda 98, pases completados 0,71, ~650 posesiones):**
  - A (recomendada): medir primero dónde y cómo se pierde (conducción contra la banda, pase interceptado, control fallido). Luego corregir la causa principal: conducción hacia dentro cerca de la banda, primer control más seguro a ritmo real o pases cortos menos lentos.
  - B: solo la conducción cerca de la banda.
- **P20, goles (5,4; real ~2,7):**
  - A (recomendada): tras P19, reducir los intentos hasta ~30. Los goles por intento ya están en banda, así que deberían bajar solos a ~3,5.
  - B: bajar ya la puntería otra vez.
- **P21, faltas (33) y faltas por amarilla (8,0):**
  - A: un ajuste fino del árbitro en SIMULACIÓN.
  - B: esperar a P19.
