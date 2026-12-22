# Modo mánager — propuestas para darle más profundidad

_2026-12-22. Propuesta para decidir con el dueño. No hay nada programado todavía. Las cifras de juego son puntos de partida: habría que ajustarlas simulando temporadas._

## Qué falla hoy
1. **El dinero se acumula y no sirve para nada.** Simulando 5 temporadas sin fichar, el saldo del Barcelona pasa de 3,7 a 37 M, el del Liverpool de 3 a 29 M y el del Coventry de 0,5 a 4,5 M.
2. **TV y publicidad son cifras fijas.** Dependen del prestigio y la división; el jugador no decide nada.
3. **La reputación del club no cambia nunca.** Ganar cinco ligas no trae más público, patrocinio ni mejores jugadores.
4. **Todo se sabe de todos.** Nivel y potencial exactos de cualquier jugador, así que un ojeador no aportaría nada.
5. **Entre partidos hay poco que decidir** una vez hecha la plantilla.

## Bases (hacen falta antes que el resto)
- **Reputación viva**: sube o baja al final de temporada según posición frente a lo esperado, títulos y ascensos. Cambio pequeño (máximo ±1 por temporada). Afecta a público, patrocinio, TV, salarios y a quién quiere venir. También para los clubes de la CPU.
- **Equilibrio económico**: los sistemas nuevos tienen que dar en qué gastar, no solo más ingresos. Objetivo: que un club grande bien llevado no acumule más de una temporada de ingresos.

## A. Dinero
### A1. Patrocinios
- **Camiseta**: 3 ofertas cada verano de marcas inventadas. Una segura (fijo alto), una por objetivos (fijo bajo y prima por puesto) y una larga (3 años, menos al año, prima de firma).
- **Marca de la ropa**: contrato de varios años, con pago según la reputación.
- **Vallas**: tres espacios que se venden por temporada o por media temporada. Esperar puede dar mejor precio si vas arriba, o peor si vas mal.
- Las vallas y la marca de la camiseta se pueden ver en el partido (marcas inventadas).
### A2. Derechos de TV
- Elegir cada verano: **reparto de la liga** (fijo) o **por partido televisado** (depende de la posición, el rival y los derbis).
- Aviso de "PARTIDO TELEVISADO": más TV y menos taquilla ese día.
- Evento histórico hacia 1992: el dinero de la TV crece, sobre todo en Inglaterra. Encaja en `events.js`.
### A3. Créditos
- Banco: importe máximo según ingresos y reputación, plazo de 1, 3 o 5 años, cuota por jornada, interés mayor cuanto más debes.
- **Descubierto**: saldo negativo con interés. La directiva pone un plazo.
- **Crisis**: si no se corrige, no se puede fichar y la directiva obliga a vender. Último paso: despido.
- Adelantar la venta de un patrocinio o pagar un fichaje a plazos (50 % ahora, 50 % el año siguiente).
### A4. Precio de la entrada
- Barato, normal o caro, y abonos en verano. Más precio, menos gente; el estadio lleno da ventaja de campo.

## B. Ojeadores
- **Niebla**: de tu club, tu liga y las estrellas conoces el nivel exacto. Del resto se ve un rango (6–8) y el potencial sale como "?".
- **Red de ojeadores**: hasta 3, con nivel y sueldo. Cada uno se manda a un país, a una división o a seguir a un jugador. En 2–4 jornadas entrega un informe que estrecha el rango y recomienda 3 nombres según lo que pidas (posición, edad, precio).
- **Joyas**: un buen ojeador encuentra jóvenes para el filial.
- **Informe del rival**: táctica, jugador peligroso y punto débil antes del partido.
- La CPU no usa la niebla (más simple y sin coste de rendimiento).

## C. Club
- **Estadio**: ampliar gradas (meses de obra y aforo reducido mientras tanto), palcos, césped. Es el gran sitio donde gastar el dinero.
- **Ciudad deportiva y cantera**: niveles 1–5. Mejoran el desarrollo, la recuperación y los juveniles que llegan cada verano.
- **Cuerpo técnico**: segundo entrenador, preparador físico, médico y entrenador de porteros; cada uno con un efecto concreto.

## D. Plantilla
- **Entrenamiento semanal**: intensidad (forma frente a cansancio y lesiones) y plan individual para 3 jugadores.
- **Moral**: minutos, resultados, contrato y promesas. Un jugador descontento pide salir o rinde menos.
- **Cláusulas y primas**: por goles, por ascenso, porcentaje de futura venta.

## E. Competición y carrera
- **Copa nacional y copas europeas** (nombres genéricos). Más partidos, más taquilla y uso de los suplentes. Es lo que más cambia el juego y también lo más grande de hacer.
- **Ofertas de otros clubes** al mánager, y seguir la carrera tras un despido.
- **Prensa**: una pregunta de vez en cuando con efecto en la moral o la directiva.

## Orden propuesto
| Ronda | Contenido | Tamaño | Por qué |
|---|---|---|---|
| 1. Dinero con decisiones | Reputación viva, patrocinios, TV, créditos, precio de entradas y ampliación de estadio | Media | Arregla el dinero sobrante; reutiliza `finance.js`, `board.js` y las pantallas de finanzas |
| 2. Ojeadores | Niebla, red de ojeadores, informes y joyas para el filial | Media | Cambia cómo se ficha; aprovecha mercado y filial |
| 3. Club y plantilla | Cuerpo técnico, ciudad deportiva, entrenamiento y moral | Media-grande | Decisiones entre partidos |
| 4. Copas y carrera | Copa nacional, Europa, ofertas al mánager | Grande | Toca calendario, partidos y guardado |

## Reglas para que siga siendo rápido
- Como mucho **una o dos decisiones por jornada**; las grandes, en verano y en enero.
- Todo con un valor automático: "QUE DECIDA LA DIRECTIVA" para quien solo quiera jugar partidos.
- Un único aviso en el HUB por asunto pendiente.
- Marcas, cadenas y bancos inventados.
- Módulos deterministas y aparte (`sponsors.js`, `loans.js`, `scouts.js`), con las partidas guardadas actuales funcionando.
