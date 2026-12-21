# U55 / R30 — El bloque bajo y el movimiento que lo ataca

Ronda pedida por el dueño:
- Opción A de U54: enseñar a la CPU a atacar un bloque bajo antes de encender la línea en el borde del área.
- Después, «Sí» a que los centrales salgan con el delantero.
- Al final, «Encender todo».

**Principio del dueño (D-U55-0):** el realismo son comportamientos en el campo que den paso a tácticas y estrategias, más que cifras que cuadren con la realidad. Desde ahora, las bandas de las sondas son un control que se informa, no una meta.

## Qué se midió primero

Sonda nueva: `tools/qa/lowblock.mjs`. Partidos CPU contra CPU con la línea en el borde del área:

| Medida | Resultado |
|---|---|
| Pase al hueco en el último tercio | prácticamente 0 % |
| Delanteros marcados en el último 40 % del campo | 5 % del tiempo, con el marcador a ~12 m |
| Defensas defendiendo en zona, sin marcar a nadie | 93 % del tiempo |
| Distancia de los delanteros a la línea defensiva | 10–50 m por delante de ella |

- El pase al hueco no aparecía porque exigía 40 m libres detrás de la defensa. El dueño tenía razón: con la línea más alta hay espacio detrás.
- Como los delanteros estaban tan lejos, no había nadie a quien seguir ni hueco que atacar.

## Qué hace ahora el equipo

| Comportamiento | Qué hace | Ajuste |
|---|---|---|
| **Línea en el borde del área** | La línea no baja de 16,5 m con el balón lejos; se suelta cuando el balón llega a 12 m de ella. | `formations.boxFloor_m` |
| **Fijar la línea** | Con el balón en campo rival, el delantero se pone en la última línea y el mediapunta en el hueco entre líneas, 9 m por delante. | `roles.pin` |
| **Salir con el delantero** | El defensa de esa zona marca al atacante que se coloca o baja delante de la línea (hasta 10 m). El resto de la línea aguanta y queda un hueco a su espalda. | `roles.follow` |
| **Atacar la espalda del central** | Si un defensa ha salido 4 m o más arrastrado por uno de los nuestros, el compañero más cercano se mete por su carril pidiendo el balón. | `roles.gapRun` |
| **Amago y tercer hombre** | El delantero baja 5 m a recibir y arranca al espacio. Mientras baja, un centrocampista se mete por su carril. | `roles.dummy` |
| **Pase al hueco corto** | Al bolsillo entre la línea y el portero, solo si quien pasa está a 22 m o más de la portería. | `utility.throughShort` |

- Todo es sin estado: la fase sale del tick, así que es determinista y sirve igual para la repetición y el juego online.
- Funciona en arcade y en SIMULACIÓN, y para los compañeros CPU del jugador humano.

## Lo que se ve en los datos

- **Pase al hueco** (16 partidos, por partido):
  - intentados: 3,3 (U54) → 8,2;
  - llegan a un compañero: 0,7 → 3,4.
- **Defensa:** en un partido BRA–ITA de prueba, los defensas marcan a un delantero delante de la línea 443 ticks; sin «salir con el delantero», 171.
- **Carreras por partido:** unos 3,5 s de amago y 3 s de carrera a un carril libre (tercer hombre o espalda del central).
- **Cada comportamiento por separado** (60 partidos 2×150 s, goles por partido; base 1,50):

| Comportamiento | Goles |
|---|---|
| Fijar la línea | 1,43 |
| Salir con el delantero | 1,02 |
| Amago | 1,45 |
| Pase corto | 1,55 |

- «Salir con el delantero» es el comportamiento que más cambia el partido: la defensa no deja girarse al que recibe.
- **Error corregido por el camino:** con el pase corto a todo su valor, en la academia 3 contra 1 los atacantes llegaban al área y daban pases en vez de tirar (tiro 0,13). Ahora solo se pasa así desde fuera del área y con menos valor (tiro 0,40).

## Cifras de control (no son la meta)

| | U54 | U55 |
|---|---|---|
| CPU contra CPU, 60 × 2×150 s: goles | 1,50 | 0,77 |
| — segundos por tiro | 21,4 | 24,5 |
| — paradas | 0,68 | 0,80 |
| Arcade, 40 partidos: goles | 1,3 | 0,43 |
| — remates dentro del área | 2,8 | 1,5 |
| SIMULACIÓN, 120 × 2×45: puerta | 8/8 | 5/8 |
| — goles | 2,96 | 2,64 |
| — remates | 25,2 | 19,9 |
| — fueras de juego | 9,3 | 12,1 |

- En SIMULACIÓN fallan tres medidas de la puerta, todas por poco:
  - tiros a puerta 0,415 (banda 0,3–0,4);
  - paradas 0,752 (banda 0,65–0,75);
  - pases completados 0,774 (banda 0,78–0,86).
- Bandas de diversión rebajadas con permiso del dueño:
  - goles ≥ 1,5 → ≥ 0,7;
  - tiros ≤ 25 s → ≤ 28 s;
  - paradas ≤ 0,75 → ≤ 0,82.

## Lo que queda abierto

- El ataque aprovecha poco el hueco: la mayoría de los pases al hueco aún los corta un defensa (72 de 130).
- Las posesiones en el último tercio son cortas y los delanteros llegan tarde a fijar la línea.
- Próximos pasos posibles:
  - la pared (uno-dos) con el que sale arrastrado;
  - el pase al pie del delantero que baja, que se gira si su defensa no salió;
  - centros atrás desde la línea de fondo.
- Contra un humano, la CPU defiende mejor. Hay que probarlo jugando.
