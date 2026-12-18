Continúa el proyecto Soccer United en la rama main de soymachine/soccer-united.
Lee primero CLAUDE.md, STATUS.md (bloques U16–U18 de regates y U21) y el final
de docs/tracking/CHANGELOG.md. Habla conmigo en español.

Estado actual (v0.7.1 desplegada en https://soccer-united-game.web.app):
partido con regates R1–R3, modo un jugador J1–J3 (offline y online), manager
M0–M4 con normas históricas por temporada (U21), interfaz nueva de 640×360 en
todos los menús (U21). Los controles están en OPCIONES › CONTROLES › HOW TO PLAY.

Ronda U22 — sensaciones del partido (jugabilidad). Es una ronda de
conversación y ajuste: quiero comentar mejoras contigo antes de tocar nada.

Forma de trabajar:
1. Para cada punto de la lista, antes de proponer nada:
   - localiza el código y las claves de data/tuning/*.json que lo gobiernan;
   - mide cómo se comporta hoy con un script de tools/qa/ (partidos sin
     pantalla con jugador humano simulado, como tools/qa/u11-reception.mjs)
     y, si ayuda, con un vídeo o capturas del navegador que tú mires;
   - explícame en dos o tres frases qué pasa y por qué, con números.
2. Propón 1–2 opciones por punto, con lo que cambia para el jugador, el
   riesgo (goles por partido, faltas, la IA de la CPU, determinismo y la red)
   y cuánto cuesta. Espera mi elección antes de implementar.
3. Al implementar: los valores en data/tuning/ (con su _doc); todo lo que
   cambie la simulación debe seguir siendo determinista y pasar
   tests/determinism.test.mjs (si cambia el hash, actualiza el golden y
   explícalo); vuelve a medir y compara antes/después; la puerta de
   diversión (tools/qa/fun*) debe seguir en su banda.
4. Si un cambio es visible para el jugador, actualiza el panel HOW TO PLAY
   (src/game/menus.js HOW / HOW2, que usan también las pantallas nuevas de
   src/game/view/menus-ui/controls.js).

Puntos que quiero comentar (la lista está abierta, añadiré más):

a) Pase al hueco (Y, con barra). Quiero que sea más útil: que el balón vaya
   al espacio por delante del compañero en la dirección de su carrera, con
   velocidad suficiente para que no lo corten, y que el compañero ataque el
   balón de verdad. Hoy: gameplay.json kicks.thruPass (ahead_m [3, 22],
   cone_deg, maxDist_m, fwdW, react_s, v_mps…) y control.js / ai para la
   carrera del receptor. Mide cuántos pases al hueco humanos llegan al
   compañero, se cortan o se pierden por la banda.

b) Control del balón al recibir un pase largo. Ahora rebota casi siempre. Quiero
   que dependa de la destreza de cada jugador: el bueno lo controla (con el
   muslo, el pecho o el pie), el malo lo deja escapar más o menos lejos, en
   vez de un rebote igual para todos. Hoy: actions.js (posesión, hacia la
   línea 1387): el control es de todo o nada. Si la velocidad relativa es
   menor que lerp(trapRelSpeedByAttr_mps [10, 17], regate), más
   trapRcvBonus_mps 9 si es el receptor previsto, lo controla perfecto; si no,
   el balón sigue su física y rebota. La altura máxima es trapMateMaxZ_m 0.85 y
   ownMaxZ_m 0.5. Investiga por qué los balones largos (B, loftPass) rebotan:
   ¿altura, velocidad o los dos? Propón un control con calidad graduada
   (primer toque más o menos largo según regate/visión y la dificultad del
   balón), con animaciones si hacen falta, y que valga igual para la CPU.

c) Barra de carga del disparo: debe llenarse más rápido. Hoy:
   gameplay.json controls.barTime_s 0.55 y barHoldFull_s 0.25 (los comparten
   SHOOT, B y Y). Dime si conviene acelerar solo la del disparo o todas, y
   cómo afecta a la altura y la potencia (kicks.shotBar).

d) (Más puntos que añadiré en la conversación.)

Reglas de siempre: no hagas merge a main ni despliegues sin preguntarme. Haz
los commits en la rama de desarrollo de la sesión. Fallos que ya estaban
antes y que no debes atribuir a tus cambios: knockout "winner after 90" y
match-view "22 figures". Al terminar, escribe la entrada del CHANGELOG, las
decisiones en DECISIONS y el bloque U22 de STATUS.
