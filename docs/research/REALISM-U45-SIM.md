# U45 — goles de falta (R20)

Elección del dueño: «Lo recomendado U45» = P50 A, P51 B (esperar con paradas e intentos).
Datos: `docs/tracking/rounds/U45/realism-sim.md/.json` (80 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 64 partidos de 2 × 10 min (semilla 401) y 40 de 2 × 45 min (semilla 501).

## P50 A: de dónde salen los goles de falta
Nueva medida en la sonda (`spGoalHow`). Para cada gol de falta o de córner anota:
- la distancia del saque a la portería;
- si es gol directo o el remate número n después del saque;
- de qué tipo fue el primer toque tras el saque.

Resultado con 40 partidos de 90 minutos:

| Qué pasa (por partido) | U44 |
|---|---|
| Goles de falta en total | 0,45 |
| Gol directo de falta | 0,07–0,10 |
| Remates en el área justo después de una falta | 1,25, y un 28 % acaba en gol |
| Defensor más cercano en esos remates | 2,3 m (en juego abierto, 1,8 m) |
| Conversión de los tiros en el área tras una falta | 42 % (en juego abierto, 27 %) |

- El gol directo de falta está en un valor real.
- El exceso viene del **remate libre después del saque**. En una falta cerca del área, los centrocampistas y delanteros del equipo atacante se meten en el área. Los defensores que no forman la barrera se quedan en su sitio de la formación y no marcan a nadie.

**Cambio (solo SIMULACIÓN):**
- en una falta a menos de 40 m de la portería, cada atacante que esté a menos de 20 m de la línea de gol recibe un marcador;
- el marcador es el defensor libre más cercano que no esté en la barrera;
- se coloca 1,6 m por delante del atacante, entre él y el centro de la portería;
- no hay ningún sorteo aleatorio nuevo, así que el modo ARCADE no cambia.

| Variante | Partidos | Goles de falta por partido | Goles en total |
|---|---|---|---|
| U44 | 40 × 90 min | 0,45 | 3,25 |
| marca a 2 m, zona de 16 m | 40 × 90 min | 0,225 | 2,93 |
| **marca a 1,6 m, zona de 20 m (elegida)** | 40 × 90 min | 0,25 | 3,05 |
| marca a 1,2 m, zona de 20 m | 64 × 20 min | −92 % | demasiado |

Con la variante elegida, en la misma prueba de 40 partidos:
- los remates justo después de una falta bajan de 1,25 a 1,0 por partido;
- sus goles bajan de 0,35 a 0,10;
- el defensor más cercano pasa de 2,3 m a 1,5 m.

## SIMULACIÓN, partido de 90 minutos reales (80 partidos)
| Medida | U44 | U45 | Real |
|---|---|---|---|
| Goles | 2,83 | **2,76** | 2,6–2,9 |
| Goles de falta | 0,46 | **0,225** | ~0,1–0,15 |
| Goles de córner | 0,23 | 0,25 | ~0,2–0,25 |
| Goles de penalti | 0,28 | 0,23 | ~0,3 |
| Proporción de goles a balón parado | 0,345 | **0,258** | 0,15–0,30 |
| Intentos | 32,3 | 32,1 | 25–30 |
| Goles por intento | 0,081 | 0,080 | 0,09–0,13 |
| Tiros a puerta por intento | 0,398 | 0,41 | 0,30–0,40 |
| Paradas por tiro a puerta | 0,813 | 0,817 | 0,65–0,75 |
| Pases completados | 0,785 | 0,783 | 0,78–0,86 |
| Proporción de balones largos | 0,085 | 0,086 | 0,08–0,16 |
| Córneres | 10,7 | 10,7 | 9,5–10,6 |
| Saques de banda | 37,7 | 37,7 | 35–45 |
| Faltas por amarilla | 8,5 | 7,7 | 4,5–7,5 |

- **Puerta de realismo: 4/8.**
  - Ahora entra la proporción de goles a balón parado.
  - Se sale por poco la de tiros a puerta por intento (0,41, por ruido; antes 0,398).
- **Los goles de falta se reducen a la mitad.** Siguen algo por encima del valor real, pero la mitad de lo que queda son goles directos, que están en un valor real.
- **P51 B (esperar):** las paradas (0,82) y los intentos (32) no cambian. Siguen siendo lo que más se sale de la banda.

## ARCADE
- 1,275 goles por partido.
- Puerta 6/8.
- Sin cambios: la clave nueva solo existe en el ajuste de SIMULACIÓN.

## Siguiente (U46), opciones
- **P52, paradas e intentos.**
  - A: menos intentos de la CPU con poca probabilidad (tiros forzados o de cabeza sin ventaja) para acercarse a 25–30. Las paradas bajarían solas si quedan los remates más claros.
  - B: el portero de SIMULACIÓN para un poco menos los tiros colocados.
- **P53, faltas por amarilla (7,7).**
  - A: esperar.
  - B: un poco más de amarillas en entradas por detrás o sin opción al balón.
