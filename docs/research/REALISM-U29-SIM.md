# U29 — defensa, tarjetas y puntería en SIMULACIÓN (R4)

Elección del dueño: «Lo recomendado U29» = P10 A, P11 A, P12 B (docs/research/REALISM-U28-SIM.md).
Datos: `docs/tracking/rounds/U29/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).

## Primero medir: de dónde salen los goles
He ampliado la sonda de realismo. Ahora guarda cada remate con su contexto: tipo, distancia, defensor más cercano, rivales en la línea de tiro, si viene de balón parado y si acabó en gol.

Con 32 partidos de 2 × 10 min, antes de U29:
- **Tiros con el pie en jugada:** marcan el 24 % (real ~10 %). Desde 11–16 m, el 26 %.
- **Defensa:** el tirador tiene un rival a 3 m de media, así que la presión existe. Pero más de la mitad de los tiros salen sin ningún cuerpo en la línea de tiro, y esos marcan el 28 %.
- **Córneres:** casi cada córner acaba en remate (real ~1 de cada 3), pero de cabeza se marca poco (7 %).
- **Penaltis:** 3,6 por partido (real ~0,3). La mitad de los robos dentro del área se pitaban penalti, y el 10 % de los cabezazos defensivos con un atacante saltando también.
- **Tarjetas:** casi todas eran amarillas «tácticas». Las de entrada temeraria no salían, porque la severidad se escalaba con el factor que bajé en U27 para tener menos faltas.

**Arreglos de la sonda:**
- Ahora cuenta los penaltis y los tiros con efecto: salen apuntando fuera del palo y se cierran.
- «A puerta» ya no se mide por la dirección al golpear. Es un gol o una parada que el propio juego cuenta en los 4 s siguientes.

## Qué se hizo (todo solo en SIMULACIÓN)
- **P10 A, defensa:**
  - Nuevo rol **BLOQUEO**: si el rival con balón está a menos de 28 m de nuestra portería, el compañero libre más cercano se pone a 2,5 m de él, en la línea hacia la portería.
  - **Duelo aéreo:** con un balón rival en el aire cerca de nuestra área, el defensor que llega a la vez que su par va a por el balón, en lugar de quedarse detrás.
- **P11 A, faltas y tarjetas:**
  - La tarjeta depende de la falta, no de cuántas pita el árbitro (`strictnessSev` 0).
  - Umbral de amarilla temeraria 0,9.
  - Menos agarrones de la CPU (×0,45).
  - El árbitro pita menos contactos ([0,15, 0,2, 0,26]).
  - Penaltis por robo en el área: del 50 % al 10 %. Penaltis por cabezazo: del 10 % al 3 %.
  - Roja por ocasión manifiesta solo a menos de 18 m y con un 40 % de probabilidad de que el árbitro la vea clara (`cards.dogsoP`, nuevo; en ARCADE no existe y no gasta azar).
- **P12 B, puntería:** el error de golpeo de la CPU sube de 3° a 10° de base y de 5° a 10° con presión. Solo en SIMULACIÓN; ARCADE sigue igual.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U28 | U29 | Real |
|---|---|---|---|
| Goles | 11,7 | 9,0 | 2,6–2,9 |
| Intentos | 51 | 58 | 25–30 |
| Goles por intento | 0,22 | 0,15 | 0,09–0,13 |
| A puerta por intento | 0,61 | 0,53 | 0,30–0,40 |
| Paradas sobre tiros a puerta | 0,69 | 0,75 | 0,65–0,75 |
| Intentos bloqueados | ~16 % | 23 % | ~25 % |
| Faltas | 52 | 28 | 21–30 |
| Faltas por amarilla | 11,7 | 5,5 | 4,5–7,5 |
| Amarillas | 4,5 | 5,2 | 3–5 |
| Rojas | 1,45 | 0,58 | ~0,1–0,2 |
| Penaltis | 2,95 | 2,0 | ~0,3 |
| Balón en juego (min) | 62 | 68 | 55–59 |
| Pases | 1266 | 1397 | 850–945 |

- Puerta de realismo: de 1/8 a 3/8. Entran las paradas, las faltas por amarilla y que haya más goles al final.
- **Efecto secundario:** con la mitad de faltas, el juego se para menos. Hay más balón en juego, más pases y más intentos (51 → 58). Los agarrones cortaban ataques; sin ellos, la defensa necesita otras armas.
- Lo que sigue lejos:
  - los tiros lejanos marcan demasiado (16–25 m: 9 %; real ~4 %);
  - siguen saliendo muchos penaltis (2 por 90, casi todos por cargas de pie dentro del área);
  - las rojas (0,58), sobre todo por segunda amarilla y por ocasión manifiesta.

## ARCADE
- Sin cambios en el juego: 1,3 goles por partido, igual que en U28.
- Con la sonda corregida (penaltis, efecto, a puerta real), la puerta vuelve a 6/8.

## Propuestas para U30 (R5), a elegir
- **P13, cuántas veces llega al área en SIMULACIÓN (58 intentos; real 25–30):**
  - A (recomendada): presión y robos en el centro del campo a tiempo real. Los defensores leen antes las líneas de pase, y el equipo que pierde el balón presiona 5 s. Así hay más pérdidas antes del último tercio.
  - B: una CPU atacante más paciente: menos pases hacia delante arriesgados y más circulación.
- **P14, portero contra tiros lejanos y penaltis en SIMULACIÓN:**
  - A (recomendada): el portero se coloca mejor y lee antes los tiros de 16–25 m. Además, menos faltas de carga dentro del área.
  - B: solo los penaltis.
- **P15, rojas:**
  - A: menos segundas amarillas (más margen al ya amonestado).
  - B: dejarlo para después de P13.
