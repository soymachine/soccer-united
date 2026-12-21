# Modo manager — M1: datos de 1990–91 (5 ligas)

_U17/M1, 2026-12-17. Herramientas en `tools/data/manager/`; datos para el juego en `data/manager/1990/`. Los nombres reales solo están en la caché local `data/manager-cache/` (ignorada por git). Este informe da recuentos y los nombres de club **del juego** (derivados de la ciudad, D-U16-2), nunca nombres reales de jugadores._

## 1. Resumen

- **Las 5 primeras divisiones de 1990–91 ya tienen datos para el juego**: Inglaterra (20 clubes), España (20), Italia (18), Alemania Occidental (18) y Francia (20). 96 clubes, 2.458 jugadores reales con nombre alterado y 86 generados para cubrir huecos.
- **Ningún club falla la validación** (18–26 jugadores, ≥ 2 porteros, líneas equilibradas) después del relleno.
- **Italia mejora mucho** gracias a las páginas de temporada de la Wikipedia italiana (18 de 18): 27 jugadores por club, 99 % reales, partidos de liga de la temporada para el 82 %.
- **Francia** pasa de 17,6 jugadores por club en M0 a 22,6 reales seguros (+ borde y generados: 24,7 por club, 96 % reales).
- **España es la liga con más huecos**: Wikidata casi no fecha las etapas de los jugadores españoles y solo 3 clubes tienen página de temporada en inglés. Con la Wikipedia española (tabla "Clubes" de cada artículo) quedan 20,4 seguros por club; 7 clubes tienen menos de 18 seguros y se completan con jugadores de borde y generados (90 % reales).
- **Segundas divisiones generadas** para los 5 países (20 clubes; Inglaterra 24), con nombres de otras ciudades del país y plantillas inventadas de nivel más bajo.
- **Peticiones**: ~3.400 nuevas (probes de España, Italia y Alemania en inglés + paso por las Wikipedias de cada país), **0 respuestas 429**.

| Liga | Clubes | Jugadores/club | Reales (seguros + borde) | % reales | Generados | Clubes que fallaban la validación solo con seguros | Clubes con < 18 seguros | Fallan después |
|---|---|---|---|---|---|---|---|---|
| Inglaterra | 20 | 30.1 | 599 (599 + 0) | 100 % | 3 | 4 | 0 | 0 |
| España | 20 | 25.1 | 451 (408 + 43) | 90 % | 50 | 13 | 7 | 0 |
| Italia | 18 | 27.1 | 483 (481 + 2) | 99 % | 4 | 6 | 0 | 0 |
| Alemania (RFA) | 18 | 25.6 | 451 (444 + 7) | 98 % | 9 | 5 | 0 | 0 |
| Francia | 20 | 24.7 | 474 (453 + 21) | 96 % | 20 | 7 | 1 | 0 |

Calidad de los datos de los jugadores reales (los que se publican):

| Liga | Jugadores reales | F. nac. real % | Partidos (temporada o etapa) % | Partidos de la temporada % | Altura real % |
|---|---|---|---|---|---|
| Inglaterra | 599 | 99 | 98 | 22 | 85 |
| España | 451 | 97 | 79 | 23 | 75 |
| Italia | 483 | 85 | 92 | 82 | 69 |
| Alemania | 451 | 98 | 94 | 22 | 88 |
| Francia | 474 | 100 | 83 | 0 | 93 |

El pie no está en ninguna fuente: siempre se genera.

## 2. De dónde sale cada jugador

Se usan cuatro fuentes, en este orden:

1. **Wikipedia inglesa** (la prueba M0, ahora en las 5 ligas): página de temporada del club, artículos de los jugadores y Wikidata "miembro del equipo" (P54) con fechas.
2. **Wikipedia de cada país** (nuevo, `native.mjs`): francesa, alemana, italiana y española, cada una con su propio lector de ficha y de trayectoria (`parse-native.mjs`).
   - **Jugadores sin artículo en inglés** que Wikidata pone en el club en 1990–91: se lee su artículo en el idioma del país. Cuentan si su trayectoria los pone en el club esa temporada.
   - **P54 sin fechas**: Wikidata dice que el jugador estuvo en el club, pero no cuándo. Se miran los que tenían 16–36 años en 1990 y decide la trayectoria del artículo (del país, o si no, el inglés).
   - **Italia**: la Wikipedia italiana tiene una página de temporada para cada club de la Serie A 1990–91, con la plantilla ("Rosa") y los partidos de liga de cada jugador. Se leen las 18. Cuando la página trae 18 jugadores o más, manda: quien no está en ella (y no está en la página inglesa) pasa a "de borde". Para Francia, Alemania y España no hay páginas así para esa temporada (comprobado).
3. **Wikidata** sin artículo: solo si las fechas de P54 cubren la temporada entera.
4. **Jugadores generados** para lo que falte (marcados `src: "gen"`).

Reglas:

- **Seguros**: la etapa en el club cubre 1990–91 entera (o el jugador está en la plantilla de la página de temporada).
- **De borde**: la etapa empieza en 1991 o acaba en 1990 (pudo fichar en enero o irse en verano). Solo se usan para llegar a 22 jugadores, y quedan marcados (`member: "...-edge"`).
- **Equipos filiales** ("B", Castilla, Atlético de un filial, Amateure, Primavera…): nunca cuentan como primer equipo.
- **Un jugador, un club**: si aparece en dos clubes, gana la página de temporada; después, la etapa segura (la cesión gana al club de origen); después, Wikidata.
- **Primer equipo y filial** (U61, `select.mjs`): primero se unen los registros repetidos de una misma persona. Entra en el primer equipo quien jugó al menos 1 partido de liga (máximo 26; salen antes los de menos partidos). Las demás fuentes solo completan hasta 22. Los jóvenes sin partidos (≤ 22 años) pasan a la lista de reservas (`res: 1`, máximo 8).
- **Fechas desconocidas** (U61): edad y día generados con semilla, nunca una fecha fija.
- **Relleno**: hasta 22 jugadores con al menos 2 porteros, 7 defensas, 7 centrocampistas y 4 delanteros (primero lo que falte en cada línea). Máximo 26 (U61; antes 35).
- **Validación** (se comprueba en cada club publicado): 18–35 jugadores, ≥ 2 porteros, ≥ 5 defensas, ≥ 5 centrocampistas, ≥ 3 delanteros, todos con posición.
- **Peticiones**: las mismas reglas de M0. User-Agent genérico, una petición cada 1,1 s como mínimo (2,2 s cuando dos procesos iban a la vez), caché de todo. **Ningún 429.**

## 3. Cobertura por liga

Columnas: _Reales seguros_ = jugadores reales que cumplen la regla de temporada entera; _De borde_ = reales de etapa límite usados para llegar a 22; _Origen_ = seguros + borde por fuente (página de temporada / artículo inglés / artículo del país / solo Wikidata); _Fallos antes de rellenar_ = lo que la validación diría con solo los seguros.

### Inglaterra (eng1)

| Pos. | Club (nombre en el juego) | Reales seguros | Reales de borde | Generados | Total | Porteros | Origen (temp./art. inglés/art. nativo/wikidata) | Fallos antes de rellenar |
|---|---|---|---|---|---|---|---|---|
| 1 | Highbury | 32 | 0 | 0 | 32 | 2 | 19/13/0/0 | — |
| 2 | Anfield | 34 | 0 | 0 | 34 | 3 | 28/6/0/0 | — |
| 3 | Croydon | 34 | 0 | 0 | 34 | 4 | 31/2/0/1 | player without position |
| 4 | Leeds | 27 | 0 | 0 | 27 | 4 | 24/3/0/0 | — |
| 5 | Moss Side | 27 | 0 | 0 | 27 | 3 | 24/3/0/0 | — |
| 6 | Trafford | 35 | 0 | 0 | 35 | 5 | 26/9/0/0 | players 38 > 35 |
| 7 | Wimbledon | 29 | 0 | 0 | 29 | 2 | 28/1/0/0 | — |
| 8 | Nottingham | 35 | 0 | 0 | 35 | 3 | 33/2/0/0 | — |
| 9 | Everton | 30 | 0 | 0 | 30 | 3 | 24/5/0/1 | player without position |
| 10 | Tottenham | 30 | 0 | 0 | 30 | 3 | 29/1/0/0 | — |
| 11 | Chelsea | 29 | 0 | 0 | 29 | 3 | 29/0/0/0 | — |
| 12 | White City | 29 | 0 | 3 | 32 | 2 | 25/4/0/0 | MF 4 < 5 |
| 13 | Sheffield | 29 | 0 | 0 | 29 | 3 | 28/1/0/0 | — |
| 14 | Southampton | 30 | 0 | 0 | 30 | 2 | 29/1/0/0 | — |
| 15 | Norwich | 28 | 0 | 0 | 28 | 3 | 27/1/0/0 | — |
| 16 | Coventry | 31 | 0 | 0 | 31 | 3 | 30/1/0/0 | — |
| 17 | Birmingham | 27 | 0 | 0 | 27 | 2 | 22/5/0/0 | — |
| 18 | Luton | 30 | 0 | 0 | 30 | 2 | 28/2/0/0 | — |
| 19 | Sunderland | 26 | 0 | 0 | 26 | 2 | 25/1/0/0 | — |
| 20 | Derby | 27 | 0 | 0 | 27 | 3 | 26/1/0/0 | — |

### España (esp1)

| Pos. | Club (nombre en el juego) | Reales seguros | Reales de borde | Generados | Total | Porteros | Origen (temp./art. inglés/art. nativo/wikidata) | Fallos antes de rellenar |
|---|---|---|---|---|---|---|---|---|
| 1 | Les Corts | 35 | 0 | 0 | 35 | 3 | 30/1/4/0 | players 38 > 35; player without position |
| 2 | Arganzuela | 25 | 0 | 1 | 26 | 3 | 25/0/0/0 | — |
| 3 | Chamartín | 29 | 0 | 0 | 29 | 4 | 27/2/0/0 | — |
| 4 | Pamplona | 15 | 4 | 3 | 22 | 3 | 0/16/3/0 | players 15 < 18; MF 4 < 5; FW 2 < 3 |
| 5 | Gijón | 35 | 0 | 0 | 35 | 3 | 27/2/6/0 | — |
| 6 | Oviedo | 17 | 0 | 5 | 22 | 2 | 0/12/2/3 | players 17 < 18 |
| 7 | Valencia | 14 | 4 | 4 | 22 | 2 | 0/17/1/0 | players 14 < 18; MF 3 < 5 |
| 8 | Nervión | 19 | 3 | 1 | 23 | 3 | 0/17/5/0 | — |
| 9 | Valladolid | 23 | 0 | 1 | 24 | 2 | 0/15/6/2 | — |
| 10 | Logroño | 9 | 8 | 5 | 22 | 2 | 0/15/2/0 | players 9 < 18; GK 1 < 2; DF 3 < 5; MF 3 < 5; FW 1 < 3; player without position |
| 11 | Burgos | 10 | 4 | 8 | 22 | 2 | 0/10/4/0 | players 10 < 18; DF 2 < 5; MF 3 < 5 |
| 12 | Bilbao | 25 | 0 | 0 | 25 | 2 | 0/19/4/2 | — |
| 13 | San Sebastián | 24 | 0 | 4 | 28 | 3 | 0/15/6/3 | MF 3 < 5 |
| 14 | Tenerife | 16 | 6 | 3 | 25 | 4 | 0/17/5/0 | players 16 < 18; MF 3 < 5 |
| 15 | Palma | 20 | 2 | 2 | 24 | 3 | 0/18/2/2 | MF 4 < 5; player without position |
| 16 | Sarrià | 21 | 1 | 2 | 24 | 4 | 0/16/5/1 | — |
| 17 | Zaragoza | 20 | 2 | 1 | 23 | 3 | 0/16/3/3 | MF 4 < 5 |
| 18 | Cádiz | 11 | 5 | 6 | 22 | 2 | 0/14/2/0 | players 11 < 18; GK 0 < 2; DF 3 < 5 |
| 19 | Castellón | 19 | 3 | 1 | 23 | 2 | 0/8/14/0 | GK 1 < 2 |
| 20 | Heliópolis | 21 | 1 | 3 | 25 | 2 | 0/15/5/2 | GK 0 < 2; player without position |

### Italia (ita1)

| Pos. | Club (nombre en el juego) | Reales seguros | Reales de borde | Generados | Total | Porteros | Origen (temp./art. inglés/art. nativo/wikidata) | Fallos antes de rellenar |
|---|---|---|---|---|---|---|---|---|
| 1 | Genova Blucerchiata | 20 | 2 | 0 | 22 | 2 | 20/2/0/0 | — |
| 2 | Milano Rossonera | 34 | 0 | 0 | 34 | 3 | 34/0/0/0 | — |
| 3 | Milano Nerazzurra | 27 | 0 | 0 | 27 | 4 | 25/1/1/0 | — |
| 4 | Genova Rossoblù | 22 | 0 | 1 | 23 | 3 | 2/14/6/0 | — |
| 5 | Torino Granata | 29 | 0 | 0 | 29 | 4 | 6/20/3/0 | — |
| 6 | Parma | 29 | 0 | 0 | 29 | 2 | 24/0/5/0 | — |
| 7 | Torino Bianconera | 23 | 0 | 0 | 23 | 3 | 23/0/0/0 | — |
| 8 | Napoli | 26 | 0 | 0 | 26 | 4 | 24/0/2/0 | player without position |
| 9 | Roma Giallorossa | 29 | 0 | 0 | 29 | 5 | 29/0/0/0 | — |
| 10 | Bergamo | 28 | 0 | 1 | 29 | 4 | 7/15/6/0 | player without position |
| 11 | Roma Biancoceleste | 35 | 0 | 0 | 35 | 2 | 30/0/5/0 | players 36 > 35 |
| 12 | Firenze | 23 | 0 | 1 | 24 | 2 | 3/17/3/0 | — |
| 13 | Bari | 25 | 0 | 0 | 25 | 2 | 3/16/6/0 | — |
| 14 | Cagliari | 24 | 0 | 1 | 25 | 2 | 6/12/6/0 | player without position |
| 15 | Lecce | 28 | 0 | 0 | 28 | 2 | 7/11/10/0 | player without position |
| 16 | Pisa | 26 | 0 | 0 | 26 | 3 | 6/8/12/0 | — |
| 17 | Cesena | 27 | 0 | 0 | 27 | 4 | 7/10/9/1 | — |
| 18 | Bologna | 26 | 0 | 0 | 26 | 3 | 3/15/8/0 | player without position |

### Alemania (RFA) (ger1)

| Pos. | Club (nombre en el juego) | Reales seguros | Reales de borde | Generados | Total | Porteros | Origen (temp./art. inglés/art. nativo/wikidata) | Fallos antes de rellenar |
|---|---|---|---|---|---|---|---|---|
| 1 | Kaiserslautern | 31 | 0 | 0 | 31 | 2 | 27/1/3/0 | player without position |
| 2 | München | 31 | 0 | 0 | 31 | 4 | 26/2/3/0 | — |
| 3 | Bremen | 24 | 0 | 2 | 26 | 2 | 0/22/2/0 | — |
| 4 | Frankfurt | 27 | 0 | 0 | 27 | 2 | 23/0/2/2 | player without position |
| 5 | Hamburg Rothosen | 23 | 0 | 1 | 24 | 2 | 0/19/4/0 | — |
| 6 | Stuttgart | 28 | 0 | 0 | 28 | 3 | 0/24/4/0 | — |
| 7 | Köln | 22 | 0 | 1 | 23 | 2 | 0/20/1/1 | player without position |
| 8 | Leverkusen | 26 | 0 | 0 | 26 | 2 | 0/22/4/0 | — |
| 9 | Mönchengladbach | 22 | 0 | 0 | 22 | 2 | 0/20/1/1 | — |
| 10 | Dortmund | 28 | 0 | 0 | 28 | 3 | 26/0/2/0 | — |
| 11 | Wattenscheid | 20 | 2 | 0 | 22 | 2 | 0/12/10/0 | — |
| 12 | Düsseldorf | 24 | 0 | 0 | 24 | 2 | 0/19/5/0 | — |
| 13 | Karlsruhe | 24 | 0 | 0 | 24 | 2 | 0/21/3/0 | — |
| 14 | Bochum Blau | 31 | 0 | 0 | 31 | 3 | 29/1/1/0 | — |
| 15 | Nürnberg | 22 | 0 | 3 | 25 | 2 | 0/18/4/0 | GK 1 < 2; FW 2 < 3 |
| 16 | St. Pauli | 19 | 3 | 1 | 23 | 2 | 0/16/6/0 | — |
| 17 | Krefeld | 21 | 1 | 1 | 23 | 2 | 0/17/5/0 | GK 1 < 2 |
| 18 | Berlin | 21 | 1 | 0 | 22 | 2 | 0/20/2/0 | — |

### Francia (fra1)

| Pos. | Club (nombre en el juego) | Reales seguros | Reales de borde | Generados | Total | Porteros | Origen (temp./art. inglés/art. nativo/wikidata) | Fallos antes de rellenar |
|---|---|---|---|---|---|---|---|---|
| 1 | Marseille | 25 | 0 | 0 | 25 | 3 | 0/22/3/0 | — |
| 2 | Monaco | 29 | 0 | 0 | 29 | 4 | 0/27/2/0 | — |
| 3 | Auxerre | 22 | 0 | 0 | 22 | 2 | 0/19/1/2 | — |
| 4 | Cannes | 22 | 0 | 0 | 22 | 2 | 0/16/4/2 | — |
| 5 | Lyon | 20 | 2 | 0 | 22 | 2 | 0/15/7/0 | — |
| 6 | Lille | 20 | 2 | 3 | 25 | 2 | 0/15/5/2 | GK 1 < 2 |
| 7 | Montpellier | 26 | 0 | 1 | 27 | 2 | 0/18/4/4 | — |
| 8 | Caen | 19 | 3 | 0 | 22 | 2 | 0/19/2/1 | — |
| 9 | Paris | 35 | 0 | 0 | 35 | 5 | 31/3/1/0 | players 37 > 35 |
| 10 | Bordeaux | 20 | 2 | 0 | 22 | 3 | 0/19/3/0 | — |
| 11 | Brest | 20 | 2 | 2 | 24 | 4 | 0/17/5/0 | player without position |
| 12 | Metz | 25 | 0 | 1 | 26 | 2 | 0/20/5/0 | GK 1 < 2 |
| 13 | Saint-Étienne | 20 | 2 | 5 | 27 | 2 | 0/15/4/3 | GK 1 < 2; MF 3 < 5 |
| 14 | Nice | 24 | 0 | 0 | 24 | 2 | 0/18/4/2 | — |
| 15 | Nantes | 24 | 0 | 0 | 24 | 2 | 0/22/1/1 | — |
| 16 | Toulon | 17 | 5 | 3 | 25 | 3 | 0/18/4/0 | players 17 < 18; DF 4 < 5 |
| 17 | Nancy | 21 | 1 | 1 | 23 | 2 | 0/15/7/0 | — |
| 18 | Sochaux | 21 | 1 | 0 | 22 | 2 | 0/14/6/2 | — |
| 19 | Toulouse | 21 | 1 | 3 | 25 | 3 | 0/13/5/4 | FW 2 < 3 |
| 20 | Rennes | 22 | 0 | 1 | 23 | 2 | 0/14/8/0 | — |

## 4. Valoraciones

Escala de 1 a 10, los mismos 10 atributos del juego (velocidad, tiro, pase, entrada, parada, resistencia, colocación, visión, cabeza, regate). Fórmula sencilla y revisable (`tools/data/manager/ratings.mjs`):

- **Nivel general O** = 2,4 + 5,6 · q · L (entre 2 y 9), con q = 0,34 · internacionalidades + 0,26 · regularidad + 0,22 · nivel del club + 0,18 · edad.
  - _Internacionalidades_: las del artículo son de toda la carrera, así que se descuentan por edad (a un chico de 19 años solo le cuenta una parte). Escala logarítmica: 90 partidos = 1.
  - _Regularidad_: partidos de liga de esa temporada / partidos de la liga; si no los hay, partidos por temporada de su etapa en el club / 30; si no, 0,4.
  - _Nivel del club_: puesto final (1.º = 1, último = 0).
  - _Edad_: 1 entre 24 y 30 años; baja hacia los 17 y hacia los 35.
  - _L_ (nivel de la liga en 1990): Italia 1,00; Alemania y España 0,97; Inglaterra 0,95; Francia 0,94.
  - Calibrado para que los diez mejores del campeón ≈ las mejores selecciones del modo copa (`data/teams.json`, media de campo ≈ 6,5–7).
- **Atributos** = O + perfil del puesto (p. ej. defensa: +1,5 entrada, +1 cabeza; delantero: +1,5 tiro, +1 velocidad) + goles por partido (tiro) + altura (cabeza) + edad (velocidad, resistencia) + un poco de ruido fijo por jugador.
- **Potencial** = O a partir de 27 años; antes, O + 0,35 · (24 − edad) + lo que añaden sus internacionalidades futuras (la "carrera posterior").
- **Ajustes a mano**: `tools/data/manager/rating-overrides.json` (por identificador de Wikidata, solo en herramientas): nivel general, potencial o atributos sueltos. Ahora tiene 81 entradas: las figuras de la época (balones de oro, internacionales de primera fila), para que no dependan solo de la fórmula.
- **Generados**: en un club de primera, al nivel del cuartil bajo de sus jugadores reales − 0,3. Segundas divisiones: 3,4–4,4.
- **Pie**: Wikidata no lo trae; se genera (78 % diestros, 18 % zurdos, 4 % ambos).

Resultado (media de los 10 mejores jugadores de campo de cada club, sin la parada):

| Liga | Campeón | Mejor club | Media de la liga | Peor club |
|---|---|---|---|---|
| Inglaterra | 6,8 | 7,3 | 6,0 | 4,9 |
| España | 7,6 | 7,6 | 5,8 | 4,6 |
| Italia | 7,4 | 7,7 | 6,1 | 5,0 |
| Alemania | 6,7 | 7,5 | 5,8 | 4,8 |
| Francia | 8,1 | 8,1 | 5,8 | 4,7 |
| Segundas (generadas) | — | 4,6–5,0 | 4,3–4,4 | 3,7–3,9 |

Como referencia, las selecciones del modo copa: nivel 1 = 6,5; nivel 2 = 5,9; nivel 3 = 5,4. El Marsella sale alto (muchos internacionales y cinco ajustes a mano); es lo primero que revisaría si se juega desequilibrado.

## 5. Nombres

- **Jugadores**: "inicial. apellido alterado" (como el modo copa). El apellido cambia 1 letra o sonido (2 si tiene 8 letras o más): c↔k, v↔b, z↔s, consonante doble o simple, ph→f, final -o en nombres latinos… Los acentos solos no cuentan como cambio. Nombres de un solo término (habituales en España) se alteran igual.
- **Comprobación** en cada generación (solo en la caché): ningún nombre publicado coincide con el real del jugador, ni con la forma "inicial. apellido" de ningún jugador real de la caché. Los nombres generados se repiten si su apellido es el de algún jugador real. Resultado de esta generación: 2.458 nombres reales comprobados, 0 fallos; ningún nombre publicado es el nombre completo de un jugador real de la caché.
- **Clubes**: tabla `tools/data/manager/club-names.json` (D-U16-2). Ciudades con varios clubes en primera: Londres (Highbury, Tottenham, Chelsea, Croydon, White City, Wimbledon), Mánchester (Trafford, Moss Side), Liverpool (Anfield, Everton), Madrid (Chamartín, Arganzuela), Barcelona (Les Corts, Sarrià), Sevilla (Nervión, Heliópolis), Milán, Génova, Turín y Roma (ciudad + color: Milano Rossonera / Nerazzurra, Genova Blucerchiata / Rossoblù, Torino Bianconera / Granata, Roma Giallorossa / Biancoceleste), Hamburgo (St. Pauli, Hamburg Rothosen), Bochum (Wattenscheid, Bochum Blau). Equipaciones: colores de principios de los 90, puestos a mano.
- **Segundas divisiones**: clubes con nombre de otras ciudades del país, plantillas de 22 generadas.

## 6. Archivos para el juego

| Archivo | Tamaño | Contenido |
|---|---|---|
| `data/manager/1990/leagues.json` | 6 kB | 10 ligas: las 5 primeras (tier 1) y 5 segundas generadas (tier 2, `synthetic: true`); `relegate`/`promote` 3 (Italia 4), 2 puntos por victoria salvo Inglaterra (3), límite de extranjeros 3 |
| `data/manager/1990/clubs.json` | 75 kB | 200 clubes (96 reales + 104 generados), uno por línea: `id`, `league`, `name`, `short` (≤ 10 letras), `nameSource` (`city`/`district`/`colour`/`synthetic`), `country`, `kits.home/away` (`pattern`, `shirt`, `shirt2`, `shorts`, `socks`), `reputation` 1–10, `finalPos` (puesto real en 1990–91), `synthetic` |
| `data/manager/1990/players.json` | 1,97 MB (206 kB con gzip) | 4.832 jugadores, uno por línea: `id`, `club`, `name`, `short`, `shortAscii` (solo si cambia), `nat`, `birth`, `pos`, `foot`, `heightCm`, `attrs` (10 números en el orden de la lista `attrs` de cabecera), `potential`, `look` (como `data/teams.json`), `contract` (`until`, `wage`), `value`, `src` (de dónde sale cada dato; `"gen"` = generado) |

- Sin nombres reales de jugadores, sin títulos de artículos y sin identificadores de Wikidata (lo comprueban `build.mjs` y `tests/manager-m1-squad.test.mjs`).
- `node tools/data/manager/build.mjs --check` confirma que los archivos están al día y que la generación es determinista (todo lo aleatorio va con semilla).

## 7. Herramientas

- `native.mjs --league fra1|esp1|ita1|ger1 --year 1990 [--offline] [--gap ms]`: paso por la Wikipedia del país (después de `probe.mjs`).
- `parse-native.mjs`: fichas y trayectorias en francés, alemán, italiano y español; páginas de temporada italianas; tabla "Clubes" española.
- `build.mjs [--year 1990] [--check]`: genera `data/manager/1990/*.json`, el informe de huecos y la comprobación de nombres (en `data/manager-cache/build/`). `--check` falla si los archivos no están al día.
- `names.mjs` (alteración y nombres inventados), `ratings.mjs` (valoraciones), `squad.mjs` (validación, relleno, segundas divisiones, aspecto, nacionalidades), `report-m1.mjs` (tablas de este informe).
- Tablas a mano: `club-names.json`, `second-division.json`, `rating-overrides.json`.
- Pruebas: `tests/manager-m1-native.test.mjs`, `tests/manager-m1-names.test.mjs`, `tests/manager-m1-squad.test.mjs` (nombres inventados, sin red).

## 8. Límites conocidos

- **España**: 7 clubes tienen menos de 18 jugadores seguros (Logroño 9, Burgos 10, Cádiz 11, Valencia 14, Pamplona 15, Tenerife 16, Oviedo 17). Se completan con jugadores de borde (43) y generados (50). La Wikipedia española no tiene páginas de temporada por club para 1990–91.
- **Borde por años, no por fechas** (igual que en M0): un fichaje de enero de 1991 sale como "de borde".
- **Datos de 2026 para 1990**: las internacionalidades son las de toda la carrera (se descuentan por edad, pero es una aproximación). Las alturas son las actuales del artículo.
- **Aspecto** (piel, pelo) generado por nacionalidad, como en el modo copa: no refleja al jugador real.
- **Pie**: generado siempre.
- **Equipaciones**: puestas a mano de memoria; conviene una revisión visual en el juego.
- **Nombres de clubes**: en Barcelona, Madrid y Sevilla se aplica la regla del barrio a los dos clubes (Les Corts / Sarrià, Chamartín / Arganzuela, Nervión / Heliópolis). Si se prefiere que el club grande conserve el nombre de la ciudad, es un cambio de una línea en `club-names.json`.
- 23 jugadores reales tienen un apellido alterado que coincide con el apellido de otro jugador real (con otra inicial); la comprobación solo prohíbe la forma completa "inicial. apellido".
- Las páginas italianas usan códigos de país propios (SUN, RFT, JUG…): los más comunes se traducen; un código desconocido se publica tal cual.
