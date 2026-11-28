# Arquitectura técnica de RutaSM

## 1. Organización

RutaSM es una aplicación web estática contenida en `index.html`:

- **HTML:** estructura del mapa, buscador, panel de alternativas, controles y diálogo informativo.
- **CSS:** presentación adaptable a pantallas pequeñas y grandes.
- **JavaScript:** datos de puntos, conversión de coordenadas, grafo, A*, búsqueda, dibujo de rutas, GPS y animación del recorrido.
- **Leaflet 1.9.4:** motor de visualización cartográfica cargado desde CDN.

No hay servidor de aplicación, API propia, autenticación, sincronización de datos ni persistencia.

## 2. Coordenadas

Los puntos del grafo se expresan en un plano local aproximado en metros. La referencia del código es `O = [-12.0540, -77.0870]`. Las funciones `xy(lat, lon)` y `ll(x, y)` convierten entre latitud/longitud y el plano local mediante factores aproximados de metros por grado. No sustituyen una proyección cartográfica formal ni un levantamiento topográfico.

## 3. Modelo del grafo

- `N`: diccionario de nodos con coordenadas locales `x`, `y` y, cuando corresponde, nombre, etiqueta e ícono.
- `E`: lista de aristas no dirigidas. Cada arista contiene extremos `a` y `b`, longitud `d`, indicador de escaleras `s`, indicador de cierre por obra `o` y tipo `kind`.
- `ADJ`: lista de adyacencia derivada de `E`, con cada arista registrada en ambos sentidos.

La verificación registrada para esta versión reporta 80 nodos y 90 aristas. Incluyen puntos de interés, nodos de senderos e intersecciones y puntos auxiliares de conexión.

### Tipos de arista

- `path`: tramo de la red base.
- `access`: conexión entre un punto de interés incorporado y el segmento de sendero más cercano. Se dibuja en naranja y discontinua para distinguir su geometría aproximada.

Las aristas pueden tener `s=true` cuando representan escaleras y `o=true` cuando están afectadas por la obra simulada.

## 4. Incorporación de puntos del croquis

Los nuevos destinos se agregan a `POI`. Para cada punto nuevo, el código:

1. Busca el segmento de la red base más cercano, excluyendo segmentos marcados como escaleras.
2. Proyecta el punto sobre ese segmento.
3. Si la proyección cae en el interior, crea un nodo auxiliar `ac_<id>` y divide la arista original en dos tramos.
4. Conecta el destino al punto de acceso mediante una arista `access`.
5. Reconstruye la lista de adyacencia.

Así, un nuevo destino forma parte del grafo y puede participar en el cálculo de rutas. La conexión recta no acredita la existencia de un sendero físico entre el edificio o puerta y la red.

## 5. Algoritmo A*

La función principal es `rutaAStar(origen, destino, modo, obra)`. Mantiene costos `g`, predecesores `padre`, conjunto abierto y conjunto cerrado. En cada iteración selecciona el nodo con menor `f(n) = g(n) + h(n)`, relaja sus vecinos y reconstruye el camino al alcanzar el destino.

La heurística es la distancia euclidiana en el plano local, convertida a segundos para los modos basados en tiempo.

### Función de costo

Sea `d(e)` la longitud de una arista y `s(e)` el indicador de escaleras:

- **Más corta:** `w(e) = d(e)`, minimiza metros.
- **Más rápida:** `w(e) = d(e) / 1.4 + 20` segundos si el tramo tiene escaleras.
- **Accesible:** `w(e) = d(e) / 1.0` y descarta aristas con escaleras.

El modo accesible evita las escaleras conocidas en el grafo. Aún no incorpora una clasificación integral de rampas, pendientes, superficies, anchos o barreras.

### Obra simulada

El indicador `obra` excluye las aristas con `o=true`. En el modelo actual se marca como afectado el tramo `pk-js`. Al activar la obra se recalculan las alternativas con esa arista fuera de servicio.

## 6. Interfaz y navegación

- El buscador filtra `POI` por nombre completo o nombre corto.
- Los marcadores permiten seleccionar destino.
- Un clic en el mapa elige el nodo del grafo más cercano, sujeto a un umbral.
- El GPS usa `navigator.geolocation.watchPosition` y asocia la posición al nodo más cercano dentro del umbral.
- El botón de recorrido interpola un marcador sobre la ruta calculada y muestra instrucciones básicas. Es una animación, no navegación giro a giro con seguimiento GPS continuo.
- El botón de grafo dibuja nodos y aristas; las conexiones `access` se muestran discontinuas.

## 7. Dependencias externas

- Leaflet 1.9.4 desde `unpkg.com`.
- OpenStreetMap para la capa de calles.
- Esri World Imagery para la capa satelital.

Se necesita internet para cargar las dependencias y los mosaicos. El mapa muestra las atribuciones de los proveedores.
