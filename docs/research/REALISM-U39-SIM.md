# U39 — centros, intentos y pases perdidos en el receptor (R14)

Elección del dueño: «Lo recomendado» = P37 A, P38 B (esperar), P39 A.
Datos: `docs/tracking/rounds/U39/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 80 partidos de 2 × 45 min por variante (P37) y 32–64 partidos de 2 × 10 min (P39).

## P37 A: ¿los centros suben los goles y los intentos?
Medido con 80 partidos de 90 minutos en cada caso, con la misma semilla:

| Medida (por partido) | Centros de U38 (0,03 / 0,06) | Casi sin centros (0 / 0,02) | Real |
|---|---|---|---|
| Goles | 3,38 | 3,21 | 2,6–2,9 |
| Intentos | 31,7 | 27,8 | 25–30 |
| Tiros a puerta por intento | 0,39 | 0,42 (fuera de banda) | 0,30–0,40 |
| Córneres | 6,66 | 6,69 | 9,5–10,6 |
| Pases completados | 0,750 | 0,759 | 0,78–0,86 |

- Los centros añaden unos 4 intentos por partido y **ningún córner**: los córneres de U38 venían del portero, no de los centros.
- La diferencia de goles (0,16) está dentro del ruido (error típico ~0,2 con 80 partidos).
- Sin centros, los tiros a puerta por intento se salen de la banda real.
- **Cambio (solo SIMULACIÓN):** valor del centro a mitad de camino: base 0,03 → 0,015 y 0,06 → 0,04 por compañero en el área.

## P39 A: el receptor CPU va hacia el balón cuando se acerca un rival
- Se probó en SIMULACIÓN:
  - que el receptor deje de esperar y ataque el balón si hay un rival a menos de 4 m o de 7 m;
  - que solo espere el balón si le sobra mucho más tiempo (0,8 s en vez de 0,3 s).
- **Ningún cambio:** los pases ganados por el rival junto al receptor siguen en ~10,1 por partido de 20 minutos. El receptor ya iba al primer punto alcanzable cuando un rival podía llegar antes. **No se incluye**; el código se ha retirado.
- **Nueva medida en la sonda** (`gainRecv`): cuando un rival gana un pase raso, a qué distancia estaba el receptor, cuánto tiempo pasó y a qué velocidad salió el pase (32 partidos de 20 min):
  - el 42 % se pierde con el receptor a menos de 5 m: es un duelo junto al receptor;
  - el 58 % se pierde con el receptor a 5 m o más (el 43 % a más de 10 m): un defensor corta el balón mucho antes de que llegue el receptor;
  - el 91 % de esos pases salen a 16 m/s o más.
- La causa principal no es el receptor, sino **qué pase elige el pasador**: pases que un defensor puede cortar antes.
- Se probó un pasador más prudente (castigo de pérdida 2,5 → 3,5). Completados 0,745 → 0,767, pero 12 pases por minuto (el ritmo real es ~10) y las pérdidas totales no bajan. No se incluye.

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U38 | U39 | Real |
|---|---|---|---|
| Goles | 3,43 | 3,10 | 2,6–2,9 |
| Intentos | 31,9 | 30,0 | 25–30 |
| Goles por intento | 0,104 | 0,102 | 0,09–0,13 |
| Tiros a puerta por intento | 0,39 | 0,41 | 0,30–0,40 |
| Paradas por tiro a puerta | 0,755 | 0,782 | 0,65–0,75 |
| Pases completados | 0,753 | 0,758 | 0,78–0,86 |
| Córneres | 7,2 | 6,8 | 9,5–10,6 |
| Penaltis | 0,33 | 0,55 | ~0,3 |
| Proporción de goles a balón parado | 0,29 | 0,33 | 0,15–0,30 |
| Faltas por amarilla | 8,1 | 7,2 | 4,5–7,5 |

- **Puerta de realismo: 2/8** (U38: 4/8). Tres medidas están justo en el borde y cambian de lado con el ruido de 40 partidos: tiros a puerta (0,41), balón parado (0,33) y más goles al final (43 contra 44). Con 80 partidos y los centros de U38, la puerta era 4/8; sin centros, 3/8.
- Mejoran los goles (3,10) y los intentos (30,0, dentro de la banda).

## ARCADE
- Sin cambios: 1,275 goles por partido y puerta 6/8.

## Propuestas para U40 (R15), a elegir
- **P40, pases cortados antes del receptor (58 % de los pases perdidos):**
  - A (recomendada): en SIMULACIÓN, el pasador descarta los pases rasos que un defensor alcanza antes que el receptor, con un margen de tiempo. El ritmo se vigila para que siga en ~10 pases por minuto.
  - B: esperar.
- **P41, duelos junto al receptor (42 %):**
  - A: el receptor protege el balón o lo controla hacia el lado contrario al rival.
  - B (recomendada): esperar a P40.
- **P38, bloqueos y despejes (córneres 6,8):**
  - A: los defensores se tiran a bloquear tiros y centros dentro del área en SIMULACIÓN.
  - B (recomendada): esperar.
