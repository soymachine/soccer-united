# Tácticas, estadísticas de jugador y editor (contrato de construcción U5)

Ronda U5, 2026-12-08, autor U5-design. Este documento es el **contrato de
construcción** de la ronda: lo que hay que hacer, cómo y cómo se mide. Va en
español y usa identificadores de código en inglés.

Fuentes: la investigación (`docs/research/tacticas-modernas.md`), el
funcionamiento actual de la IA (`docs/ai/MOVIMIENTO.md`) y el código de
`src/game/ai/*.js`, `rules.js`, `state.js`, `sim.js`, `actions.js`,
`menus.js`, `src/net/codec.js` y `room.js`. Las decisiones están en
`docs/tracking/DECISIONS.md` (D-U5-design-1..14).

**Qué pidió el dueño:**

- tácticas modernas (bloques, línea, presión, coberturas, juego posicional,
  fuera de juego, sistemas flexibles);
- que la IA las asigne sola a sus equipos;
- un editor de tácticas para su equipo;
- las estadísticas internas de cada jugador a la vista, para adaptar la
  táctica a la plantilla.

---

## 0. Resumen, alcance y reparto

### 0.1 La idea en 8 líneas

1. Una táctica (`TacRec`) es un conjunto de **niveles en ejes** (p. ej. `block` 0..4).
   También lleva un **rol por puesto** (`duty`, p. ej. lateral invertido).
2. `data/tactics.json` traduce cada nivel a cambios sobre claves de
   `data/tuning/ai.json` (`add` / `mul` / `set`) o a claves nuevas.
3. Cada equipo tiene **su propia vista de la IA** (`ctx.AIt[t]`). Se
   reconstruye solo cuando cambia su táctica o su ajuste por marcador. Hoy
   la vista `ctx.AI` es común a los dos equipos.
4. La táctica va **en el estado** (`state.tac`, `state.duty`): entra en el hash
   y en el keyframe FULL, así que es determinista y se sincroniza online.
5. El preset **EQUILIBRADO** reproduce **exactamente** la IA de hoy. Un test lo
   comprueba: la vista resultante es idéntica clave a clave a `T.ai`.
6. Se implementa la **regla del fuera de juego**, activa por defecto, y con
   ella la **trampa** (la línea sube) y una IA atacante que la evita.
7. Se añaden **5 atributos nuevos** (resistencia, colocación, visión, cabeza
   y regate) que el código usa de verdad. Se activa la **fatiga**.
8. La CPU elige su táctica a partir de su plantilla y del rival. Durante el
   partido la ajusta según el marcador y el minuto. El humano la elige en
   una pantalla **SQUAD / TACTIC** antes del partido y en la pausa.

### 0.2 Reparto entre los dos builders

| Builder | Es dueño de |
|---|---|
| **U5-game** | `src/game/tactics.js` (nuevo), `data/tactics.json` (nuevo), `src/game/ai/*.js`, `rules.js` (fuera de juego, ajustes), `state.js` (campos), `actions.js` (atributos, pérdida de balón), `sim.js` (fatiga, vistas por equipo), `teams.js` (alineaciones), `data/tuning/ai.json` y `gameplay.json` (claves nuevas), `data/teams.json` (vía la herramienta), `tools/teams/gen-attrs.mjs` (nuevo), `tools/qa/tactics-metrics.mjs` (nuevo), tests de sim/IA/reglas, `docs/ai/MOVIMIENTO.md` (secciones nuevas) |
| **U5-front** | `src/game/menus.js` (pantallas SQUAD/TACTIC, pausa, opción OFFSIDE), `src/game/hud.js` (OFFSIDE, rótulo de ajuste, línea en el radar), escena del partido (montar el setup con tácticas y alineaciones, aplicar cambios a mitad de partido), `src/net/room.js` (config, mensajes `pick`/`tac`), `src/net/codec.js` (FULL v5), tests de front y red |

El contrato entre los dos está en §9. U5-game publica primero `tactics.js`
con las firmas de §9.3 y datos de prueba. U5-front puede maquetar con esas
firmas desde el primer momento.

### 0.3 Prioridades (por si falta tiempo)

| Prio | Trabajo |
|---|---|
| **P0** | Vista de IA por equipo + test de identidad; `state.tac`/`duty`; 5 atributos + herramienta de generación; regla del fuera de juego; herramienta de métricas con la base medida; pantalla SQUAD (estadísticas) |
| **P1** | Ejes de bloque, línea, compacidad, anchura, presión, zona de presión, contrapresión, salida, verticalidad, ritmo, vigilancias; fatiga; pantalla TACTIC con 8 controles; online |
| **P2** | Modos de línea (replegar o trampa); roles por puesto (duties); asignación automática; ajustes por marcador; sombra de cobertura; COVER; disparadores 1–3; acceso desde la pausa |
| **Extra** (no en esta ronda salvo que sobre tiempo) | Tercer hombre; disciplina de carriles; disparadores 4–5; desdoblamiento dinámico (carrera); duelo aéreo resuelto por atributo; editor completo (§7.4); cambios de jugador; instrucciones contra un rival concreto; textos de la interfaz en español; juez de línea dibujado |

---

## 1. Modelo de táctica

### 1.1 Capas

```
preset (data/tactics.json)  ─►  TacRec (niveles por eje + preset id + auto)  ┐
roles por puesto (duties)   ─►  duty[11] (índice de rol por posición)        ├─►  state.tac[t], state.duty[t]
                                                                               │
ajuste por marcador (band, aux.adj{t})  ───────────────────────────────────────┤
                                                                               ▼
     tactics.buildAiView(T.ai, TacRec ⊕ band, duty) → scaledAi(…, PITCH_SCALE) → ctx.AIt[t]
```

- **Nivel**: entero pequeño por eje. La interfaz muestra un nombre por nivel.
- **`TacRec`**: objeto con números en un orden fijo, `TAC_KEYS` (§9.2). Lo
  guarda `state.tac[t]`, como `state.form[t]`.
- **`duty[k]`**: rol de la posición `k` de la formación (0 = portero). Por
  defecto sale de la etiqueta de la posición (§1.3).
- **Vista de IA** `ctx.AIt[t]`: una copia de las secciones de `T.ai`
  (`formations`, `roles`, `carrier`, `utility`, `keeper`, `setPieces`,
  `offside`) con los ejes aplicados. Primero se aplican los ejes sobre `T.ai`
  en metros del campo de referencia y **después** `scaledAi` escala al
  tamaño de campo. Por eso una táctica vale igual en CLASSIC, MEDIUM, LARGE
  y HUGE (D-U5-research-1).
- **Reglas de la vista** (las comprueba un test):
  - todo lo que toca un eje debe **existir ya en `ai.json`**, con un valor
    neutro igual al comportamiento de hoy;
  - un eje no añade claves nuevas, así la forma del objeto es estable y V8
    no desoptimiza;
  - el nivel por defecto de cada eje, aplicado, deja el valor igual al de
    `ai.json`.

### 1.2 Ejes de equipo

Las columnas de niveles listan los nombres de la interfaz (en inglés, ver
D-U5-design-11). El nivel por defecto (EQUILIBRADO) va en **negrita**.
"Hoy" es lo que hace el juego actual.

#### Sin balón

| Eje (`TAC_KEYS`) | Niveles | Qué significa |
|---|---|---|
| `block` | 0 LOW · 1 MID-LOW · **2 MID** · 3 MID-HIGH · 4 HIGH | Profundidad del bloque entero sin balón (bloque bajo, medio o alto) |
| `line` | 0 −2 · 1 −1 · **2 0** · 3 +1 · 4 +2 | Altura de la línea de defensas respecto al bloque (más profunda o más pegada a los medios) |
| `lineMode` | **0 HOLD** · 1 DROP · 2 TRAP | HOLD: la línea solo sigue a la bola (hoy). DROP: retrocede con balón descubierto. TRAP: además sube con balón cubierto o tras un pase atrás del rival. TRAP solo actúa con el fuera de juego activo (§4) |
| `compact` | 0 LOOSE · **1 NORMAL** · 2 TIGHT | Compacidad vertical: distancia máxima y mínima entre líneas |
| `widthOut` | 0 NARROW · **1 NORMAL** · 2 WIDE | Compacidad horizontal: anchura sin balón y cuánto se bascula hacia la bola |
| `press` | 0 NONE · 1 LOW · **2 MID** · 3 HIGH · 4 ALL | Intensidad: cuántos presionan además del perseguidor, a qué distancia salen y cuánto arriesgan la entrada |
| `pressZone` | 0 OWN THIRD · 1 MIDFIELD · 2 HIGH · **3 EVERYWHERE** | Altura de la presión: desde dónde se sale al portador. Hoy se le persigue en todo el campo |
| `afterLoss` | **0 REGROUP** · 1 PRESS 3S · 2 PRESS 5S | Contrapresión tras perder la bola |
| `marking` | **0 ZONAL** · 1 MIXED · 2 MAN | Zonal (hoy), mixta, o al hombre con un central libre ("+1") |
| `shadow` | **0 OFF** · 1 SOME · 2 FULL | Sombra de cobertura: el que presiona tapa la línea de pase más peligrosa |
| `cover` | **0 OFF** · 1 ON | Cobertura: cuando un defensa sale al portador, otro se escalona detrás de él |
| `triggers` | máscara de bits, **0** | Disparadores de presión: 1 BACKPASS (pase atrás), 2 TOUCHLINE (bola en la banda), 4 BACK TO GOAL (receptor de espaldas). Extra: 8 HEAVY TOUCH (mal control), 16 KEEPER FEET (portero con la bola en los pies) |

#### Con balón

| Eje (`TAC_KEYS`) | Niveles | Qué significa |
|---|---|---|
| `buildUp` | 0 SHORT · **1 MIXED** · 2 LONG | Salida de balón: portero en corto o en largo, balón largo desde atrás |
| `directness` | 0..4, **2** | Verticalidad: premio por avanzar con el pase y cuánto se permite jugar hacia atrás |
| `tempo` | 0 SLOW · 1 · **2** · 3 · 4 FAST | Ritmo: cada cuánto decide el portador y cada cuánto hay desmarques |
| `widthIn` | 0 NARROW · **1 NORMAL** · 2 WIDE | Amplitud en ataque |
| `rest` | **0 AUTO** · 1 = 2 · 2 = 3 · 3 = 4 · 4 = 5 | Vigilancias: cuántos se quedan detrás del balón al atacar. AUTO = los defensas de la formación (hoy) |
| `switches` | 0 FEW · **1 NORMAL** · 2 MANY | Cambios de orientación |
| `crossing` | 0 FEW · **1 NORMAL** · 2 MANY | Centros |
| `counter` | **0 OFF** · 1 ON · 2 MAX | Transición tras robar: unos segundos de más verticalidad y esprint de los atacantes |
| `fwHold` | **0 OFF** · 1 ON | Los delanteros no bajan del medio campo al defender (para salir a la contra) |
| `corners` | 0 TO BOX · **1 MIXED** · 2 SHORT | Saques de esquina: al área o en corto |

Además, `TAC_KEYS` lleva:

- `preset`: índice del preset; 255 = PERSONAL, cuando un eje se ha tocado
  a mano;
- `auto`: 1 = la táctica se ajusta sola según el marcador (§6.4). Vale 1
  por defecto en los equipos de la CPU y 0 en los humanos.

### 1.3 Roles por puesto (`duty`)

Rol por defecto según la etiqueta de la posición en `formations.json`:

| Etiquetas | Rol por defecto |
|---|---|
| GK | GK |
| CB, RCB, LCB | CB |
| RB, LB | FB |
| RWB, LWB | WB |
| CM, RCM, LCM | CM |
| RM, LM | WM |
| RW, LW | W |
| ST, CF | ST |

Los roles por defecto **no cambian nada**, así se conserva la identidad.

| Rol | Nombre en la UI | Grupo | Efecto en la IA (`effects` en `tactics.json`) |
|---|---|---|---|
| `GK` | KEEPER | GK | — |
| `SK` | SWEEPER KEEPER | GK | `keeper.sweepPos_m` +2 (más adelantado) y `keeper.sweepRush_m` +5 (sale más lejos a por balones a la espalda) |
| `CB` | CENTRE BACK | DF | — |
| `SW` | LIBERO | DF | Queda `swDrop_m` 4 m por detrás de la línea; nunca marca (MARK); siempre es vigilancia |
| `FB` | FULL BACK | DF | — |
| `WB` | WING BACK | DF | Con balón: x a 3 m de la banda y `inD` +22 m (sube a la altura de los medios); nunca es vigilancia |
| `IFB` | INVERTED FB | DF | Con balón: x al 55 % del camino hacia el centro y `inD` +10 m (hace de segundo pivote); siempre es vigilancia |
| `CM` | CENTRAL MID | MF | — |
| `REG` | PLAYMAKER | MF | Con balón: `inD` −6 m; no entra en la rotación de desmarques; siempre es vigilancia; los pases hacia él en campo propio reciben `regBonus` +0.012 |
| `BWM` | BALL WINNER | MF | Para elegir presionadores: su tiempo hasta la bola cuenta 0.3 s menos; su `pressRange` ×1.3; no hace desmarques |
| `B2B` | BOX TO BOX | MF | Doble peso en la rotación de desmarques; vuelve esprintando si está a más de 8 m de su sitio (hoy, a más de 20 m) |
| `IN` | INSIDE MID | MF | Con balón: x al carril interior (\|x − CX\| = 0.22·ancho, de su lado) y `inD` +14 m. Es el "8" del 3-2-5 |
| `WM` | WIDE MID | MF | — |
| `W` | WINGER | MF/FW | Con balón: x a 2 m de la banda y `inD` +8 m; peso ×1.5 en la rotación de desmarques |
| `WPM` | WIDE PLAYMAKER | MF | Con balón: x al 40 % del camino hacia el centro y `inD` +4 m |
| `ST` | STRIKER | FW | — |
| `POA` | POACHER | FW | Juega a `holdMargin` −0.3 m de la línea del fuera de juego (más pegado); no presiona; al defender se queda 8 m más arriba (`outD` +8) |
| `TM` | TARGET MAN | FW | Los balones largos y los centros hacia él reciben `targetBonus` +0.02; con balón, `inD` −4 m (se ofrece de espaldas) |
| `F9` | FALSE NINE | FW | Con balón: `inD` −16 m y x al 10 % hacia el centro; no hace desmarques. Mientras haya un F9, los `W` y los `IN` de su equipo hacen desmarques de `runDepth_m` +6 m |
| `PF` | PRESSING FW | FW | Para elegir presionadores: su tiempo hasta la bola cuenta 0.3 s menos cuando el portador está en su campo |

**Regla de grupo:** cada rol solo se puede poner en posiciones de su grupo.
`W` vale en MF y en FW. El portero solo admite GK y SK.

**Forma con balón distinta de la forma sin balón.** Sale de combinar los
roles con las vigilancias (`rest`), sin una segunda tabla de formación.
Ejemplo: un 4-3-3 sin balón que ataca en 3-2-5.

- RB = `IFB`: entra al medio y hace de segundo pivote.
- LB = `FB`, más los dos centrales: son las 3 vigilancias (`rest` = 3).
- CM = `REG`: el otro pivote.
- RCM y LCM = `IN`: se van a los carriles interiores.
- RW y LW = `W`: dan la amplitud.
- CF = `ST`.

Resultado: **3** (CB, CB, LB) – **2** (IFB, REG) – **5** (RW, RCM, CF,
LCM, LW). El preset POSESION lo trae de serie para el 4-3-3 (§2).

**Extra (editor completo):** desplazamientos libres por posición,
`slotOff[k] = {inX, inD, outX, outD}` (i8, en metros del marco de la
posición). El esquema los admite desde ahora con todo a 0, para que el
editor futuro no tenga que cambiar el formato.

### 1.4 Esquema de `data/tactics.json`

```json
{
  "_doc": "U5 tactics (docs/design/tactics.md). Axis levels → ai.json ops applied to RAW T.ai (ref pitch), then ai/scale.js. Default level of every axis must leave ai.json unchanged (tests/tactics.test.mjs identity).",
  "version": 1,
  "keys": ["preset","auto","block","line","lineMode","compact","widthOut","press","pressZone","afterLoss","marking",
           "shadow","cover","triggers","buildUp","directness","tempo","widthIn","rest","switches","crossing",
           "counter","fwHold","corners"],
  "axes": {
    "block": {
      "label": "BLOCK", "levels": ["LOW","MID-LOW","MID","MID-HIGH","HIGH"], "default": 2, "editor": 1,
      "map": {
        "formations.defendShift_m": { "add": [14, 7, 0, -7, -14] },
        "formations.follow[1]":     { "set": [0.6, 0.75, 0.9, 0.95, 1.0] },
        "formations.lineMax_m":     { "add": [-17, -7, 0, 5, 11] },
        "keeper.sweepPos_m":        { "set": [0, 0, 0, 1.5, 3] },
        "keeper.sweepRush_m":       { "set": [0, 0, 0, 3, 6] }
      }
    },
    "triggers": { "label": "TRIGGERS", "bits": ["BACKPASS","TOUCHLINE","BACK TO GOAL","HEAVY TOUCH","KEEPER FEET"],
                  "default": 0, "editor": 2, "map": { "roles.triggers": { "set": "value" } } }
  },
  "duties": {
    "IFB": { "label": "INVERTED FB", "group": ["DF"], "tags": ["RB","LB","RWB","LWB"],
             "attrW": { "passing": 0.35, "vision": 0.25, "tackling": 0.2, "positioning": 0.2 },
             "effects": { "inX": 0.55, "inD_m": 10, "rest": 1 } }
  },
  "dutyOrder": ["GK","SK","CB","SW","FB","WB","IFB","CM","REG","BWM","B2B","IN","WM","W","WPM","ST","POA","TM","F9","PF"],
  "defaultDuty": { "GK": "GK", "CB": "CB", "RCB": "CB", "LCB": "CB", "RB": "FB", "LB": "FB", "RWB": "WB", "LWB": "WB",
                   "CM": "CM", "RCM": "CM", "LCM": "CM", "RM": "WM", "LM": "WM", "RW": "W", "LW": "W", "ST": "ST", "CF": "ST" },
  "presets": [
    { "id": "equilibrado", "name": "EQUILIBRADO", "desc": "THE CLASSIC: CHASE THE BALL, KEEP SHAPE",
      "levels": { "block": 2, "...": "..." }, "duties": {}, "formation": null,
      "auto": { "bias": 0.25, "w": {}, "gate": {} } }
  ],
  "adjust": { "eval_s": 1, "holdGameMin": 8, "bands": [ "... §6.4 ..." ] },
  "profile": { "... §5.4 index weights ..." },
  "autoRules": { "... §6.2 opponent and difficulty rules ..." }
}
```

- `editor`: 1 = control de la pantalla TACTIC (primera versión); 2 = solo
  en el editor completo.
- `"set": "value"`: el nivel se copia tal cual (para máscaras de bits).
- La ruta `"a.b[1]"` indica un elemento de un array.
- **Orden de aplicación:** ejes en el orden de `keys`; para cada clave,
  `set`, luego `mul`, luego `add`; después, el ajuste por marcador (§6.4).
  Las claves de los roles (`duty`) no van a la vista: se compilan en una
  tabla por jugador, `ctx.dutyFx[i]` (§3.3).

---

## 2. Presets (10)

Nombres originales en español, en ASCII porque la fuente 5×7 no tiene
tildes. Cada preset es un juego completo de niveles. `·` = igual que
EQUILIBRADO.

| Eje | EQUILIBRADO | PRESION ALTA | ASFIXIA | BLOQUE MEDIO | BLOQUE BAJO Y CONTRA | CERROJO | POSESION | JUEGO DIRECTO | CONTRAGOLPE | ATAQUE TOTAL |
|---|---|---|---|---|---|---|---|---|---|---|
| block | 2 | 4 | 4 | 2 | 0 | 0 | 3 | 2 | 1 | 4 |
| line | 2 | 3 | 4 | · | 1 | 1 | · | · | · | 4 |
| lineMode | 0 | 2 TRAP | 2 TRAP | 1 DROP | 1 DROP | 1 DROP | 1 DROP | · | 1 DROP | · |
| compact | 1 | 2 | 2 | 2 | 2 | 2 | 2 | · | 2 | 0 |
| widthOut | 1 | · | · | 0 | 0 | 0 | · | · | 0 | 2 |
| press | 2 | 3 | 4 | · | 1 | 1 | · | · | · | 3 |
| pressZone | 3 | 2 | 3 | 1 | 0 | 0 | 2 | 2 | 1 | 3 |
| afterLoss | 0 | 2 | 2 | 1 | · | · | 2 | · | · | 1 |
| marking | 0 | 1 | 2 MAN | · | 1 | 1 | · | · | · | 1 |
| shadow | 0 | 1 | 1 | 1 | 1 | 1 | 1 | · | 1 | · |
| cover | 0 | 1 | 1 | 1 | 1 | 1 | 1 | · | 1 | · |
| triggers | 0 | 7 | 7 | 3 | 2 | · | 1 | 1 | 6 | 1 |
| buildUp | 1 | 0 | · | · | 2 | 2 | 0 | 2 | 2 | · |
| directness | 2 | · | 3 | · | 3 | 3 | 0 | 4 | 3 | 3 |
| tempo | 2 | 3 | 4 | · | 3 | 1 | 1 | 3 | 3 | 4 |
| widthIn | 1 | · | · | · | · | 0 | 2 | 2 | · | 2 |
| rest | 0 | 2 (3) | 1 (2) | 3 (4) | 3 (4) | 4 (5) | 2 (3) | 3 (4) | 3 (4) | 1 (2) |
| switches | 1 | · | · | · | · | 0 | 2 | · | · | 2 |
| crossing | 1 | · | · | · | · | · | 0 | 2 | · | 2 |
| counter | 0 | 1 | 2 | 1 | 2 | 1 | · | 1 | 2 | 2 |
| fwHold | 0 | · | · | · | 1 | 1 | · | · | 1 | · |
| corners | 1 | · | · | · | 0 | 0 | 2 | 0 | 1 | · |
| roles (si cuadra la formación) | por defecto | FW `PF` | MF `BWM`, FW `PF` | 1 CM `BWM` | 1 ST `POA` | CB central `SW` | 4-3-3: RB `IFB`, CM `REG`, RCM/LCM `IN`, RW/LW `W` | 1 ST `TM` | 1 ST `POA`, wide `W` | FB `WB`, 1 ST `TM` |
| formación sugerida (solo CPU) | la del equipo | 4-3-3 | 4-3-3 | 4-4-2 | 4-5-1 | 5-3-2 | 4-3-3 | 4-4-2 | 4-4-2 | 3-5-2 |

Notas:

- **EQUILIBRADO = el juego de hoy**, incluida la presión de un hombre por
  todo el campo (`pressZone` 3). Por eso un partido EQUILIBRADO contra
  EQUILIBRADO no cambia el balance actual. Solo lo cambian los atributos y
  la fatiga, y se miden aparte (§10).
- **ASFIXIA** marca al hombre (`marking` 2). Con `press` 4 es la táctica
  que más faltas provoca. El nivel de dificultad `easy` no la usa (§6.3).
- **ATAQUE TOTAL** nunca se elige al empezar el partido. Está para el
  humano y para los ajustes de "a la desesperada" (§6.4).
- **Una línea de descripción por preset** (en la UI, en inglés):
  - EQUILIBRADO: "THE CLASSIC: CHASE THE BALL, KEEP SHAPE"
  - PRESION ALTA: "WIN IT HIGH, LINE UP, TRAP"
  - ASFIXIA: "MAN TO MAN ALL OVER, NO REST"
  - BLOQUE MEDIO: "SHUT THE MIDDLE, PRESS AT HALFWAY"
  - BLOQUE BAJO Y CONTRA: "DEFEND THE BOX, BREAK FAST"
  - CERROJO: "FIVE AT THE BACK, NOTHING THROUGH"
  - POSESION: "SHORT PASSES, 3-2-5, PATIENCE"
  - JUEGO DIRECTO: "LONG BALL TO THE BIG MAN"
  - CONTRAGOLPE: "SIT MID, FORWARDS WAIT, GO"
  - ATAQUE TOTAL: "EVERYONE FORWARD"

---

## 3. De cada parámetro al código

### 3.1 Cómo se aplica (U5-game)

- `ctx.AIt = [viewA, viewB]`. Se crea en `createSim` y se reconstruye en
  `syncPitch`/`syncTactics` cuando cambia la firma
  `tacSig(state, t) = hash(TAC_KEYS, duty, aux.adj{t}, PITCH_SCALE, T.ai.level)`.
  La firma se compara una vez por tick. Reconstruir asigna memoria, pero
  pasa pocas veces por partido.
- En `ai/*.js`, toda lectura de `ctx.AI.formations|roles|carrier|utility|keeper|setPieces|offside`
  **con un equipo conocido** pasa a `ctx.AIt[team].…`.
  - Siguen en `ctx.AI`: `levels`, `switching` y `pitchScaling`.
  - Las funciones del modelo de valor (`posValueR`, `shotXGR`) siguen
    leyendo `ctx.AI.utility`. Ningún eje toca `vBase`, `vProg`, `vMax`,
    `valueRange_m`, `mouthRef_rad` ni `xg*` (D-U5-design-3).
- `ctx.dutyFx`: un `Float64Array(22 × F)` con los efectos de rol de cada
  jugador, recompilado con la vista. Lo leen `shape.js`, `roles.js` y
  `carrier.js`.

### 3.2 Tabla de mapeo

En la columna de niveles se lista primero el valor de **ai.json hoy**; el
valor en negrita es el nivel por defecto (igual al de hoy). Una clave
marcada **nueva** se añade a `ai.json` con su valor neutro (el que no
cambia nada) y la lee la función indicada.

| Eje | Clave → valores por nivel | Dónde se lee | Efecto esperado (EQUI → extremos, campo LARGE) |
|---|---|---|---|
| block | `formations.defendShift_m` −12 → add [+14,+7,**0**,−7,−14] (los defensas sin balón suben o bajan con ella); `follow[1]` 0.9 → [0.6,0.75,**0.9**,0.95,1.0]; `lineMax_m` 77 → [60,70,**77**,82,88]; `keeper.sweepPos_m`/`sweepRush_m` **nuevas**: [0,0,**0**,1.5,3] / [0,0,**0**,3,6] | `shape.prepareShape` (línea), `formationTarget` (medios y delanteros), `keeper.js` (`posMax_m + sweepPos_m`, `rushDist_m + sweepRush_m`) | Línea media sin balón: hoy **35.2 m (24.0 %)** → LOW ≈ 21–23 m (≈ 15 %), HIGH ≈ 46–48 m (≈ 32 %). Robos por tercio: más arriba con HIGH |
| line | `formations.lineOffset_m` **nueva** 0 → [−8,−4,**0**,4,8] (solo a los defensas, tras el seguimiento de la bola) | `prepareShape` | Línea ± el desplazamiento; longitud del equipo ∓ lo mismo |
| lineMode | `formations.dropOff_m` **nueva** [**0**,6,6]; `stepUp_m` **nueva** [**0**,0,5]; constantes nuevas `stepUpCover_m` 2.5, `dropZone` 0.6, `trapLag_m` 3, `backPassVy_mps` 4 | `prepareShape` (§3.4.1), `formationTarget` (retraso individual por colocación) | DROP: la línea baja ≈ 3–6 m ante un portador libre. TRAP: fueras de juego provocados ×1.5 o más (§4) |
| compact | `maxSpan_m` 64 → mul [1.15,**1**,0.75]; `minGap_m` 10 → mul [1.2,**1**,0.8] | `formationTarget` | Longitud del equipo sin balón: hoy **48.5 m** → TIGHT ≤ 42 m, LOOSE ≥ 52 m |
| widthOut | `defendWidthMul` 1.0 → mul [0.8,**1**,1.1]; `follow[0]` 0.45 → [0.55,**0.45**,0.4] | `formationTarget` | Anchura sin balón: hoy **61.6 m** → NARROW ≤ 52 m |
| press | `roles.pressers` **nueva** [0,1,**1**,2,2] (presionadores además del CHASE; 1 = hoy); `pressRange_m` 8 → add [−3,0,**0**,3,6]; `roles.commitMul` **nueva** [0.7,0.85,**1**,1.15,1.3] (× `level.challengeCommit`); `roles.jockeyMul` **nueva** [1.4,1.2,**1**,0.85,0.7] (× `level.jockey_m`); `roles.slideMul` **nueva** [0.8,0.9,**1**,1.1,1.2] (× `level.slideRate_perS`) | `roles.assignRoles` (k mejores, §3.4.2); `team.js jockey`, `maybeSlide` | PPDA: hoy **4.27** (según nuestra definición, §10.2) → HIGH ≤ 0.85×, NONE ≥ 1.4×. Faltas: ALL ≤ +40 % |
| pressZone | `roles.engageDepth` **nueva** (fracción del largo desde la portería propia) [0.35,0.55,0.75,**1.0**] | `assignRoles`: se persigue al portador solo si su profundidad (desde la portería del que defiende) es ≤ `engageDepth`·L; si no, el elegido hace **SCREEN** (§3.4.2) | Recuperaciones en el tercio de ataque: hoy **5.5 por partido** (los dos equipos) → OWN THIRD ≤ 0.5×; robos en campo propio > 60 % |
| afterLoss | `roles.counterPress_s` **nueva** [**0**,3,5]; `roles.counterPressers` **nueva** [**0**,1,2] | `assignRoles`: si `tick − aux.lossT{t} < counterPress_s/dt` → `engageDepth` = 1 y presionadores + `counterPressers` | Recuperaciones en los 5 s siguientes a una pérdida: ×1.3 o más |
| marking | `markRange_m` 18 → mul [**1**,1.6,50]; `markPick_m` 12 → mul [**1**,1.3,2.5]; `roles.spareMan` **nueva** [**0**,0,1] (el defensa con menor `home.d` no marca) | `assignRoles` (marcadores) | MAN: sube el número de jugadores marcando; los pases completados del rival bajan; se abren huecos a la espalda (más tiros en contra) |
| shadow | `roles.pressShadow` **nueva** [**0**,0.5,0.9] | `team.js offBall` caso PRESS (§3.4.3) | Pases al receptor tapado −20 % |
| cover | `roles.coverDrop_m` **nueva** [**0**,4] | `assignRoles` (rol COVER) + `team.js` | Goles tras regate al defensa −; métrica: "carrera del portador tras superar al primer defensor" |
| triggers | `roles.triggers` **nueva** = máscara, **0**; `roles.triggerBoost` **nueva** 0.2 (constante) | `assignRoles` (§3.4.2) | Más recuperaciones tras pase atrás y en banda |
| buildUp | `setPieces.shortGoalKick` 0.5 → [0.9,**0.5**,0.1]; `keeper.throwChance` 0.85 → [0.95,**0.85**,0.5]; `utility.longCost` 0 → add [+0.02,**0**,−0.02]; `carrier.longMaxDepth_m` 73 → mul [0.8,**1**,1.2] | `setpiece.js`, `keeper.js distribute`, `carrier.decide` (balón largo) | % de balones largos: hoy por medir (`longAll`/entregas en `fun.mjs`) → SHORT ≤ 0.6×, LONG ≥ 1.5× |
| directness | `utility.fwdBonus` **nueva** (xG por cada 10 m de avance del pase o del balón largo) [−0.006,−0.003,**0**,0.004,0.008]; `carrier.backPassMax_m` 18 → add [+8,+4,**0**,−4,−8]; `utility.longCost` add [+0.02,+0.01,**0**,−0.01,−0.02] (se suma a lo de buildUp) | `carrier.decide`: utilidad de PASS y LONG + `fwdBonus·max(0, fwd)/10` | Longitud media de los pases completados: 4 → ≥ 1.15×, 0 → ≤ 0.9× |
| tempo | `carrier.tempoMul` **nueva** [1.6,1.3,**1**,0.85,0.7] (× `level.decisionInterval_s`); `roles.supportRunEvery_s` 4 → add [+2,+1,**0**,−0.5,−1] | `carrier()` (intervalo), `shape.supportTarget` | Pases por minuto de posesión ±; segundos de recuperación a tiro |
| widthIn | `attackWidthMul` 1.05 → mul [0.85,**1**,1.12] | `formationTarget` | Anchura con balón ± 8 m |
| rest | `formations.rest` **nueva** [**−1**,2,3,4,5] (−1 = defensas de la formación) | Al compilar `dutyFx`: marca qué puestos son vigilancias; `formationTarget` (§3.4.4) | Jugadores por detrás del balón al atacar = `rest` (±0.5 de media) |
| switches | `carrier.switchMinDx_m` 28 → add [+20,**0**,−6]; `utility.switchBonus` **nueva** [0,**0**,0.02] | `carrier.decide` (balón largo con `sw`) | Cambios de orientación por partido: hoy por medir → MANY ≥ 1.5× |
| crossing | `utility.crossBase` 0.04 → mul [0.5,**1**,1.5]; `crossPerMate` 0.04 → mul [0.7,**1**,1.3] | `carrier.decide` (centro) | Centros por partido ×0.6 / ×1.4 |
| counter | `carrier.counter_s` **nueva** [**0**,4,6]; `utility.counterBonus` **nueva** [**0**,0.005,0.01] (se suma a `fwdBonus` dentro de la ventana); `roles.counterSprint` **nueva** [**0**,1,1] | `carrier.decide`, `team.js offBall` (por defecto: esprint si `tick − aux.lossT{1−t} < counter_s/dt`) | Mediana de segundos de recuperación a tiro ≤ 0.8× |
| fwHold | `formations.fwHold` **nueva** [**0**,1]; `fwHoldFrac` 0.5 (constante) | `formationTarget`: sin balón, la `d` de los FW ≥ `fwHoldFrac`·L − 5 | Profundidad media de los FW al defender +8 m o más |
| corners | `setPieces.shortCorner` 0.2 → [0.05,**0.2**,0.5] | `setpiece.js` | Córners en corto ×0.25 / ×2.5 |

### 3.2b Mecanismos añadidos en U5b y U5c (estado real del código)

La tabla de §3.2 es el contrato de U5. Después, U5b y U5c añadieron estas
claves y reglas (valores de `data/tuning/ai.json` y `data/tactics.json`):

| Mecanismo | Claves | Dónde | Qué hace |
|---|---|---|---|
| Lectura tardía de una línea que sube (U5b) | `offside.readLag_s` 0.6 | `shape.holdMargin`, `carrier.decide` | Si la línea rival sube **en bloque** (`lineState` > 0: TRAP o subida tras pase atrás), el margen de espera del atacante y el filtro de receptores del pasador se reducen en velocidad de la línea × `readLag_s` × (1.3 − 0.1·colocación/visión). Una línea plana que solo deriva no se lee mal (ruido para la predicción online) |
| Implicación en jugada (U5b) | `gameplay.offside.involve_m` 2 | `rules.offsideCheck` | Si el receptor previsto estaba en fuera de juego en el pase y está a ≤ 2 m del balón suelto y bajo cuando otro lo toca, se pita (antes el toque de un defensa anulaba la falta) |
| TRAP con el portador de cara (U5b) | `formations.trapHeadUp_m` [0,0,6] (lineMode), `trapAfter_s` 0.3, `trapReach_m` 45, `stepUp_m` 8 | `shape.prepareShape` | La línea en TRAP también sube cuando el portador lleva 0.3 s con el balón, nadie está a 6 m, mira hacia delante y está a ≤ 45 m de la línea. Los defensas esprintan al subir y el que marca sube con la línea |
| Salida del contraataque (U5b) | `formations.counterShift_m` [0,14,22] (eje counter) | `shape.formationTarget` | En la ventana de contra (`carrier.counter_s` tras la pérdida rival) medios y delanteros adelantan su sitio esos metros |
| Delantero en el hombro (U5b) | `formations.fwShoulder_m` [0,6] (eje fwHold) | `formationTarget` | Sin balón, el delantero que espera se queda 6 m por detrás de la línea de fuera de juego rival (salida directa al recuperar); el tope de longitud no lo retrasa |
| Bloque en dos líneas (U5c) | `formations.mfGapOut_m` [0,0,**14**] y `mfGapZone` [1,1,**0.67**] (eje compact), `markSlack_m` 2 | `formationTarget`, `team.js` MARK | Sin balón y con la bola a ≤ 0.67·L de la portería propia, un medio de un bloque TIGHT no se separa más de 14 m de su línea defensiva (el que marca, 16 m). Los delanteros con fwHold siguen arriba (fwShoulder). En U5b estaba apagado (0) porque quitaba la salida a los bloques bajos; desde U5c la salida es el delantero en el hombro |
| Paciencia solo en la salida (U5c) | `utility.fwdPatientTo` 0.55 | `carrier.decide` | Un `fwdBonus` negativo (directness 0–1, POSESION) vale solo con el balón a ≤ 0.55·L de la portería propia; más arriba el pase hacia delante no se penaliza. `directness` 1 añade +2 m de pase atrás (era +4: los pases atrás largos se perdían cerca del área) |
| Desmarque a destiempo suave (U5c) | `offside.earlyRun_pm` 1000, `earlyDepth_m` 7 | `shape.holdLimit` | En una ventana de desmarque marcada por el hash (probabilidad `earlyRun_pm`/1000·(1.2 − 0.08·colocación)), ponderada por una compuerta suave (`shape.earlyGate`: rampa de la profundidad del balón desde la portería propia entre 0.30·L y 0.40·L —0.35·L y 0.45·L para un equipo replegado: fwHold o defendShift ≥ base + 4 m—, por una rampa de la profundidad de formación del delantero entre línea − 12 m y línea − 4 m; rampas, no condiciones sí/no, que cambiaban a media ventana y hacían saltar el objetivo hasta 12 m en un tick), el límite de espera del delantero sube en triángulo 0 → 1 → 0 durante la ventana hasta 7 m más allá de la **línea de forma** rival (`LENGTH − aiw.line[rival]`, función del balón y de la táctica, no de la posición del defensa humano). Sin saltos ni esprint (U5 saltaba a la línea + 2.5 m y esprintaba: el invitado online no lo podía predecir) |
| Tiro con rosca en las estadísticas (U5c) | — | `actions.curledShotStat` | Un tiro de la CPU con rosca se apunta fuera del palo y vuelve; ahora cuenta como tiro (y reinicia la urgencia de tiro y arma la regla de bloqueo) si la recta cruza la línea a ≤ medio arco + 2 m + `curlMaxBend_m` y el efecto lo devuelve hacia la portería. Antes ~5 tiros por partido de la CPU no contaban |
| Sin copia de la táctica en el front (U5b) | — | `src/game/view/tactics-api.js` | El front ya no lleva una copia de `data/tactics.json`: lee siempre la del juego |

Presets retocados en U5c: POSESION `rest` 4 (= 5 vigilancias: CB, CB, LB +
IFB y REG, el 3-2-5 de §1.3; antes 3 = solo un central atrás) y sin
`widthIn` 2; BLOQUE MEDIO `line` 1 (−4 m) y bloque MID-LOW `defendShift`
+8 (era +5); CONTRAGOLPE `compact` 1 (no es un bloque bajo, es "sentado en
medio"; con el tope de 14 m perdía la salida); JUEGO DIRECTO sin `counter`;
CERROJO `tempo` 3 (era 2: con 0.48 goles por partido bajaba al 27 % de los puntos).

### 3.3 Efectos de los roles (`dutyFx`, por jugador)

Campos de cada fila (todos neutros a 0 o 1):

| Campo | Significado |
|---|---|
| `inX` | Con balón, mezcla hacia el centro (+) |
| `inEdge_m` | Con balón, x fija a esa distancia de la banda |
| `inHalf` | Con balón, x en el carril interior |
| `inD_m` | Profundidad extra con balón |
| `outD_m` | Profundidad extra sin balón |
| `rest` | −1 nunca vigilancia, 0 según `rest`, 1 siempre vigilancia |
| `runW` | Peso en la rotación de desmarques (0 = nunca) |
| `pressBonus_s` | Ventaja al elegir presionadores |
| `pressRangeMul` | Multiplica su `pressRange` |
| `noPress` | No presiona |
| `noMark` | No marca |
| `swDrop_m` | Distancia por detrás de la línea |
| `regBonus` | Premio a los pases hacia él en campo propio |
| `targetBonus` | Premio a los balones largos y centros hacia él |
| `recSprint_m` | Distancia a partir de la cual vuelve esprintando |
| `holdMargin_m` | Ajuste de su margen con la línea del fuera de juego |

Dónde se leen:

| Función | Campos |
|---|---|
| `shape.formationTarget` | `inX`, `inEdge_m`, `inHalf`, `inD_m`, `outD_m`, `swDrop_m`, `rest`, `holdMargin_m` |
| `shape.runnerOf` | `runW`: la rotación pasa a ser ponderada, recorriendo una lista fija de "boletos" por jugador. Sigue siendo función pura del tick |
| `roles.assignRoles` | `pressBonus_s`, `pressRangeMul`, `noPress`, `noMark` |
| `carrier.decide` | `regBonus`, `targetBonus` |
| `team.js` | `recSprint_m` |

Los valores de cada rol son los de la tabla de §1.3.

### 3.4 Comportamientos nuevos (pseudocódigo)

**3.4.1 Línea (`prepareShape`, por equipo `t`; con `A = ctx.AIt[t].formations`)**

```
line = homeLine + (ballD − CY)·A.follow[1] + lineOffset_m          // + lineOffset (nuevo)
if poss === t:      line += A.attackShift_m · A.lineAttackMul
if poss === 1 − t:  line −= A.defendShift_m
  o = carrier; covered = nearest(t) to o < stepUpCover_m  OR  cos(o.face − attackAngle(o.team)) < −0.2
  uncovered = !covered AND cos(o.face − attackAngle(o.team)) > 0.3 AND ballD < dropZone·L
  if dropOff_m > 0 and uncovered:                         line −= dropOff_m ;  w.lineState[t] = −1
  if stepUp_m > 0 and aux.offRule and covered:            line += stepUp_m  ;  w.lineState[t] = +1
if poss < 0 and stepUp_m > 0 and aux.offRule and passTo ∈ opp and ball moving away from t's goal > backPassVy_mps:
                                                          line += stepUp_m  ;  w.lineState[t] = +1   // pase atrás del rival
clamps of today (goal-side of the ball, lineMax, minLineDepth)
w.offLine[t] = depth (from t's own goal) of the opponents' second-last player (incl. keeper, not sent off),
               max(that, L/2), and ≥ ball depth when the ball is beyond it      // la línea del fuera de juego que t ataca
```

**3.4.2 Presión (`assignRoles`, equipo `t` defendiendo, `A = ctx.AIt[t].roles`)**

```
cd   = depth of the carrier from t's own goal
trig = triggers detected this tick (stateless; ver tabla)       → engage += triggerBoost, extra += 1
cp   = tick − aux.lossT{t} < counterPress_s/dt                   → engage = 1, extra += counterPressers
engage = engageDepth (+ boosts), extra = pressers (+ …)
k-best by ttb' = ttb − pressBonus_s(duty) + (p.stamina < tired ? 0.4 : 0), skipping noPress   (lista de 1 + 3)
c1 = best:  if cd ≤ engage·L or poss < 0 → CHASE (hoy)  else → SCREEN
            SCREEN target: point on the segment carrier → own goal centre at depth engage·L, 1.5 m inside it
next `extra` players within pressRange_m·pressRangeMul of the carrier and (cd ≤ engage·L) → PRESS
cover: if c1 or a PRESS player is a DF and coverDrop_m > 0 → the nearest other DF (not CHASE/PRESS) → COVER
        COVER target: chaser + unit(chaser → own goal centre)·coverDrop_m
markers: today's loop with markRange_m / markPick_m of the view; spareMan → skip the DF with the smallest home d; skip noMark
```

- `ROLE` gana `SCREEN: 5` y `COVER: 6`, añadidos al final de la lista. El
  HUD de depuración y `MOVIMIENTO.md` los documentan.
- Disparadores (sin estado, todos con datos del tick actual):

| Bit | Condición |
|---|---|
| 1 BACKPASS | Bola en vuelo con `aux.passTo` del rival y velocidad > `backPassVy_mps` hacia la portería que defiende ese rival |
| 2 TOUCHLINE | Portador a menos de 6 m de una banda |
| 4 BACK TO GOAL | `cos(o.face − attackAngle(o.team)) < −0.2` |
| 8 HEAVY TOUCH (extra) | Bola a más de 1.2 m del dueño |
| 16 KEEPER FEET (extra) | Pase del rival hacia su portero |

- El equipo con un humano conserva sus reglas de hoy (D-S6-5): el
  compañero IA solo persigue si es más rápido que el humano. La táctica
  solo cambia los parámetros.

**3.4.3 Sombra de cobertura (`team.js`, caso PRESS)**

```
r = shadowRcv[t]  (computed once per team per tick in assignRoles: the opponent ≠ carrier,
                   within 25 m of the carrier, nearest to t's goal line; −1 none)
gs = carrier + unit(carrier → own goal centre)·pressGoalSide_m          // hoy
sh = carrier + unit(carrier → r)·1.5                                       // en la línea de pase
target = gs + (sh − gs)·pressShadow
```

**3.4.4 Vigilancias y forma con balón (`formationTarget`, `poss === t`)**

- Un DF con `rest` = 0 (no vigilancia) se mueve como un medio: `homeD + follow + attackShift_m·0.8`.
- Un MF o FW con `rest` = 1 (vigilancia) se queda en `line + minGap_m`.
- Después se aplican, en este orden, `inX` / `inEdge_m` / `inHalf` y `inD_m`.
- **Fuera de juego** (si `aux.offRule`), solo para FW y para el jugador
  que hace el desmarque:
  - `d ≤ w.offLine[t] − holdMargin(j)`;
  - `holdMargin(j) = offside.holdMargin_m (0.8) + dutyFx.holdMargin_m − (5 − positioning_j)·offside.posErr_m (0.25)`;
  - con colocación 1, el margen es −0.2 m: se queda ligeramente en fuera
    de juego;
  - excepción: el receptor de un pase en vuelo de su equipo
    (`aux.passTo === j`) no tiene este límite.
- **La regla de hoy `fwOnLine_m`** (el delantero al menos en la línea
  rival) se queda. Con el fuera de juego activo, el límite superior manda.

**3.4.5 Portador (`carrier.decide`)**

| Qué | Cambio |
|---|---|
| Intervalo de decisión | `round(lvl.decisionInterval_s · A.carrier.tempoMul / dt)` |
| Ruido | `noise = lvl.decisionNoise · (1.4 − 0.08·vision)`. Con visión 5 vale lo mismo que hoy |
| Pase y balón largo | Se excluye al receptor `j` si `aux.offRule` y su profundidad > `offLine + (10 − vision)·offside.visionTol_m (0.12)`. Un portador con poca visión ve "en línea" a quien está hasta 1 m adelantado y se lo pasa |
| Premios del pase | `u += fwdBonus·max(0, fwd)/10` (+ `counterBonus` en la ventana de contra) + `regBonus` / `targetBonus` del receptor |
| Precisión del pase de la CPU | `passSigma_deg × (1.5 − 0.1·passing)` |
| Regate | `keep += (dribbling − 5)·utility.keepPerDribble` (**nueva**, 0.02) |
| Balón largo | `pL += (heading_target − 5)·utility.pLPerHeading` (**nueva**, 0.03) |
| Centro | `crossPerMate · (cabeza media de los compañeros en el área)/5` |
| Cambio de orientación | Balón largo con `sw` y `vision ≥ offside.switchVision` (**nueva**, 0 = sin requisito; en `tactics.json` se fija a 6) |

---

## 4. Fuera de juego

### 4.1 La regla (`rules.js` + `actions.kick`)

Es determinista y se decide **en el momento del pase**.

1. **Al patear.** `kick()` llama a `offsideSnapshot(ctx, state, i, type)` si `aux.offRule`.
   - No hay fuera de juego si la patada es un saque: el estado es `throw`,
     `goalkick` o `corner`. Se limpia la máscara.
   - Si no, para cada compañero `j` del pateador (no expulsado, distinto
     del pateador), mide su profundidad hacia la portería rival y lo marca
     en fuera de juego si cumple las tres condiciones:

     ```
     dj > L/2  (own half exempt)   AND   dj > ballDepth + tol   AND   dj > secondLast + tol
     ```

     `secondLast` = profundidad del penúltimo rival, contando al portero.
   - El resultado va a `aux.offMask` (11 bits, índice − 11·equipo),
     `aux.offTeam` y `aux.offBy`. El margen
     `tol = gameplay.offside.tolerance_m` = 0.3 m favorece al atacante
     ("en línea" en un juego arcade sin VAR).
2. **En cada tick de juego** (`rules()`, **antes** de mirar si hay gol),
   si `aux.offMask ≠ 0`, se mira el último toque `b.lastTouch`:

| Último toque | Qué pasa |
|---|---|
| El propio pateador | Nada |
| Un compañero de la máscara | **FUERA DE JUEGO** |
| Un compañero fuera de la máscara | Se limpia la máscara |
| Un rival, en un tick con evento `save` o `deflect` de ese rival | Se mantiene la máscara (parada o rechace) |
| Un rival, en cualquier otro caso | Se limpia la máscara |

3. **Cuando hay fuera de juego:**
   - evento `offside` {by, team, x, y};
   - `aux.offs{team}++`;
   - `award(ctx, state, 'freekick', 1 − team, x, y)` en el sitio del
     infractor (llevado dentro del campo);
   - árbitro: `refereePoint`;
   - se borra la máscara.
   - El tiro libre cuenta como "indirecto" sin regla especial: siempre
     está en el campo del equipo que lo saca, lejos de `freeKickShoot_m`.
4. Otros momentos:
   - Saque de centro: todos están en su campo, nunca hay fuera de juego.
   - Gol, balón fuera, falta o final de una parte: se borra la máscara.
   - Si el pase va directo al infractor y este marca en el mismo tick, la
     comprobación va antes que el gol: el gol se anula.
5. **Estado nuevo** en `AUX_KEYS`, añadido al final:
   - `offRule`: copia de la opción al crear el partido; se manda en la
     config de la sala y en FULL;
   - `offMask`, `offTeam`, `offBy`;
   - `offs0` y `offs1`: estadísticas.

**Casos que deben tener test (`tests/u5-offside.test.mjs`):**

1. En su propio campo: legal.
2. En línea dentro de la tolerancia: legal.
3. Por detrás de la bola: legal.
4. Fuera de juego con el portero como último defensor y otro defensor
   adelantado.
5. Saque de banda, de puerta y de esquina: exentos.
6. El pateador vuelve a tocar: legal.
7. Toque deliberado de un defensa: se limpia.
8. Parada del portero que rechaza a un atacante que estaba en fuera de
   juego: falta.
9. Fuera de juego antes del gol: no hay gol.
10. Opción desactivada: nunca hay fuera de juego.
11. Un jugador expulsado no cuenta como defensa.

### 4.2 Valor por defecto de la opción: **ON** (D-U5-design-4)

- **Las tácticas dependen de él.** Sin fuera de juego, una línea alta es
  un suicidio y los atacantes se quedan "colgados" en la portería. La
  trampa, el modo DROP, el bloque alto y los delanteros `POA` no tienen
  sentido. El dueño pidió explícitamente tácticas del fuera de juego.
- **La IA atacante lo respeta** (§4.3), así que los fueras de juego no
  serán un goteo de pitidos. Objetivo: 0.8–4 por partido entre los dos
  equipos con EQUILIBRADO.
- **El humano no lo verá siempre en pantalla** (la vista es de ~45×34 m).
  Por eso el radar dibuja la línea (§7.3) y el cartel OFFSIDE explica el
  pitido.
- **Migración.** `OPTIONS_VERSION` pasa a 3. Un OFF guardado con una
  versión anterior era solo el valor por defecto (antes no hacía nada), así
  que se descarta una vez, como se hizo con el RADAR en v2. Lo que se
  guarde desde v3 se respeta.
- **Online** decide la opción del anfitrión, como el tamaño del campo.
- **Vuelta atrás.** Si el crítico de jugador ve más de 2 fueras de juego
  por partido "sorpresa" contra el humano en juego normal, se cambia el
  valor por defecto, no la regla.

### 4.3 Cómo lo evita la IA atacante

| Mecanismo | Dónde |
|---|---|
| **Aguantar la línea**: los FW y el que hace el desmarque no pasan de `offLine − holdMargin` mientras su equipo tiene la bola. Si están en fuera de juego, vuelven cada tick | `formationTarget`, `supportTarget` (§3.4.4) |
| **Desmarque a tiempo**: el desmarque rotativo arranca *en* la línea. Cuando el compañero pasa, el receptor (`passTo`) queda libre del límite y el pase adelantado (`leadTargetR`) se juega a la espalda | `supportTarget`, `lanes.leadTargetR` (sin cambios) |
| **No pasar a un compañero en fuera de juego**, con un margen que depende de la visión del portador | `carrier.decide` (§3.4.5) |
| Los defensas de la **trampa** se retrasan según su colocación: con TRAP activo (`lineState` +1), cada DF juega a `line − (1 − positioning/10)·trapLag_m`. Un central despistado habilita | `formationTarget` |
| Extra: pase "al espacio" explícito, un candidato a la espalda de la línea para los FW que están en ella | `carrier.decide` |

---

## 5. Estadísticas de jugador

### 5.1 Conjunto de atributos (10, escala 0–10; D-U5-design-5)

Se conservan los 5 actuales y se añaden **5**. Se descartan "ganas de
trabajar" y "temple" porque se solaparían con la resistencia y el tiro, y
10 números ya es el límite de lo que se lee de un vistazo.

| Clave | UI | Ya existía | Dónde lo usa la simulación (nuevo en **negrita**) | Unidad que se muestra |
|---|---|---|---|---|
| `speed` | SPD | sí | Velocidad máxima (`8.5·(0.85 + 0.03·s)`), tiempo hasta la bola, líneas de pase | "9.5 M/S" |
| `shooting` | SHT | sí | Potencia y dispersión del tiro, rosca de la CPU, elección del lanzador de penaltis | "SHOT 29 M/S" |
| `passing` | PAS | sí | **Precisión del pase de la CPU** `passSigma × (1.5 − 0.1·p)`. Deja de usarse para el control (lo pasa a regate) y para resistir el robo (también a regate) | "AIM ±2.4°" |
| `tackling` | TCK | sí | Probabilidad de robo, menos faltas | "+X % ROBO" |
| `keeping` | GK | sí | Reacción, alcance, estirada y blocaje del portero | "REACT 0.16 S" |
| `endurance` | END | **nuevo** | **Ritmo de fatiga** (§5.2); **los cansados no presionan** (tiempo hasta la bola +0.4 s si `stamina < 0.35`) | "−4 % AT 90'" |
| `positioning` | POS | **nuevo** | **Retraso en la trampa** de los DF; **margen con la línea** de los FW; **radio de marca** `markPick × (0.8 + 0.04·pos)` | — |
| `vision` | VIS | **nuevo** | **Ruido de decisión** del portador `× (1.4 − 0.08·v)`; **ve el fuera de juego** del receptor con margen `(10 − v)·0.12 m`; **cambios de orientación** solo con visión ≥ 6 | — |
| `heading` | HEA | **nuevo** | **Alcance del cabezazo**: `headZ_m[1]` + `jumpBoost_m × (0.7 + 0.06·h)`; **receptor de balones largos** `pL += (h − 5)·0.03`; **valor del centro** según la cabeza de los rematadores | "REACH 2.6 M" |
| `dribbling` | DRI | **nuevo** | **Resistir el robo** (`autoSteal`: entrada del rival − regate propio); **controlar balones fuertes** (`trapRelSpeedByAttr`); **velocidad con balón** `withBallMul × (0.96 + 0.008·d)`; **utilidad del regate** de la CPU | — |

- **Valor neutro.** Todas las fórmulas valen lo mismo que hoy con el
  atributo a 5, o con `passing`, en las dos reglas que antes usaban el pase.
- **Humanos.** Los atributos físicos (velocidad, tiro, cabeza, regate,
  resistencia, entrada, portero) afectan también al jugador que controla
  un humano. La visión, la colocación y la precisión del pase solo afectan
  a los jugadores que mueve la IA. La pantalla lo dice: "AI ONLY".

### 5.2 Fatiga (`gameplay.player.stamina`, activa; D-U5-design-6)

- `p.stamina` ya existe: entra en el hash y viaja en FULL. Empieza en 1.
- Se calcula en `sim.movePlayers` para los jugadores de campo (no los
  porteros), después de mover.
- `gm = dt · gameMinutesPerHalf / halfLen`: minutos de juego por tick. Así
  la fatiga a los 90' no depende de la duración elegida del partido.

```
v = |vel|, top = topSpeed(attr.speed)
f = endBase − endPerPoint·endurance            // 1.5 − 0.1·e: e5 → 1.0, e9 → 0.6, e2 → 1.3
open play:  v > 0.85·top → stamina −= drainSprint_perMin·f·gm
            v > 0.6·top  → stamina −= drainRun_perMin·f·gm
            else         → stamina += recover_perMin·gm
dead phases (restarts, foul, reset, goal): += recover_perMin·gm
half-time: += halftime (cap 1)
speedMul = 1 − (1 − minSpeedMul)·(1 − stamina)     // minSpeedMul 0.9: stamina 0.5 → −5 %
```

- Los parámetros del jugador se reconstruyen cuando cambia
  `floor(stamina·32)`: se añade a `mpKey` y se pasa como `extraMul`. Así
  no se reconstruyen en cada tick.
- **Calibración (U5-game), con `tactics-metrics`:**
  - EQUILIBRADO con resistencia 5: `stamina` a los 90' entre 0.60 y 0.70
    (hoy los jugadores esprintan el 30 % del tiempo de juego);
  - ASFIXIA: al menos 0.12 menos que EQUILIBRADO;
  - un equipo con resistencia 9 frente a uno con 3: al menos 0.2 de
    diferencia.
- **Valores de partida:** `drainSprint_perMin` 0.016, `drainRun_perMin`
  0.004, `recover_perMin` 0.006, `halftime` 0.2, `tired` 0.35, `bucket` 32.
- Sin cambios de jugador en esta ronda (extra). La UI muestra la energía
  actual en la pausa.

### 5.3 Aptitud por rol (`roleSuitability(player, duty)` → 0..100)

```
s = 10 · Σ_attr duty.attrW[attr] · player[attr]
if duty.group no contiene player.pos: s ×= 0.6
```

| Rol | Pesos (`attrW`) |
|---|---|
| GK | keeping 1 |
| SK | keeping .6, speed .25, positioning .15 |
| CB | tackling .35, positioning .3, heading .2, speed .15 |
| SW | positioning .35, tackling .25, passing .2, speed .2 |
| FB | speed .3, tackling .3, endurance .2, positioning .2 |
| WB | speed .3, endurance .3, passing .2, dribbling .2 |
| IFB | passing .35, vision .25, tackling .2, positioning .2 |
| CM | passing .3, vision .2, tackling .2, endurance .2, positioning .1 |
| REG | passing .4, vision .4, positioning .2 |
| BWM | tackling .4, endurance .3, speed .2, positioning .1 |
| B2B | endurance .35, speed .2, tackling .15, passing .15, shooting .15 |
| IN | passing .3, dribbling .25, vision .2, shooting .15, endurance .1 |
| WM | speed .3, passing .3, endurance .2, dribbling .2 |
| W | speed .4, dribbling .4, passing .2 |
| WPM | passing .35, vision .35, dribbling .3 |
| ST | shooting .45, speed .25, positioning .2, heading .1 |
| POA | shooting .5, positioning .35, speed .15 |
| TM | heading .45, shooting .3, tackling .15, passing .1 |
| F9 | passing .3, vision .3, dribbling .2, shooting .2 |
| PF | endurance .3, tackling .25, speed .25, shooting .2 |

`defaultLineup(team, formation)` → 11 dorsales: los titulares de
`teams.json` en orden GK/DF/MF/FW (como hoy, `startersOf`). El botón AUTO
del editor rellena cada posición con el jugador de mayor aptitud (voraz,
por orden de posición).

### 5.4 Perfil del equipo (`teamProfile(team, lineup, formation)`)

Seis índices de 0 a 10, calculados con los titulares (`avg` = media del
grupo):

| Índice | UI | Fórmula |
|---|---|---|
| `line` | HIGH LINE | .45·avg spd(CB) + .2·avg pos(DF) + .2·avg spd(FB, WB) + .15·spd(GK) |
| `press` | PRESS | .35·avg end(MF, FW) + .25·avg spd(MF, FW) + .25·avg tck(MF, FW) + .15·avg end(DF) |
| `poss` | POSSESSION | .35·avg pas(DF, MF) + .25·avg vis(MF) + .2·avg dri(MF, FW) + .2·avg pas(CB) |
| `low` | LOW BLOCK | .35·avg tck(DF) + .25·avg pos(DF) + .25·avg hea(CB) + .15·kee(GK) |
| `counter` | COUNTER | .5·avg spd(FW, W) + .25·avg vis(MF) + .25·avg dri(FW) |
| `aerial` | AERIAL | .6·max hea(FW) + .4·avg hea(DF) |

Datos que también devuelve:

- `cbPace` (velocidad del CB más lento y su valor en m/s);
- `avgEndurance` (de campo) y `fwPace`;
- `limits[index]`: el titular que más baja cada índice, con su atributo,
  p. ej. `{ num: 4, short: 'RUIZ', attr: 'speed', v: 5 }`.

`tacticFit(profile, tacRec)` → 0..100. Mezcla los índices que pide cada
eje:

| Eje | Índice que pide |
|---|---|
| block ≥ 3, o lineMode TRAP | line |
| press ≥ 3, o afterLoss ≥ 1 | press (con su resistencia) |
| buildUp SHORT, o directness ≤ 1 | poss |
| block ≤ 1 | low |
| counter ≥ 1, o fwHold | counter |
| crossing 2, o un rol TM | aerial |

- Fórmula: `fit = clamp(50 + 10·Σ w(index − 6), 0, 100)`.
- Se muestra con el jugador que más limita.

### 5.5 Generar los atributos nuevos para los 24 equipos (`tools/teams/gen-attrs.mjs`)

- **Determinista**: semilla `fnv1a(code + ':' + num)`, con `mulberry32`
  de `engine/math/prng.js`. El ruido es `n = ±1` (uniforme entero). Los
  datos son **inventados y verosímiles**, sin datos de jugadores reales.
- `tierAdj` = +0.5 (nivel 1), 0 (nivel 2), −0.5 (nivel 3).
- Todo se redondea y se acota a 1..10. El portero lleva 3 en cabeza y
  regate.

Fórmulas (`h` = `look.height`, de 0 a 2):

| Atributo | Fórmula |
|---|---|
| `endurance` | base por rol (CM 7, RB/LB 7, RM/LM 6.5, ST 5.5, CB 5.5, GK 5) + 0.2·(speed − 6) + tierAdj + n |
| `positioning` | DF: 0.5·tackling + 2.5 · MF: 0.3·tackling + 0.3·passing + 2 · FW: 0.4·shooting + 2.5 · GK: keeping − 1; todos + tierAdj + n |
| `vision` | 0.7·passing + 1.5 (FW: 0.5·passing + 0.3·shooting + 1) + n |
| `heading` | CB 6 / ST 5 / resto 4, + (h − 1)·1.5 + 0.2·(tackling − 5) en CB, o 0.2·(shooting − 5) en ST, + n |
| `dribbling` | FW: 0.5·speed + 0.3·shooting + 1.5 · RM/LM: 0.5·speed + 0.3·passing + 1.5 · CM: 0.6·passing + 2 · DF: 0.4·passing + 0.2·speed + 1.5; todos + n |

- **Ajuste por nivel.** Después se desplaza cada atributo nuevo para que
  su media por nivel quede a ±0.3 de la media de los 4 atributos de campo
  existentes de ese nivel. El orden dentro del equipo no cambia.
- **Escritura.** Reescribe `data/teams.json`: `version` +1, una nota en
  `notes` y las 5 claves detrás de `keeping`. Es idempotente; `--check`
  falla si el fichero no coincide.
- **Salida.** La herramienta imprime:
  - la media y la desviación por nivel;
  - la tabla de los 6 índices por equipo;
  - el preset que elegiría la CPU para cada equipo (§6.2).
- `state.createMatch` copia las 10 claves (`DEFAULT_ATTR` con todo a 5)
  y redondea y acota a enteros 0..10 (necesario para el u8 de FULL).

---

## 6. Asignación automática (equipos de la CPU)

### 6.1 Cuándo

| Momento | Qué se hace | Dónde |
|---|---|---|
| Al montar el partido | `autoTactic(T, team, opp, {difficulty, seed, oppTac})` → `{ tac, duty, formation, why }`. El resultado va en el setup | Front, `matchSetup`. Es puro y determinista, así que cualquier par calcula lo mismo |
| Durante el partido | Ajustes por marcador (§6.4) | En la simulación |

### 6.2 Elección del preset

1. Se calculan los 6 índices de §5.4 del equipo y sus **puntuaciones z de
   liga**: media y desviación sobre los 24 equipos con su alineación por
   defecto, calculadas al cargar `teams.json` en `leagueNorms`.
2. Se pasa a **perfil relativo**: `zr = z − mean(z)`, es decir, en qué es
   este equipo mejor que en lo demás.
3. Puntuación de cada preset: `score = bias + Σ w·zr`. Los presets con una
   puerta absoluta que no se cumple no se consideran:

| Preset | bias | pesos `w` | puerta (índice absoluto) |
|---|---|---|---|
| EQUILIBRADO | 0.25 | — | — |
| PRESION ALTA | 0 | press .5, line .5 | line ≥ 6.5 y press ≥ 6 |
| ASFIXIA | −0.3 | press .6, line .3 | press ≥ 7, avgEndurance ≥ 7, solo `hard` |
| BLOQUE MEDIO | 0.05 | low .4, line −.2, poss −.2 | — |
| BLOQUE BAJO Y CONTRA | 0 | line −.5, counter .5, low .2 | — |
| CERROJO | −0.5 | low .5, line −.4, poss −.3 | — |
| POSESION | 0 | poss .8, counter −.2 | poss ≥ 6.5 |
| JUEGO DIRECTO | 0 | aerial .6, poss −.4 | — |
| CONTRAGOLPE | 0 | counter .7, poss −.3 | counter ≥ 7 |
| ATAQUE TOTAL | — | nunca al empezar | — |

4. **Variedad sin romper el determinismo.** Si los dos mejores están a
   menos de 0.15, decide el bit `seed & 1`.
5. Se aplican los roles y la formación sugerida del preset, solo en las
   posiciones donde el rol encaja con el grupo (§1.3).
6. **Comprobación hecha (D-U5-design-8).** Con los atributos de hoy (la
   cabeza aproximada por `look.height` y el resto de atributos nuevos a 5),
   este método reparte los 24 equipos así:
   - DIRECTO 8, CONTRAGOLPE 4, POSESION 4, PRESION ALTA 3, EQUILIBRADO 3,
     BLOQUE MEDIO 2;
   - por ejemplo BRA, ITA y NED → PRESION ALTA; ESP, POR y DEN → POSESION;
     ENG, GER, FRA y JPN → CONTRAGOLPE; SCO, COL y POL → DIRECTO.

   Con puntuaciones absolutas, en cambio, todos los equipos de nivel 1
   salían POSESION.

   **Aceptación** con los atributos generados: al menos 5 presets
   distintos y ninguno en más de 8 de los 24 equipos.

### 6.3 Ajustes por el rival y por la dificultad

Se aplican sobre los niveles y siempre se acotan a su rango.

| Condición (`autoRules`) | Ajuste |
|---|---|
| `opp.counter ≥ 7.5` y nuestra `line < 7` | block −1; si lineMode es TRAP, pasa a DROP |
| `opp.poss ≤ 5.5` | press +1 |
| `opp.line ≤ 5` y nuestro `counter ≥ 7` | directness +1, counter ≥ 1 |
| `opp.aerial ≥ 7.5` | compact +1 |
| Solo `hard`: el humano elige block ≥ 3 y nuestro `zr.counter ≥ 0` | preset CONTRAGOLPE |
| Solo `hard`: el humano elige block ≤ 1 | directness −1, switches +1 |

Por dificultad:

| Nivel | Qué cambia |
|---|---|
| `easy` | Sin ASFIXIA ni ATAQUE TOTAL; press ≤ 2; afterLoss = 0; lineMode ≤ 1 (sin trampa); ajustes por marcador solo REMONTAR |
| `normal` | Todo menos ASFIXIA; ajustes completos; ajustes por el rival sí; no lee la táctica del humano |
| `hard` | Todo, más la lectura de la táctica del humano al montar el partido. No reacciona a cambios del humano a mitad de partido (extra) |

Los compañeros IA de un humano usan **la táctica del humano**.
`matesLevel` sigue aparte.

### 6.4 Ajustes por marcador, minuto y rojas (en la simulación)

- Se evalúan una vez por segundo de juego (`eval_s`) en `rules()`
  (U5-game). Solo en equipos con `tac.auto = 1` (la CPU por defecto; el
  humano, si activa AUTO).
- `gameStateBand(T, state, t)`:

| Banda | Condición | Deltas de nivel |
|---|---|---|
| 0 NORMAL | ninguna | — |
| 1 PROTECT | gana por 1 y minuto ≥ 65 | block −1, press −1, tempo −1, rest +1 |
| 2 CLOSE | gana por ≥ 2 y minuto ≥ 60, o gana por ≥ 3 | block −2, press −1, tempo −2, rest +1, counter +1 |
| 3 CHASE | pierde por 1–2 y minuto ≥ 60 | block +1, press +1, afterLoss 2, directness +1, rest −1 |
| 4 ALL IN | pierde y minuto ≥ 82 | block +2, press +2, directness +2, rest 1 (2 jugadores), crossing 2, tempo +1; extra: el CB con más cabeza pasa a `TM` |

Modificadores, que se suman a la banda:

| Situación | Deltas |
|---|---|
| Con un jugador menos que el rival | block −1, press −1 (pressers ≤ 1), fwHold 0 |
| El rival tiene uno menos | tempo −1, switches +1, press +1 |

- **Histéresis**, con `aux.adj{t}` (banda actual) y `aux.adjT{t}` (tick
  del cambio):
  - las bandas que dependen del minuto solo **entran**: el minuto no
    retrocede;
  - salir de una banda solo pasa por un cambio de marcador o de
    expulsados, y entonces es inmediato;
  - aparte de eso, entre dos cambios pasan al menos `holdGameMin` = 8
    minutos de juego (`8/45·halfLen` s reales).
- Cada cambio emite el evento `tactic` {team, band, why}, y el HUD muestra
  un rótulo de 1.5 s (§7.3).
- **Medida:** los equipos que van por delante a partir del minuto 65
  tienen la línea ≥ 4 m más baja y menos posesión que con NORMAL. Los que
  van por detrás, ≥ +15 % de tiros (en `tactics-metrics --bands`).

---

## 7. Equipo humano: pantallas

El estilo es el del juego: capa de HUD indexada de 320×256, fuente 5×7,
paneles de `font.js`, colores `IDX`, y diseño propio (D-U5-design-11).
Funciona con teclado, mando y táctil.

### 7.1 Flujo

```
CHOOSE TEAMS (existe) ─ los dos bloqueados ─► SQUAD/TACTIC (P1) ─► [LOCAL 2P: SQUAD/TACTIC (P2)] ─► KICK-OFF
                       └── START / doble FIRE en CHOOSE TEAMS = QUICK START (última táctica guardada o la de AUTO)
CPU: su panel muestra "CPU: CONTRAGOLPE" (el resultado de autoTactic) en TACTIC, solo lectura
ONLINE: cada lado su SQUAD/TACTIC; READY → mensaje 'pick' al anfitrión (§8)
PAUSE: RESUME / TACTICS / OPTIONS / QUIT MATCH  →  TACTICS abre la pestaña TACTIC (formación y ejes; sin cambios de jugadores)
```

**Persistencia:** `localStorage['su.tac.<CODE>']` =
`{ v: 1, preset, rec, duty, lineup, form }`. Se ignora si no valida contra
`tactics.json`.

### 7.2 Esquemas (primera versión, construir en U5)

**Pestaña SQUAD** (320×256; filas de 9 px):

```
+------------------------------------------------------------------------------+
| SPAIN            [SQUAD]   TACTIC                       4-3-3         P1     |
| #  NAME        PO  SPD SHT PAS TCK GK  END POS VIS HEA DRI  ROLE   FIT  NRG  |
| 1  VALDES      GK   5   2   5   3   8   4   7   5   3   2   GK     82%  ███  |
| 2  RUIZ        DF   7   4   8   8   1   7   7   7   5   6   IFB    74%  ███  |
| 5  SILVA       DF   9   5   6   9   1   6   8   5   8   5   CB     84%  ███  |
| ...                                                                          |
| 11 TORRES      FW   9   8   6   4   1   6   6   6   5   8   ST     81%  ███  |
|----------------------------------- BENCH ------------------------------------|
| 12 ...         (en gris)                                                     |
|------------------------------------------------------------------------------|
| SILVA  CB   SPD 9 = 9.5 M/S   HEA 8 = REACH 2.6 M   END 6                     |
| FIT: CB 84%  SW 71%  FB 63%        VIS/POS: AI ONLY                          |
| FIRE: SWAP  ◀▶: ROLE  L/R: TAB  START: PLAY                                  |
+------------------------------------------------------------------------------+
```

- **Columnas:**
  - ancho de 12 px por atributo;
  - el número se pinta en blanco si vale 8 o más, en gris si vale 4 o
    menos;
  - ROLE es el rol de su posición, FIT su aptitud;
  - NRG es la energía, solo en la pausa.
- **FIRE en un jugador y FIRE en otro = intercambio** (titular por
  suplente, o de posición). ◀▶ sobre un titular cambia su rol entre los de
  su grupo.
- **AUTO** (botón Y del mando o tecla A) rellena la alineación con
  `roleSuitability`.

**Pestaña TACTIC:**

```
+------------------------------------------------------------------------------+
| SPAIN             SQUAD   [TACTIC]                                    P1     |
|  PRESET    ◀ PRESION ALTA      ▶      +-------- 60x88 --------+              |
|            WIN IT HIGH, LINE UP, TRAP |  . = no ball          |              |
|  FORMATION ◀ 4-3-3             ▶      |  o = with ball        |              |
|  BLOCK     ◀ HIGH              ▶ ■■■■■|  --- line (no ball)   |              |
|  LINE      ◀ TRAP              ▶      |  ░ press zone         |              |
|  PRESS     ◀ HIGH              ▶ ■■■■□|                       |              |
|  PRESS AT  ◀ HIGH              ▶      |                       |              |
|  AFTER LOSS◀ PRESS 5S          ▶      +-----------------------+              |
|  BUILD-UP  ◀ SHORT             ▶      FIT  78% ▓▓▓▓▓▓▓░░                     |
|  TEMPO     ◀ FAST              ▶ ■■■■□ LIMIT: #4 RUIZ SPD 5 (HIGH LINE)      |
|  WIDTH     ◀ WIDE              ▶      LINE 7.9 PRESS 6.4 POSS 7.5            |
|  AUTO ADJUST ◀ OFF ▶                  LOW 8.4  CNT 7.3   AIR 6.0             |
| ◀▶: CHANGE   L/R: TAB   START: PLAY                                          |
+------------------------------------------------------------------------------+
```

- **Los 8 controles** de la primera versión (`editor: 1`):

| Control | Eje o combinación |
|---|---|
| BLOCK | `block` |
| LINE | `lineMode` (TRAP aparece en gris con el aviso "OFFSIDE OFF" si la regla está desactivada) |
| PRESS | `press` |
| PRESS AT | `pressZone` |
| AFTER LOSS | `afterLoss` |
| BUILD-UP | SHORT = buildUp 0 + directness 1 · MIXED = 1 + 2 · DIRECT = 2 + 4 |
| TEMPO | `tempo` |
| WIDTH | `widthIn` |

  Además, AUTO ADJUST (`auto`).
- **Al tocar un control**, el nombre del preset pasa a "PERSONAL"
  (`preset` = 255).
- **El minicampo** dibuja la forma sin balón (puntos) y la forma con balón
  (círculos huecos) con `formationTarget` de un estado de prueba: bola en
  el centro, con y sin posesión. También la línea y la zona de presión.
  Es la "consecuencia visible" que pedía la investigación. Se recalcula
  al cambiar un valor; puede asignar memoria porque está en el menú.
- **FIT** (`tacticFit`) muestra la barra y "LIMIT:" con el jugador que
  más la limita.
- En la **pausa**, la misma pestaña, sin SQUAD (no hay cambios de jugador).

**Entrada:**

| Dispositivo | Controles |
|---|---|
| Teclado | ↑↓ elegir; ←→ cambiar; ENTER/espacio FIRE; ESC atrás; Q/E o TAB cambian de pestaña; A = AUTO |
| Mando | cruceta; A FIRE; B atrás; LB/RB pestaña; Y AUTO; START jugar |
| Táctil | toque en pestaña, en fila, en ◀/▶ (zonas de 16×12 px); dos toques seguidos en dos jugadores = intercambio; botón PLAY abajo a la derecha |

Las ayudas al pie usan `keysOf()` según el último dispositivo, como hoy.

### 7.3 HUD

| Elemento | Detalle |
|---|---|
| Evento `offside` | Cartel `OFFSIDE` (ya está en `CAPTIONS`) en lugar de FREE KICK para ese saque. Sonido: el silbato de las faltas |
| Radar | Con la regla activa, una raya de 1 px en el color de cada equipo, a la altura de su `offLine` (la línea que ataca ese equipo), solo en juego |
| Evento `tactic` | Rótulo pequeño de 1.5 s bajo el marcador: "ESP: PROTECT" / "ESP: ALL IN" |
| Final del partido | Fila OFFSIDES si hubo alguno |
| Extra | El marcador del jugador controlado, hueco y gris cuando está en fuera de juego |

### 7.4 Editor completo (diseño para más adelante; no se construye en U5)

```
+------------------------------------------------------------------------------+
| SPAIN   SQUAD  TACTIC  [ROLES]  [PHASES]  [SET PIECES]                       |
| +-------------- 120x176 pitch ---------------+  SLOT 2  RB  RUIZ             |
| |       o LW        o CF        o RW          |  ROLE ◀ INVERTED FB ▶  74%    |
| |            o RCM        o LCM               |  WITH BALL:  drag ◆ (x,d)     |
| |   ◆ RB→          o CM                       |  NO BALL:    drag ● (x,d)     |
| |  ● LB      ● CB     ● CB       ● RB         |  REST DEFENCE: ◀ AUTO ▶       |
| |                 ● GK                        |  RUNS: ◀ NORMAL ▶             |
| +---------------------------------------------+  PRESS: ◀ NORMAL ▶            |
| TOGGLE: [●] NO BALL  [◆] WITH BALL  [ ] BOTH                                 |
+------------------------------------------------------------------------------+
| PHASES: COMPACT ◀▶  WIDTH NO BALL ◀▶  MARKING ◀▶  SHADOW ◀▶  COVER ◀▶          |
|         TRIGGERS [x]BACKPASS [x]TOUCHLINE [ ]BACK TO GOAL [ ]HEAVY TOUCH       |
|         REST ◀▶  SWITCHES ◀▶  CROSSING ◀▶  COUNTER ◀▶  FORWARDS WAIT ◀▶        |
| SET PIECES: CORNERS ◀▶  (later: near/far post, wall size, taker)              |
| OPPONENT (later): PRESS THEIR [ ]LB [ ]RB  LEAVE FREE [ ]CB #5                |
+------------------------------------------------------------------------------+
```

- Arrastrar (`slotOff`) con el ratón o el dedo, o mover con la cruceta
  y FIRE, con pasos de 2 m, acotado a ±12 m del sitio de la posición.
- Guardar 3 tácticas propias por equipo.
- Instrucciones contra un rival concreto: "presionar siempre a su lateral",
  "dejar libre al central que peor pasa".

---

## 8. Online

- **Cada lado elige su táctica.**
  - En la selección de equipos online, al pulsar READY en SQUAD/TACTIC, el
    invitado manda por el canal fiable
    `{ t: 'pick', team: 1, form, lineup:[11], tac:[24], duty:[11], v: 1 }`
    (unos 160 B en JSON).
  - El anfitrión guarda el último `pick`, y `room.start(cfg)` lo mete en
    `config.tactics[1]`, `config.lineups[1]` y `config.formations[1]`.
  - El anfitrión espera READY del invitado (máximo 30 s; si no llega, el
    invitado juega con su táctica por defecto).
- **Config de la sala** (setup): se añaden `tactics: [rec|null, rec|null]`,
  `duties`, `lineups` y `offside` (la opción del anfitrión).
  - `tuningHash` incluye `T.tactics`: los dos pares deben tener el mismo
    `tactics.json`.
  - `buildMatch` → `matchSetup` → `createMatch` copia todo a `state.tac`,
    `state.duty`, el orden de los jugadores por alineación y `aux.offRule`.
- **Cambio a mitad de partido** (autoridad del anfitrión).
  - **El invitado** manda `{ t: 'tac', seq, team: 1, form?, tac:[24], duty:[11] }`.
    El anfitrión:
    - comprueba que `team` es el del emisor y que los rangos son válidos;
    - limita a un cambio cada 2 s;
    - lo aplica en el límite de su siguiente tick (`state.tac[1] = …`;
      si cambia la formación, también los roles de las posiciones, como
      en `initMatch`);
    - emite `tactic`;
    - llama a `sendKeyframe()` enseguida.
  - **El anfitrión** se lo aplica a sí mismo igual.
  - El invitado ve "PENDING" hasta que el FULL trae su `tac`. Cada cambio
    pesa unos 150 B, una sola vez.
  - La predicción del invitado solo simula a su jugador; los compañeros
    IA se interpolan, así que no hay saltos visibles.
- **FULL v5** (`codec.js`, `FULL_VERSION` 5):
  - los atributos pasan a **u8 × 10 por jugador**, en lugar de 5 × f64:
    22 × (10 − 40) = **−660 B**;
  - + `tac` 2 × 24 u8 + `duty` 2 × 11 u8 = **+70 B**;
  - + 12 claves nuevas de `AUX_KEYS` en f64 = **+96 B**;
  - total ≈ **−490 B**: el FULL pasa de unos 2.7 KB a unos 2.2 KB, a 2 Hz;
  - el SNAPSHOT no cambia (215 B).
- **Repeticiones** (`replay.js`): guarda estados, así que `copyInto` debe
  copiar `tac` y `duty` (U5-game, en `state.js`).

---

## 9. Contrato GAME/FRONT

### 9.1 Ficheros nuevos o con cambios

| Fichero | Dueño | Contenido |
|---|---|---|
| `data/tactics.json` | game | §1.4: ejes, roles, 10 presets, bandas, perfil, reglas de auto |
| `src/game/tactics.js` | game | Funciones de §9.3. Puro y sin DOM; lo usan el menú y la simulación |
| `data/tuning/ai.json` | game | Claves nuevas con su valor neutro (§3.2), sección `offside` {holdMargin_m 0.8, posErr_m 0.25, visionTol_m 0.12, switchVision 0}, `utility.keepPerDribble` 0.02, `utility.pLPerHeading` 0.03 |
| `data/tuning/gameplay.json` | game | `player.stamina` (§5.2, `enabled` true); `offside` {tolerance_m 0.3}; `header` usa `heading` (§5.1) |
| `data/teams.json` | game (herramienta) | 5 atributos nuevos por jugador |
| `tools/teams/gen-attrs.mjs` | game | §5.5 |
| `tools/qa/tactics-metrics.mjs` | game | §10 |
| `src/game/menus.js`, `hud.js`, escena | front | §7 |
| `src/net/room.js`, `codec.js` | front | §8 |

### 9.2 Estado (`state.js`, game)

| Campo | Detalle |
|---|---|
| `TAC_KEYS` | Exportado, en el orden de `tactics.json.keys` (solo añadir al final) |
| `state.tac` | `[TacRec, TacRec]`, objetos planos de números, estabilizados |
| `state.duty` | `[number[11], number[11]]`, índices en `tactics.json.dutyOrder` |
| `p.attr` | + `endurance`, `positioning`, `vision`, `heading`, `dribbling` (en `DEFAULT_ATTR`, en `copyInto` y en el hash) |
| `AUX_KEYS` | Se añaden al final, en este orden: `lossT0`, `lossT1`, `adj0`, `adj1`, `adjT0`, `adjT1`, `offRule`, `offMask`, `offTeam`, `offBy`, `offs0`, `offs1` |
| `aux.lossT{t}` | Tick de la última pérdida de la bola del equipo t (−1e6 = nunca). Lo escribe `actions.possession` y `stealWin` cuando el dueño cambia de equipo |
| `EVENT_KINDS` | Se añaden `'offside'` y `'tactic'` |
| `createMatch(setup)` | Lee `setup.tactics[t]` (TacRec o null → el de EQUILIBRADO), `setup.duties[t]`, `setup.lineups[t]` (11 dorsales por posición; null → `startersOf`) y `setup.offside` (→ `aux.offRule`) |
| `hashState` | Hashea `tac` y `duty` detrás de `form`. Se vuelven a grabar `GOLDEN_HASH_600` y `GOLDEN_AI_3600`, con el motivo |

### 9.3 `src/game/tactics.js` (exportaciones)

```js
attachTactics(T, json)                       // T.tactics = validated json (like attachFormations); throws on bad maps
presetList(T) → [{ id, name, desc, index }]
getPreset(T, idOrIndex) → { rec: TacRec, duty: dutyByTag, formation }
makeTacRec(T, presetIdOrIndex, overrides?) → TacRec       // overrides: { axis: level }
dutiesFor(T, formationName, presetDutyByTag?) → number[11]
validateTac(T, rec, duty) → boolean                       // ranges, groups (net + localStorage)
encodeTac(rec) / decodeTac(arr) → number[24] / TacRec      // net 'pick'/'tac', localStorage
buildAiView(T, rec, duty, band, pitchScale, formation) → { ai, dutyFx }   // sim; rare, may allocate
tacSig(state, t) → u32
gameStateBand(T, state, t) → { band, mods }               // pure; hysteresis reads aux.adj/adjT
applyBand(T, rec, band, mods) → TacRec                    // clamped level deltas
leagueNorms(T, teamsJson) → { mu, sd }                    // cached per teams object
teamProfile(team, lineup, formation, T) → { line, press, poss, low, counter, aerial, cbPace, avgEndurance, fwPace, limits }
roleSuitability(player, dutyId, T) → 0..100
tacticFit(T, profile, rec) → { fit, limit: { num, short, attr, v, index } }
autoTactic(T, team, opp, { difficulty, seed, oppTac?, norms }) → { rec, duty, formation, why }
defaultLineup(team, formation, T, { bySuitability }) → number[11]
attrUnits(T, key, value) → string                         // "9.5 M/S", "REACH 2.6 M", "AIM ±2.4°"
```

### 9.4 Funciones existentes que cambian (game)

| Función | Cambio |
|---|---|
| `teams.matchSetup(teamsJson, o)` | Acepta `o.tactics`, `o.duties`, `o.lineups`, `o.offside`; si `o.auto[t]` y no hay táctica → `autoTactic` |
| `sim.createSim` / `syncPitch` | Crean y refrescan `ctx.AIt` y `ctx.dutyFx` |
| `rules.js` | `offsideSnapshot`, `offsideCheck`, `adjustTick` |
| Escena | Nueva acción `setTactic(team, { rec, duty, form })` → la escena la aplica entre dos pasos de la simulación (offline) o la manda al anfitrión (online). Front llama; game da `applyTacticChange(T, state, team, change)`, que también reasigna los roles de las posiciones si cambia la formación |

### 9.5 Eventos

| Evento | Campos | Lo usa |
|---|---|---|
| `offside` | `{ by, team, x, y }` | HUD (cartel), audio (silbato), `fun.mjs` y `tactics-metrics` |
| `tactic` | `{ team, band, why: 'band' \| 'user' }` | HUD (rótulo) |

---

## 10. Plan de medida

### 10.1 Herramienta `tools/qa/tactics-metrics.mjs` (U5-game)

```
node tools/qa/tactics-metrics.mjs --n 40 --preset all --vs equilibrado [--offside on|off] [--pitch large]
node tools/qa/tactics-metrics.mjs --auto            # tabla de asignación de los 24 equipos + índices
node tools/qa/tactics-metrics.mjs --bands --n 60    # efecto de los ajustes por marcador
node tools/qa/tactics-metrics.mjs --attr vision --n 30   # sonda de un atributo (todo el equipo a 9 frente a 1)
```

- Partidos CPU contra CPU, con `pairFor` de `fun.mjs`.
- El preset que se prueba juega de local en los partidos pares y de
  visitante en los impares, con las mismas semillas que la base
  (EQUILIBRADO contra EQUILIBRADO). Así la calidad de los equipos se
  cancela.
- **Salida:** `docs/tracking/rounds/U5/tactics-metrics.md` y `.json`.
- Reutiliza el bucle de eventos de `fun.mjs runFunMatch` (con un gancho
  por tick).

### 10.2 Métricas (por equipo, solo en juego)

| Métrica | Definición |
|---|---|
| Altura de la línea | Profundidad media de los DF desde su portería cuando **el rival** tiene la bola (m y % del largo), también por tercio en el que está la bola |
| Longitud del equipo | Profundidad máxima − mínima de los jugadores de campo, sin balón |
| Anchura | x máxima − mínima de los jugadores de campo, sin balón y con balón |
| PPDA | Pases del rival (`pass`/`lob`) hechos en su 60 % del campo ÷ acciones defensivas propias en esa misma zona (eventos `tackle` + `foul` del equipo + recuperaciones de la bola: cambio de dueño hacia el equipo) |
| Recuperaciones por tercio | Cambio de dueño hacia el equipo, por tercio relativo a ese equipo. "Altas" = a ≤ 56 m de la portería rival (≈ 40 m reales) |
| Recuperaciones tras perder | Recuperaciones en los 5 s siguientes a una pérdida |
| Posesión | % del tiempo de juego con la bola, de `fun.mjs possT` |
| Pases | Pases por minuto de posesión, longitud media de los completados, % de balones largos (≥ 30 m), cambios de orientación, centros |
| Fueras de juego | Cometidos y provocados (`aux.offs`) |
| Ataque | Goles a favor y en contra, tiros a favor y en contra (y % de tiros desde > 18 m), mediana de segundos de recuperación a tiro |
| Faltas y tarjetas | Faltas, amarillas, rojas |
| Esfuerzo | `stamina` media a los 90' (de campo), % del tiempo esprintando |
| Profundidad de los FW sin balón | Para comprobar `fwHold` |
| Jugadores detrás de la bola con balón | Para comprobar `rest` |
| Coste | Milisegundos de IA por tick (`--profile`) |

### 10.3 Base medida hoy (D-U5-design-12)

Medida con una sonda equivalente: 10 partidos, LARGE, `normal`, sin
fuera de juego, sin fatiga.

| Métrica | Valor |
|---|---|
| Línea | **35.2 m** (24.0 % del largo de 146.6 m) |
| Línea según el tercio de la bola (propio / medio / rival) | 13.4 / 35.8 / 69.9 m |
| Longitud del equipo | 48.5 m |
| Anchura sin balón | 61.6 m |
| PPDA (nuestra definición) | 4.27 |
| Recuperaciones por partido según el tercio del que recupera (propio / medio / ataque) | 15.6 / 24.6 / 5.5 |
| % del tiempo esprintando (> 85 % de la velocidad máxima) | 30 % |

La PPDA está muy por debajo de la del fútbol real (6–17) porque la IA de
hoy persigue al portador por todo el campo. Por eso los umbrales son
**relativos** a la base y no a cifras reales.

### 10.4 Umbrales de aceptación

Partidos de cada preset contra EQUILIBRADO, frente a la base con las
mismas semillas: N = 40, LARGE, `normal`, fuera de juego ON, fatiga ON.

| Preset | Debe cumplir |
|---|---|
| PRESION ALTA | línea ≥ +6 m · PPDA ≤ 0.8× · recuperaciones altas ≥ 1.3× · stamina a los 90' ≤ −0.05 |
| ASFIXIA (en `hard`) | PPDA ≤ 0.65× · recuperaciones altas ≥ 1.6× · faltas ≤ 1.6× y ≤ 6.5 por partido · stamina ≤ −0.10 |
| BLOQUE MEDIO | PPDA ≥ 1.2× · línea entre −2 y −8 m · longitud ≤ −4 m |
| BLOQUE BAJO Y CONTRA | línea ≤ −10 m · PPDA ≥ 1.5× · % de recuperaciones en el tercio propio ≥ +10 pp · posesión ≤ 47 % |
| CERROJO | línea ≤ −14 m · longitud ≤ −8 m · % de tiros en contra desde > 18 m ≥ +10 pp |
| POSESION | posesión ≥ 54 % · longitud media de pase ≤ 0.9× · % de balones largos ≤ 0.6× · pases ≥ 1.2× |
| JUEGO DIRECTO | longitud media de pase ≥ 1.15× · % de balones largos ≥ 1.5× · posesión ≤ 48 % |
| CONTRAGOLPE | profundidad de los FW sin balón ≥ +8 m · línea ≤ −5 m · mediana de recuperación a tiro ≤ 0.8× · posesión ≤ 48 % |
| ATAQUE TOTAL | tiros ≥ 1.2× · tiros en contra ≥ 1.1× (el riesgo se ve) · línea ≥ +8 m |
| Con lineMode TRAP (PRESION ALTA, ASFIXIA) | fueras de juego provocados ≥ 1.5× los de la base |
| `rest` = 2 / 5 | jugadores detrás de la bola con balón 2 ± 0.6 / 5 ± 0.6 |

**Globales:**

- **Rango de cada emparejamiento** (cada preset contra EQUILIBRADO): 1.6–3.6
  goles por partido; ≤ 6.5 faltas; ningún atasco de más de 8 s; IA ≤ 1.15×
  milisegundos por tick.
- **Ningún preset domina.** Contra EQUILIBRADO, cada preset gana entre el
  30 y el 70 % de los puntos en 40 partidos. Al menos 2 presets quedan por
  debajo del 50 %.
- **EQUILIBRADO contra EQUILIBRADO**, con fuera de juego, fatiga y los
  atributos nuevos: `node tools/qa/fun.mjs --n 100` → **el filtro de
  diversión de §3.6 PASA** (goles, tiempo por tiro, porcentaje de paradas,
  tiempos muertos). Fueras de juego: 0.8–4 por partido. Tiempo muerto
  mediano ≤ base + 0.3 s.
- **Identidad:** `tests/tactics.test.mjs`. `buildAiView(EQUILIBRADO, roles
  por defecto, banda 0)` debe dar, para cada clave existente de `ai.json`,
  el mismo valor, y todos los `dutyFx` neutros.
- **Sondas de atributos** (`--attr`): todo el equipo a 9 frente a todo a
  1, el resto igual, 30 partidos:

| Atributo | Debe cumplir |
|---|---|
| vision | precisión de pase de la CPU +5 pp; fueras de juego cometidos −30 % |
| heading | cabezazos ganados en disputa ≥ 65 % |
| dribbling | pérdidas por robo por minuto de posesión −25 % |
| positioning | (DF) fueras de juego provocados con TRAP +50 %; (FW) cometidos −40 % |
| endurance | stamina a los 90' +0.25 |

- **Asignación automática:** `--auto`, al menos 5 presets distintos entre
  los 24 equipos y ninguno en más de 8.
- **Bandas:** un equipo que gana desde el minuto 65 baja la línea ≥ 4 m;
  uno que pierde desde el 60 tira ≥ +15 %.
- **Regresión:** `node --test` todo en verde, salvo los TODO conocidos;
  escena de referencia idéntica byte a byte; asignación de memoria de la
  simulación ≤ base + 0.5 kB por fotograma (la vista se reconstruye pocas
  veces); `tests/sim-cold-alloc` igual.

### 10.4b Cambios de medida en U5c

- `tactics-metrics` aplica por fin los **roles del preset** (`dutiesFor` del
  preset sobre la formación): hasta U5b pasaba `{ etiqueta: rol }` a
  `matchSetup`, que solo acepta índices, y todos los presets jugaban con los
  roles por defecto. Con los roles reales POSESION sacaba 16–18 % de los
  puntos (REG como vigilancia dejaba un solo central atrás).
- **Compacidad = hueco DF–banda de medios**: media de los medios sin el más
  cercano al balón (el que sale a presionar) menos la línea defensiva, con la
  bola en el tercio central. Objetivo BLOQUE MEDIO y BLOQUE BAJO: ≤ 21 m y
  ≥ 4 m menos que la base. Justificación: un bloque compacto real deja 10–15 m
  entre líneas; el campo LARGE mide 146.6 m (×1.4 de 105 m), luego 15 m reales
  ≈ 21 m aquí. Sustituye al "≤ base + 4 m" de U5b, que aprobaba un bloque
  partido. El hueco medio con todos los medios se sigue publicando.
- **Fueras de juego**: objetivo 1–3 por partido en EQUILIBRADO contra
  EQUILIBRADO (§10.4 decía 0.8–4).
- `--jobs N` reparte los partidos en N hilos (mismos números que en serie);
  `--seed0` cambia el juego de semillas.

### 10.5 Tests nuevos

| Test | Dueño | Qué comprueba |
|---|---|---|
| `tests/tactics.test.mjs` | game | Identidad; validación de mapas (cada clave existe); `encodeTac`/`decodeTac`; `autoTactic` determinista; `roleSuitability`; `teamProfile` con un equipo construido a mano; bandas con histéresis (secuencias de marcador y minuto) |
| `tests/u5-offside.test.mjs` | game | Los 11 casos de §4.1 |
| `tests/u5-attrs.test.mjs` | game | `createMatch` copia y redondea los 10 atributos; fatiga (drenaje con un patrón de velocidad fijo, igual a 50 y a 300 s de partido); `gen-attrs --check` |
| `tests/u5-front.test.mjs` | front | Navegación SQUAD/TACTIC con teclado, mando y táctil; intercambio de jugadores; PERSONAL; persistencia; pausa → TACTIC; migración de `OPTIONS_VERSION` 3 |
| `tests/u5-net.test.mjs` | front | FULL v5 ida y vuelta exacta; `pick` → config; `tac` a mitad de partido aplicado en el anfitrión y visto por el invitado tras el FULL; rechazo de rangos o equipo equivocados; límite de 1 cada 2 s |

---

## 11. Riesgos

| Riesgo | Mitigación |
|---|---|
| Refactor `ctx.AI` → `ctx.AIt[t]` con cientos de lecturas; desoptimizaciones | Vista con la misma forma (las claves existen en `ai.json`); el test de identidad; las sondas `alloc-probe` y `sim-cold-alloc` antes y después |
| La fatiga y los atributos nuevos cambian el balance de `fun` (goles, paradas) | Medir pronto, después del P0. Se pueden ajustar las magnitudes (`minSpeedMul`, `keepPerDribble`…), no apagarlas |
| El fuera de juego frena el juego (más tiempos muertos) | Objetivo 0.8–4 por partido; las reanudaciones rápidas valen también para este tiro libre |
| Un preset demasiado fuerte (ASFIXIA, o PRESION ALTA con faltas) | Umbral de "ningún preset domina"; ASFIXIA solo en `hard` |
| Mucho trabajo para una ronda | Prioridades de §0.3; los extras están marcados; el editor completo es solo diseño |
| Online: cambios del invitado con 300 ms de RTT | Autoridad del anfitrión + FULL inmediato; el cambio no es urgente (no es una acción del jugador) |
