# RutaSM — Navegación peatonal en la UNMSM

RutaSM es una aplicación web de navegación peatonal para la Ciudad Universitaria de la Universidad Nacional Mayor de San Marcos (UNMSM). Permite explorar el campus en un mapa interactivo, localizar facultades y puntos de interés, y calcular recorridos mediante el algoritmo A* con tres criterios: ruta más rápida, más corta y accesible.

> **Estado actual:** versión funcional a nivel de grafo. Las ubicaciones y conexiones añadidas desde el croquis son aproximadas y requieren validación cartográfica y de campo. La conectividad matemática no garantiza que cada tramo sea un sendero físico habilitado.

## Funcionalidades

- Mapa interactivo con Leaflet 1.9.4.
- Capa de calles de OpenStreetMap y capa satelital de Esri World Imagery.
- Búsqueda de 37 destinos del campus.
- Visualización de nodos, aristas y conectores del grafo.
- Cálculo de rutas con A* en modos rápido, corto y accesible.
- Simulación del cierre de un tramo por obra y recálculo de rutas.
- Selección manual del origen y aproximación de posición GPS al nodo más cercano.
- Animación del recorrido e instrucciones básicas.
- Recorrido guiado para conocer la interfaz.

## Inicio rápido

La aplicación es estática y no requiere proceso de compilación. Se necesita internet para cargar Leaflet y los mosaicos cartográficos.

1. Clona o descarga el repositorio.
2. En la carpeta raíz ejecuta:

```bash
python -m http.server 8000
```

3. Abre http://localhost:8000 en el navegador.

## Estructura

```text
.
├── index.html
├── README.md
├── DESCRIPCION_GITHUB.txt
└── docs/
    ├── ARQUITECTURA.md
    ├── CARTOGRAFIA.md
    ├── PRUEBAS.md
    ├── LIMITACIONES_Y_SIGUIENTES_PASOS.md
    └── informe_verificacion.txt
```

## Arquitectura resumida

La aplicación está implementada en un archivo HTML con CSS y JavaScript. Leaflet administra la visualización del mapa; los puntos de interés, el grafo peatonal y el algoritmo de rutas están implementados en JavaScript dentro de la página. Esta versión no tiene backend ni base de datos.

```mermaid
flowchart TD
    A[index.html] --> B[Leaflet y capas cartográficas]
    A --> C[POI y coordenadas]
    C --> D[Grafo de nodos y aristas]
    D --> E[Algoritmo A* y restricciones]
    E --> F[Rutas alternativas]
    F --> G[Instrucciones y animación]
```

## Documentación

- [Arquitectura técnica](docs/ARQUITECTURA.md)
- [Cartografía y puntos de interés](docs/CARTOGRAFIA.md)
- [Pruebas y verificación](docs/PRUEBAS.md)
- [Limitaciones y siguientes pasos](docs/LIMITACIONES_Y_SIGUIENTES_PASOS.md)

## Fuentes cartográficas

La capa de calles utiliza datos de OpenStreetMap y conserva su atribución. La capa satelital utiliza Esri World Imagery, con la atribución correspondiente. El croquis del campus aportado durante el desarrollo se utilizó como referencia visual para incorporar edificios y puertas; el archivo fuente no se distribuye dentro de este repositorio.

La disponibilidad y las condiciones de uso de las capas externas dependen de sus proveedores. El repositorio no almacena mosaicos cartográficos.
