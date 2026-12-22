# Modo manager — revisión de plantillas y lista de mejoras

_2026-12-21. Petición del dueño: "hay muchos jugadores por plantilla (el Barcelona tiene muchísimos, algunos ni los conocía); repasa las fuentes para asegurarte de que no son del filial". Este informe da recuentos y nombres de club; los nombres reales se quedan fuera, como en M0/M1._

## 1. Qué hay ahora en los datos (`data/manager/1990/`)

- 96 clubes reales y 104 de segunda generados. Las plantillas de primera tienen entre 22 y 35 jugadores; la media es 25–30 según la liga (Inglaterra 30,1, Italia 27,1).
- **19 clubes tienen 30 o más jugadores**, y 6 están en el máximo de 35. Entre ellos: Les Corts (Barcelona), Gijón, Manchester, Nottingham, Roma biancoceleste (Lazio) y París.
- El constructor (`tools/data/manager/build.mjs`) mete en el primer equipo a todos los que lista la plantilla de la página de temporada, y recorta a 35 solo al final.

## 2. Comprobación con las fuentes (Wikipedia inglesa, 21-12-2026)

### Barcelona 1990–91 (Les Corts en el juego: 35 jugadores)
- La página de temporada lista **30 jugadores** en "Squad". En la tabla de estadísticas:
  - **8 de ellos jugaron 0 partidos de liga**, o solo partidos de copa: el tercer portero, dos porteros del filial, dos defensas y un centrocampista del filial, entre otros;
  - **4 jugaron solo 1 partido de liga**.
  - Son jugadores del filial que subieron puntualmente. En 1990 el primer equipo real era de unos **20–22 jugadores**.
- **5 jugadores más que no están en esa página**: 4 vienen de la Wikipedia española (Wikidata los pone en "FC Barcelona", pero estaban en el filial o cedidos) y 1 de la trayectoria de un artículo.
- Resultado: en el juego hay unos **13 jugadores de más** respecto al primer equipo real.

### Otros clubes muestreados
| Club en el juego | En el juego | Plantilla de la página | Problema |
|---|---|---|---|
| Milano (Milan) | 34 | 25 (3 sin partidos de liga) | 9 de más, 1 duplicado |
| Roma biancoceleste (Lazio) | 35 | 19 | 16 de más, **6 jugadores duplicados** (el mismo jugador 2 o 3 veces) |
| Gijón | 35 | 27 | 8 de más: 6 de la Wikipedia española, 2 de trayectorias |
| Manchester (United) | 35 | sin lista; tabla de estadísticas | 9 jugadores sacados de trayectorias de artículos (canteranos sin partidos) |

### Fallos de datos encontrados en toda la base
1. **Jugadores duplicados**: unos 15 casos, sobre todo en Italia (Lazio, Milan, Fiorentina, Bolonia). El mismo jugador entra por la página italiana con su fecha real y por la inglesa sin artículo enlazado. Esa segunda copia queda con fecha 01-07-1965 y sin partidos, y el nombre alterado sale distinto en cada una.
2. **Fecha de nacimiento de relleno**: 40 jugadores tienen exactamente 1965-07-01, una fecha por defecto.
3. **Filiales**: la regla "los equipos B nunca cuentan" solo mira el club de Wikidata o de la trayectoria. No mira la lista de la página de temporada, que en España e Inglaterra incluye canteranos que subieron una vez.
4. **Trayectorias**: la etapa en el club cuenta aunque el jugador no jugara ningún partido de liga esa temporada.

## 3. Propuesta de corrección de plantillas (herramienta `tools/data/manager/`)
1. **Primer equipo = jugó en liga.** Cuando la página tiene tabla de estadísticas, entra quien tenga al menos 1 partido de liga. Los de 0 partidos pasan a una lista de "reservas / filial", que no forma parte de la plantilla jugable. Los porteros se mantienen hasta tener 3.
2. **Tope realista**: objetivo de 22–25 jugadores y **máximo 26** (ahora 35). Si sobran, salen primero los de menos partidos.
3. **Fuentes de relleno más estrictas**: la Wikipedia del país, Wikidata o una trayectoria solo sirven para rellenar hasta 22. Nunca añaden jugadores a un club que ya tiene 22 jugadores con partidos.
4. **Quitar duplicados**: buscar el mismo jugador por el enlace al artículo y por nombre + apellido normalizados. Se queda el registro con fecha real.
5. **Sin fechas de relleno**: si no hay fecha, se genera una edad plausible marcada como `gen`. Nunca 1965-07-01 para todos.
6. **Validación nueva** en las pruebas: ningún nombre repetido dentro de un club, ningún club con más de 26 jugadores, y la proporción de jugadores sin partidos de liga por debajo de un umbral.
7. Volver a pasar el informe M1 y comparar a mano 5 clubes por liga.

Hay que volver a descargar las fuentes, porque la caché no está en esta máquina. Son unas 3.000 peticiones a 1,1 s, entre 1 y 2 horas.

## 4. Otras mejoras posibles del modo manager (para priorizar con el dueño)
- **Reservas / filial**: una pestaña aparte con los jugadores del filial, para subir uno al primer equipo si hay lesiones, en lugar de mezclarlos con la plantilla.
- **Plantilla más legible**: ordenar por línea y por nivel. Marcar titular habitual, suplente y joven, y mostrar los partidos de liga de la temporada real.
- **Límite de plantilla en el mercado**: no dejar pasar de 26 al fichar, y avisar cuando sobran jugadores. Los clubes de la CPU deberían vender o ceder a los que no juegan.
- **Cesiones**: los jóvenes sin minutos salen cedidos, también en los equipos de la CPU, para que las plantillas no crezcan temporada a temporada.
- **Segundas divisiones**: ahora son 100 % generadas (22 por club). Se podrían importar las reales al menos de Inglaterra, que tiene datos.
- **Revisión visual de equipaciones y nombres de club** (pendiente desde M1).

## 5. Hecho en U61 (2026-12-22)

Detalles en `docs/research/U61-PLANTILLAS-FILIAL.md`. Se han hecho todos los puntos de las secciones 3 y 4, con dos matices:
- la segunda división francesa sigue generada;
- los clubes tienen 2 porteros como mínimo, no 3.
