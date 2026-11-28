# Limitaciones conocidas y siguientes pasos

## 1. Limitaciones

1. **Geometría provisional:** varios puntos se posicionaron visualmente a partir del croquis y deben validarse sobre cartografía precisa y físicamente.
2. **Conectores aproximados:** cada destino nuevo se une en línea recta al tramo de sendero base más cercano. Esto conecta el grafo, pero no digitaliza senderos.
3. **Red peatonal simplificada:** la red base contiene nodos y tramos modelados manualmente; no es un inventario completo de caminos, cruces, accesos y barreras.
4. **Accesibilidad parcial:** el modo accesible evita las aristas conocidas como escaleras, pero aún no modela rampas, pendientes, superficies, anchos, bordillos ni restricciones temporales.
5. **GPS aproximado al grafo:** la posición del navegador se asocia al nodo más cercano dentro de un umbral; no necesariamente coincide con la posición exacta del peatón sobre un sendero.
6. **Recorrido simulado:** el marcador se anima sobre la ruta calculada. No es navegación giro a giro con seguimiento GPS y recálculo al desviarse.
7. **Sin backend:** los datos están embebidos en HTML. No hay panel administrativo, base espacial, autenticación ni actualización colaborativa.
8. **Dependencia de internet:** Leaflet y las capas se cargan desde servicios externos.

## 2. Siguientes pasos

### Prioridad 1 — Validación cartográfica

- Revisar las 37 ubicaciones sobre la capa satelital.
- Levantar senderos reales como líneas, con nodos en intersecciones y accesos.
- Reemplazar cada conector `access` por un recorrido peatonal verificado.
- Priorizar los 11 conectores mayores de 100 m identificados en `CARTOGRAFIA.md`.
- Confirmar puertas habilitadas y restricciones de acceso.

### Prioridad 2 — Accesibilidad y restricciones

- Clasificar rampas, escaleras, pendientes, superficies y anchos.
- Añadir cierres temporales y obras con datos verificables.
- Validar rutas accesibles con personas que conozcan las necesidades de movilidad.

### Prioridad 3 — Calidad del software

- Separar datos cartográficos, algoritmo e interfaz en archivos independientes.
- Crear pruebas automatizadas reproducibles para conectividad, pesos y restricciones.
- Incluir casos de origen igual a destino, destino desconectado y ausencia de ruta.
- Validar que cada POI esté conectado y tenga coordenadas dentro del campus.

### Prioridad 4 — Navegación y operación

- Implementar seguimiento de posición sobre la red, detección de desvíos y recálculo.
- Crear una interfaz para actualizar puntos, caminos, puertas y restricciones.
- Evaluar PostgreSQL/PostGIS cuando la cartografía esté validada.
