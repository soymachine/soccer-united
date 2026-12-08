# Tácticas del fútbol moderno y cómo llevarlas a Soccer United

Investigación U5 (2026-12-08). Escrito para el dueño. Dice qué hacen los
equipos modernos con y sin balón y cómo podría expresarlo nuestro motor:
qué parámetros de `shape.js`, `roles.js`, `carrier.js` y `team.js` lo
cubren ya y qué falta. La base del motor está en `docs/ai/MOVIMIENTO.md`.
Las fuentes están al final, numeradas [n].

> **Aviso sobre las fuentes.** En esta sesión solo funcionó el buscador
> web. La descarga directa de páginas (FIFA, UEFA, Premier League,
> Spielverlagerung) estaba bloqueada por la red. Las cifras vienen de los
> resúmenes del buscador sobre esas páginas, con su URL. Cuando una cifra
> es una regla práctica y no una medida, lo digo.

---

## 0. Resumen en 10 puntos

1. Hoy cada equipo de la IA juega **la misma táctica**: un bloque
   medio-alto que sigue a la bola casi 1:1. Un jugador va siempre a por
   la bola, un segundo presiona si está a menos de 8 m y los demás marcan
   en zona a menos de 18 m de la bola. Solo cambia la formación.
2. Los parámetros de `ai.json` son **globales** (`ctx.AI`). Para tener
   tácticas por equipo, primero hay que poder **superponer parámetros por
   equipo**, como ya se hace con `levelOf` para la dificultad (§12).
3. Casi todo lo de "bloque alto/medio/bajo" y "línea alta/baja" se puede
   hacer **ya** con claves que existen: `defendShift_m`, `follow`,
   `lineMax_m`, `minGap_m`, `maxSpan_m`, `defendWidthMul` y `pressRange_m`.
   Falta una clave de **altura de la línea** que no dependa de la bola.
4. La **presión moderna** necesita 4 cosas que no existen: una **línea de
   presión** (desde dónde se presiona), la **contrapresión** tras pérdida
   (unos 6 s), **disparadores** (pase atrás, mal control, receptor de
   espaldas, banda) y la **sombra de cobertura** (presionar tapando un
   pase).
5. La **trampa del fuera de juego no es posible**: la regla no está
   implementada. Solo existe el interruptor del menú (`offside`), y
   `rules.js` no lo lee. Es lo primero que hay que hacer si se quieren
   líneas altas con sentido.
6. En ataque, el motor ya tiene apoyo a la línea de pase más libre,
   desmarques periódicos y pase adelantado. Le faltan **forma distinta
   con balón** (p. ej. 4-4-2 sin balón y 3-2-5 con él), **carriles**,
   **vigilancias** (los que quedan detrás del balón), **desdoblamientos**
   y **tercer hombre**.
7. Los **roles** (lateral invertido, falso 9, ariete, pivote organizador,
   recuperador, portero-líbero...) son reglas por puesto que modifican el
   objetivo del jugador o las utilidades del portador. Encajan como una
   etiqueta por posición de la formación (§8).
8. El **marcador y el minuto** cambian la táctica de los equipos reales:
   el que va ganando se repliega y el que pierde tira más y juega más
   directo [27][28]. Se puede automatizar con una tabla de ajustes (§9).
9. Hoy los jugadores tienen **5 atributos** (velocidad, tiro, pase,
   entrada, portero; 0–10), y la velocidad es la que más decide una línea
   alta. Propongo **mostrarlos tal cual**, más 4 **índices derivados**
   (aptitud para línea alta, para presión, para la posesión y para el
   bloque bajo). Más adelante se pueden añadir **resistencia** (el stub
   de stamina existe, apagado) y **juego aéreo** (§11).
10. Para medir que una táctica "se nota": añadir a `fun.mjs` la **PPDA**,
    la **altura media de la línea**, la **longitud del equipo** y las
    **recuperaciones altas** (§13).

---

## 1. Cómo traducir metros reales a nuestro campo

Nuestro campo por defecto (LARGE) mide **90.7 × 146.7 m**. Uno real mide
unos **68 × 105 m**. Por eso:

- **A lo largo:** 1 m real ≈ **1.40 m** nuestro.
- **A lo ancho:** 1 m real ≈ **1.33 m** nuestro.
- Los otros tamaños (CLASSIC, MEDIUM, HUGE) escalan igual
  (`gameplay.pitchScale`).

Recomendación (D-U5-research-1): definir las tácticas en **fracciones del
campo**, no en metros. Por ejemplo, "línea a 0.33 del largo desde la
propia portería". Así valen para los 4 tamaños sin tocar
`ai.pitchScaling`. En las tablas doy las dos cosas: metros reales y
metros en LARGE.

---

## 2. Bloques y altura de la línea defensiva

### 2.1 Qué es cada bloque

Un "bloque" es **dónde se coloca el equipo sin balón**: lo marcan la
altura de la última línea y la zona donde se empieza a presionar.

- **FIFA** define el **bloque medio** como al menos 8 jugadores de campo
  en el tercio central (o entre el central y el defensivo). El **bloque
  bajo** son 8 jugadores en el tercio defensivo [1].
- **The FA** sitúa la última línea de un bloque medio a unas 20 yardas
  (≈ 18 m) del borde del área, es decir, a unos **35 m** de la portería
  [3].

| | Bloque alto | Bloque medio | Bloque bajo |
|---|---|---|---|
| Altura de la última línea (real) | ~45–50 m de la portería: el Arsenal 2024, **46.3 m** de media, la más alta de la liga; el Liverpool, 45.5 m [5] | ~35 m: el Real Madrid en un partido de Champions 2023/24, **35.7 m** [2]; The FA, ~35 m [3] | ≤ **35 m**, a menudo 20–25 m: "la mayoría de los bloques bajos están a menos de 35 m de su línea de gol" [4] |
| En nuestro campo LARGE | 63–70 m (43–48 % del largo) | ~49 m (33 %) | 28–49 m (19–33 %) |
| Dónde empieza la presión | En campo rival, sobre los centrales y el portero | Cerca de la línea de medio campo, cerrando el centro | En la frontal de su área |
| Distancia defensa–medios | 10–15 m | ~8 m en el Atlético de Simeone (UEFA) [6] | 10–15 m (regla práctica) [4] |
| Anchura (laterales) | La de la zona de la bola | ~44 m entre laterales (Real Madrid) [2] | Muy estrecho: se cede la banda |
| Ejemplos | Klopp, Guardiola, Arteta [5][10] | Simeone (4-4-2), Ancelotti [6][7] | Ancelotti en momentos de un partido ("defendimos con bloque bajo y estamos acostumbrados") [7] |
| Riesgo principal | Espacio a la espalda: un pase rompe la línea [11][12] | Cambios de orientación [6] | Ceder la iniciativa, tiros desde la frontal y centros |

**Compacidad.** Los textos de entrenadores coinciden en reducir al
mínimo las distancias entre jugadores (a lo ancho) y entre líneas (a lo
largo), en cualquier bloque [4][8].

- En Qatar 2022, FIFA midió que los equipos eran **2 m más cortos** que
  en 2018 (más hundidos). La altura media de la línea apenas cambió, y
  los porteros jugaron ~1 m más adelantados [9].
- Para la Croacia de 2022, FIFA da una compacidad de 27.2 m frente a
  40.1 m de media del torneo, pero no aclara si es largo o ancho [1].
  Úsese solo como orden de magnitud.

Idea clave: **un 4-4-2 bien entrenado no intenta eliminar todos los
problemas, decide qué problemas puede tener el rival** [8]. El bloque
elige qué zona se cede: el bajo cede la banda y la media distancia; el
alto cede la espalda.

### 2.2 Qué hace hoy el motor (4-4-2, campo LARGE)

Línea sin balón (`shape.js:prepareShape`):

```
línea = 23.3 + (profBola − 73.3)·0.9 + 12
```

Con 23.3 = media de los defensas × 4/3 y el `defendShift_m` −12 que la
sube. Después:

- queda a 3 m por detrás de la bola;
- está entre 6 y `lineMax_m` 77 m.

| Bola en… | Línea (m nuestros) | % del largo | ≈ m reales |
|---|---|---|---|
| Su propia área (prof. 20) | 6 (mínimo) | 4 % | 4 |
| Centro del campo (73) | 35 | 24 % | 25 |
| Frontal rival (125) | 77 (máximo) | 52 % | 55 |

- **Distancia entre líneas** al defender: medios 20.7 m (≈ 15 m reales)
  por delante de la defensa; equipo de defensa a delanteros, ~43 m
  (≈ 31 m reales).
- **Anchura:** laterales a ~59 m (≈ 44 m reales), como el Madrid de [2].

**Conclusión:** el equipo actual es un bloque **compacto** cuya altura
depende casi solo de la bola (`follow[1]` 0.9 = acordeón). No elige su
altura, así que no puede ser "bajo" con la bola en el centro ni "alto"
con la bola en campo rival.

### 2.3 Cómo expresarlo

| Concepto | Clave existente | Qué falta |
|---|---|---|
| Altura del bloque | `defendShift_m`, `lineMax_m`, `minLineDepth_m` | **`lineBase`** (fracción del largo): altura de la línea con la bola en el centro, independiente de la formación. Hoy la altura sale de la media de los `d` de los defensas en `formations.json` |
| Cuánto sigue a la bola | `follow[1]` (0.9) | Bajo: 0.5–0.6 (la línea casi no sube aunque la bola esté lejos). Alto: 0.9–1.0 |
| Compacidad vertical | `minGap_m` 10, `maxSpan_m` 64 | `maxSpan_m` es un tope muy flojo (64 m ≈ 46 m reales). Una táctica compacta lo bajaría a ~45 m (≈ 32 m reales) |
| Compacidad horizontal | `follow[0]` 0.45, `defendWidthMul` 1.0 | Bloque bajo: `defendWidthMul` 0.75–0.85 y `follow[0]` 0.55 (bascular más) |
| Delanteros arriba al defender | — (hoy restan `defendShift_m` como los medios) | **`fwHold`**: los delanteros no bajan del medio campo, para salir a la contra |

---

## 3. Presión

### 3.1 Tipos y alturas

- **Presión alta:** se presiona en campo rival para robar cerca de su
  portería.
  - El "robo alto" (*high turnover*) es recuperar la bola en juego a
    **≤ 40 m** de la portería rival [13].
  - La línea defensiva tiene que **subir con la presión**: una línea alta
    sin presión sobre la bola es peligrosa [11][12].
- **Presión media:** se espera en el medio, con la idea de "cerrar dentro
  y empujar fuera". En el 4-4-2 del Atlético, los extremos y los puntas
  tapan el pase interior en diagonal y obligan a jugar atrás [6].
- **Presión baja o pasiva:** solo se sale al portador dentro o cerca de
  la zona propia. Prima la colocación sobre el robo.
- **Contrapresión** (*gegenpressing*): presionar **justo después de
  perder** la bola, cuando el rival aún no está organizado.
  - Klopp: "La contrapresión es el mejor organizador que existe. El mejor
    momento para recuperar la bola es justo después de perderla" [14].
  - La ventana de tiempo varía según la fuente: Guardiola, **6 s** (la
    "regla de los seis segundos", usada por Michael Cox para medir al
    Liverpool) [14]; Rangnick, 8 s; algunos textos divulgativos, 5 s
    [15].
  - Cox encontró que el Liverpool de Klopp no hacía **más** acciones
    defensivas que antes, sino que las hacía **más arriba** [14].
  - Opta contó 644 secuencias de presión del Liverpool en una temporada,
    **~18 por partido** [14].

### 3.2 Disparadores de la presión

Son señales para que todo el equipo salga a la vez. Las coincidentes en
varias fuentes de entrenadores [16][17]:

| Disparador | Por qué |
|---|---|
| **Pase hacia atrás** | El equipo puede subir todas las líneas a la vez. Es el primero que se enseña |
| **Mal control** | El receptor necesita un segundo más para controlar |
| **Receptor de espaldas** a la portería rival | No ve el campo y solo puede devolver la bola |
| **Balón en la banda** | La línea de banda es "un defensor más": trampa de presión |
| **Pase lento o impreciso** | Da tiempo para llegar |
| **Portero que recibe presionado** | Pocas opciones; obliga a pelotazo |
| **Pase largo en horizontal por la línea de atrás** | La bola viaja mucho tiempo |

Una **trampa de presión** combina estos disparadores con una forma que
**orienta** al rival hacia la zona donde se le quiere robar, normalmente
la banda [16].

### 3.3 Sombra de cobertura y tipo de marca

- **Sombra de cobertura:** el que presiona se coloca de forma que su
  cuerpo **tapa una línea de pase**. Así anula a un rival sin marcarlo
  [18]. Por eso se presiona "en curva": se llega al portador por el lado
  del pase que se quiere quitar.
- **Presión al hombre (Bielsa):** cada uno sigue a un rival. Siempre
  queda **uno de más atrás** (2 centrales contra 1 delantero, 3 contra
  2).
  - Ventaja: presión intensa.
  - Riesgo: si un duelo se pierde arriba, no hay ayuda hasta ese central
    libre [19].
- **Presión zonal:** cada jugador defiende una zona y presiona a quien
  entra. Puede ir orientada al **jugador** (salta cuando recibe su
  hombre) o a la **bola** (el bloque entero se mueve con ella) [18]. Los
  equipos modernos son zonales con referencias al hombre [18].

### 3.4 PPDA: cómo se mide la presión

PPDA = **pases del rival ÷ acciones defensivas propias** (entradas,
intercepciones, duelos y faltas), contando solo el 60 % del campo más
cercano a la portería rival [13][20]. **Más bajo = más presión.**

| Equipo | PPDA |
|---|---|
| Barcelona de Guardiola | 6–9 [21] |
| Barcelona 2021/22 | 7.26 (la más baja de las 5 grandes ligas) [20] |
| Liverpool 2021/22 | 8.62 (la más baja de la Premier) [20] |
| Troyes 2021/22 | 16.93 (de las más altas) [20] |

Límite: no mide si la presión **funciona**, y un equipo que domina mucho
la puede bajar sin presionar más [20].

### 3.5 Hoy en el motor y qué falta

**Hoy:**

- **CHASE:** el que antes llega va a por la bola **en cualquier parte del
  campo**. En la práctica es "un jugador presiona siempre", sin
  disparadores.
- **PRESS:** un segundo jugador, solo si está a < 8 m del portador
  (`pressRange_m`).
- **JOCKEY y entradas:** `jockey_m`, `challengeCommit` y `slideRate_perS`
  dependen del nivel de dificultad, no de la táctica.

| Concepto | Cómo expresarlo | Clave nueva o existente |
|---|---|---|
| Línea de presión | CHASE/PRESS solo si el portador está más allá de esa profundidad; si no, el perseguidor hace jockey y espera | **`engageDepth`** (fracción del largo desde la portería propia: alto 0.65, medio 0.45, bajo 0.25) |
| Intensidad | Número de presionadores (1–3), `pressRange_m`, `challengeCommit` y `jockey_m` por táctica (hoy solo por nivel) | **`pressers`**; mover `challengeCommit`/`jockey_m` a un multiplicador por táctica |
| Contrapresión | Durante **`counterPress_s`** (0, 3 o 6 s) tras perder la bola, los 2–3 más cercanos presionan ignorando `engageDepth` | Hace falta guardar el **tick de la última pérdida** por equipo en `state.aux`. La IA hoy no tiene memoria entre ticks: va en el hash y en el keyframe FULL |
| Disparadores | Se detectan sin estado nuevo: bola con velocidad hacia la portería del rival (pase atrás); portador dentro de 6 m de la banda; portador mirando a su portería (`p.face`); bola que se separa del portador al controlar (`actions.js:dribble`); el portero con la bola | **`triggers`**: lista de booleanos. Si salta uno, ese tick `pressers` +1 y `engageDepth` −0.15 |
| Sombra de cobertura | El objetivo del PRESS deja de ser "1.5 m del lado de la portería" y pasa a un punto en la línea portador → mejor receptor (`lanes.js` ya calcula márgenes de pase) | **`pressShadow`** 0..1 (mezcla de los dos puntos) |
| Al hombre / zonal | Hoy MARK es zonal (radio 18 m, el rival libre más cercano a 12 m de su sitio) | **`marking`**: `zonal` (lo de hoy), `mixto` (`markRange` 30), `hombre` (asignación fija por puesto + 1 central libre, la regla "+1" de Bielsa) |

---

## 4. Coberturas y equilibrio

- **Cobertura:** cuando un defensor sale al portador, el compañero más
  cercano se coloca **detrás y en diagonal** para ayudarle si le regatean.
  Las demás líneas basculan hacia la bola.
- **Permuta:** si el que cubre tiene que salir, otro ocupa su sitio. Un
  medio, por ejemplo, entra en la línea de defensas.
- **Vigilancias** (*rest defence*): los jugadores que **se quedan detrás
  de la bola mientras se ataca**.
  - Lo más común es **3+2** (tres atrás y dos medios) o **2+3** [10].
  - La línea más adelantada de las vigilancias es la que **cierra el
    contraataque en su origen** [10].
  - Guardiola usa un 3-2 debajo de una línea de 5 atacantes y procura
    tener **5 jugadores siempre por detrás de la bola** [10].
  - Arteta y Klopp han usado el 2-3 [10].
- **Doble pivote:** dos medios centros juntos. Uno organiza y el otro
  equilibra; un organizador (*regista*) rara vez es fuerte defendiendo
  [22].
- **Líbero:** un central libre de marca por detrás de los demás. Es el
  "+1" de Bielsa [19].
- **Portero-líbero:** sale de su área a despejar los balones a la espalda
  de una línea alta.
  - Neuer hace **~1.4–2.1 acciones defensivas fuera del área por
    partido**, a unas **18–21 yardas** de su portería; Buffon, 0.7 [23].
  - Una línea alta casi exige este portero [11].

**Hoy en el motor:**

- **Defensas:** todos están en la misma línea. No hay cobertura
  explícita: si el CHASE es un defensa, el siguiente no se escalona
  detrás de él.
- **Vigilancias:** son implícitas. Con balón, la línea sube 18 m (30 ×
  0.6) y los medios 30 m, así que quedan 4 defensas.
- **Portero:** `posMax_m` 5.5 y `rushDist_m` 16 son fijos, no dependen de
  la altura de la línea.

| Concepto | Cómo expresarlo |
|---|---|
| Cobertura | Rol nuevo **COVER**: el compañero de línea más cercano al defensor que hace CHASE/PRESS se coloca **`coverDrop_m`** (4–6 m) detrás de él, entre él y la portería |
| Vigilancias | **`rest`** = número de jugadores que no suben con balón (2–5) y **`restShape`** (`3+2`, `2+3`, `4+1`). Se aplica sobre la `attackShift_m` actual por puesto: los vigilantes usan `lineAttackMul`, los demás suben |
| Líbero | Un defensa con rol `SW` que queda `swDrop_m` por detrás de la línea y no marca |
| Portero-líbero | `keeper.posMax_m` y `rushDist_m` crecen con la altura de la línea: p. ej. `posMax = 5.5 + 0.25·(línea − 30)`, con máximo 16 |

---

## 5. Fuera de juego y trampa del fuera de juego

### 5.1 Lo que hacen los equipos reales

- **Subir la línea** en el momento del pase para dejar al delantero en
  fuera de juego.
  - Es de alto riesgo y alta recompensa: si falla, el resultado suele ser
    un mano a mano con el portero [11].
  - Muchos de los peores goles que encaja un equipo de línea alta vienen
    de una trampa fallida [11].
- **Solo se sube si hay presión sobre la bola.** Se enseña con ejercicios
  de "presiono y subo": los medios aprietan y la línea avanza [11][12].
  - En España esto se llama **balón cubierto** (el portador está
    presionado y no puede pasar en profundidad), y entonces la línea
    **sube o aguanta**.
  - Con **balón descubierto** (el portador está libre y de cara), la
    línea **retrocede** para no dejar espacio a su espalda.
- Encaja mejor con **3 o 4 defensas**; con 5 es muy arriesgado [11]. Las
  fuentes piden usarla como recurso, no como única defensa [11].
- Exige **centrales rápidos** que recuperen si falla, y un
  **portero-líbero** [11][23].

### 5.2 Estado en nuestro juego

| Pieza | Estado |
|---|---|
| Interruptor del menú `OPTIONS → OFFSIDE` (`menus.js`, por defecto OFF) | Existe |
| Cartel `OFFSIDE` en el HUD (`hud.js`) | Existe |
| **Regla en `rules.js`** | **No existe:** `rules.js` no lee la opción |
| Comportamiento de la línea (subir, aguantar, retroceder) | No existe. La línea depende solo de la bola |

### 5.3 Qué hay que hacer, en este orden

1. **La regla** (`rules.js`). En cada patada de un atacante (pase,
   centro o tiro que no sea a puerta), mirar a sus compañeros que estén
   en campo rival, por delante de la bola y del **penúltimo defensor**.
   Esa posición se guarda en `aux` en el tick de la patada. Si el primero
   que toca la bola es uno de ellos, se pita **falta indirecta** en ese
   punto. No es fuera de juego en saques de banda, de puerta ni de
   esquina. Va detrás de la opción del menú y en el estado de red, como
   `pitchType`.
2. **La IA atacante.** Los delanteros (`fwOnLine_m` 0) ya juegan "en la
   línea". Con la regla activa hay que dejarlos **0.5–1 m por detrás** de
   la línea rival y que el portador no pase a un compañero en fuera (en
   `carrier.js`, utilidad del pase = 0).
3. **La línea defensiva táctica.** Nuevo modo `offsideLine`:
   - `aguantar`: lo de hoy.
   - `subir`: con balón cubierto o un pase atrás del rival, la línea
     avanza `stepUp_m` (3–6 m) en ~0.5 s.
   - `retroceder`: con balón descubierto, la línea se hunde hasta
     `dropTo` (fracción del largo).

   Cubierto = el rival más cercano al portador está a < 2.5 m o el
   portador está de espaldas.

---

## 6. Juego de posición y ataque

### 6.1 Conceptos

- **Juego de posición:** ocupar zonas para **crear al hombre libre**
  mediante superioridades y disciplina posicional. Es una filosofía, no
  un sistema [24].
- **Cinco carriles:** el campo se divide a lo ancho en banda – carril
  interior (*half-space*) – centro – carril interior – banda.
  - Los **carriles interiores** son los más peligrosos [24].
  - Un estudio sobre el Manchester City relaciona su uso con **más
    entradas al área**, aunque también atraen más defensores [25].
  - Regla habitual: **no más de 2 jugadores en el mismo carril**, y no
    dos en el mismo carril y la misma línea (escalonados).
- **Superioridades** [24][26]:
  - **numérica:** más jugadores que el rival en la zona de la bola;
  - **posicional:** estar entre líneas o a la espalda de alguien;
  - **cualitativa:** tu mejor regateador contra su peor defensor, a
    menudo aislado en la banda opuesta.
- **Tercer hombre:** A pasa a B, B juega de cara a C, que llega en
  carrera. El rival que vigilaba a C no lo ve venir.
  - Es clave en el City de Guardiola, que busca **al menos 2 líneas de
    pase para cada jugador** [26].
- **Desdoblamiento** (*overlap*): el lateral pasa **por fuera** del
  extremo con balón. El rival tiene que elegir entre seguir al lateral o
  al extremo [26].
- **Desdoble interior** (*underlap*): la misma carrera, **por dentro** del
  extremo [26].
- **Amplitud y profundidad:** necesitas a alguien **abierto** (pegado a la
  banda) y a alguien **en profundidad** (la línea rival).
  - Profundidad = distancia entre tu jugador más retrasado y el más
    adelantado; da opciones para circular con seguridad [26].
- **Cambio de orientación:** mover la bola de una banda a la otra.
  - Solo es eficaz si antes se han **atraído rivales hacia el lado de la
    bola** [26].
- **Salida de balón:**
  - **3-2:** un lateral se cierra o un medio baja entre los centrales.
  - **2-3:** dos centrales y tres por delante.
  - **Caja:** 2+2 en el centro.
  - **Lateral invertido:** el lateral entra al medio centro con balón y
    vuelve a la banda al perderlo [29].
  - **Portero como jugador extra** en la salida (De Zerbi en el Sassuolo)
    [30].
  - **Atraer la presión** (De Zerbi en el Brighton): salir en corto
    despacio para atraer al rival y atacar el espacio que deja a su
    espalda. Ataca en 2-3-5 [30].
- **Directo o combinativo:** buscar al delantero en 1–3 pases (balón
  largo, segunda jugada) o progresar con pases cortos.
  - Los equipos que van perdiendo o empatando tienden a jugar más directo
    [27].
- **Ritmo:** velocidad de circulación. Con posesión lenta se atrae al
  rival; con ritmo alto se ataca la desorganización.

### 6.2 Hoy en el motor y qué falta

**Ya hace:**

- apoyos que buscan la línea de pase más libre (`supportTarget`, ±6 m);
- un desmarque de ruptura cada 4 s (`runDepth_m` 16, rotando);
- pase adelantado al receptor;
- balón largo y cambio de orientación (`switchMinDx_m` 28);
- centros con bonus por compañeros en el área;
- delanteros en la línea rival (`fwOnLine_m`).

| Concepto | Cómo expresarlo | Claves |
|---|---|---|
| Forma con balón ≠ sin balón | Cada formación tiene dos tablas de posiciones: `slots` (sin balón, la de hoy) y **`slotsIn`** (con balón; p. ej. 4-3-3 → 3-2-5). `formationTarget` usa una u otra según `sposs` | `formations.json` |
| Cinco carriles | Asignar a cada puesto un carril en `slotsIn` (`lane` 0..4). En `supportTarget`, penalizar los candidatos laterales cuyo carril ya tiene 2 compañeros | **`laneDiscipline`** 0..1 |
| Amplitud | Los extremos con rol de amplitud tienen x fija junto a la banda (hoy `attackWidthMul` 1.05 lo hace a medias) | `attackWidthMul` por táctica; rol **`W`** |
| Profundidad | `fwOnLine_m`, más un delantero que no baja a recibir | rol **`POA`** (§8) |
| Desdoblamiento / desdoble interior | Si un extremo propio tiene la bola en la banda, el lateral de ese lado hace un desmarque por fuera (o por dentro) de 15–20 m, en lugar del desmarque rotativo | **`overlap`**: `off` / `fuera` / `dentro` |
| Tercer hombre | En `carrier.js`, sumar al valor de pasar a B el valor de **B → C** cuando C está en carrera y B tiene línea a C (una iteración más, solo con los 2 mejores B) | **`thirdMan`** 0..1. Cuesta CPU: limitarlo a 2 × 3 combinaciones |
| Directo o combinativo | Ya hay pesos: `longCost`, `passCost`, `backPassMax_m`, `passMax_m` y `utility.vProg` (premio por avanzar) | **`directness`** 0..1, que mueve esos pesos a la vez |
| Ritmo | `decisionInterval_s` (hoy por nivel) y un coste de "conducir sin necesidad" | **`tempo`** 0..1: multiplica el intervalo de decisión y el premio de pasar frente a conducir |
| Cambio de orientación | `switchMinDx_m` y la utilidad del balón largo | **`switchBias`**: bonus si hay ≥ 3 rivales en el tercio lateral de la bola |
| Salida de balón | El portero y los centrales ya pueden pasar en corto (`shortGoalKick` 0.5) | **`buildUp`**: `corto` (`shortGoalKick` 0.9, el portero entra en la utilidad de pase), `mixto`, `largo` (0.1) |

---

## 7. Transiciones

- **Ataque → defensa (tras perder):** dos opciones.
  - **Contrapresión** (§3), si las vigilancias y la distancia lo
    permiten.
  - **Repliegue:** todos vuelven a su bloque a máxima velocidad. Hoy es
    el comportamiento único: trote (`returnSpeedMul` 0.7) y esprint si
    está a más de 20 m (`returnSprintBeyond_m`).
- **Defensa → ataque (tras robar):** la contra.
  - Los robos altos van subiendo en la Premier [13].
  - Los equipos que contragolpean dejan uno o dos delanteros arriba y
    buscan el espacio en 2–3 pases.
  - El Madrid de Ancelotti defiende bajo y transita rápido por sus
    delanteros [7].

| Concepto | Hoy | Propuesta |
|---|---|---|
| Repliegue | Igual para todos | **`recovery`**: `rápido` (`returnSprintBeyond_m` 8) / `normal` (20) |
| Contra | El portador decide como siempre. El esprint de ataque (`attackSprint_m` 6) ya hace que suban | **`counter`** 0..1: durante 4 s tras robar, más `vProg` y menos `longCost` hacia el delantero más adelantado; los atacantes esprintan |
| Delanteros esperando arriba | No (bajan como los medios) | `fwHold` (§2.3) |

---

## 8. Sistemas flexibles y roles

**Forma con y sin balón.** La norma moderna es defender en un dibujo y
atacar en otro [29]:

- 4-3-3 o 4-4-2 sin balón;
- 2-3-5 o 3-2-5 con balón (el City de Guardiola pasaba de 4-3-3 a
  2-3-5) [29].

El 3-2-5 es letal con balón pero deja las bandas descubiertas al perderlo,
por eso se vuelve a 4 al defender [29]. Las formas **asimétricas** salen
de roles distintos en cada banda: un lateral se cierra y el otro da
amplitud.

**Roles.** Son instrucciones por puesto que cambian lo que hace el
jugador dentro de la misma formación.

| Rol | Qué hace | Atributos que exige (nuestros) | Cómo en el motor |
|---|---|---|---|
| **Lateral invertido** (`IFB`) | Con balón entra al medio centro (x hacia el centro, d al nivel del pivote); al perder vuelve a la banda [29] | pase, velocidad | `slotsIn` propio; vuelve con `recovery` |
| **Carrilero / lateral de ida y vuelta** (`WB`) | Da toda la amplitud en ataque; desdobla | velocidad (y resistencia) | `overlap` = `fuera`; x pegada a la banda |
| **Central libre / líbero** (`SW`) | Por detrás de la línea, sin marca; cubre | entrada, velocidad | `swDrop_m`; no entra en MARK |
| **Pivote organizador** (`REG`) | Se queda delante de la defensa y recibe en la salida [22] | pase ≥ 8 | Bonus de receptor en la salida; no hace desmarques |
| **Recuperador** (`BWM`) | Sale a presionar al medio rival | entrada, velocidad | Prioridad en PRESS (−0.3 s de `ttb` al elegir presionador) |
| **Medio todoterreno** (`B2B`) | Llega al área y vuelve [22] | velocidad, entrada, pase (y resistencia) | Entra en la rotación de desmarques y en vigilancias |
| **Organizador abierto** (`WPM`) | Desde la banda se mete al carril interior | pase | x hacia el carril interior en `slotsIn` |
| **Falso 9** (`F9`) | Baja al medio; si un central le sigue, deja hueco para los extremos [29] | pase, tiro | d con balón = d de los medios; los extremos con `runDepth_m` mayor |
| **Ariete** (`TM`) | Recibe en largo y descarga | tiro (y juego aéreo) | Bonus del balón largo hacia él; más probabilidad de controlar la bola aérea (`controlsHigh`) |
| **Delantero de área** (`POA`) | Vive en la línea del fuera de juego y no baja | tiro, velocidad | `fwOnLine_m` −0.5; nunca entra en vigilancias ni en presión |
| **Portero-líbero** (`SK`) | Sale lejos de su área | portero, velocidad | §4: `posMax_m` y `rushDist_m` por táctica |

Dónde guardarlo: `formations.json`. Cada `slot` tiene ya `tag` y `role`
(`GK`/`DF`/`MF`/`FW`). Se añade una etiqueta `duty` opcional con el rol de
la tabla. La táctica del equipo puede cambiar los `duty` de las posiciones
sin tocar la formación.

---

## 9. Gestión del partido: marcador, minuto, rojas

- **El que pierde tira más y tiene más el balón.** Esa posesión es
  territorial, no siempre peligrosa. El que gana se cierra, fuerza tiros
  lejanos y su portero para un porcentaje mayor [27][28].
- Los que pierden o empatan **juegan más directo** [27].
- **Cuidado al interpretar:** el mejor equipo va ganando más a menudo, y
  eso sesga los datos [27][28].
- **Expulsión:** la mayoría de estudios ven que **baja la tasa de gol del
  equipo con 10 y sube la del rival** [31].
  - El efecto depende del minuto. En la liga neerlandesa, una roja en la
    segunda parte apenas cambiaba nada [31].
  - No hay pruebas del "con 10 se juega mejor" [31].

**Propuesta de ajustes automáticos para la IA.** Se suman a la táctica
base. Hoy tras una roja solo se reasignan posiciones (`applySendOffShape`).

| Situación | Ajuste |
|---|---|
| Gana por 1, último 25 % | Bloque −1 nivel (alto → medio → bajo), `counter` +0.3, `tempo` −0.3, `pressers` −1 |
| Gana por 2 o más | Lo anterior más `rest` +1 |
| Pierde, último 33 % | Bloque +1, `directness` +0.3, `pressers` +1, `counterPress_s` 6, `rest` −1 |
| Pierde, último 10 % | Además, el central más alto sube como ariete en los centros (`TM`); `dryAfter_s` a la mitad (tira antes) |
| Con 10 | Bloque −1, se quita un delantero (como hoy), `pressers` máx. 1 |
| Rival con 10 | `tempo` −0.2 y `switchBias` +0.3 (cambiar de banda cansa al de 10) |

Son pocas reglas, deterministas (dependen del marcador y del reloj, que
están en el estado) y no cuestan memoria.

---

## 10. Cómo exponen esto los juegos de gestión (solo como referencia de género)

Los juegos de gestión de fútbol suelen dividir la táctica en tres capas:

1. **Ejes de equipo** con 3–5 valores cada uno: altura de la línea,
   línea de presión, intensidad de la presión, anchura, ritmo,
   directividad y contrapresión o repliegue tras perder. Las ediciones
   recientes separan las fases sin balón (presión alta frente a bloque
   medio) [32].
2. **Rol por puesto**, con un "deber" (defender, apoyar, atacar).
3. **Instrucciones contra un rival concreto**, como presionar siempre a
   sus laterales para empujarlos a la banda, o no presionar a un central
   flojo con el pie para que la salida pase por él [32].

**Para nuestro editor**, con diseño y nombres propios (nada copiado):
pocos ejes, cada uno con 3 posiciones, y **una consecuencia visible en el
campo**. Por ejemplo, la línea dibujada en un minicampo y una barra de
aptitud "tus jugadores encajan / no encajan" (§11). En un juego arcade de
partidos de 5 minutos, 6–8 controles bastan.

---

## 11. Atributos y qué táctica permiten

### 11.1 Lo que pide cada táctica (fútbol real)

| Táctica | Atributos clave | Por qué |
|---|---|---|
| Línea alta o trampa del fuera de juego | **Velocidad de los centrales**, portero-líbero | Recuperar a la espalda; corregir si la trampa falla [11][23] |
| Presión alta o contrapresión | **Resistencia**, velocidad, entrada | Los delanteros y los medios de banda son los que más corren en un 4-4-2 de presión alta, y no aguantan el ritmo del inicio más allá del minuto 65 [33] |
| Posesión / juego de posición | **Pase**, control bajo presión | Circular sin perderla; jugar entre líneas |
| Bloque bajo | Entrada, colocación, **juego aéreo** | Defender centros y la frontal |
| Contraataque | **Velocidad de los delanteros**, pase largo | Ganar la carrera en 2–3 pases |
| Juego directo | Ariete (juego aéreo, tiro), pase largo | Segundas jugadas |

### 11.2 Nuestros atributos hoy y qué hacen

| Atributo (0–10) | Efecto en el código |
|---|---|
| **velocidad** | Velocidad máxima = 8.5 × (0.85 + 0.03·v) m/s (`gameplay.player`). Con v 4.5, **8.37 m/s**; con v 9, **9.52 m/s**. En una carrera de 30 m, el rápido saca ~0.4 s, unos 4 m. Afecta también al tiempo hasta la bola (quién hace CHASE) y a las líneas de pase (`lanes.js`) |
| **tiro** | Potencia del tiro, dispersión y probabilidad de rosca |
| **pase** | Control de bolas fuertes (`trapRelSpeedByAttr_mps`) y resistencia al robo (`autoSteal`: entrada del rival − pase propio) |
| **entrada** | Probabilidad de robo (+0.025 por punto de diferencia) y menos faltas (−0.02 por punto) |
| **portero** | Reacción, alcance, estirada y blocaje |

No existen: **resistencia** (hay un stub `gameplay.player.stamina`, con
`enabled` false, y el campo `stamina` en el estado), **juego aéreo** (la
`height` del jugador solo es visual) ni **colocación** o **visión**. Hoy
la **precisión del pase** de la CPU depende del nivel (`passSigma_deg`),
no del atributo de pase.

### 11.3 Propuesta para "exponer las estadísticas internas"

1. **Mostrar los 5 atributos reales** de cada jugador (0–10) en la
   pantalla de equipo y en el editor, con la **consecuencia en
   unidades**: "velocidad 9 → 9.5 m/s".
2. **Cuatro índices de aptitud del equipo** (0–10). Se calculan con los
   titulares y se muestran junto a cada eje de la táctica:

   | Índice | Fórmula (propuesta) |
   |---|---|
   | **Línea alta** | 0.6 × velocidad media de los centrales + 0.2 × velocidad de los laterales + 0.2 × portero (salida) |
   | **Presión** | 0.5 × velocidad media de los no defensas + 0.5 × entrada media de los no defensas |
   | **Posesión** | 0.6 × pase medio de medios y defensas + 0.4 × pase de los centrales |
   | **Bloque bajo** | 0.6 × entrada media de los defensas + 0.4 × portero |

   Índices de nuestros datos (`data/teams.json`, titulares):

   | Equipo | Velocidad media de los centrales | Pase medio de los medios | Velocidad media de los delanteros | Lectura |
   |---|---|---|---|---|
   | BRA | 8.5 | 8.0 | 7.0 | Puede jugar línea alta |
   | ESP | 7.0 | 9.0 | 8.0 | Posesión, bloque medio |
   | ENG | 8.5 | 7.2 | **9.5** | Línea alta o contra |
   | POR | **4.5** | 8.0 | 5.5 | Línea baja; posesión |
   | SCO | 4.5 | 5.8 | 5.0 | Bloque bajo, directo |

3. **Atributos nuevos** (opcional, en una ronda futura, con datos para
   los 24 equipos):
   - **resistencia**: activar el stub; la presión y el esprint la
     gastan; baja `minSpeedMul`;
   - **juego aéreo**: duelos de cabeza, el ariete y el bloque bajo
     contra centros.

   No propongo más: en un arcade, 7 atributos visibles ya es el límite de
   lo que se lee de un vistazo.

---

## 12. Modelo de datos propuesto y asignación automática

### 12.1 Una táctica = una capa sobre `ai.json` por equipo

Hoy `ctx.AI` es común a los dos equipos. Propuesta (D-U5-research-2):

- Un fichero **`data/tactics.json`** con tácticas predefinidas.
- Cada táctica es un conjunto pequeño de **ejes** (valores 0..1 o
  categorías) que se **traducen** a claves de `ai.json`.
- En el inicio del partido y en cada cambio de marcador, minuto o roja se
  resuelve **`ctx.AIt[t]`** (base + táctica + ajustes de §9), igual que
  `levelOf` resuelve la dificultad por equipo.
- La elección va en el estado y en el setup de red (`state.tac[t]`, como
  `state.form[t]`). Así el partido sigue siendo determinista y los dos
  pares simulan lo mismo.

Esbozo (los nombres son nuestros):

```json
{
  "presión alta": {
    "block": "alto", "lineBase": 0.42, "follow": 0.95, "engageDepth": 0.65,
    "pressers": 2, "counterPress_s": 6, "triggers": ["atrás", "banda", "espaldas", "portero"],
    "pressShadow": 0.6, "marking": "mixto", "offsideLine": "subir",
    "rest": "2+3", "buildUp": "corto", "directness": 0.3, "tempo": 0.7,
    "counter": 0.4, "recovery": "rápido", "width": 1.1, "compact": 0.7
  },
  "bloque medio": { "block": "medio", "lineBase": 0.30, "engageDepth": 0.45, "pressers": 1, "counterPress_s": 3, "...": "..." },
  "bloque bajo y contra": { "block": "bajo", "lineBase": 0.18, "follow": 0.55, "engageDepth": 0.25, "fwHold": true, "counter": 0.9, "...": "..." },
  "posesión": { "block": "medio-alto", "buildUp": "corto", "tempo": 0.4, "directness": 0.1, "thirdMan": 0.6, "laneDiscipline": 0.8, "rest": "3+2", "...": "..." },
  "directo": { "buildUp": "largo", "directness": 0.9, "tempo": 0.8, "...": "..." }
}
```

### 12.2 Asignación automática para la IA

1. Calcular los 4 índices de §11.3 del rival y del propio equipo.
2. Elegir la táctica con mejor puntuación. Por ejemplo:
   - **presión alta** si presión ≥ 7 y línea alta ≥ 7;
   - **bloque bajo y contra** si línea alta ≤ 5 y la velocidad de los
     delanteros ≥ 7;
   - **posesión** si posesión ≥ 8;
   - si no, **bloque medio**.
3. Ajustar por el rival: contra delanteros rápidos, la línea baja un
   nivel; contra un rival con poco pase, la presión sube un nivel.
4. Ajustar por el nivel: en `easy`, nunca contrapresión ni trampa.
5. Durante el partido, los ajustes de §9.

Todo es determinista (datos y estado), sin PRNG. Para dar variedad sin
romper la determinación, se puede usar un sorteo con la PRNG del partido
al empezar.

Con nuestros datos, la asignación saldría así:

| Equipo | Táctica | Motivo |
|---|---|---|
| ENG | presión alta o contra | Centrales a 8.5 y delanteros a 9.5 |
| ESP | posesión | Pase de los medios 9 |
| POR | posesión con bloque bajo | Centrales a 4.5: no puede tener la línea alta |
| SCO | bloque bajo y contra o directo | Índices bajos |

### 12.3 El editor de nuestro equipo (idea, no diseño final)

- Formación y **6–8 ejes**, cada uno con 3 posiciones:
  - altura del bloque;
  - presión (dónde y cuántos);
  - tras perder (contrapresión o repliegue);
  - línea (aguantar, subir o retroceder; solo con el fuera de juego
    activo);
  - salida (corta, mixta o larga);
  - ritmo;
  - anchura;
  - vigilancias (2, 3 o 4).
- **Rol por puesto** sobre el minicampo de la formación.
- Cada eje muestra la **barra de aptitud** de §11.3, con el jugador que
  más la limita ("línea alta: 4.5, limitada por el central 4").
- Nuestros compañeros IA usan la táctica elegida (`matesLevel` sigue
  aparte).
- Online, cada anfitrión envía su táctica en el setup.

---

## 13. Qué falta en el motor, en orden

| # | Trabajo | Ficheros | Por qué primero |
|---|---|---|---|
| 1 | Parámetros de IA **por equipo** (`ctx.AIt[t]`) con capa de táctica | `ai/util.js` (como `levelOf`), `shape.js`, `roles.js`, `team.js`, `carrier.js`, `state.js` (`tac`) | Sin esto no hay tácticas distintas |
| 2 | **Métricas** en `fun.mjs`: PPDA, altura media de la línea (m y %), longitud y anchura del equipo sin balón, robos altos (≤ 40 m reales ≈ 56 m nuestros de la portería rival), segundos hasta recuperar tras perder | `tools/qa/fun.mjs` | Para saber si una táctica se nota y si iguala las cifras reales de §2–3 |
| 3 | `lineBase`, `engageDepth`, `pressers`, `fwHold`, `compact`/`width` | `shape.js`, `roles.js` | Bloques alto, medio y bajo con lo que ya hay |
| 4 | **Regla del fuera de juego** | `rules.js`, `state.aux`, red | La trampa y la línea alta lo necesitan |
| 5 | Contrapresión (tick de la pérdida en `aux`) y disparadores | `roles.js`, `state.js` | La presión moderna |
| 6 | COVER, vigilancias (`rest`), portero-líbero | `roles.js`, `shape.js`, `keeper.js` | Equilibrio |
| 7 | `slotsIn` (forma con balón), carriles, desdoblamientos | `formations.json`, `shape.js` | Juego de posición |
| 8 | Utilidades de portador: `directness`, `tempo`, `thirdMan`, `counter`, `buildUp` | `carrier.js`, `setpiece.js` | Estilo con balón |
| 9 | Ajustes por marcador, minuto y roja | `ai/util.js` | IA que gestiona el partido |
| 10 | Pantalla de estadísticas y editor | `menus.js`, `hud.js` | Para el dueño |

**Riesgos:**

- Cada eje nuevo cambia los hashes dorados (`GOLDEN_HASH_600`,
  `GOLDEN_AI_3600`).
- El equilibrio de `fun.mjs` (2–2.3 goles, 0.6–0.7 de paradas) hay que
  mantenerlo en **cada** táctica, no solo en la de por defecto. Una
  presión alta con `slideRate` alto disparará las faltas.
- La táctica "bloque medio" debe reproducir **exactamente** el juego de
  hoy (mismos valores), para no romper nada al introducir la capa.

**Objetivos medibles para comprobar que una táctica "se nota"** (IA contra
IA, LARGE, 100 partidos). Son metas de diseño, no medidas.

| Medida | Bloque bajo | Medio (hoy) | Presión alta |
|---|---|---|---|
| Altura media de la línea sin balón (% del largo) | ≤ 22 % | por medir | ≥ 38 % |
| PPDA | ≥ 15 | 10–13 | ≤ 9 |
| Robos altos por partido | bajo | — | ×2 sobre el medio |

---

## 14. Fuentes

Consultadas vía buscador web el 2026-12-08. El texto de las páginas no se
pudo descargar (red bloqueada): las cifras salen del resumen del buscador
para esa URL.

1. FIFA Training Centre, *Controlling the game without the ball: the mid-block and compactness* (Mundial 2022). https://www.fifatrainingcentre.com/en/fwc2022/technical-and-tactical-analysis/controlling-the-game-without-the-ball--the-mid-block-and-compactness.php
2. UEFA, *Champions League performance insights: Real Madrid's mid-block*. https://www.uefa.com/uefachampionsleague/news/028d-1ad2aace62a4-fd3586ac6b79-1000--insights-madrid-s-mid-block/
3. The FA, *What is defending in a mid-block?* https://www.thefa.com/learning/coaching/what-is-defending-in-a-mid-block
4. PFSA, *Low block football: what it is, why it works and how to break it*. https://thepfsa.co.uk/low-block-football-what-it-is-why-it-works-and-how-to-break-it/
5. Yahoo Sport (datos Opta), *How Arsenal's defence became three times better than anyone else's*. https://uk.sports.yahoo.com/news/arsenal-defence-became-three-times-080000626.html
6. UEFA, *Performance insights: how clever Atlético…* https://uefa.com/uefachampionsleague/news/0297-1d4cff4faf46-df5ce08baebd-1000--champions-league-performance-insights-how-clever-atletico ; Squawka, *How Real Madrid squeezed past Simeone's rigid Atlético*. https://www.squawka.com/en/features/how-real-madrid-squeezed-past-simeones-rigid-atletico-madrid-side/
7. 90min, *Diego Simeone laments Real Madrid tactics following derby defeat* (cita de Ancelotti). https://www.90min.com/posts/diego-simeone-real-madrid-tactics-derby-defeat ; Coaches' Voice, Simeone. https://learning.coachesvoice.com/atletico-madrid-diego-simeone-la-liga-real-madrid/
8. Goal, *The anatomy of a compact 4-4-2*. https://www.goal.com/en/news/the-anatomy-of-a-compact-4-4-2-turning-compactness-into-a-defensive-weapon/blt6d3dfd5622d6922d ; FourFourTwo, *Compact: football tactics explained*. https://www.fourfourtwo.com/features/compact-football-tactics-explained
9. FIFA, *TSG shares latest analysis at second media briefing* (Qatar 2022). https://inside.fifa.com/technical/technical-study-group/news/tsg-shares-latest-analysis-at-second-media-briefing ; métrica EFI: https://www.fifatrainingcentre.com/en/fwc2022/efi-metrics/efi-metric--defensive-line-height-and-team-length.php
10. Coaches' Voice, rest defence (Guardiola, Arteta, Klopp). https://learning.coachesvoice.com/?p=71763 ; Spielverlagerung, *Tactical theory: the various forms of rest defence*. https://spielverlagerung.com/2021/07/05/tactical-theory-the-various-forms-of-rest-defence/
11. Total Football Analysis, *How to coach the offside trap and the high line*. https://totalfootballanalysis.com/article/how-to-coach-the-offside-trap-and-the-high-line-tactical-analysis-training-analysis-tactics ; Cupello, *Coaching the offside trap*. https://my.cupello.com/coaching/advice/coaching-offside-trap
12. The Football Analyst, *Using the offside line in defensive unit training*. https://the-footballanalyst.com/?p=9568
13. Premier League, *Season trends: fast breaks and high turnovers on the rise*. https://www.premierleague.com/news/4028988 ; Opta Analyst, tendencias 2025/26. https://www.premierleague.com/ar/news/4426039/opta-analyst-on-long-balls-long-throws-key-tactical-trends-spotted-in-2025-26-season
14. FourFourTwo (Michael Cox), *The Stats Zone analysis that proves Jürgen Klopp's influence at Liverpool*. https://www.fourfourtwo.com/features/michael-cox-stats-zone-analysis-proves-jurgen-klopps-influence-liverpool ; *Klopp's transition is more important than the press*. https://www.fourfourtwo.com/features/revealed-klopps-transition-more-important-press
15. Premier League, *Counter-pressing and the gegenpress: football tactics explained*. https://www.premierleague.com/news/4244321 ; FourFourTwo, *Gegenpressing*. https://www.fourfourtwo.com/features/football-tactics-gegenpressing
16. Sportplan, *Pressing triggers: winning the ball back higher up the pitch*. https://www.sportplan.net/drills/Football/trends/pressing-triggers-winning-ball-back-2025-01.jsp ; Coaches' Voice, *In focus: high press*. https://learning.coachesvoice.com/cv/in-focus-high-press/
17. The FA Coachcast, *Episode five: pressing with Chris Welburn*. https://community.thefa.com/coaching/podcasts/w/coachcast-transcripts/1207/episode-five-pressing-with-chris-welburn ; FIFA Training Centre, *High press*. https://www.fifatrainingcentre.com/en/game/game-analysis/out-of-possession/high-press.php
18. The Football Analyst, *Cover shadows – football tactics explained*. https://the-footballanalyst.com/?p=10545 ; Wikipedia, *Marking (association football)*. https://en.wikipedia.org/wiki/Marking_(association_football) ; hilo TacticalPad (zonal orientada al jugador o a la bola). https://threadreaderapp.com/scrolly/1393944628689346565
19. FourFourTwo, *How to beat Bielsa: why Leeds United's biggest weakness lies in their 'spare man' system*. https://www.fourfourtwo.com/features/how-to-beat-bielsa-why-leeds-uniteds-weakness-lies-in-their-spare-man-system
20. Premier League, *Passes per defensive action: explained*. https://www.premierleague.com/en/news/4250153/passes-per-defensive-action-explained ; Hudl/StatsBomb, *Defensive metrics: measuring the intensity of a high press*. https://www.hudl.com/blog/defensive-metrics-measuring-the-intensity-of-a-high-press
21. StatsBomb, *Defensive metrics…* (PPDA del Barcelona de Guardiola). https://statsbomb.com/?p=10118
22. FourFourTwo, *The regista: football tactics explained*. https://www.fourfourtwo.com/features/the-regista-football-tactics-explained ; Sofascore, *Central / box-to-box midfielder*. https://www.sofascore.com/news/?p=75024
23. Sportmonks, *How can goalkeeper statistics determine match outcomes*. https://sportmonks.com/blogs/how-can-goalkeeper-statistics-determine-match-outcomes ; Bruin Sports Analytics (Neuer vs Buffon). https://www.bruinsportsanalytics.com/post/neuer_role_no1
24. Breaking The Lines, *What is juego de posición?* https://breakingthelines.com/tactical-analysis/what-is-juego-de-posicion/ ; Spielverlagerung, *Juego de posición under Pep Guardiola*. https://spielverlagerung.com/2014/12/25/juego-de-posicion-under-pep-guardiola/
25. *Research Journal of Sports Performance*, estudio del half-space en el Manchester City. https://www.jstage.jst.go.jp/article/rjsp/14/0/14_2194/_article/-char/en
26. Coaches' Voice, *Switches of play: football tactics explained*. https://learning.coachesvoice.com/cv/switches-of-play-football-tactics-explained/ ; Coaches' Voice, tercer hombre. https://learning.coachesvoice.com/?p=53456 ; FourFourTwo, *The overlap*. https://www.fourfourtwo.com/features/football-tactics-overlap ; FourFourTwo, *Numerical superiority*. https://www.fourfourtwo.com/us/features/numerical-superiority-football-tactics-explained
27. StatsBomb, *Score effects*. https://blogarchive.statsbomb.com/articles/soccer/score-effects/ ; StatsBomb, *An analysis of the influence of game context on team playing style*. https://blogarchive.statsbomb.com/uploads/2023/10/An-Analysis-of-the-Influence-of-Game-Context-on-Team-Playing-Style-2.pdf
28. Opta Analyst, *Game state: how Premier League teams play*. https://theanalyst.com/articles/game-state-how-premier-league-teams-play-expected-goals
29. FourFourTwo, *The inverted full-back*. https://www.fourfourtwo.com/features/the-inverted-full-back-football-tactics-explained ; FourFourTwo, *Formations in football*. https://www.fourfourtwo.com/features/formations-in-football ; Coaches' Voice, *3-2-4-1 formation*. https://learning.coachesvoice.com/cv/3-2-4-1-formation-tactics-explained/
30. Soccer Tutor, *De Zerbi's tactics: bait the press build-up play*. https://www.soccertutor.com/blogs/inside-football-coaching/de-zerbis-tactics-bait-the-press-build-up-play ; Breaking The Lines, *Tactical analysis: De Zerbi's Sassuolo*. https://breakingthelines.com/@btl/tactical-analysis-roberto-de-zerbis-sassuolo
31. Červený, van Ours, van Tuijl (Mundiales 1998–2014), IZA DP 10174. https://docs.iza.org/dp10174.pdf ; Caliendo y Radic (Bundesliga), IZA DP 2158. https://repec.iza.org/dp2158.pdf ; Greenberg (Premier). https://www.nottingham.ac.uk/economics/documents/news/greenberg-2015-significance.pdf ; 5 grandes ligas (2022). https://link.springer.com/article/10.1007/s10479-022-04733-0
32. FM Scout, *FM26 team instructions guide* (solo para conocer el género). https://www.fmscout.com/a-fm26-team-instructions-guide.html ; FM Scout, *How to press*. https://www.fmscout.com/a-how-to-press-in-football-manager.html
33. University of South Wales, *Differences in high intensity running when playing a 4-4-2 format* (presión alta). https://pure.southwales.ac.uk/en/publications/differences-in-high-intensity-running-when-playing-a-4-4-2-format/ ; MMU, *How do soccer players sprint from a tactical context?* (EPL). https://e-space.mmu.ac.uk/631516/1/How%20do%20soccer%20players%20sprint%20from%20a%20tactical%20context%20Observations%20of%20an%20English%20Premier%20League%20soccer%20team.pdf
