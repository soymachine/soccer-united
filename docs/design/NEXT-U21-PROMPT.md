Continúa el proyecto Soccer United en la rama main de soymachine/soccer-united.
Lee primero CLAUDE.md, STATUS.md (bloques U19 y U20), el final de
docs/tracking/CHANGELOG.md, las decisiones D-U20-* de docs/tracking/DECISIONS.md
(sobre todo D-U20-O-5), docs/design/MANAGER-M4.md, y la propuesta de interfaz
docs/design/UI-OVERHAUL-PROPOSALS.md con sus maquetas en docs/design/ui-proposals/
(propA_*.png, widgets.png) y su código en tools/ui-proposals/ (kit.js, prop-a.js).

Estado actual (v0.6.0 desplegada en https://soccer-united-game.web.app):
- Partido, regates R1–R3, modo un jugador J1–J3 (offline y online; falta una
  prueba real con dos ordenadores en redes distintas).
- Manager M0–M4: datos 1990–91 de 5 ligas, temporadas encadenadas con ascensos,
  contratos, finanzas, junta, envejecimiento y cantera; M4 mercado: búsqueda con
  filtros, negociación en dos fases (traspaso y contrato con prima), cesiones,
  CPU que compra, vende y ficha agentes libres, pujas por tus jugadores,
  ventanas de verano e invierno, límite de 3 extranjeros al fichar (británicos e
  irlandeses no cuentan en Inglaterra), presupuestos de la junta, retención de
  derechos antes de Bosman (hasta 1994–95), guardado compacto v3.
- La interfaz es una capa de 320×256 con listas densas manejadas con
  ▲▼◀▶ FIRE/B; toques funcionan, pero no hay hover, tooltips ni arrastrar
  (salvo la pantalla SQUAD de U6).

Ronda U21 — dos bloques:

1. Rediseño de la interfaz: propuesta A «pantalla ancha» con mis añadidos
   (D-U20-O-5):
   - capa de interfaz propia con más resolución (640×360) y su escala; el
     partido y su HUD de 320×256 no cambian;
   - marco fijo: barra superior (club, saldo, presupuestos, ventana de
     fichajes), menú lateral con avisos, barra inferior de ayuda con las teclas
     del dispositivo en uso;
   - elementos modernos en estilo pixel: hover y rueda del ratón, gestor de
     foco (anillo visible para teclado y mando), tooltips, avisos tipo toast,
     ventanas modales de confirmación, barras de scroll, columnas ordenables con
     clic, filtros en etiquetas, arrastrar y soltar;
   - de la propuesta B: menú contextual sobre un jugador (clic derecho o X en el
     mando);
   - de la propuesta C: zonas de soltar y cromos donde aporten (lista de
     seguimiento, soltar un jugador en tu escudo para pujar, banquillo en
     SQUAD) y el diseño compacto 480×270 con pestañas abajo para móvil y tableta;
   - orden: primero la base (capa, entrada, foco, kit de widgets, marco) y luego
     migrar pantallas por bloques: menú del manager y mercado → contratos y
     finanzas → plantilla y táctica → menús generales. Las pantallas no
     migradas deben seguir funcionando durante la transición.
   - Debe funcionar con ratón, teclado, mando y pantalla táctil; mide el
     rendimiento (la capa nueva no debe bajar los fps del partido).

2. Eventos históricos por temporada (manager): una tabla de datos con año y
   efecto que se aplica en NEXT SEASON con una noticia ("NUEVA NORMA: …"):
   - 1991–92: regla UEFA 3+2 (3 extranjeros + 2 asimilados: 5 años en el país);
   - 1992–93: el portero no puede coger con la mano una cesión de un compañero
     (afecta al motor de partido; investiga el coste antes de hacerlo y
     propónmelo si es grande);
   - 3 puntos por victoria: Inglaterra ya; Italia y Francia 1994–95, España y
     Alemania 1995–96;
   - 1995–96: Bosman (los comunitarios dejan de contar como extranjeros, sin
     contrato se van libres; hoy la retención ya termina en 1995 con
     BOSMAN_YEAR en contracts.js — unifícalo con la tabla);
   - hacia 1995: 3 cambios por partido en vez de 2 (comprueba cuántos permite
     hoy el motor).

Pendientes conocidos (no hace falta resolverlos todos en U21, decide y dímelo):
- clubes con 35 jugadores en los datos (Manchester, Nottingham) no pueden
  fichar hasta vender;
- dos registros corregidos de fechas llevan altura y valoración del artículo
  equivocado (decisión mía);
- antes de regenerar los datos completos hay que fijar los ids de jugadores;
- c.mkt.tx se guarda sin compactar (20–48 kB por temporada);
- sin ofertas de empleo tras una destitución (M6).

Reglas de trabajo:
- Trabaja como orquestador: escribe primero un contrato de diseño
  (docs/design/UI-U21.md y, para los eventos, docs/design/MANAGER-EVENTS.md) y
  lanza subagentes en paralelo cuando no choquen; los subagentes dejan su
  changelog y decisiones en docs/tracking/rounds/U21/ y tú los pasas a
  CHANGELOG/DECISIONS/STATUS.
- Enséñame capturas de la base de la interfaz (marco + mercado) antes de migrar
  el resto de pantallas.
- Pruebas con node --test, y Playwright para capturas que mires tú.
- Changelog y decisiones como en las rondas anteriores.
- Commits en la rama de desarrollo de la sesión. Pregúntame antes de pasar a
  main y antes de desplegar (versión 0.7.0). Para desplegar, si no hay sesión
  de Firebase, usa el inicio de sesión de la herramienta de Firebase y pídeme
  el código.
- Fallos que ya estaban antes, no los atribuyas al cambio: knockout "winner
  after 90" y match-view "22 figures".
