# Renovación de la interfaz: tres propuestas (U21, borrador para el dueño)

_2026-12-17. Solo propuestas y maquetas: no se ha tocado el código del juego._

**Lo que pediste:** más espacio para la interfaz y elementos modernos (arrastrar y soltar, tooltips, etc.) sin perder la estética retro. Antes de construir nada, aquí tienes propuestas para elegir.

## Cómo ver las maquetas

- Capturas en `docs/design/ui-proposals/` (ampliadas ×2 o ×3, píxel exacto):
  - **A**: `propA_hub.png`, `propA_market.png`, `propA_squad.png` (640×360, a ×2);
  - **B**: `propB_hub.png`, `propB_market.png`, `propB_squad.png` (640×360, a ×2);
  - **C**: `propC_hub.png`, `propC_market.png`, `propC_squad.png` (480×270, a ×3);
  - `widgets.png`: los elementos comunes, en una sola hoja.
- Página: `node tools/qa/serve.mjs` y abre `http://127.0.0.1:8080/tools/ui-proposals/index.html`. Para ver un solo fotograma: `?frame=propB_market&scale=3`.
- Para regenerar las capturas: `node tools/ui-proposals/shots.mjs`.
- Las maquetas usan **nuestro propio código**: la fuente 5×7 y la capa indexada de `src/engine/render/font.js` (`createLayer`, `drawText`, `panel`…), con un kit de widgets en `tools/ui-proposals/kit.js`. No hay librerías, alfa ni suavizado. La "transparencia" del objeto que arrastras es un tramado 50 % (patrón de damero), y el oscurecido de fondo es un cambio de paleta, igual que ya hace el juego en los menús.
- **Paleta**: los 11 colores de `ref/soccer_ref.png`, más U1 amarillo y U2 cian del HUD, más **dos tonos nuevos solo para la interfaz**: `PANEL_HI` (16,80,16), para cabeceras, filas bajo el ratón y botones, y `PANEL_LO` (0,32,0), para fondos hundidos, barras y filas alternas. Todos están en la rejilla de 12 bits. El partido y su HUD no cambian.
- Los datos (nombres, precios) son de ejemplo, con las grafías alteradas del juego.

## Punto de partida (hoy)

Todo se dibuja en una capa de **320×256** centrada sobre el campo oscurecido. Son listas densas de texto que se recorren con ▲▼◀▶ FIRE/B. Los toques funcionan, pero no hay hover, ni tooltips, ni rueda del ratón, ni barras de desplazamiento. El único arrastre está en la pantalla SQUAD de U6. Desde U2 el marco del juego ya es variable (pantalla completa a escala entera). Los menús siguen dibujándose en su caja de 320×256 en el centro, así que en un monitor 16:9 queda mucho espacio sin usar a los lados.

---

## Propuesta A — «PANTALLA ANCHA» (multipanel, 640×360)

**Qué es.** La interfaz pasa a tener **su propia capa de alta resolución**: 640×360 en 16:9 (×3 en 1080p, ×2 en 720p), con la misma fuente 5×7. El campo sigue con su resolución. Alrededor de cada pantalla hay un marco fijo:
- **barra superior**: club, temporada, jornada, puesto, saldo, presupuesto de fichajes, sueldos y una pastilla amarilla con la ventana de fichajes;
- **barra lateral de navegación** con iconos: HUB, SQUAD, TACTICS, MARKET, OFFERS, CONTRACTS, FINANCES… Lleva globos rojos de contador ("2 ofertas") y amarillos de aviso ("!" contratos);
- **barra inferior** de ayuda: explica lo que tienes bajo el cursor, a modo de tooltip fijo, y muestra los atajos con teclas dibujadas como teclas del dispositivo que estás usando.

Las pantallas pasan a ser **lista + ficha lado a lado**:
- el mercado muestra unos 30 jugadores, y la ficha del seleccionado con atributos en barras, la puja con ◀▶ y una barra de colores (NO / CONTRAOFERTA / SÍ);
- la plantilla muestra la lista, la pizarra del campo y la ficha a la vez.

**Qué cambia para el jugador.**
- Ve el doble de información sin cambiar de pantalla.
- Puede ordenar columnas con un clic (la cabecera ordenada sale en amarillo con ▼) y filtrar con "chips" que se quitan con ×.
- Tiene rueda del ratón y barra de desplazamiento.
- Puede arrastrar jugadores de la lista a la pizarra.
- Ve tooltips amarillos sobre las banderas (BUDG, NFS, FRGN…) y avisos emergentes en la esquina ("BID RECEIVED…").
- El mando y el teclado siguen igual (anillo de foco amarillo y negro, más el ▶ rojo de siempre). TAB/LB/RB saltan de un panel a otro.

**Pros**
- Es la que más espacio gana y la más fácil de leer en monitor.
- Es una evolución de lo que ya existe: las listas actuales se reaprovechan casi tal cual y solo cambia dónde se colocan.
- Sirve igual para ratón, teclado y mando.
- Es la de menor riesgo técnico.

**Contras**
- Es la menos "sorprendente" de las tres.
- En móvil apaisado, 640×360 dejaría el texto muy pequeño: 1 píxel de interfaz ≈ 1 píxel CSS, y el texto quedaría a 7 px. Hace falta un **modo compacto** de 480×270 en el que la barra lateral se convierte en pestañas abajo, como en C. Es un segundo diseño de distribución.

**Coste aproximado: 3–4 rondas**
- 1 ronda para la base: segunda capa de interfaz con su propia escala en el pase del HUD, coordenadas del ratón, hover, rueda, gestor de foco, sistema de tooltips y avisos, y widgets (tabla ordenable, chips, scroll, botones);
- 1–2 rondas para pasar las ~21 pantallas del manager;
- 1 ronda para SQUAD/TACTIC, los menús generales y el modo compacto.

**Riesgos**
- **Rendimiento**: es bajo. La capa de 640×360 son 230 kB indexados y se rasteriza en CPU solo cuando cambia (ya existe `version`).
- **Táctil**: hay que garantizar zonas de toque de al menos 9×9 px de interfaz con el modo compacto.
- **Mando**: navegación espacial entre paneles, sin problemas.
- **Aspecto de 320×256**: el partido, la pantalla de título y el HUD de juego no cambian. Solo los menús pasan a la capa nueva, y la fuente es la misma: los píxeles serán más pequeños, pero el estilo se mantiene.

---

## Propuesta B — «ESCRITORIO 16 BITS» (ventanas, 640×360)

**Qué es.** La metáfora de los juegos de gestión de ordenadores domésticos de principios de los 90:
- una **barra de menús** blanca arriba con menús desplegables (SOCCER, CLUB, TEAM, MARKET, LEAGUE, WINDOWS) y atajos de teclado a la derecha de cada opción;
- **ventanas de píxel superpuestas** que se pueden arrastrar, cada una con:
  - barra de título a rayas cuando está activa;
  - botones de cerrar, ampliar y traer al frente;
  - esquina para cambiar el tamaño;
  - línea de estado;
- un **dock** abajo con las ventanas abiertas (punto amarillo) y globos de contador;
- **menús contextuales** con el clic derecho;
- diálogos de confirmación ("requesters") modales.

Puedes tener a la vez la ficha de un jugador, el mercado y tus finanzas, y arrastrar un jugador de la ventana PLANTILLA a la ventana TÁCTICA.

**Qué cambia para el jugador.** Ganas libertad total para organizar tu "despacho", con un sabor muy de época. El clic derecho sobre un jugador ofrece VER FICHA / PUJAR / CESIÓN / LISTA DE SEGUIMIENTO / COMPARAR.

**Pros**
- Es la más original y la que más "huele" a manager de 1991.
- Es muy potente con ratón: puedes comparar varias fichas a la vez.
- Los atajos quedan a la vista en los menús.

**Contras**
- Con mando y en táctil es la peor. Ventanas pequeñas, botones de 11 px y arrastrar ventanas no encajan con un pulgar ni con una cruceta.
- Necesitaría un modo "una ventana a pantalla completa" para móvil y mando. En la práctica, eso es casi la propuesta A.
- Gestionar ventanas (orden, foco, solapes) es mucho código propio.
- El jugador pierde tiempo ordenando ventanas.

**Coste aproximado: 5–6 rondas**
- la base de A;
- 1–2 rondas para el gestor de ventanas (orden de apilado, arrastre, cambio de tamaño, menús, dock y persistencia de la disposición);
- 1 ronda para el modo de pantalla completa en móvil y mando;
- adaptar todas las pantallas a ventanas de tamaño variable.

**Riesgos**
- El rendimiento es bajo.
- El **mando y el táctil son el riesgo alto**.
- Rompe más con la estética de 320×256 del juego: la barra blanca y las ventanas son otro lenguaje visual. Es bonito, pero es "otro juego" respecto al partido.

---

## Propuesta C — «TABLERO Y CROMOS» (táctil primero, 480×270)

**Qué es.**
- Una capa de interfaz de 480×270, ×4 en 1080p, con píxeles más gordos que en A.
- **Barra de pestañas grande abajo** (HUB, SQUAD, MARKET, CLUB, LEAGUE), con zonas de toque de 96×22.
- **Mosaicos** en el hub: el que está bajo el ratón "se levanta" un píxel y gana sombra.
- En el mercado, los jugadores son **cromos**: franja del color de la posición, nota grande, figurita con la camiseta del club, nombre, club y precio. **Arrastras un cromo al escudo de tu club para pujar**, o a LISTA DE SEGUIMIENTO o a COMPARAR. Al cogerlo, el cromo se reduce a una ficha compacta.
- La plantilla es una **pizarra apaisada con una tira de banquillo** de cromos que se arrastran al campo.
- Avisos tipo "snackbar" sobre la barra de pestañas, y ventanas modales grandes.

**Qué cambia para el jugador.** Es muy directo y físico: "coger" jugadores y "soltarlos" donde quieres. Es la más agradable en tableta y móvil.

**Pros**
- Es la mejor para táctil y la más visual y divertida.
- Los cromos y escudos dan personalidad al juego.
- El arrastre tiene un significado claro: soltar = acción.

**Contras**
- Cabe **menos información por pantalla**: 10 cromos frente a unas 30 filas. En pantallas de muchos datos (contratos, finanzas, tablas, resultados) los cromos no sirven, así que C acabaría necesitando también las tablas de A.
- Comparar números de un vistazo es peor que en una tabla ordenada.

**Coste aproximado: ~4 rondas**
- la base de A, pero a 480×270;
- 1 ronda para cromos, zonas de soltar y pizarra con banquillo;
- 1–2 rondas para las pantallas, con tablas igualmente en contratos, finanzas y liga.

**Riesgos**
- Rendimiento bajo.
- Con ratón y mando funciona, pero es menos eficiente: para pujar con mando harían falta "coger, mover y soltar" con FIRE, o un menú.
- Su aspecto es el más cercano al de 320×256: píxel grande y pocos elementos.

---

## Elementos modernos en estilo píxel (comunes a las tres)

Ver `widgets.png`.

| Elemento | Cómo se ve | Teclado / mando / táctil |
|---|---|---|
| **Hover** (ratón encima) | fila en `PANEL_HI`; botón en verde hierba con borde blanco; cabecera de columna subrayada; mosaico o cromo que se levanta 1 px con más sombra; puntero de mano | sin hover: lo sustituye el foco |
| **Foco** (teclado/mando) | anillo de "hormigas" amarillo y negro, 2 px por fuera, más el ▶ rojo actual | flechas o cruceta; TAB/LB/RB saltan de panel |
| **Seleccionado** | marco blanco de 1 px alrededor de la fila (como hoy) | — |
| **Botones** | relieve de 1 px (luz arriba a la izquierda, sombra abajo a la derecha) con contorno negro. Estados: normal, hover, pulsado (hundido y texto desplazado 1 px), principal (amarillo con texto negro), peligro (rojo) y desactivado (apagado, sin sombra) | — |
| **Tooltip** | caja amarilla con texto negro sin sombra, borde negro, sombra de 1 px y "pico" que apunta al objeto; 1–3 líneas, la 2.ª y 3.ª en marrón o rojo | ratón: 0,4 s quieto; mando: mantener Y o SELECT; táctil: mantener pulsado. La barra inferior de A repite el texto siempre |
| **Arrastrar y soltar** | el origen queda como hueco discontinuo; lo que arrastras es una copia con el fondo tramado al 50 % y el texto sólido, con puntero de puño; los destinos válidos llevan un borde discontinuo amarillo (doble cuando estás encima) y los inválidos uno rojo con "× FULL"; tooltip con la consecuencia ("SWAP WITH MCALISTAIR, CM 95 %") | mando/teclado: FIRE coge, flechas mueven, FIRE suelta, B cancela; táctil: mantener y arrastrar |
| **Barras de desplazamiento** | 7 px: botones ▲▼, carril punteado y tirador con relieve y estrías; horizontal de 5 px para tiras de cromos | rueda del ratón; arrastrar el tirador; ◀▶ para pasar página |
| **Columnas ordenables** | cabecera en banda `PANEL_HI`; la columna activa en amarillo con ▲/▼; clic de nuevo = invertir | mando: un botón cambia el criterio de orden |
| **Chips de filtro** | pastilla cian con texto negro y ×; "+ ADD" con borde discontinuo gris; blanco bajo el ratón | — |
| **Menú contextual / desplegable** | panel con borde blanco y sombra de 2 px; opción activa con fondo amarillo; atajo alineado a la derecha; separador punteado; opciones apagadas | clic derecho; mando: X; táctil: mantener |
| **Avisos (toasts)** | panel con franja de color a la izquierda (cian = info, amarillo = oferta, verde = hecho, rojo = problema), icono, 1–2 líneas, × y barra de tiempo que se vacía | se cierran solos; clic = ir a la pantalla |
| **Modal de confirmación** | el fondo se oscurece con el cambio de paleta del juego (no con alfa); panel centrado con sombra de 3 px; borde rojo si la acción es destructiva; el botón por defecto lleva el anillo de foco | FIRE/ENTER = por defecto, B/ESC = cancelar |
| **Pistas de atajos** | teclas dibujadas como teclas (gris con relieve): ENTER, ESC, F5, ◀▶. Botones de mando redondeados: A B X Y LB RB. Ratón: CLICK, R-CLICK, WHEEL | la barra muestra el último dispositivo usado (ya existe `lastDevice`) |
| **Medidores y barras de atributos** | barra con marcas cada 25 %; atributos en segmentos de 2 px (amarillo si ≥ 8); barra de puja tricolor (NO / CONTRAOFERTA / SÍ) con tirador | ◀▶ mueven el valor |
| **Pestañas** | la activa en el color del panel y unida a él, con texto amarillo; las demás hundidas en `PANEL_LO` | Q/E o LB/RB |
| **Globos de contador** | cuadrito rojo con número (ofertas, noticias); amarillo con "!" para avisos | — |

## Recomendación

**A como base, con dos ideas de las otras propuestas:**
1. de **B**, el **menú contextual** con clic derecho o X (acciones rápidas sobre un jugador en cualquier lista);
2. de **C**, las **zonas de soltar** y los **cromos** donde aportan:
   - la lista de seguimiento como tira de cromos;
   - soltar sobre el escudo para pujar;
   - el banquillo como tira de cromos en SQUAD;
   - el **modo compacto** de 480×270 con pestañas abajo para móvil y tableta.

Motivos:
- A es la que más espacio da para lo que el manager necesita: tablas largas y listas con su ficha al lado.
- Funciona igual de bien con ratón, teclado y mando.
- Su coste y su riesgo son los más bajos.
- No rompe con el aspecto del partido.

B es encantadora pero cara, y mala para el mando y el táctil. C es la más divertida en móvil, pero se queda corta de datos si se usa sola.

**Siguiente paso si te parece bien:**
- una ronda U21 de **base de interfaz**: capa propia, ratón con hover y rueda, gestor de foco, tooltips, avisos, modal y kit de widgets, más el marco de A;
- después, migrar las pantallas por bloques: hub y mercado → contratos y finanzas → plantilla y táctica → menús generales.

Dime cuál prefieres, o qué mezcla.
