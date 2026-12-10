# Soccer United · Copa Internacional

Juego de fútbol retro con vista cenital, hecho en HTML5 Canvas y JavaScript sin dependencias.
Incluye el modo **Copa Internacional**, inspirado en el de los juegos de fútbol de mediados de los 2000.

## Cómo jugar

Abre `index.html` en un navegador; no hace falta servidor ni instalar nada.
También puedes servir la carpeta con cualquier servidor estático, por ejemplo `python3 -m http.server`.

## Copa Internacional

1. **Elige selección.** Hay 53 selecciones de la época (Europa, Sudamérica, Norte y Centroamérica, África y Asia‑Oceanía), y también puedes pulsar **🎲 Al azar**.
2. **Sorteo.** Se juntan 32 selecciones y se reparten en 8 grupos de 4 mediante bombos según su nivel, con límites por confederación: como mucho 2 europeas por grupo y 1 de cada otra confederación.
   Si eliges una selección que no está entre las 32 por defecto, sustituye a la más débil de su confederación.
3. **Fase de grupos.** Cada selección juega 3 partidos. Victoria 3 puntos, empate 1.
   Los desempates van por diferencia de goles, goles a favor y enfrentamiento directo. Pasan los dos primeros de cada grupo.
4. **Eliminatorias a partido único.** Octavos (1ºA‑2ºB, 1ºC‑2ºD…), cuartos, semifinales y final.
   Si hay empate se juega una prórroga de 2×15 minutos y, si sigue igual, tanda de penaltis jugable.

Cada partido se puede **jugar** o **simular**. Los partidos de las demás selecciones se simulan teniendo en cuenta la fuerza de cada equipo.
El centro de la copa muestra las clasificaciones, los resultados, el cuadro final, los goleadores y tu campaña.
La copa se guarda sola en el navegador (`localStorage`).

Antes de cada partido puedes cambiar la **formación** (4‑4‑2, 4‑3‑3, 3‑5‑2, 4‑5‑1, 4‑2‑3‑1 o 4‑3‑1‑2) e intercambiar titulares y suplentes.

## Controles

| Tecla | Con balón | Sin balón |
|---|---|---|
| Flechas / WASD | Mover | Mover |
| X | Pase corto | Presionar (mantener) y entrada |
| Z | Disparo (mantén para cargar potencia; la dirección elige el palo) | Entrada deslizante |
| C | Pase largo / centro | Cambiar de jugador |
| Espacio / Q | — | Cambiar de jugador |
| Mayús | Sprint | Sprint |
| Esc / P | Pausa (permite simular el resto del partido) | |

- Si pulsas Z o X justo antes de que te llegue un centro, rematas de primeras o de cabeza.
- En los penaltis, elige la dirección y suelta Z. Cuando eres portero, mantén ← o → en el momento del tiro para lanzarte.
- Funciona con mando (A pase · X disparo · B pase largo · Y/LB cambiar · RB/RT sprint) y tiene controles táctiles en móvil.

Hay cinco niveles de dificultad (Principiante, Amateur, Profesional, Top Player y Superestrella) y la duración del partido va de 3 a 15 minutos.

## Selecciones y jugadores

Las plantillas imitan las selecciones de alrededor de 2005. **Los nombres de los jugadores están alterados a propósito**, al estilo de los juegos de la época (p. ej. «I. Casiyas», «Ronaldiño», «T. Henri»).
Sus atributos sí intentan reflejar el nivel real de cada jugador en ese momento: velocidad, tiro, pase, regate, defensa, resistencia y portero.
Esos atributos influyen directamente en el partido:

- **Velocidad:** velocidad punta y aceleración.
- **Tiro:** potencia y precisión de los disparos.
- **Pase:** precisión de los pases.
- **Regate:** control del balón y resistencia a las entradas.
- **Defensa:** éxito en las entradas.
- **Resistencia:** cansancio a lo largo del partido.
- **Portero:** reflejos, alcance de la estirada y capacidad de blocar.

## Estructura

```
index.html            pantallas del juego
css/style.css         estilos
js/core.js            utilidades, formaciones y valoraciones de equipo
js/data/*.js          selecciones y jugadores
js/tournament.js      sorteo, calendario, clasificaciones, simulación y eliminatorias
js/match/engine.js    motor del partido: física, reglas, IA, porteros, balón parado y penaltis
js/match/render.js    dibujo pixel-art: campo, sprites, cámara, marcador y radar
js/match/input.js     teclado, mando y controles táctiles
js/audio.js           efectos de sonido sintetizados (Web Audio)
js/flags.js           banderas simplificadas en SVG
js/ui.js              pantallas y flujo de la copa
```

Simplificaciones respecto a un simulador completo: no hay fuera de juego, tarjetas ni cambios durante el partido.
