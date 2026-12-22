# U61 — Plantillas de 26, filial y segundas divisiones reales

_2026-12-22. Petición del dueño: rehacer las plantillas con un máximo de 26 y hacer todas las mejoras de la lista. Aquí solo hay recuentos y nombres de club del juego._

## Qué cambia al jugar
- **Primer equipo de 22 a 26 jugadores** (antes hasta 35). Entra quien jugó en liga esa temporada; lo demás solo completa hasta 22. El Barcelona pasa de 35 a 22.
- **Filial**: pestaña RESERVES en SQUAD con jóvenes de hasta 21 años. No cobran ni ocupan plaza hasta que subes a uno (PROMOTE). También puedes bajar a un joven (TO RESERVES).
- **Pantalla SQUAD**: orden por línea y nivel, papel (STARTER / SUB / YOUTH), partidos en tu temporada (GP) y partidos reales de liga (REAL).
- **Mercado**: no se puede fichar ni subir a nadie con 26 jugadores. Si vuelven cedidos y te pasas, el juego avisa.
- **Clubes de la CPU**: respetan los 26, venden y ceden a los jóvenes sin sitio.
- **Segundas divisiones reales** en Inglaterra, España, Italia y Alemania Occidental, con sus clubes, equipaciones y ascensos.
- **Partidas guardadas**: una carrera anterior sigue con los datos con los que empezó (`data/manager/1990-r1/`). Lo nuevo sale al empezar una carrera.

## Datos
| Liga | Clubes | Jugadores/club | Reales (seguros + borde) | % reales | Generados | Clubes que fallaban la validación solo con seguros | Clubes con < 18 seguros | Fallan después |
|---|---|---|---|---|---|---|---|---|
| Inglaterra | 20 | 23.4 | 466 (466 + 0) | 100 % | 1 | 1 | 0 | 0 |
| España | 20 | 22.4 | 407 (370 + 37) | 91 % | 41 | 9 | 5 | 0 |
| Italia | 18 | 22.2 | 398 (394 + 4) | 100 % | 1 | 0 | 0 | 0 |
| Alemania (RFA) | 18 | 22.3 | 400 (391 + 9) | 100 % | 2 | 3 | 0 | 0 |
| Francia | 20 | 22.2 | 440 (419 + 21) | 99 % | 4 | 5 | 0 | 0 |
| Inglaterra, segunda | 24 | 22.5 | 540 (517 + 23) | 100 % | 1 | 1 | 0 | 0 |
| España, segunda | 20 | 22.4 | 257 (185 + 72) | 57 % | 190 | 18 | 15 | 0 |
| Italia, segunda | 20 | 22.6 | 448 (421 + 27) | 99 % | 4 | 7 | 0 | 0 |
| Alemania (RFA), segunda | 20 | 22.3 | 360 (285 + 75) | 81 % | 85 | 12 | 8 | 0 |

- La segunda española es la que tiene menos datos publicados: 57 % reales. La alemana queda en el 81 %.
- La segunda francesa sigue inventada: tenía dos grupos y no se ha importado.
- Se han quitado los duplicados, la fecha de relleno 1965-07-01, un artículo de otra persona con el mismo nombre (padre e hijo) y jugadores de otras secciones o de clubes homónimos.
- Solo algunos clubes tienen partidos por jugador en las fuentes. En los demás, REAL sale como "-" y el papel depende del nivel.

## Economía
Con plantillas más cortas la masa salarial baja, y los clubes medianos ganaban demasiado (un 15 % de los ingresos, mediana). Los clubes de primera pagan ahora el equipo filial (6 % de los ingresos), solo en carreras nuevas. Medianas: grandes +27 %, medianos +8 %, modestos −5 %, segunda −4 %.

## Comprobaciones
- `u20-cpu-measure`: 5 temporadas con dos clubes, 0 infracciones (tamaño, líneas, extranjeros).
- `u21-rules-measure`: 834 fichajes de extranjeros, 0 infracciones.
- Guardar y cargar en cada jornada: la carrera sigue idéntica.
- Tests: fallan dos que no tienen que ver con esto (`match-view`, conocido; `sim-cold-alloc`, falla igual en la versión anterior en esta máquina) y sigue el pendiente (TODO) de memoria por tick.
- Capturas y lámina de equipaciones: `docs/tracking/rounds/U61/`.

## Pendiente
- Segunda francesa real.
- Tras la primera temporada casi todos los jugadores libres están retenidos por su club (norma anterior a Bosman), así que fuera del mercado hay pocos libres. El filial cubre las lesiones.
