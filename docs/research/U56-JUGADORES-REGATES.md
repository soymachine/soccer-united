# U56 — Jugadores más esbeltos y regates con el stick derecho

## 1. Cuerpo: variante C
- Elegida por el dueño entre las variantes A, B y C. Ya es el cuerpo por defecto.
- Cambios medidos frente al cuerpo anterior:

  | Medida | Cambio |
  |---|---|
  | Altura | +7,1 % |
  | Hombros | −11,4 % |
  | Cintura | −17 % |
  | Muslo | −20 % |

- Es solo dibujo: la simulación, los choques y el alcance no cambian.
- Los factores viven en `data/model/body-v2.json` (`skeleton.stature` y `girth`). Con todos a 1 vuelve el cuerpo anterior.
- Imagen comparativa: `docs/tracking/rounds/U56/body/U56-variantes-cuerpo.png`.

## 2. Regates con el stick derecho (mando)

| Gesto | Regate |
|---|---|
| Golpe hacia delante | Pase largo (knock-on) |
| Golpe a un lado | Recorte hacia ese lado |
| Golpe hacia atrás | Cola de vaca (drag-back) |
| Medio círculo (≥ 160°) | Ruleta, girando hacia ese lado |
| Zig-zag lado-lado | Bicicleta, amagando hacia el primer lado |
| R3 (pulsar el stick) | Bicicleta, con el lado automático |

- La dirección del golpe es la de la pantalla, igual que el stick izquierdo.
- Un golpe equivale exactamente a doble toque de SPRINT con el stick izquierdo en esa dirección. Lo comprueba un test: mismo regate, mismo tick y mismo hash de estado.
- El gesto se reconoce en la capa de entrada. Viaja como un código de 6 bits en el byte 2 del input, así que el juego online (rollback) sigue siendo determinista. El protocolo pasa a la versión 11.
- Se reconoce al soltar el stick: unos 7 ticks (0,12 s). El medio círculo salta en cuanto llega a 160°.
- Se puede apagar en OPCIONES → CONTROLES (botón `R-STICK DRIBBLE`). El doble toque sigue funcionando.

## 3. Práctica de regates
- `JUGAR → DRIBBLE PRACTICE` (o `?go=drill`): 1 contra 1 desde 26 m, con el defensa a 10 m. El defensa sale centrado, luego a un lado y luego al otro.
- Cada intento acaba al superar al defensa, al perder el balón o a los 9 s.
- Vídeo con mando simulado (los 6 gestos): `docs/tracking/rounds/U56/practica-stick-derecho.mp4`.

## 4. Pendiente
- Probar el tacto con un mando real: las zonas muertas y el umbral de 160° son estimaciones.
- Revisar cabezazos y porteros con el cuerpo más alto.
- Aplazados de U55, que se mantienen:
  - pared con el delantero que arrastra a su defensa;
  - giro del delantero que baja cuando su marca no le sigue;
  - pases atrás desde la línea de fondo;
  - pases al hueco contra bloque bajo;
  - llegadas tardías.
