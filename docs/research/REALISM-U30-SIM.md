# U30 — repliegue, portero de cerca, penaltis y rojas (R5)

Elección del dueño: «Lo recomendado U30» = P13 A, P14 A, P15 A (docs/research/REALISM-U29-SIM.md).
Datos: `docs/tracking/rounds/U30/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).

## Primero medir
He añadido a la sonda: posesiones, dónde se pierde el balón, entradas al área, defensores por detrás del balón en esa entrada, y cuánto ha durado la posesión al llegar al área. Por 90 minutos, antes de U30:
- **~570 cambios de posesión.** Un tercio son balones divididos que el mismo equipo recupera en menos de 3 s.
- **48 entradas al área.**
- **Solo 3,3 defensores de campo por detrás del balón** cuando el rival entra en el área (real ~6–8).
- **El 65 % de las entradas llega menos de 5 s después de recuperar el balón:** rechaces y segundas jugadas cerca del área.
- **Tiros con 64 partidos:**
  - desde 16–25 m marcan ya un 5 % (real ~4 %); el 9 % de U29 incluía balón parado;
  - el problema está cerca: los tiros rasos a menos de 16 m marcan un 29 % (real ~12–15 %).

## P13 A: qué funcionó y qué no
Probé cinco palancas defensivas con 32–64 partidos:

| Palanca | Efecto |
|---|---|
| Dos presionadores y más radio | ninguno medible |
| Contrapresión tras pérdida | ninguno (la táctica del equipo la sobrescribe) |
| Volver más rápido a la posición | ninguno claro |
| Ir a por cualquier pase alcanzable antes que el receptor | ninguno (descartado y borrado) |
| **Esprintar de vuelta si estás por delante del balón** | **3,1 → 3,5 defensores por detrás, entradas al área −5 a −10 %** (lo dejo) |

**Conclusión honesta:** la defensa no es lo que genera tantas llegadas. El juego va demasiado rápido: 15,5 pases por minuto real (real ~10) y 68 minutos de balón en juego (real 55–59). Por eso hay más del doble de posesiones y de llegadas.

## P14 A y P15 A
- **Portero (P14):** como los tiros lejanos ya estaban bien, ajusté los cercanos:
  - más reflejos (0,4 → 0,6) y algo más de alcance en la estirada (2,8 → 3,0 m);
  - descartado: adelantar al portero para cerrar el ángulo, porque así entraban los tiros lejanos con efecto (15 %).
- **Penaltis (P14):**
  - el portero que sale derriba menos (0,4 → 0,15);
  - los defensores cargan menos dentro de su área (×0,4, nuevo `tackle.boxFoulMul`, solo en SIMULACIÓN).
- **Rojas (P15):** el jugador ya amonestado tiene más margen. El umbral de segunda amarilla sube +0,8 en vez de +0,3, y la amarilla táctica a un amonestado baja ×0,2 en vez de ×0,5.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U29 | U30 | Real |
|---|---|---|---|
| Goles | 9,0 | 6,5 | 2,6–2,9 |
| Intentos | 58 | 57 | 25–30 |
| Goles por intento | 0,15 | 0,11 | 0,09–0,13 |
| Paradas sobre tiros a puerta | 0,75 | 0,81 | 0,65–0,75 |
| Intentos bloqueados | 23 % | 24 % | ~25 % |
| Faltas | 28 | 30 | 21–30 |
| Faltas por amarilla | 5,5 | 6,7 | 4,5–7,5 |
| Rojas | 0,58 | 0,08 | ~0,1–0,2 |
| Penaltis | 2,0 | 1,5 | ~0,3 |
| Córneres | 17,5 | 19,9 | ~10 |
| Pases | 1397 | 1407 | 850–945 |
| Balón en juego (min) | 68 | 68 | 55–59 |

- Puerta de realismo: 3/8. Entran goles por intento, faltas por amarilla y más goles al final.
- Las paradas se pasan un poco de la banda (0,81). Hay más córneres porque el portero desvía más.
- Penaltis: ahora la mayor fuente es la falta aérea en el área (0,65 por partido).

## ARCADE
- Sin cambios: 1,3 goles por partido y puerta 6/8.

## Propuestas para U31 (R6), a elegir
- **P16, ritmo de juego en SIMULACIÓN (la causa de las 57 llegadas):**
  - A (recomendada): la CPU juega más pausada. Más tiempo con el balón antes de pasar y menos pases cortos arriesgados. Objetivo: ~10 pases por minuto, ~50 % menos posesiones y ~30 intentos.
  - B: solo menos pases arriesgados hacia delante.
- **P17, penaltis por juego aéreo y córneres en SIMULACIÓN:**
  - A (recomendada): menos faltas aéreas en el área y que el portero atrape más en vez de desviar (menos córneres).
  - B: dejarlo.
- **P18, balón en juego (68 min; real 55–59):**
  - A: saques de banda y de puerta algo más lentos.
  - B: esperar a P16, que cambia el número de saques.
