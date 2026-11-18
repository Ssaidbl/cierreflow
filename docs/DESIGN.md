# Sistema de diseño

Aspecto de CierreFlow desde la sesión 10: fondo blanco hueso cálido, superficies un poco más claras, texto carbón, acento azul cielo y paisajes en pixel art. Es inspiración de landings con cielo azul; el nombre, el logo, los textos y las ilustraciones son propios.

Catálogo vivo: `/design-preview`, **solo en desarrollo** (`pnpm dev`). El router la registra con `import.meta.env.DEV`, así que no existe en el build de producción. Muestra los componentes reales con datos de prueba.

## 1. Tokens

Todo vive en `src/index.css`. Los componentes usan los nombres (`bg-card`, `text-sky-ink`, `shadow-card`, `font-mono`…), nunca valores fijos.

| Token | Valor | Uso | Contraste |
| --- | --- | --- | --- |
| `--background` | `#f5f4f0` | Fondo blanco hueso | — |
| `--card` | `#fbfaf7` | Superficies (tarjetas) | — |
| `--popover`, `--secondary` | `#ffffff` | Menús, campos, botón secundario | — |
| `--foreground` | `#23221f` | Texto y primera parte de los títulos | 14.5:1 sobre el fondo |
| `--muted-foreground` | `#67645d` | Gris medio: continuación de títulos, descripciones, etiquetas | 5.4:1 fondo, 5.7:1 tarjeta |
| `--primary` | `#1b1a18` | Botón principal casi negro | 16.5:1 con su texto |
| `--sky` | `#2389db` | Acento de relleno: barras, borde de la etapa activa | 3.4:1 (no se usa para texto) |
| `--sky-ink` | `#0a62ab` | Enlaces e íconos activos | 5.7:1 fondo, 5.3:1 sobre `--sky-soft` |
| `--sky-soft` | `#ddeefc` | Selección de texto, columna destino del Kanban, pastilla "activa" | — |
| `--ring` | `#1f7fd0` | Foco del teclado | 3.8:1 (WCAG 1.4.11) |
| `--success` / `--success-soft` | `#1b6a34` / `#e3f2e5` | Pastilla verde (ganada) | 5.7:1 |
| `--danger` / `--danger-soft` | `#a3271b` / `#fbe6e2` | Pastilla roja (vencida, perdida) | 6.1:1 |
| `--warning` / `--warning-soft` | `#875000` / `#fbf0d9` | Pastilla ámbar (sin seguimiento, hoy) | 5.8:1 |
| `--border` | `#e2dfd8` | Bordes decorativos y divisores | — |
| `--input` | `#8e8a82` | Borde de los campos | 3.1:1 (identifica el control, WCAG 1.4.11) |
| `--track` | `#e8e6df` | Pista de las barras de progreso | — |

Contrastes calculados con la fórmula de WCAG 2.x (sesión 10). Sombras: `shadow-xs`, `shadow-card` (tarjetas), `shadow-raised` (tarjeta tomada en el Kanban), `shadow-overlay` (menús y diálogos) y `shadow-selected` (elemento activo del menú y de los selectores). Radio base `--radius: 0.625rem`.

**Tipografía** (autoalojada con fontsource; nada de Google Fonts, por la CSP):
- Geist Variable para el texto.
- Geist Mono Variable (`font-mono`) para etiquetas pequeñas (`eyebrow`: mayúsculas, 11 px) y para cifras (`numeric`: montos, números de métricas, teléfonos). Las fechas usan la fuente normal.

**Utilidades propias:** `eyebrow`, `numeric`, `link` (enlace con acento) y `pixelated` (`image-rendering: pixelated`).

No hay modo oscuro: la clase `.dark` nunca se aplica y los toasts van siempre en claro.

## 2. Componentes compartidos

- `PageTitle`: título en dos tonos. La continuación ("· 5 en total") va fuera del `<h1>` para que el nombre accesible no cambie con los datos. Solo usa datos que la página ya carga.
- `KeyValueList` / `KeyValueRow`: filas "etiqueta → valor" separadas por líneas finas. Si no caben en una línea, el valor baja; `stacked` sirve para textos largos.
- `ProgressBar`: es decorativa (`aria-hidden`) porque el número siempre va escrito al lado. Solo se usa donde hay un total real con qué comparar: activas de registradas, pendientes de activas, ganadas de cerradas, valor por etapa y uso del plan. No se muestran "cambios contra el periodo anterior" porque ese dato no existe.
- `segmentedGroupClass` / `segmentedItemClass`: selectores de periodo, vista y sección.
- `Badge`: pastillas `success`, `destructive`, `warning`, `sky`, `secondary` y `outline`. La etapa abierta va en `sky`, la ganada en `success` y la perdida en `destructive`.
- Tablas y Kanban a 1280 px:
  - en la tabla de contactos, el nombre no se parte desde 768 px; correo y responsable se recortan con "…", y Origen y Responsable aparecen desde 1280 px, para que no haya desplazamiento lateral a 1024 ni a 1280;
  - en el Kanban, columnas de 224 px desde 1024 px (4 completas a 1280) y un degradado del color del fondo en el borde mientras haya más columnas a un lado (`board-more-left` / `board-more-right`).
- `EmptyState` con `scene`: ilustración del módulo solo cuando todavía no hay nada registrado. Para "sin resultados" basta el ícono.

## 3. Paisajes en pixel art

Las fuentes están en `docs/design/paisajes/*.png`. `pnpm pixelate` (`scripts/pixelate-landscapes.mjs`, con sharp) genera `src/assets/landscapes/`:

1. Lleva cada imagen a una cuadrícula uniforme: cada celda toma la mediana de su bloque.
2. Vuelve transparente el fondo liso de los estados vacíos y los recorta al contenido.
3. Calcula **una sola paleta de 32 colores** para todas las escenas (k-means en OKLab, cada escena pesa lo mismo; `palette.json`).
4. Escala con vecino más cercano por un entero y exporta WebP sin pérdida. Falla si alguna pesa 200 KB o más.

| Escena | Cuadrícula | Archivo | Dónde |
| --- | --- | --- | --- |
| login | 290×360 (480 de ancho antes de recortar) | 1160×1440, 18 KB | Acceso, registro, recuperación, invitación y portada |
| onboarding | 480×270 | 1920×1080, 36 KB | "Crea tu negocio" |
| inicio | 420×55 | 1680×220, 10 KB | Franja de arriba del Inicio |
| vacio-clientes / -oportunidades / -tareas | 110×98 / 70×100 / 112×79 | ≤ 4 KB | Estados vacíos |
| sin-acceso | 160×160 | 640×640, 8 KB | "No tienes acceso" y 404 |

El login se procesa así:
- **En espejo:** en el original, el árbol ocupa la esquina superior izquierda.
- **Recortado antes del árbol grande:** su copa se sale por arriba.
- **Con 90 filas de cielo extra:** el cielo es de un solo color, así que no se nota la unión.

Con eso, la frase queda sobre azul limpio de 1024×768 a 1920×1080. `manifest.json` guarda el punto focal de cada escena: `focus`, y `focusLg` desde 1024 px.

**Reglas:**
- Los paisajes son decorativos (`alt=""`) y se cargan en diferido, salvo el que se ve al abrir la pantalla.
- Se sirven desde el propio proyecto. Vite incrusta los de menos de 4 KB como `data:`, que la CSP permite.
- Nunca van detrás de tablas, tableros ni formularios.
- Los recortes (`SceneSprite`, `SceneMessage`) se muestran a 2× o 3× de su cuadrícula para que todos los pixeles midan lo mismo.

**Borde rasgado:** `PixelEdge` es un SVG original con un patrón de 32 columnas diseñado a mano más celdas sueltas. Se pinta con el color de la superficie que sigue y funciona en los cuatro lados.

**En celular:**
- Login y registro: sobre el paisaje solo va la marca, porque la frase caería sobre las montañas (medido: 3.2:1).
- Inicio: la franja se recorta al centro (el camino entre los agaves).

## 4. Pruebas

`tests/e2e/design.spec.ts`:
- **Contraste sobre el paisaje (login, registro y "Crea tu negocio", 1280 y 390 px):** oculta el texto, toma la zona exacta debajo de cada línea y exige 4.5:1 contra **cada** pixel. Espera a que el paisaje esté cargado y decodificado.
- **Login en escritorio (5 tamaños):** todos los pixeles detrás del texto deben ser cielo azul limpio, sin nubes ni montañas.
- **Paisajes:** `alt=""` y `image-rendering: pixelated`.
- **Desborde:** 0 px horizontales.

Se comprobó que la prueba falla cuando debe: con la frase visible en celular da 1.2:1 a 3.2:1; con la frase bajada en escritorio cuenta miles de pixeles fuera del cielo.

Capturas de las 29 pantallas a 1280 y 390 px: `docs/design/capturas/pantallas/`.
