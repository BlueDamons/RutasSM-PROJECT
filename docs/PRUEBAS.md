# Pruebas y verificación de RutaSM

## 1. Base de verificación

Los resultados siguientes reproducen el informe de verificación que acompañó a la versión corregida de la aplicación. Se documentan como resultados registrados para esa versión, no como garantía sobre cambios futuros ni sobre la precisión del mapa en terreno.

## 2. Resumen estructural

| Indicador | Resultado registrado |
|---|---:|
| Destinos / puntos de interés | 37 |
| Nodos del grafo | 80 |
| Aristas del grafo | 90 |
| Conectores añadidos | 26 |
| Nodos aislados | 0 |
| Aristas de longitud cero | 0 |

## 3. Pruebas de rutas

Se evaluaron todos los pares ordenados de origen y destino distintos para los 37 destinos, en tres modos y con la obra desactivada y activada.

| Indicador | Resultado registrado |
|---|---:|
| Pares origen-destino por modo | 37 × 36 = 1,332 |
| Modos | 3 |
| Estados de obra | 2 |
| Cálculos de rutas | 7,992 |
| Rutas fallidas | 0 |
| Rutas con aristas faltantes | 0 |
| Errores al generar instrucciones | 0 |
| Diferencia máxima de costo A* frente a Dijkstra | 0 |
| Comparaciones entre los 11 destinos originales antes/después | 660 |
| Cambios de costo en esas comparaciones | 0 |

Los seis escenarios son la combinación de tres modos (rápida, corta y accesible) y dos estados de obra.

## 4. Validaciones técnicas registradas

- Sintaxis JavaScript comprobada con `node --check`.
- Los conectores nuevos se muestran en naranja discontinuo.
- Los conectores nuevos no se definen como escaleras.
- La obra simulada excluye del cálculo la arista con `o=true`.

## 5. Alcance de los resultados

Los resultados respaldan conectividad y ausencia de rutas fallidas dentro del grafo probado, así como igualdad de costo frente a Dijkstra en los casos evaluados. También registran que los costos entre destinos originales no cambiaron.

No prueban que los conectores rectos correspondan a veredas o senderos reales, que las puertas estén habilitadas, que no haya obstáculos o que la clasificación de accesibilidad sea exhaustiva. Tampoco prueban navegación GPS en tiempo real ni recálculo automático por desviación: el recorrido mostrado es una animación sobre el camino previamente calculado.

El informe numérico se conserva en `informe_verificacion.txt`.
