# U26 — modo SIMULACIÓN: primera medida (R1)

Datos: `docs/tracking/rounds/U26/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m, `node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4`) y
`realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s, campo ×1,5).

## Qué se hizo
- **P3 (todos los modos):** el receptor de la CPU frena o espera el balón cuando tiene tiempo
  (`ai.roles.receive`). Saques de banda propios que salen sin tocar: 17 % → 0 %.
- **P2:** opción MODE = ARCADE / SIMULACIÓN y SIM LENGTH = 2 × 10 / 20 / 45 min. En SIMULACIÓN
  el campo es el real (×1) y la sim usa su propio tuning (`gameplay.simulation.overlay`). ARCADE no cambia
  (mismos hashes). Online: manda la opción del anfitrión (PROTO 10).
- **P1 (solo SIMULACIÓN):** velocidades reales y trote.

## Físico (SIMULACIÓN, antes → después del overlay P1)
| Medida | Sin overlay | Con overlay | Real |
|---|---|---|---|
| Punta media (km/h) | 48 | 33 | 32–35 |
| Punta máxima (km/h) | 59 | 40 | ~37 |
| Metros por minuto real | 408 | 187 | 110–128 |
| Tiempo > 25 km/h | 59 % | 13 % | 2–3 % |
| Tiempo andando (< 7 km/h) | 11 % | 22 % | 40–50 % |

## El hallazgo grande: el ritmo
En 90 minutos reales el partido de SIMULACIÓN tiene **37 goles, 325 tiros y 3300 pases**
(real: 2,7 goles, 25–30 tiros, ~900 pases). Por minuto real: 3,2 tiros (real 0,3) y 33 pases (real ~10).
El juego decide unas 3–10 veces más rápido que el fútbol real; las velocidades por sí solas no lo arreglan,
y gran parte de los metros de más viene de reposicionarse tras cada pase.

Otras medidas en SIMULACIÓN: balón en juego 78 de 90 min (real 55–59); el 81 % de los tiros desde fuera
del área; a puerta 0,475 (real 0,30–0,40); puerta de realismo 1/8 (solo goles por tiro en banda).

ARCADE (con P3): puerta 4/8, 2,2 goles por partido, como antes.

## Propuestas para U27 (R2), a elegir
- **P4 ritmo en SIMULACIÓN.**
  - A (recomendada): la CPU conserva el balón: tiempo mínimo con el balón, pase atrás o de seguridad
    cuando no hay progresión clara, y menos tiros lejanos (umbral de tiro más alto en el overlay).
    Medida: pases y tiros por minuto real.
  - B: solo subir el umbral de tiro lejano (más simple; baja tiros, no pases).
- **P5 tiempo muerto.** A (recomendada): en SIMULACIÓN las reanudaciones tardan lo real
  (saque de banda ~10 s, de puerta ~20 s, falta ~20–30 s, gol ~60 s). B: dejarlo como está.
- **P6 tiros que se van fuera.** A: más error de dirección en tiros lejanos y con presión
  (también arregla los saques de puerta y córneres que faltan). B: solo en SIMULACIÓN.
