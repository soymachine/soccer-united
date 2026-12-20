# U41 — pases elevados y bloqueos (R16)

Elección del dueño: «Recomendado» = P42 A, P41 B (esperar), P38 A.
Datos: `docs/tracking/rounds/U41/realism-sim.md/.json` (40 partidos CPU contra CPU, 2 × 45 min reales,
campo 68 × 110 m) y `realism-arcade.md/.json` (40 partidos ARCADE, 2 × 150 s).
Pruebas intermedias: 32–64 partidos de 2 × 10 min.

## P42 A: por qué fallan los pases elevados
Nueva medida en la sonda: cada pase elevado de la CPU se clasifica por lo libre que estaba el receptor al patearlo, por la distancia del pase y, si falla, por dónde se perdió el balón.

- La CPU daba unos 23 pases elevados por partido de 20 minutos, y fallaba el 52 %, **aunque el receptor estuviera libre a 6 m o más** al patear.
- La mayoría se perdían con el receptor a más de 10 m del balón: un rival llegaba antes al punto de caída o lo cabeceaba por el camino.
- La CPU solo miraba lo libre que estaba el receptor en ese momento, no quién llega antes adonde cae el balón.

**Cambio (solo SIMULACIÓN):** antes de un balón largo, la CPU calcula dónde caerá. Si un rival puede llegar ahí antes de que caiga, rebaja la probabilidad de éxito de ese pase (× 0,6).

| Variante (32 partidos de 20 min) | Pases completados | Proporción de balones largos |
|---|---|---|
| Sin cambio | 0,768 | 0,063 |
| **× 0,6** | **0,795** | **0,056** |
| × 0,4 | 0,801 | 0,052 |
| × 0,4 con 0,5 s de margen | 0,819 | 0,043 |

Elegí × 0,6 para no quitar demasiados balones largos, que ya están por debajo de lo real.

## P38 A: bloqueos y córneres
Probé, sin efecto en los córneres (1,3–1,5 por partido de 20 minutos en todas las variantes):
- dos defensores que bloquean en vez de uno;
- defensores más cerca del que tira;
- más probabilidad de que un tiro bloqueado salga a córner (0,8 y 0,95);
- que un defensor no pueda controlar un tiro rápido.

**La causa:** en SIMULACIÓN los tiros casi nunca tocan a un defensor. Solo 0,02 tiros por partido de 20 minutos rebotan en un defensor y salen. Los defensores se ponen en la línea del tiro, pero no meten el pie. **No se incluye nada.** Hace falta una acción nueva: el defensor estira la pierna o se lanza al tiro (P43).

## SIMULACIÓN, partido de 90 minutos reales
| Medida | U40 | U41 | Real |
|---|---|---|---|
| Pases completados | 0,760 | **0,807** | 0,78–0,86 |
| Goles | 2,80 | 2,58 | 2,6–2,9 |
| Intentos | 29,4 | 28,0 | 25–30 |
| Pases | 889 | 860 | 850–945 |
| Goles por intento | 0,090 | 0,084 | 0,09–0,13 |
| Tiros a puerta por intento | 0,36 | 0,37 | 0,30–0,40 |
| Proporción de balones largos | 0,061 | 0,048 | 0,08–0,16 |
| Saques de banda | 45,8 | 51,4 | 35–45 |
| Córneres | 5,8 | 6,0 | 9,5–10,6 |
| Proporción de goles a balón parado | 0,34 | 0,28 | 0,15–0,30 |

- **Los pases completados entran por primera vez en la banda real (0,807).**
- **Puerta de realismo: 3/8.** Pasan tiros a puerta, pases completados y balón parado.
- **Peor que en U40:**
  - goles por intento, 0,084, justo por debajo de la banda;
  - más saques de banda (51);
  - menos balones largos (0,048).

## ARCADE
- Sin cambios: 1,275 goles por partido y puerta 6/8.

## Propuestas para U42 (R17), a elegir
- **P43, bloqueos de verdad (córneres 6, el real es 9,5–10,6):**
  - A (recomendada): en SIMULACIÓN, un defensor a 1–2 m de la línea de un tiro estira la pierna o se lanza al suelo; el balón rebota y a menudo sale a córner.
  - B: esperar.
- **P44, saques de banda (51) y balones largos (0,048):**
  - A (recomendada): medir de dónde salen los saques de banda nuevos y si la CPU necesita otra salida de balón larga más segura (cambio de juego a la banda contraria).
  - B: esperar.
- **P41, duelos junto al receptor:**
  - A: el receptor protege el balón.
  - B (recomendada): esperar.
