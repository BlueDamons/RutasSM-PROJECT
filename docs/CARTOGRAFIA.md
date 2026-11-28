# Cartografía y puntos de interés

## 1. Área de trabajo

La aplicación representa la Ciudad Universitaria de la Universidad Nacional Mayor de San Marcos, en Lima, Perú. La vista inicial se centra aproximadamente en `[-12.0576, -77.0836]`.

## 2. Fuentes utilizadas

- Los 11 puntos de interés iniciales y la red peatonal base proceden del HTML inicial del proyecto, utilizado como referencia de continuidad.
- El croquis del campus aportado durante el desarrollo se utilizó como referencia visual para incorporar pabellones, facultades y puertas. Sus coordenadas se estimaron visualmente.
- Las capas visuales se cargan externamente desde OpenStreetMap y Esri World Imagery.

## 3. Destinos originales (11)

1. Facultad de Ciencias Matemáticas.
2. Facultad de Química e Ingeniería Química.
3. Facultad de Ingeniería Industrial.
4. Facultad de Derecho y Ciencias Políticas.
5. Facultad de Ciencias Sociales.
6. Facultad de Ciencias Administrativas.
7. Estadio de la Universidad.
8. Facultad de Educación.
9. Biblioteca Pedro Zulen.
10. Huaca San Marcos.
11. Facultad de Ingeniería Geológica.

## 4. Edificios y unidades añadidos (20)

1. Escuela Profesional de Ingeniería Metalúrgica.
2. Química e Ingeniería Química — Pabellón Antiguo.
3. Facultad de Ciencias Biológicas.
4. Facultad de Ciencias Físicas.
5. Facultad de Ciencias Económicas y Ciencias Contables.
6. Facultad de Letras y Ciencias Humanas.
7. Clínica Universitaria.
8. Escuela Profesional de Educación Física.
9. Escuela Profesional de Geografía e Ingeniería Geográfica.
10. Facultad de Odontología.
11. Facultad de Ciencias Económicas — Pabellón Nuevo.
12. Facultad de Ingeniería de Sistemas.
13. Centro Preuniversitario.
14. Escuela Profesional de Ingeniería de Minas.
15. Facultad de Psicología.
16. Ingeniería Electrónica y Eléctrica — Pabellón Nuevo.
17. Escuela Profesional de Ingeniería Civil.
18. Ingeniería Mecánica de Fluidos — Pabellón Nuevo.
19. Escuela de Posgrado.
20. Oficina Central de Admisión (OCA).

## 5. Puertas incorporadas (6)

- Puerta 1 — Av. Venezuela.
- Puerta 2 — Av. Universitaria.
- Puerta 3 — Av. Universitaria.
- Puerta 7 — Av. Germán Amézaga.
- Puerta 7A — Av. Germán Amézaga.
- Puerta 8 — Av. Óscar R. Benavides.

La versión documentada contiene 37 destinos: 11 originales y 26 incorporados desde el croquis (20 edificios o unidades y 6 puertas).

## 6. Precisión y advertencias

Las coordenadas de los 26 destinos añadidos son aproximaciones por georreferenciación visual del croquis. Requieren validación sobre la cartografía satelital y, posteriormente, en campo.

Cada conector `access` se calcula como una línea recta desde el punto de interés hasta el segmento base más cercano. En la interfaz se dibuja naranja y discontinuo. No representa necesariamente un sendero existente, una entrada habilitada ni un camino accesible.

El informe de verificación identifica 11 conexiones mayores de 100 m que requieren revisión prioritaria:

| Destino / puerta | Longitud aproximada |
|---|---:|
| Ingeniería de Sistemas (`sis`) | 114 m |
| Centro Preuniversitario (`pre`) | 163 m |
| Ingeniería de Minas (`min`) | 124 m |
| Psicología (`psi`) | 148 m |
| Posgrado (`pos`) | 158 m |
| OCA (`oca`) | 176 m |
| Puerta 2 (`p2`) | 142 m |
| Puerta 3 (`p3`) | 115 m |
| Puerta 7 (`p7`) | 111 m |
| Puerta 7A (`p7a`) | 247 m |
| Puerta 8 (`p8`) | 247 m |

La conectividad matemática del grafo no equivale a validez peatonal del trazado. Antes de orientar personas con la aplicación, deben reemplazarse las aproximaciones por senderos digitalizados y verificarse accesos, cruces, escaleras, rampas y cierres reales.
