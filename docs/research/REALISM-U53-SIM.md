# U53 / R28 — Cabezazos medidos y SIMULACIÓN revisada a la vista

Ronda pedida por el dueño: «Sí» (P65 A + P66 A).

## P65 A — ¿De dónde salen tantos cabezazos? (14,6 por partido; real ~5)

### Cómo se mide
- La sonda `tools/qa/realism.mjs` guarda ahora, en cada remate, el golpeo anterior:
  - el tipo de golpeo;
  - si lo dio un compañero (1) o un rival (0);
  - cuántos segundos pasaron.
- Medido en 40 × 2×45 con semilla 501 (`docs/tracking/rounds/U53/headers-p65-baseline.json`).

### Origen de los cabezazos (13,3 por partido)

| Origen | Por partido |
|---|---|
| Centro de un compañero en juego | 4,65 |
| Córner | 2,23 |
| Tras un cabezazo del rival (el «ping-pong» aéreo) | ~4,2 |
| Resto (despejes, rechaces, saques) | ~2,2 |

### Qué se probó y por qué no se envió
Prueba: el atacante sin rival cerca controla con el pecho o el pie en lugar de rematar de cabeza (`headerLoose` / `boxControlFree`).
- Los cabezazos solo bajan de 13,3 a 11,9.
- El ping-pong baja a 2,8.
- Pero los goles caen de 2,93 a 2,23, fuera de la banda real.
- Al controlar, el atacante pierde el balón antes de rematar.

**Conclusión:** el exceso viene sobre todo del ping-pong aéreo y del volumen de centros, no del atacante libre. El código se revirtió.

## P66 A — La SIMULACIÓN vista en el navegador

- Nuevo `?scene=match&cpu=1&sim=1`: un partido CPU contra CPU en modo SIMULACIÓN (tuning propio, campo real) para revisión visual.
- Se capturaron 16 fotogramas (cada 6 s, semilla 501); los elegidos están en `docs/tracking/rounds/U53/view/`. No hubo errores de consola.
- **Bien:**
  - posiciones y escalonamiento creíbles;
  - el portero en su línea;
  - el árbitro sigue la jugada;
  - el gol y el saque de centro se ven correctos.
- **Problema visible — tiempo muerto estático:**
  - Tras una falta (55 s) la jugada queda parada unos 18–24 s (`restartExtra_s.freekick` 24 s; córner 25, saque de puerta 22).
  - Los fotogramas f10 y f12 (60 s y 72 s) son casi iguales: los jugadores quietos y la cámara fija.
  - El reloj es fiel a la realidad, pero en pantalla parece una pausa.
  - Las cifras no lo veían.

## Resultado final (120 × 2×45)

- Sin cambios de tuning: SIMULACIÓN igual que en U52.
  - Puerta 8/8.
  - Goles 2,96.
  - Proporción de goles de balón parado 0,268.
- Arcade sin cambios (6/8).

## Opciones para U54
- **P67:** llenar el tiempo muerto.
  - **A:** acelerar visualmente las pausas largas, avisando en el HUD (el reloj y la estadística no cambian).
  - **B:** animar la espera: colocar la barrera, carreras de los jugadores, el lanzador que coloca el balón.
- **P68:** reducir el ping-pong aéreo.
  - **A:** el defensor que gana el balón por alto lo dirige a un compañero o al suelo en lugar de devolverlo al área.
  - **B:** menos centros desde lejos.
