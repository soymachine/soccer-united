# U44 — precisión del balón largo (R19)

Elección del dueño: «Lo recomendado U44» = P48 A, P49 B (medir con 80 partidos).
Datos: `docs/tracking/rounds/U44/realism-sim.md/.json` (**80** partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 32–64 partidos de 2 × 10 min (semilla 401).

## P48 A: dónde cae el balón largo
Nueva medida en la sonda: dónde bota por primera vez cada pase elevado de la CPU, a qué distancia queda el receptor y quién está más cerca.

| Qué pasa (por partido de 20 min) | Veces | Resultado |
|---|---|---|
| Cae a menos de 2 m del receptor | 3,4 | se conserva el 88 % |
| Lo toca alguien en el aire antes de botar | 3,0 | se pierde el 85 % (lo cabecea un rival) |
| Cae a 10 m o más del receptor, con un rival más cerca | 1,9 | casi siempre se pierde |

- La puntería es buena cuando nadie disputa el balón. El problema es elegir balones largos a zonas donde llega un rival.

**Cambio (solo SIMULACIÓN):**
- un balón largo a un punto de caída disputado vale mucho menos: × 0,3 en vez de × 0,6;
- el balón largo libre cuesta menos (0,08 en vez de 0,12), así que la CPU juega más en largo, pero a sitios libres.

| Variante (64 partidos de 20 min) | Balones largos | Acierto en pases de 32 m o más | Pases completados |
|---|---|---|---|
| U43 | 0,067 | 0,43 | 0,80 |
| × 0,3 / coste 0,09 | 0,078 | 0,51 | 0,79 |
| × 0,3 / coste 0,06 | 0,101 | 0,56 | 0,761 |
| × 0,2 + 0,3 s / coste 0,03 | 0,110 | 0,58 | 0,761 |

## P49 B: 80 partidos
Esta ronda mide con 80 partidos de 90 minutos en vez de 40, para quitar ruido.

## SIMULACIÓN, partido de 90 minutos reales (80 partidos)
| Medida | U43 (40) | U44 (80) | Real |
|---|---|---|---|
| Proporción de balones largos | 0,067 | **0,085** | 0,08–0,16 |
| Acierto en pases de 32 m o más | — | 0,53 | ~0,5–0,6 |
| Pases completados | 0,802 | 0,785 | 0,78–0,86 |
| Goles | 3,00 | **2,83** | 2,6–2,9 |
| Intentos | 29,6 | 32,3 | 25–30 |
| Goles por intento | 0,097 | 0,081 | 0,09–0,13 |
| Tiros a puerta por intento | 0,44 | **0,40** | 0,30–0,40 |
| Paradas por tiro a puerta | 0,796 | 0,813 | 0,65–0,75 |
| Córneres | 9,5 | 10,7 | 9,5–10,6 |
| Saques de banda | 37,0 | 37,7 | 35–45 |
| Proporción de goles a balón parado | 0,35 | 0,345 | 0,15–0,30 |
| Faltas por amarilla | 7,1 | 8,5 | 4,5–7,5 |

- **Puerta de realismo: 4/8**, la mejor marca de la serie: tiros a puerta, pases completados, balones largos y más goles al final.
- **Goles a balón parado, con 80 partidos:**

  | Tipo (goles por partido) | SIMULACIÓN | Real (aprox.) |
  |---|---|---|
  | Penaltis | 0,28 | ~0,3 |
  | Córneres | 0,23 | ~0,2–0,25 |
  | Faltas | **0,46** (0,25 a menos de 25 m, 0,21 a 25–40 m) | ~0,1–0,15 |

  El exceso está en las **faltas**.
- **Se salen de la banda:**
  - intentos (32), por encima de la banda real;
  - paradas por tiro a puerta (0,81): el portero para demasiado;
  - faltas por amarilla (8,5).

## ARCADE
- Sin cambios: 1,275 goles por partido y puerta 6/8.

## Propuestas para U45 (R20), a elegir
- **P50, goles de falta (0,46 por partido, el real es ~0,1–0,15):**
  - A (recomendada): medir cuántos son tiros directos y cuántos remates tras el saque, y ajustar en SIMULACIÓN lo que sobre (barrera, puntería del tiro directo o defensa del centro).
  - B: esperar.
- **P51, paradas (0,81) e intentos (32):**
  - A: medir qué tiros para el portero de más (distancia, velocidad) y si sobran tiros lejanos.
  - B (recomendada): esperar a P50, que cambia los dos.
