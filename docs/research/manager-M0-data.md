# Modo manager — M0: prueba de datos (Wikipedia + Wikidata)

> **Actualización U17/M1:** las 5 ligas ya están procesadas y publicadas en `data/manager/1990/`. Cobertura final, valoraciones y nombres: [`manager-M1-data.md`](manager-M1-data.md).

_U16/M0, 2026-12-17. Solo herramientas: nada de esto se distribuye con el juego. Los nombres reales se quedan en la caché local `data/manager-cache/` (ignorada por git). Este informe solo da recuentos y nombres de club._

## 1. Resumen

- **Inglaterra 1990–91 está completa.** Los 20 clubes tienen página de temporada. Salen 615 jugadores (31 por club). El 99 % tiene fecha de nacimiento completa y el 100 % tiene posición. Ningún club queda con menos de 18 jugadores ni con menos de 2 porteros.
- **Francia 1990–91 tiene huecos.** Solo 3 de 20 clubes tienen página de temporada, y 2 de ellas no traen plantilla. La plantilla sale casi entera (91 %) de los artículos de cada jugador. Quedan 353 jugadores (17,6 por club). 12 clubes tienen menos de 18 jugadores y 10 tienen menos de 2 porteros.
- **Los jugadores que sí encontramos traen buenos datos en las dos ligas:** fecha de nacimiento 99 %, posición 100 %, altura 85–92 %.
- **Los partidos jugados en la temporada** solo aparecen cuando la página de temporada trae una tabla de estadísticas (22 % en Inglaterra, 0 % en Francia). Como sustituto, los partidos de la etapa en el club (tabla de trayectoria del artículo) cubren el 98 % en Inglaterra y el 86 % en Francia.
- **El pie no está en Wikidata** para estos jugadores (0 % en todas las pruebas). Habrá que generarlo.
- **1992–93 no es mejor que 1990–91.** En la muestra, la cobertura es prácticamente la misma (tabla del §5).
- **Recomendación: empezar en 1990–91** (§6).

## 2. Cómo se ha medido

- **Fuentes:**
  - página de la temporada de la liga (clubes, clasificación y goleadores);
  - página de la temporada de cada club (`1990–91 <club> season`): plantilla, posición, nacionalidad y, si los hay, partidos y goles;
  - artículo de cada jugador: fecha de nacimiento, posición, altura, tabla de trayectoria (club, años, partidos y goles) e internacionalidades;
  - Wikidata: fecha de nacimiento (P569), altura (P2048), pie (P552), posición (P413), país deportivo (P1532), y "miembro del equipo" (P54) con fechas de inicio y fin para saber quién estuvo en cada club.
- **Quién cuenta como jugador del club en 1990–91:**
  - todos los que aparecen en la página de temporada del club;
  - los candidatos de Wikidata P54, de los traspasos de entrada y de la tabla de goleadores, **si la tabla de trayectoria de su artículo los pone en el club en esa temporada**;
  - "seguro": la etapa empieza en 1990 o antes y termina en 1991 o después;
  - "dudoso": la etapa empieza en 1991 o termina en 1990 (pudo fichar en enero o irse en verano). **Los dudosos no cuentan** en las tablas; aparecen aparte.
- **Comprobación del método con Inglaterra** (donde las páginas de temporada dan la plantilla real): de 542 jugadores de las páginas de temporada con artículo, la tabla de trayectoria confirma al 90 % como "seguro", al 9 % como "dudoso" y no encuentra al 1 %. La lista P54 de Wikidata contiene al 96 % (524 de 547). Así que el método funciona bien donde hay artículos. En Francia el límite es que falten artículos, no el método.
- **Las peticiones** son lentas y respetuosas: una cada 1,1 s como mínimo, con un User-Agent genérico y reintentos con espera si llega un 429. La API de MediaWiki (`api.php`) devuelve 429 desde este entorno incluso con pausas largas. Por eso el texto de cada página se lee con `index.php?action=raw`, que sí responde. Wikidata se consulta por SPARQL (`query.wikidata.org`), de 50 en 50 jugadores. **No hubo ningún 429** en las ~2.000 peticiones de la prueba.

## 3. Inglaterra, First Division 1990–91 (liga completa)

Columnas: _Jugadores_ = seguros; _Dudosos_ = etapas que tocan el límite de la temporada; _Partidos temp._ = partidos de liga de esa temporada; _Partidos o etapa_ = esos partidos o, si faltan, los de la etapa en el club; _Origen_ = de dónde sale que el jugador estuvo en el club; _F. nac. de_ = de dónde sale la fecha de nacimiento.

| Club | Pág. temp. | Jugadores | Dudosos | F. nac. % | Pos. % | Partidos temp. % | Partidos o etapa % | Altura % | Pie % | Porteros | Origen (temp./artículo/wikidata) | F. nac. de (art./wd/falta) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Arsenal | sí | 33 | 13 | 100 | 100 | 52 | 100 | 88 | 0 | 2 | 19/14/0 | 33/0/0 |
| Liverpool | sí | 34 | 9 | 97 | 100 | 62 | 97 | 91 | 0 | 3 | 28/6/0 | 32/1/1 |
| Crystal Palace | sí | 34 | 12 | 100 | 97 | 0 | 94 | 88 | 0 | 4 | 31/2/1 | 34/0/0 |
| Leeds United | sí | 27 | 16 | 100 | 100 | 0 | 100 | 93 | 0 | 4 | 24/3/0 | 26/1/0 |
| Manchester City | sí | 28 | 16 | 100 | 100 | 0 | 96 | 89 | 0 | 3 | 25/3/0 | 28/0/0 |
| Manchester United | sí | 38 | 11 | 100 | 100 | 68 | 100 | 92 | 0 | 5 | 26/12/0 | 38/0/0 |
| Wimbledon | sí | 29 | 10 | 100 | 100 | 0 | 100 | 90 | 0 | 2 | 28/1/0 | 29/0/0 |
| Nottingham Forest | sí | 35 | 12 | 100 | 100 | 71 | 97 | 71 | 0 | 3 | 33/2/0 | 34/1/0 |
| Everton | sí | 31 | 9 | 97 | 97 | 0 | 90 | 74 | 0 | 3 | 25/5/1 | 31/0/0 |
| Tottenham Hotspur | sí | 30 | 10 | 100 | 100 | 0 | 97 | 87 | 0 | 3 | 29/1/0 | 29/1/0 |
| Chelsea | sí | 29 | 8 | 100 | 100 | 0 | 100 | 97 | 0 | 3 | 29/0/0 | 29/0/0 |
| Queens Park Rangers | sí | 29 | 12 | 100 | 100 | 83 | 100 | 93 | 0 | 2 | 25/4/0 | 29/0/0 |
| Sheffield United | sí | 31 | 15 | 100 | 100 | 0 | 100 | 90 | 0 | 3 | 30/1/0 | 30/1/0 |
| Southampton | sí | 30 | 13 | 100 | 100 | 0 | 100 | 90 | 0 | 2 | 29/1/0 | 29/1/0 |
| Norwich City | sí | 28 | 7 | 100 | 100 | 0 | 100 | 86 | 0 | 3 | 27/1/0 | 28/0/0 |
| Coventry City | sí | 35 | 13 | 100 | 100 | 0 | 97 | 69 | 0 | 4 | 34/1/0 | 35/0/0 |
| Aston Villa | sí | 27 | 21 | 100 | 100 | 0 | 100 | 85 | 0 | 2 | 22/5/0 | 27/0/0 |
| Luton Town | sí | 30 | 15 | 100 | 100 | 67 | 100 | 80 | 0 | 2 | 28/2/0 | 30/0/0 |
| Sunderland | sí | 26 | 9 | 100 | 100 | 0 | 100 | 81 | 0 | 2 | 25/1/0 | 26/0/0 |
| Derby County | sí | 31 | 10 | 94 | 100 | 0 | 94 | 71 | 0 | 3 | 30/1/0 | 29/0/2 |

**Total:** 615 jugadores (30.8 por club). Páginas de temporada: 20/20. Fecha de nacimiento completa 99 %, posición 100 %, partidos de la temporada 22 % (con partidos de la etapa en el club 98 %), altura 85 %, pie 0 %, nacionalidad 91 %. Fuente de la plantilla: temporada 89 %, artículo 11 %, solo Wikidata 0 %. Clubes con menos de 18 jugadores: 0; con menos de 2 porteros: 0.

**Peticiones:** 967 a la red en 5 ejecuciones (la primera hace casi todo el trabajo; las demás leen la caché), 0 respuestas 429; 1063 s en total. Primera ejecución: 900 peticiones en 990 s.

- Arsenal: su página de temporada solo trae la tabla de quien jugó (19). Los otros 14 salen de los artículos (canteranos y suplentes sin partidos).
- Las páginas de 6 clubes traen partidos y goles de la temporada (Arsenal, Liverpool, Manchester United, Nottingham Forest, QPR y Luton). Las demás solo traen la lista de la plantilla.
- 237 de los 615 jugadores tienen partidos con su selección absoluta (dato útil para la valoración).

## 4. Francia, Division 1 1990–91 (liga completa)

| Club | Pág. temp. | Jugadores | Dudosos | F. nac. % | Pos. % | Partidos temp. % | Partidos o etapa % | Altura % | Pie % | Porteros | Origen (temp./artículo/wikidata) | F. nac. de (art./wd/falta) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Marseille | sí | 23 | 17 | 100 | 100 | 0 | 100 | 100 | 0 | 3 | 0/23/0 | 21/2/0 |
| Monaco | no | 27 | 13 | 100 | 100 | 0 | 89 | 100 | 0 | 4 | 0/27/0 | 26/1/0 |
| Auxerre | sí | 18 | 7 | 100 | 100 | 0 | 89 | 100 | 0 | 2 | 0/18/0 | 18/0/0 |
| Cannes | no | 16 | 18 | 100 | 100 | 0 | 81 | 94 | 0 | 1 | 0/16/0 | 16/0/0 |
| Lyon | no | 13 | 9 | 100 | 100 | 0 | 85 | 92 | 0 | 1 | 0/13/0 | 13/0/0 |
| Lille | no | 15 | 5 | 100 | 100 | 0 | 73 | 80 | 0 | 0 | 0/15/0 | 15/0/0 |
| Montpellier | no | 19 | 14 | 100 | 100 | 0 | 89 | 95 | 0 | 2 | 0/19/0 | 19/0/0 |
| Caen | no | 16 | 6 | 100 | 100 | 0 | 94 | 100 | 0 | 1 | 0/16/0 | 16/0/0 |
| Paris Saint-Germain | sí | 37 | 11 | 100 | 100 | 0 | 78 | 84 | 0 | 5 | 32/5/0 | 37/0/0 |
| Bordeaux | no | 17 | 13 | 100 | 100 | 0 | 76 | 94 | 0 | 2 | 0/17/0 | 17/0/0 |
| Brest | no | 15 | 5 | 100 | 100 | 0 | 93 | 100 | 0 | 3 | 0/15/0 | 15/0/0 |
| Metz | no | 20 | 8 | 100 | 100 | 0 | 80 | 80 | 0 | 1 | 0/20/0 | 20/0/0 |
| Saint-Étienne | no | 13 | 9 | 100 | 100 | 0 | 92 | 92 | 0 | 0 | 0/13/0 | 12/1/0 |
| Nice | no | 18 | 5 | 94 | 100 | 0 | 78 | 89 | 0 | 1 | 0/17/1 | 18/0/0 |
| Nantes | no | 22 | 7 | 100 | 100 | 0 | 91 | 91 | 0 | 2 | 0/22/0 | 21/1/0 |
| Toulon | no | 12 | 10 | 100 | 100 | 0 | 100 | 100 | 0 | 2 | 0/12/0 | 12/0/0 |
| Nancy | no | 13 | 13 | 100 | 100 | 0 | 85 | 92 | 0 | 2 | 0/13/0 | 13/0/0 |
| Sochaux | no | 13 | 8 | 92 | 100 | 0 | 92 | 92 | 0 | 0 | 0/13/0 | 13/0/0 |
| Toulouse | no | 12 | 9 | 100 | 100 | 0 | 75 | 92 | 0 | 1 | 0/12/0 | 12/0/0 |
| Rennes | no | 14 | 7 | 100 | 100 | 0 | 71 | 79 | 0 | 1 | 0/14/0 | 14/0/0 |

**Total:** 353 jugadores (17.6 por club). Páginas de temporada: 3/20. Fecha de nacimiento completa 99 %, posición 100 %, partidos de la temporada 0 % (con partidos de la etapa en el club 86 %), altura 92 %, pie 0 %, nacionalidad 66 %. Fuente de la plantilla: temporada 9 %, artículo 91 %, solo Wikidata 0 %. Clubes con menos de 18 jugadores: 12; con menos de 2 porteros: 10.

**Peticiones:** 576 a la red en 4 ejecuciones (la primera hace casi todo el trabajo; las demás leen la caché), 0 respuestas 429; 633 s en total. Primera ejecución: 561 peticiones en 617 s.

- Tienen página de temporada en la Wikipedia inglesa: Marsella, Auxerre y París SG. Las de Marsella y Auxerre solo traen crónicas de partidos, sin plantilla. Solo la del PSG da plantilla.
- 181 de los 353 jugadores tienen partidos con su selección absoluta.
- **Qué añadiría la Wikipedia francesa.** Wikidata sitúa en estos 20 clubes en 1990–91 a 570 jugadores con artículo en inglés y a **137 más que solo tienen artículo en francés** (4–13 por club; 82 de ellos "seguros"). Con esos 82, Francia pasaría de 17,6 a unos 21,7 jugadores por club. Los clubes que más ganarían: Rennes (+13 candidatos), Saint-Étienne (+11), Montpellier (+10), Toulouse (+10).
- Lo que falta después de eso son sobre todo suplentes y porteros sin artículo en ninguna Wikipedia. Se completaría con jugadores generados (marcados como sintéticos).

## 5. Muestra de 1992–93 (8 clubes por liga, repartidos por la clasificación)

| Club | Pág. temp. | Jugadores | Dudosos | F. nac. % | Pos. % | Partidos temp. % | Partidos o etapa % | Altura % | Pie % | Porteros | Origen (temp./artículo/wikidata) | F. nac. de (art./wd/falta) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Manchester United | sí | 35 | 16 | 100 | 100 | 71 | 100 | 94 | 0 | 3 | 25/10/0 | 34/1/0 |
| Blackburn Rovers | sí | 34 | 21 | 100 | 100 | 0 | 100 | 94 | 0 | 4 | 33/1/0 | 33/1/0 |
| Sheffield Wednesday | sí | 30 | 11 | 97 | 97 | 0 | 93 | 87 | 0 | 3 | 28/1/1 | 30/0/0 |
| Arsenal | sí | 34 | 8 | 100 | 100 | 79 | 100 | 91 | 0 | 3 | 29/5/0 | 34/0/0 |
| Everton | sí | 29 | 10 | 100 | 100 | 0 | 100 | 90 | 0 | 3 | 28/1/0 | 29/0/0 |
| Ipswich Town | sí | 25 | 9 | 100 | 100 | 0 | 100 | 84 | 0 | 3 | 22/3/0 | 25/0/0 |
| Oldham Athletic | sí | 27 | 12 | 100 | 100 | 0 | 100 | 96 | 0 | 4 | 27/0/0 | 27/0/0 |
| Nottingham Forest | sí | 35 | 19 | 97 | 97 | 66 | 97 | 63 | 0 | 2 | 23/11/1 | 34/1/0 |

**Total:** 249 jugadores (31.1 por club). Páginas de temporada: 8/8. Fecha de nacimiento completa 99 %, posición 99 %, partidos de la temporada 30 % (con partidos de la etapa en el club 99 %), altura 87 %, pie 0 %, nacionalidad 90 %. Fuente de la plantilla: temporada 86 %, artículo 13 %, solo Wikidata 1 %. Clubes con menos de 18 jugadores: 0; con menos de 2 porteros: 0.

**Peticiones:** 223 a la red en 4 ejecuciones (la primera hace casi todo el trabajo; las demás leen la caché), 0 respuestas 429; 244 s en total. Primera ejecución: 215 peticiones en 236 s.

| Club | Pág. temp. | Jugadores | Dudosos | F. nac. % | Pos. % | Partidos temp. % | Partidos o etapa % | Altura % | Pie % | Porteros | Origen (temp./artículo/wikidata) | F. nac. de (art./wd/falta) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Marseille | sí | 24 | 17 | 96 | 100 | 88 | 100 | 100 | 0 | 2 | 24/0/0 | 23/1/0 |
| Bordeaux | no | 15 | 14 | 100 | 100 | 0 | 80 | 93 | 0 | 2 | 0/15/0 | 15/0/0 |
| Auxerre | no | 23 | 12 | 100 | 100 | 0 | 91 | 100 | 0 | 3 | 0/23/0 | 23/0/0 |
| Lens | no | 23 | 12 | 100 | 100 | 0 | 91 | 100 | 0 | 2 | 0/23/0 | 23/0/0 |
| Metz | no | 18 | 13 | 100 | 100 | 0 | 89 | 89 | 0 | 1 | 0/18/0 | 18/0/0 |
| Le Havre | no | 14 | 9 | 100 | 100 | 0 | 93 | 100 | 0 | 1 | 0/14/0 | 14/0/0 |
| Lille | no | 15 | 7 | 100 | 100 | 0 | 87 | 100 | 0 | 0 | 0/15/0 | 15/0/0 |
| Nîmes | no | 14 | 7 | 100 | 100 | 0 | 93 | 93 | 0 | 1 | 0/14/0 | 13/1/0 |

**Total:** 146 jugadores (18.3 por club). Páginas de temporada: 1/8. Fecha de nacimiento completa 99 %, posición 100 %, partidos de la temporada 14 % (con partidos de la etapa en el club 91 %), altura 97 %, pie 0 %, nacionalidad 68 %. Fuente de la plantilla: temporada 16 %, artículo 84 %, solo Wikidata 0 %. Clubes con menos de 18 jugadores: 4; con menos de 2 porteros: 4.

**Peticiones:** 124 a la red en 4 ejecuciones (la primera hace casi todo el trabajo; las demás leen la caché), 0 respuestas 429; 135 s en total. Primera ejecución: 119 peticiones en 130 s.

**Páginas de temporada en las ligas completas** (comprobado club a club):

| Temporada | Inglaterra | Francia |
|---|---|---|
| 1990–91 | 20/20 | 3/20 |
| 1992–93 | 21/22 (falta Leeds United) | 2/20 |

**Mismos clubes en las dos temporadas** (Inglaterra: Arsenal, Manchester United, Nottingham Forest, Everton; Francia: Marsella, Auxerre, Lille, Burdeos, Metz):

| Temporada | Liga | Clubes | Pág. temp. | Jugadores/club | F. nac. % | Pos. % | Partidos temp. % | Partidos o etapa % | Altura % | Nacionalidad % | Origen % (temp./art./wd) | Clubes < 18 | Clubes < 2 GK |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1990–91 | eng1 | 4 | 4/4 | 34.3 | 99 | 99 | 50 | 97 | 82 | 81 | 75/24/1 | 0 | 0 |
| 1992–93 | eng1 | 4 | 4/4 | 33.3 | 99 | 99 | 56 | 99 | 84 | 85 | 79/20/1 | 0 | 0 |
| 1990–91 | fra1 | 5 | 2/5 | 18.6 | 100 | 100 | 0 | 85 | 91 | 71 | 0/100/0 | 2 | 2 |
| 1992–93 | fra1 | 5 | 1/5 | 19.0 | 99 | 100 | 22 | 91 | 97 | 71 | 25/75/0 | 2 | 2 |

## 6. Recomendación: empezar en 1990–91

- **Los datos no dan ventaja a 1992–93.** En Inglaterra, la cobertura ya es completa en 1990–91. En Francia, las dos temporadas tienen los mismos huecos (unos 18–19 jugadores por club con la Wikipedia inglesa, 1–2 páginas de temporada útiles).
- **Lo que mejora la cobertura no es el año, sino la fuente:** los artículos de la Wikipedia francesa (y, por la misma regla, la alemana, italiana y española para sus ligas).
- **1990–91 tiene a favor la época** que ya describía el plan: antes de Bosman, límite de extranjeros, vuelta de los clubes ingleses a Europa.
- **1992–93 tiene a favor** la Premier League (22 clubes) y la regla de la cesión al portero, que se introdujo ese verano. Ninguna de las dos cosas cambia los datos.
- **Propuesta:** 1990–91, con un paso extra que lea artículos de la Wikipedia de cada país para las ligas que no son la inglesa, y jugadores generados para lo que siga faltando.

## 7. Clubes con los peores huecos

Por plantilla (jugadores seguros) y porteros, de peor a menos malo:

| Liga | Club | Jugadores | Porteros | Comentario |
|---|---|---|---|---|
| Francia 90–91 | Toulouse | 12 | 1 | +10 candidatos en la Wikipedia francesa |
| Francia 90–91 | Toulon | 12 | 2 | +7 en francés |
| Francia 90–91 | Saint-Étienne | 13 | 0 | +11 en francés; sin portero |
| Francia 90–91 | Sochaux | 13 | 0 | +8 en francés; sin portero |
| Francia 90–91 | Lyon | 13 | 1 | +8 en francés |
| Francia 90–91 | Nancy | 13 | 2 | +4 en francés |
| Francia 90–91 | Rennes | 14 | 1 | +13 en francés; solo 71 % con partidos |
| Francia 90–91 | Lille | 15 | 0 | +9 en francés; sin portero |
| Francia 90–91 | Brest | 15 | 3 | +3 en francés |
| Francia 90–91 | Cannes, Caen | 16 | 1 | +8 y +9 en francés |
| Inglaterra 90–91 | Derby County | 31 | 3 | 2 sin fecha de nacimiento; altura 71 % |
| Inglaterra 90–91 | Coventry City | 35 | 4 | altura 69 %; sin partidos de la temporada |
| Inglaterra 90–91 | Everton | 31 | 3 | 10 % sin partidos (ni de temporada ni de etapa) |

En Inglaterra ningún club tiene un hueco que impida jugar: los huecos son de altura y de partidos de la temporada.

## 8. Coste de la descarga

| Prueba | Peticiones (1.ª ejecución) | Tiempo (1.ª ejecución) | Total con reejecuciones |
|---|---|---|---|
| Inglaterra 1990–91, 20 clubes | 900 | 16,5 min | 967 pet. / 17,7 min |
| Francia 1990–91, 20 clubes | 561 | 10,3 min | 576 pet. / 10,6 min |
| Inglaterra 1992–93, 8 clubes | 215 | 3,9 min | 223 pet. / 4,1 min |
| Francia 1992–93, 8 clubes | 119 | 2,2 min | 124 pet. / 2,3 min |
| Wikidata, jugadores por Wikipedia (4 pruebas) | 56 | ~1 min | — |
| Páginas de temporada de 1992–93 (ligas completas) | 27 | 0,5 min | — |

- Casi todo el tiempo se va en los artículos de jugador (una petición cada uno, ~1,1 s).
- Una vez en la caché, rehacer cualquier prueba tarda menos de 1 s y no toca la red (`--offline`).
- **Estimación para las 5 ligas de 1990–91:** ~96 clubes × ~45 peticiones ≈ 4.300 peticiones ≈ 80 minutos, más ~30 minutos para el paso por las Wikipedias de cada país.

## 9. Esquema propuesto para `data/manager/<año>/*.json` (todavía no se genera)

Regla de base: **en los datos distribuidos no hay nombres reales ni identificadores que lleven a ellos** (ni título de artículo ni QID de Wikidata). La relación real ↔ alterado vive solo en la caché ignorada por git.

- **`leagues.json`**
  - `{ year: 1990, season: "1990–91", leagues: [{ id: "eng1", country: "ENG", tier: 1, clubs: [clubId…], promote: 0, relegate: 2, winPoints: 2|3, foreignLimit: 3 }] }`
  - La segunda división (generada) lleva `synthetic: true`.
- **`clubs.json`**
  - `{ id: "eng-liverpool", league: "eng1", name: "Liverpool", short: "LIVERPOOL", nameSource: "city"|"district"|"manual", country: "ENG", kits: { home, away } (mismo formato que teams.json), stadium: { capacity }, reputation: 1..10, finalPos1990: 2, synthetic: false }`
  - **Nombre derivado de la ciudad** (decisión D-U16-0). Varias ciudades tienen más de un club en primera (Londres con 6 en 1990–91, Mánchester, Milán, Turín, Roma, Génova, Madrid…). Propuesta: usar el barrio o municipio cuando sea el sitio del club ("Tottenham", "Chelsea", "Wimbledon", "Croydon" para el Crystal Palace), y si no, ciudad + color de la equipación en el idioma local ("Milano Rossonera", "Milano Nerazzurra"). Una tabla de ajustes manuales (`tools/data/manager/club-names.json`) resuelve los casos raros. **Esto necesita tu visto bueno.**
- **`players.json`**
  - `{ id: "p1990-0001", club: "eng-liverpool", name: "<grafía alterada>", short: "<APELLIDO ALTERADO>", shortAscii, nat: "WAL", birth: "1961-10-20", pos: "FW", foot: "R"|"L"|"B", heightCm: 180, attrs: { los 10 atributos actuales 1..10 }, potential: 1..10, contract: { until: 1993, wage }, value, look: {…}, src: { member: "season"|"article"|"wikidata"|"generated", birth: "article"|"wikidata"|"generated", apps: "season"|"spell"|"none" }, synthetic: false }`
  - `src` deja ver en el juego (y en las pruebas) qué dato es real y cuál es inventado.
- **Entradas para la valoración** (se quedan en el intermedio de la caché; en `players.json` solo va el resultado):
  - partidos y goles de liga en 1990–91 (si los hay) o, si no, partidos por temporada de la etapa en el club;
  - internacionalidades absolutas y goles con la selección;
  - edad en 1990;
  - nivel del club (posición final y puntos);
  - trayectoria posterior (clubes después de 1991; un salto a un club grande sube el potencial);
  - posición (los porteros se valoran aparte);
  - altura (para el cabezazo y la valoración de porteros y centrales).
- **Pie:** generado (mayoría diestros, ~20 % zurdos, más en laterales izquierdos e interiores), porque Wikidata no lo trae.
- **Nombres alterados:** misma regla que D-CUP-1 (grafía alterada, nunca el nombre exacto), con el generador de `tools/data/import-pes5.mjs` como modelo.

## 10. Herramientas

- `tools/data/manager/fetch.mjs`: descarga lenta con caché (`data/manager-cache/raw/`).
- `tools/data/manager/wikitext.mjs`: lectura de wikitexto (plantillas, enlaces, secciones, tablas).
- `tools/data/manager/parse-league.mjs`, `parse-club.mjs`, `parse-player.mjs`, `wikidata.mjs`: lectores de cada tipo de página.
- `tools/data/manager/probe.mjs --league eng1|fra1|esp1|ita1|ger1 --year 1990 [--sample N] [--offline]`: la prueba; escribe `data/manager-cache/probe/<liga>-<año>.json` (con nombres reales, no se sube).
- `tools/data/manager/probe-sitelinks.mjs`, `season-pages.mjs`: medidas extra (Wikipedia francesa, páginas de temporada).
- `tools/data/manager/report.mjs`: las tablas de este informe.
- Pruebas: `tests/manager-m0-parsers.test.mjs`, `tests/manager-m0-wikidata.test.mjs` (fragmentos inventados, sin red).

## 11. Límites conocidos

- Solo se han probado Inglaterra y Francia. España, Italia y Alemania tienen la liga en el probe pero no se han medido.
- La clasificación de "dudoso" es por años, no por fechas: un fichaje de enero de 1991 sale como dudoso aunque jugara media temporada.
- Los artículos que no son de futbolista (desambiguaciones) se descartan; un jugador con nombre ambiguo en la página de temporada puede quedarse sin datos de artículo.
- Las páginas de temporada de Marsella y Auxerre traen alineaciones dentro de las crónicas de partidos; no se leen.
- No se ha probado todavía el paso por la Wikipedia francesa (solo se ha contado lo que aportaría).
