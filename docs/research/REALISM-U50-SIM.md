# U50 — penaltis y qué para el portero (R25)

Elección del dueño: «P59 A y P60 A».
- P59 A: medir qué faltas provocan los penaltis y bajar la que sobre.
- P60 A: medir qué tiros para el portero, sin tocarlo todavía.

Datos: `docs/tracking/rounds/U50/realism-sim.md/.json` (120 partidos CPU contra CPU, 2 × 45 min reales)
y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 40 partidos de 2 × 45 min (semilla 501).

## P59 A: de dónde salen los penaltis
U49 daba 0,67 penaltis por partido y 0,52 goles de penalti; en el fútbol real son ~0,28 penaltis.

Penaltis por partido según el tipo de falta (40 partidos de 90 minutos):

| Falta | Antes | Después |
|---|---|---|
| Portero que sale a robar, o robo de un defensor dentro del área | 0,20 | **0,025** |
| Duelo aéreo (se sube encima del rival al cabecear) | 0,125 | **0,05** |
| Carga o agarrón | 0,075 | 0,10 |
| Entrada deslizante | 0,075 | 0,075 |
| **Total** | 0,475 | **0,25** |

**Cambio (solo SIMULACIÓN):**
- probabilidad de falta en un duelo aéreo en el área: de 1 % a 0,4 %;
- probabilidad de falta en un robo de un defensor dentro del área: de 2 % a 1 %;
- probabilidad de falta cuando el portero sale a robar: de 8 % a 4 %;
- son los mismos sorteos aleatorios, así que ARCADE no cambia.

## P60 A: qué tiros para el portero (solo medida)
Datos de U49 (120 partidos): de cada tipo de tiro a puerta, qué parte para el portero. Las velocidades son las de cada tiro en la sonda.

| Tiro a puerta (por partido) | Veces | Parados | Real (aprox.) |
|---|---|---|---|
| Cabezazo a la esquina, a menos de 11 m, portero a 3 m o más | 2,1 | **81 %** | ~55–65 % |
| Otros cabezazos (más centrados o más lejanos) | 2,5 | **85–98 %** | ~70 % |
| Tiro con el pie a la esquina desde 11 m o más | 2,2 | **84 %** | ~70–75 % |
| Tiro con el pie a la esquina desde menos de 11 m | 1,4 | 28 % | ~30–40 % |

- El portero para demasiado:
  - los **cabezazos**, que van a unos 17 m/s, más lentos que un tiro;
  - los **tiros lejanos a la esquina**.
- Los tiros cercanos están bien.
- En casi todas las paradas, el portero ya iba corriendo cuando le tiraron. Llega a la trayectoria antes de tirarse.

## SIMULACIÓN, partido de 90 minutos reales (120 partidos)
| Medida | U49 | U50 | Real |
|---|---|---|---|
| Penaltis | 0,67 | **0,41** | ~0,28 |
| Goles de penalti | 0,52 | **0,32** | ~0,25 |
| Proporción de goles a balón parado | 0,34 | **0,279** | 0,15–0,30 |
| Goles | 2,79 | 2,66 | 2,6–2,9 |
| Goles por intento | 0,102 | 0,097 | 0,09–0,13 |
| Intentos | 26,0 | 26,0 | 25–30 |
| Tiros a puerta por intento | 0,378 | 0,366 | 0,30–0,40 |
| Paradas por tiro a puerta | 0,767 | 0,772 | 0,65–0,75 |
| Córneres | 8,9 | 8,7 | 9,5–10,6 |
| Faltas por amarilla | 8,7 | 8,9 | 4,5–7,5 |

- **Puerta de realismo: 5/8.**
  - Entra de nuevo la proporción de goles a balón parado.
  - Siguen fuera las paradas, las faltas por amarilla y los goles al final del partido (105 frente a 111).
- Los goles quedan en la parte baja de la banda real.

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios.

## Siguiente (U51), opciones
- **P61, paradas (0,77), con los datos de P60:**
  - A: en SIMULACIÓN, el portero tarda algo más en reaccionar ante un cabezazo y llega peor a los tiros lejanos colocados en la esquina. Objetivo: paradas por tiro a puerta ~0,72; los goles subirían un poco, hacia 2,8.
  - B: esperar.
- **P62, córneres (8,7, por debajo de la banda):**
  - A: medir de dónde salen los córneres ahora (tiros parados a córner, despejes, desvíos) y ajustar.
  - B: esperar.
