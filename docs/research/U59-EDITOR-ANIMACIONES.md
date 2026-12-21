# U59 — Editor de animaciones (`?scene=poses`) (2026-12-21)

Rama `claude/practical-archimedes-9w8a1q`. **No** está desplegado.

## Qué ha cambiado
- **Centro:** el fotograma en 3D, grande.
  - Arrastra para girar el mundo; la rueda hace zoom; doble clic o ⟲ VISTA vuelve a la vista inicial.
  - El suelo tiene una rejilla de 1 m, así que se ve cuánto se mueve el jugador.
- **Esquina superior derecha:** el pixel art **real** del juego (el mismo pipeline que el partido), grande.
  - El zoom es automático, de ×2 a ×10, o fijo en AJUSTES → Vista.
- **Abajo:**
  - ▶ / ❚❚ (o la barra espaciadora);
  - ◀ fotograma / fotograma ▶ (o las flechas);
  - una barra para ir a cualquier momento;
  - velocidad 0,1×–1× y bucle.
- **Derecha, FOTOGRAMAS (tecla F):** la hoja de 8 orientaciones × claves. **Empieza escondida.**
  - Clic: va a ese fotograma.
  - Ctrl/⌘-clic: añade el fotograma a la selección.
  - Mayús-clic: selecciona un rango en la fila.
  - También puedes activar «selección múltiple».
- **Pestaña NOTAS:**
  - elige las partes (cabeza, brazos, giro / desplazamiento, ritmo…), escribe qué mejorar y pulsa **ANOTAR**;
  - la nota guarda los fotogramas seleccionados (o el que está en pantalla), una tira con su pixel art y una
    imagen del 3D;
  - **✎ DIBUJAR** marca sobre el 3D (mientras dibujas, el 3D no gira) y el dibujo va con la nota;
  - **EXPORTAR NOTAS** te da un JSON para enviármelo;
  - el «caso de defecto» de un fotograma exacto sigue igual que antes.
- **Pestaña FORMAS:** deslizadores del modelo v2:
  - grosor del tronco y de las extremidades;
  - largo del tronco, cuello, piernas y brazos, y ancho de hombros y cadera;
  - grosor de cada parte: cabeza, cuello, pecho, hombros, brazo, antebrazo, manos, pantalón, muslo, gemelo y
    botas.

  Los cambios se ven al momento en el 3D y en el pixel art. **Solo afectan al editor.** COPIAR CAMBIOS o
  EXPORTAR NOTAS me dan los números para aplicarlos a `data/model/body-v2.json`.

## Por qué la ruleta no se apreciaba
El clip de la ruleta solo mueve brazos y piernas. El **giro de 360°** y el paso lateral de 1,8 m los añade el
partido (`game/skills.js`), que rota y desplaza al jugador entero en 0,6 s. El editor antiguo enseñaba solo el
clip, así que la ruleta parecía un trote.

Ahora la casilla **«movimiento de partido»** (activa por defecto) reproduce ese giro y ese desplazamiento con el
**mismo código del juego** (`src/scenes/pose-motion.js`). Cubre los clips marcados con ⟳:
- ruleta, bicicleta y recorte, en las dos direcciones;
- arrastre y autopase;
- entrada, en las dos direcciones.

En el editor:
- el 3D gira y avanza sobre el césped, con una línea amarilla para su recorrido y una blanca discontinua para
  el balón;
- el pixel art pasa por las 8 orientaciones con la misma histéresis del partido.

Medido con el código del juego:

| Movimiento | Duración | Desplazamiento | Giro |
|---|---|---|---|
| Ruleta | 0,6 s | 1,8 m | 360° |
| Recorte | 0,4 s | 2,5 m | 68° |
| Arrastre | 0,45 s | 0,3 m (hacia atrás) | 180° |
| Entrada, desde parado | 1,1 s (0,65 s deslizando + 0,45 s en el suelo) | 6,5 m | — |

El autopase es una aproximación: en el partido lo mueve el motor normal, no un guion.

Capturas: `docs/tracking/rounds/U59/`
- `movimiento-skill_roulette.png`: la ruleta en 5 momentos;
- `movimiento-slide.png`;
- `editor-notas-fotogramas.png`;
- `editor-formas.png`.

## Pendiente
- Movimiento de partido para la estirada del portero y para la caída del jugador derribado. Las dos tienen su
  propio desplazamiento en el partido y aún no se reproducen.
- Aplicar al juego las formas que elijas, cuando me envíes los números.

## Tests
- Nuevo `tests/u59-pose-editor.test.mjs` (5 tests), listado en `nb.txt`:
  - la ruleta gira 360° y avanza exactamente `side_m` en la dirección de `drift_deg`;
  - el recorrido de recorte, arrastre, bicicleta, autopase y entrada;
  - las notas: exportar e importar, y recorte de imágenes si el almacenamiento se llena;
  - las formas: un modelo que compila;
  - una sesión real en el navegador.
- `tests/browser-poses.test.mjs` adaptado a la nueva distribución (la hoja en el panel, el caso de defecto en
  NOTAS).
