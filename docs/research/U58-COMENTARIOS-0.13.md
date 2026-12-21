# U58 — Comentarios del dueño sobre la 0.13.0 (2026-12-21)

Rama `claude/practical-archimedes-9w8a1q`, sobre `main` 0.13.0. **No** está desplegado ni fusionado a `main`.

El modo SIMULACIÓN conserva su calibración: en `gameplay.simulation.overlay`, `foulSeq.runOn_s` vale 0 (la falta
se congela como en U4) y `cards.lastMan_m` vale 0 (sigue con el dogso de U29).

## 1. Falta o balón fuera: 3 s rodando y colocación automática
- **Causa:** en la fase `'out'`, la IA colocaba a todos menos al jugador que controla el humano (`deadPhase` se
  saltaba `p.ctrl >= 0`), así que seguía obedeciendo al stick. En las faltas el balón se frenaba en unos 2 m
  (`deadBallMax_mps` 8, freno 14 m/s²) y todos se quedaban quietos mirando.
- **Cambio:**
  - Durante `'out'`, y también durante `'foul'` / `'sendoff'`, la IA mueve a **todos**, incluido el jugador que
    controlas. Recuperas el control cuando se concede el saque.
  - En las faltas, las posiciones se miden desde el punto de la falta, no desde el balón que sigue rodando. En
    `'out'` se siguen midiendo desde el balón, como en U57.
  - Faltas (`foulSeq.runOn_s` 3): la fase `'foul'` dura al menos 3 s y el balón sigue rodando (tope 12 m/s al
    pitido, freno 4 m/s²). Todos menos el infractor y la víctima se colocan para la falta.
- **Medido** (6 partidos con humano quieto en el equipo 0):

  | | antes | ahora |
  |---|---|---|
  | tu jugador se mueve en `'out'` (media) | 0,1 m | 14,1 m |
  | tu jugador se mueve durante la falta | 0,4 m | 6,1 m |
  | el balón rueda tras el pitido de falta | 1,2 m (máx. 2,2) | 6,9 m (máx. 17,9) |
  | duración de la fase `'foul'` | 2,9 s | 3,3 s |

## 2. Saque de centro de la CPU
- **Causa:** la CPU buscaba un compañero con pase seguro a menos de 25 m. Si no lo encontraba, tocaba **recto
  hacia delante** a 16 m/s, hacia tus jugadores.
- **Cambio:** si no hay pase seguro a 25 m, busca uno más permisivo a 35 m; si tampoco, el compañero más cercano al
  menos 3 m por detrás del balón. Nunca toca a ciegas hacia delante.
- **Medido** (`tools/qa/u58-kickoff.mjs`: 48 saques de la CPU en la primera parte, 16 partidos):

  | | antes | ahora |
  |---|---|---|
  | saque dirigido a un compañero (humano quieto) | 33 / 48 | 48 / 48 |
  | saque dirigido a un compañero (humano presionando) | 36 / 48 | 48 / 48 |
  | balón perdido en 5 s, humano presionando | 23 | 18 |

  De los 18 balones perdidos, 17 los recupera tu propio jugador al presionar: es presión legítima, no una entrega.
  En el navegador (3 partidos, semillas 3, 7 y 11) los saques de la CPU siempre llegan a un compañero. **No he podido
  reproducir «siempre»**: en mis pruebas la entrega ciega pasaba en 1 de cada 4 o 5 saques. Si lo sigues viendo,
  dime contra qué equipo y en qué modo (copa, amistoso, online).

## 3. Roja al último defensor
- Ya existía una roja por ocasión manifiesta, pero solo a menos de 25 m de la portería.
- **Cambio** (`cards.lastMan_m` 60): roja directa si, al cometer la falta, ningún jugador de campo del infractor
  está entre la víctima y su portería (el portero sí puede estar), y la víctima, con el balón o a punto de recibirlo,
  corre hacia la portería (≥ 2 m/s, dentro de 60° del centro de la portería), a menos de 60 m de la línea de gol.
  Dentro del área, una entrada en plancha al balón sigue siendo amarilla más penalti.
- **Medido** (60 partidos IA contra IA, EQUILIBRADO): rojas por partido 0,13 → 0,20, dentro de la banda
  (0,05–0,2).

## 4. Animaciones (fal)
- **Acceso a fal:** comprobado. La clave está guardada en el entorno de la sesión (el proxy la añade; nunca se
  imprime). Gasto de esta ronda: 5 vídeos Kling 2.5 turbo (1,75 $) y 29 poses SAM-3D-Body (0,58 $). Total del
  proyecto: 13,47 $ de 30 $.
- **Vídeos de referencia** (`assets/gen/anim/V14…V18`):
  - entrada (V14): Kling 2.5 hizo una estirada de cabeza, no sirve para la entrada;
  - saque del portero (V15): el saque por encima de la cabeza se ve claro;
  - ruleta (V16): el giro completo con la suela;
  - caída con vueltas (V17): voltereta exagerada, pero la secuencia de levantarse (tumbado → sentado → rodilla → de
    pie) es muy buena;
  - bicicleta (V18): la pierna pasa sobre el balón y la cadera se inclina.
- **Diagnóstico** de los clips, mirando las hojas del visor:
  - entrada: una pose congelada 8 fotogramas, y se levantaba en 1–2;
  - caída con vuelta: igual, se levantaba de golpe;
  - saque del portero: carga muy corta;
  - ruleta y regates: hechos con trozos de carrera, se leían como un trote.
- **Cambios:**
  - **Levantarse:** la secuencia se ha extraído del vídeo V17 con poses reales (SAM-3D-Body, fotogramas 31–58,
    `tools/anim/specs/u58_getup_lift.json`) y se ha injertado en `roll` (8 claves) y en `slide` (7 claves).
  - **Entrada:** el deslizamiento ya no se congela: el tronco se echa atrás, el brazo levantado oscila y el cuerpo se
    asienta y se incorpora al frenar (13 claves en el suelo).
  - **Saque del portero:** brazo estirado muy atrás, más torsión, paso más largo, inclinación hacia delante al
    soltar y brazo cruzado después.
  - **Ruleta, bicicleta, recorte y arrastre:** cuerpo agachado sobre el balón y brazos abiertos. La bicicleta
    añade una inclinación de cadera y hombros hacia el lado del amago.
- Generador: `tools/anim/specs/gen/u58_clips.py` (ejecutar después de `u13_clips.mjs` y `u16_skills.mjs`;
  añadido a `tools/anim/clips.sh`). Los 21 clips pasan `validate.mjs`.
- **Pendiente:** la entrada con los pies por delante necesita otra toma; Kling 2.1 ya la hizo bien en V6. Las
  caídas boca abajo (`fall`) todavía no usan la levantada del vídeo.

## Diversión (60 partidos IA contra IA, EQUILIBRADO)

| | 0.13.0 (misma medida) | U58 |
|---|---|---|
| goles por partido | 0,97 | 0,88 |
| segundos por tiro | 21,9 | 24,6 |
| paradas | 0,76 | 0,77 |
| rojas por partido | 0,13 | 0,20 |

Todo queda dentro de las bandas (goles ≥ 0,7, ≤ 28 s por tiro, paradas ≤ 0,82). La medida de 0.13.0 da aquí 0,97
goles, no los 1,12 del informe U57. Con 60 partidos, la diferencia de 0,09 goles está dentro del ruido.

El test de regresión (partes de 150 s) daba paradas 0,83 con las semillas 1–60. Con las semillas 61–120 y
121–180 da 0,74 y 0,75; sin el rodar de las faltas, 0,80 y 0,71. Sobre 180 partidos: paradas 0,77 frente a 0,76 y
goles 0,90 frente a 1,00. Es ruido de muestreo, así que el test pasa ahora a 120 partidos.

## Tests
- Nuevo `tests/u58-game.test.mjs` (6 tests), listado en `nb.txt`.
- `tools/anim/validate.mjs`: la longitud de `slide` se mide hasta `events.getup`, porque la levantada se ajusta
  aparte a `foulSeq.getup_s`.
