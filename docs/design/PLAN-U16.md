# Plan U16: regates, modo "un jugador" y modo manager

Estado: **solo plan**, nada implementado. Escrito el 2026-12-17, tras la v0.1.2.
Cada bloque termina con las decisiones que necesito del propietario antes de empezar.

---

## 1. Regates

### Qué hay hoy
- La conducción es un muelle: el balón va por delante del pie según `dribble.lead*` (actions.js `dribble`).
- Se pierde el balón al girar bruscamente (`loseOnReverse`).
- El turbo (SPRINT) da más velocidad, pero alarga la conducción y la hace más arriesgada.
- La IA tiene una opción de conducir (`utility` dribble/keep), pero no hace ningún gesto técnico.
- No hay ningún movimiento de regate ni animaciones para ellos.

### Propuesta: 4 regates, pocos y legibles
La idea es mantener el espíritu de los 90: pocos gestos, que se lean bien con sprites de 16 px y que se ganen por geometría, no por dados.

| Regate | Entrada (dirección del stick respecto a la carrera) | Qué hace |
|---|---|---|
| **Recorte** (cut) | lateral, 60–120° | Salida lateral explosiva de 1,5–2 m con el balón pegado. Es el regate básico contra un defensor que viene de frente. |
| **Autopase** (knock-on) | adelante | Empuja el balón 5–8 m y sale al sprint. Sirve contra defensas lentos o con espacio a la espalda. |
| **Arrastre / media vuelta** (drag-back) | atrás | Giro de 180° sin perder el balón. Es la versión segura de lo que hoy hace `loseOnReverse`. |
| **Amago / bicicleta** (stepover) | sin stick | El balón no se mueve. Un defensor de la CPU puede "picar" y perder unas décimas. |

**Entrada.** Recomiendo una única acción REGATE:
- **Mando:** doble toque de RT (sprint), o un botón libre como L3 o R3.
- **Teclado:** doble toque de la tecla de sprint.
- **Táctil:** un botón REGATE pequeño.

El tipo de regate lo decide el stick en ese instante. Así no gastamos más botones: LB/RB ya cambian de jugador y X/Y/A/B ya están ocupados.

### Simulación (determinista, apta para rollback)
- Nuevo acto `skill` con subtipo en un byte (`p.skill`), de 0,25–0,5 s. El acto entra en el hash y en el códec, así que hay que subir PROTO.
- La trayectoria del balón está guionizada sobre el muelle de conducción (desplazamientos del objetivo de la conducción), sin física aparte.
- **Ventana de riesgo:** durante el toque largo el balón está más lejos del pie, así que una entrada en ese momento gana más fácil.
- **Ventana de ventaja:** si el defensor queda con la cadera girada al otro lado, reacciona más tarde (`readLag` + 0,3 s).
- **Coste:** enfriamiento de unos 0,8 s y un poco de energía de sprint. Encadenar regates sale caro.
- **Picar en el amago (solo defensores de la CPU):** probabilidad = f(regate del atacante − (entrada + colocación del defensor)), con el PRNG del partido. Un defensor humano solo ve la animación y decide él.

### Uso por la CPU
- Nueva opción en `carrier.js`: "regate" cuando hay un defensor a 2–4 m delante y espacio a un lado.
- Lo usará más quien tenga más regate y según táctica y dificultad (en fácil, casi nunca).
- El que defiende ya tiene `jockeyCommit` (ventanas para lanzarse); el regate tiene que castigar al que se lanza a destiempo.

### Animaciones
Hacen falta 4 clips: `cut` (con espejo), `knockon`, `dragback` y `stepover`. Se pueden hacer de dos formas:
- con la cadena que ya existe (vídeo de referencia de fal → poses → clip);
- con un generador a partir de fotogramas de clips existentes, como `dive_low`.

Se revisan en el inspector `?scene=poses`.

### Pruebas y aceptación
- Geometría de cada regate.
- Determinismo y clon a mitad de regate.
- Ratio de éxito de la CPU contra la CPU en una franja objetivo (p. ej. 35–55 %).
- Las faltas no se disparan.
- La puerta de diversión sigue pasando.
- No hay asignaciones de memoria en el camino de la IA.

### Fases
- **R1:** recorte + autopase para humanos (lo que más aporta).
- **R2:** arrastre + amago y su uso por la CPU.
- **R3:** ajuste fino y online.

**Decisiones para ti:**
1. Entrada: ¿doble toque de sprint o un botón dedicado?
2. ¿Te valen estos 4 regates o quieres alguno más (caño, ruleta)?
3. ¿La CPU regatea también en dificultad fácil?

---

## 2. Modo "un jugador" (controlas solo a un futbolista, también el portero)

### Qué podemos reutilizar
- Las ranuras humanas (`ctrlOf`).
- El portero controlable de U11 (`ctl.gk`, `humanKeeper`: estirada baja/media, salir).
- La IA de compañeros (`ai.matesLevel`).
- El sistema de "pedir el balón" de U15 (`aiw.call`, `callBonus`), que aquí se usa al revés: lo pide el humano.
- La energía de sprint.
- El cansancio, la forma y las lesiones de la copa.

### Reglas de control
- **Sin cambio de jugador:** se desactivan el cambio automático, B/LB/RB y el cambio al portero. Si te expulsan, ves el resto del partido o se simula.
- **Sin balón**, los botones de cambio pasan a ser:
  - **PIDE (A/B corto):** el compañero que lleva el balón te prioriza (`call` del humano, con más peso que el de la CPU), salvo que el pase sea un suicidio.
  - **PIDE AL HUECO (Y):** marcas que vas al espacio y el compañero intenta el pase al hueco a tu carrera.
  - Con FIRE sin balón: entrada o presión, como hoy.
- **Ayuda de posición** (opcional, activada por defecto): una marca tenue en el césped con tu posición táctica (`formationTarget` de tu ranura) y una flecha si estás muy fuera de sitio.
- **Portero:**
  - control continuo;
  - con el stick neutro y sin balón cerca, recolocación asistida (opción);
  - saques con la barra de carga de pases;
  - con el balón en campo rival, el portero solo puede salir del área en un "líbero" limitado.
- **Valoración del partido (1–10)** por eventos: pases, recuperaciones, posición y paradas. Sirve de base para una futura carrera de jugador.
- **Online:** cada humano controla un jugador. Encaja con el co-op actual (2 ranuras por equipo); más adelante, 2 contra 2 humanos. El modo va en el setup (entra en el hash) y sube PROTO.

### La cámara (lo más delicado)
Hoy la cámara sigue al balón: zona muerta, adelanto según la velocidad y sesgo hacia la portería que se ataca. En este modo, tu jugador puede estar a 60–100 m del balón; con el portero y el balón en el otro campo pasa siempre.

**Regla propuesta, por prioridad:**
1. **Tu jugador siempre en pantalla**, dentro de un margen seguro (el 80 % central). Es lo único que no se negocia.
2. **Si caben los dos**, la cámara va al punto medio ponderado entre balón y jugador. El peso del balón baja a medida que la distancia se acerca al tamaño de la vista. Así se ven el balón y tu jugador, con el balón más centrado cuando están cerca (como ahora).
3. **Si no caben:**
   - la cámara deja a tu jugador a ~25 % del borde del lado contrario al balón, para que veas el máximo de campo hacia la jugada;
   - el balón se indica con una **flecha en el borde** con la distancia (como las pastillas de compañeros fuera de pantalla de U12);
   - el **radar** se activa por defecto en este modo.
4. **Transiciones suaves** (0,4–0,6 s, easing) cuando el balón viene hacia ti (pase a ti, tiro a tu portería) o se aleja. Con histéresis para que no "bombee" en el umbral.
5. **Mirar la jugada:** mantener un botón (p. ej. L3) lleva la cámara al balón mientras lo mantienes y vuelve al soltar. Muy útil para el portero.
6. **Goles, repeticiones, faltas y saques** siguen con la cámara actual (balón, foco o pareja).

**Zoom dinámico:** no lo recomiendo, al menos al principio. En pixel art, cambiar la escala de forma continua hace que el campo "nade" y los sprites tiemblen. Lo más que propondría es un **paso discreto** de zoom lejano, solo en modo portero y solo con el balón lejos, con una transición corta. Lo dejaría como prueba posterior.

**Co-op local** (dos humanos, una pantalla, cada uno con un jugador): las reglas 1–2 no se pueden cumplir si están lejos. Para la primera versión propongo no permitir este modo en local para 2 jugadores, o encuadrar a los dos y usar flechas para el balón. Online no hay problema: cada uno tiene su pantalla.

**Pruebas de cámara:**
- Escenarios guionizados (portero con el balón a 90 m, delantero defendiendo): el jugador nunca sale de la pantalla y la flecha apunta bien.
- Las pruebas actuales de "sin vaivén de 1 px" se extienden a este modo.

### Fases
- **J1:** control de un solo jugador de campo + cámara (reglas 1–4) + flecha de balón + PIDE.
- **J2:** portero completo + "mirar la jugada" + ayuda de posición.
- **J3:** valoración, online y menú de selección (equipo → jugador).

**Decisiones para ti:**
1. ¿Se elige jugador antes de cada partido o es un jugador fijo (base para un futuro modo carrera)?
2. ¿Co-op local en este modo sí o no en la primera versión?
3. ¿Probamos el paso de zoom lejano para el portero?

---

## 3. Modo manager

### Qué sabemos de los datos (Wikipedia en inglés, temporada 1990–91)
Comprobado el 2026-12-17 leyendo las páginas de liga y algunas de temporada de club:

| Liga | Clubes | Tabla + goleadores | Clubes con página de temporada 1990–91 |
|---|---|---|---|
| Inglaterra (First Division) | 20 | sí | **20 de 20** |
| España (Primera) | 20 | sí | ~9 de 20 |
| Italia (Serie A) | 18 | sí | 9 de 18 |
| Alemania (Bundesliga) | 18 | sí | ~4 de 18 |
| Francia (Division 1) | 20 | sí | ~3 de 20 |

- **Clubes grandes** (Barcelona, Milan, Liverpool, Bayern): plantilla con nombre, posición y nacionalidad, partidos y goles por competición, fichajes de entrada y salida, entrenador.
- **Clubes pequeños:** irregular. El Coventry tiene plantilla y fichajes, pero no estadísticas; el Real Burgos no tiene página de temporada. El Marsella, aun siendo grande, solo tiene crónicas de partidos.
- **En las páginas de temporada no aparecen** fechas de nacimiento ni dorsales.
- **Para cubrir huecos:**
  - Los **artículos de cada jugador**: ficha con fecha de nacimiento, posición y tabla de trayectoria (club, años, partidos y goles). Permiten reconstruir la plantilla de 1990–91 de cualquier club buscando a quién tiene ese club en esas fechas.
  - Las categorías "X players" y "List of X players".
  - Wikidata (fecha de nacimiento, altura, pie) sería ideal, pero `wikidata.org` no está en la lista de hosts permitidos; habría que añadirlo.

**Valoración:** 1990–91 es **viable**, pero con cobertura desigual: Inglaterra muy buena, España e Italia buenas, Alemania y Francia flojas en clubes pequeños. Calculo que con páginas de temporada + artículos de jugador se cubre el 80–95 % de las plantillas de primera división. El resto se completaría con jugadores generados (con aviso en los datos). La riqueza de Wikipedia mejora mucho a partir de mediados de los 90. Si la cobertura de 1990 decepciona en el primer paso, una alternativa es 1992–93 (primer año de la Premier), pero habría que comprobarlo igual.

**Atractivo de 1990–91 como época:**
- Antes de Bosman: límite de extranjeros (3 por equipo en muchas ligas) y traspaso aunque acabe el contrato. Esto da reglas de mercado interesantes y fáciles de explicar.
- Los clubes ingleses vuelven a Europa en 1990–91.
- Hay Copa de Europa, Recopa y UEFA, con nombres genéricos en el juego.

### Volumen
- 96 clubes × ~25 jugadores ≈ **2.400 jugadores**, más entrenadores.
- Para ascensos y descensos hacen falta los clubes de segunda. Para la primera versión propongo **clubes de segunda generados** (nombres de ciudad y plantilla sintética) y datos reales solo de primera.

### Nombres y marcas (decisión tuya)
- **Jugadores:** seguir la regla actual (D-CUP-1): grafías alteradas y valoraciones según su nivel real.
- **Clubes:**
  - Los nombres de ciudad son neutros, pero los nombres oficiales y los escudos son marcas.
  - Propongo nombres derivados de la ciudad ("Barcelona", "Milano", "Liverpool Reds") o alterados como con los jugadores, sin escudos y con los colores de la equipación.
- **Patrocinadores:** siempre inventados.

### Modelo de juego
- **Jugador:**
  - los 10 atributos actuales;
  - edad (fecha de nacimiento) y potencial;
  - nacionalidad;
  - posiciones y pie;
  - contrato (sueldo, años, cláusula);
  - valor;
  - moral, forma, fitness y propensión a lesiones (reutiliza lo de U15).
- **Progresión:**
  - curva por edad (sube hasta 24–27, meseta hasta 29–30, baja después; los porteros más tarde), modulada por potencial, minutos jugados y entrenamiento;
  - retirada por edad y nivel;
  - **cantera** anual con jugadores generados (nombres de bancos por nacionalidad, inventados) y regens.
- **Club:**
  - **Finanzas:**
    - ingresos: taquilla (aforo × asistencia, que depende de resultados y precio), TV, premios, patrocinio y traspasos;
    - gastos: sueldos, primas, cantera y estadio;
    - presupuesto fijado por la junta.
  - Objetivos de la junta y riesgo de destitución.
  - **Patrocinadores:** ofertas de camiseta y estadio por duración, importe y prima por objetivos.
- **Mercado:**
  - fichajes y cesiones con negociación en dos fases: traspaso con el club, luego contrato con el jugador (sueldo, años, prima de fichaje);
  - los clubes de la CPU también compran y venden según necesidades de posición, presupuesto y edad;
  - ventanas de verano e invierno;
  - límite de extranjeros.
- **Partidos:**
  - el tuyo, **jugándolo** con el motor actual (los datos del club van como `teamOverride`, igual que la copa) o **simulado**;
  - los demás, con un **motor estadístico rápido**: Poisson según la fuerza del XI, la táctica y el factor campo, con goleadores según los atributos. Es determinista con semilla. El motor completo tardaría ~1 s por partido, demasiado para 9 partidos por jornada en 5 ligas.
- **Competiciones:** 5 ligas, copas nacionales, 3 competiciones europeas y temporadas encadenadas.
- **Guardado:** IndexedDB, porque localStorage se queda corto con varias temporadas de historia. Exportar e importar partida en JSON.

### Datos: canal de importación (herramientas, no se distribuye)
- `tools/data/manager/`: rastreador de Wikipedia con caché local de wikitext.
  - Es lento y respetuoso: un User-Agent genérico de proyecto, pausas y reintentos. Ya me ha devuelto 429 con peticiones rápidas.
  - El resultado se genera en `data/manager/1990/*.json`.
- **Validación:**
  - plantillas de 18–35 jugadores, mínimo 2 porteros, posiciones equilibradas;
  - informe de huecos por club y fuente de cada dato (temporada / artículo / generado).
- **Valoraciones iniciales:** partidos y goles, nivel del club, internacionalidades y trayectoria posterior. Es una heurística revisable, con una tabla de ajustes manuales.

### Interfaz (320×256, pixel art)
- **Pantallas:**
  - buzón de noticias;
  - plantilla y alineación (reutiliza las de squad y tactics);
  - entrenamiento;
  - mercado (búsqueda con filtros);
  - negociación;
  - finanzas;
  - calendario;
  - clasificación;
  - club, estadio y patrocinadores;
  - junta;
  - cantera;
  - ojeadores.
- Las tablas densas, con paginación y columnas resumidas.

### Hitos
- **M0, prueba de datos (1–2 rondas):**
  - Inglaterra 1990–91 completa (20 clubes) con temporada + artículos;
  - una liga floja (Francia) para medir huecos;
  - decidir nombres y año.
- **M1:** canal de datos de las 5 ligas + validación + valoraciones.
- **M2:** bucle de temporada (calendario, jornadas, motor rápido, clasificaciones, jugar tu partido) + guardado.
- **M3:** plantilla, contratos y finanzas básicas.
- **M4:** mercado con clubes de la CPU y negociación.
- **M5:** progresión, cantera, retiradas y varias temporadas.
- **M6:** patrocinadores, junta, estadio, copas nacionales y europeas.
- **M7:** equilibrio y pulido.

### Riesgos
- Huecos de datos en Alemania y Francia.
- Cuestiones de nombres y marcas.
- Densidad de la interfaz a 320×256.
- Coste de la IA de mercado.
- El alcance es grande: es un proyecto de muchas rondas.

**Decisiones para ti:**
1. ¿Año 1990–91, o lo decide la prueba de datos M0?
2. Nombres de clubes: ¿derivados de la ciudad, alterados u otra opción?
3. ¿Segunda división generada en la primera versión?
4. ¿Puedo añadir `wikidata.org` a los hosts permitidos para fechas de nacimiento y datos físicos?
5. ¿Tu partido se juega siempre, o se puede simular?

---

## Orden sugerido
1. **Regates R1** y **un jugador J1**: amplían el juego actual y comparten trabajo (animaciones, entrada, cámara).
2. **Manager M0**, la prueba de datos, en paralelo: es casi todo herramientas y no toca el juego.
3. Según el resultado de M0, el resto del manager.
