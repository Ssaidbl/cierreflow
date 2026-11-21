# Videos demo personalizados

`pnpm demo:video --config demo/<taller>.json` graba, con un solo comando, un video vertical de ~60 s que muestra
cómo se vería un negocio en CierreFlow: portada, Inicio, tablero, "Agregar rápido", Seguimientos con el mensaje de
WhatsApp listo, ventas del mes y cierre. Todo corre en tu computadora contra la app y la base **locales**; nunca
toca producción.

## Antes de empezar (una sola vez)

- Docker Desktop encendido y Supabase local arriba: `pnpm db:start` (con la seed cargada).
- ffmpeg: en Windows, `winget install Gyan.FFmpeg` (el script lo encuentra solo desde WSL); en Linux, el del
  sistema. También puedes fijarlo con la variable `FFMPEG=/ruta/a/ffmpeg`.
- Chromium de Playwright, el mismo de las pruebas E2E (`pnpm exec playwright install chromium`).

## Video de otro taller en 5 minutos

1. Copia el ejemplo: `cp demo/gt-body-shop.json demo/<nombre-del-taller>.json`. El nombre del archivo (minúsculas
   y guiones) es el nombre del video.
2. Cambia en el JSON:
   - `taller` y `giro`.
   - Las 4 `oportunidades`: cliente **inventado** que termine en "Demo", `servicio`, `vehiculo`, `valor` (pesos sin
     IVA), `etapa` y `seguimiento` (`"vencido"`, `"programado"` o `"sin"`).
   - `nuevoCliente`: el que se escribe en "Agregar rápido".
   - `plantilla`: nombre y texto del mensaje de WhatsApp. Variables: `{nombre}` `{negocio}` `{servicio}` `{monto}`
     `{responsable}`.
   - `cierre`: la frase final (por ejemplo, tu llamada a la acción).
   - `copiarA` (opcional): dónde dejar una copia del MP4, por ejemplo
     `/mnt/c/Users/<tú>/Downloads/cierreflow-<taller>.mp4`.
3. Corre `pnpm demo:video --config demo/<nombre-del-taller>.json` (tarda 2–4 minutos).
4. Revisa el resultado en `demo/videos/`:
   - `<taller>.mp4`: el video (1080×1920, H.264, 60–75 s, menos de 15 MB).
   - `<taller>-portada.jpg`: la portada, para usar como miniatura.
   - `<taller>-capturas/`: portada, tablero, WhatsApp y cierre, para revisarlo sin abrir el video.
   - `<taller>-hoja-de-contacto.jpg`: un cuadro cada 2 s con su tiempo. Revísala antes de mandar el video: errores
     en pantalla, texto cortado, cargas a la vista y subtítulos que no van con lo que pasa.

Si algo del JSON no cumple, el comando lo dice todo junto antes de tocar la base.

## Negocios que no son talleres (ejemplo: `demo/la-esquina.json`)

El mismo comando sirve para cualquier giro. `demo/la-esquina.json` (tienda de abarrotes) usa todas las opciones:

- `etapas`: embudo propio en vez del del giro, por ejemplo
  `{"abiertas": ["Nuevo pedido", "Precio enviado", "Confirmado"], "ganada": "Entregado", "perdida": "No se concretó"}`.
  La ganada es la que cuenta como venta en Inicio; las dos cerradas no llevan seguimiento.
- `vehiculo` es opcional: sin él, el título de la oportunidad es solo el `servicio`.
- `nombre` (opcional, por oportunidad): lo que llena `{nombre}` en el mensaje, el inicio de `cliente`. Por ejemplo
  `"cliente": "Familia Garza", "nombre": "Familia Garza"` → "Hola Familia Garza" (sin él sería "Hola Familia").
- `cierre`: lo que va después del último " · " sale como firma en azul ("Ningún pedido se te olvida · CierreFlow").
  `"cierreContacto": false` quita el correo de contacto del cierre (sin llamada a la acción).
- `audio` (opcional): `lufs` (volumen final, −30 a −10), `musica` (`"completa"` o `"fondo"`: sin melodía al frente,
  arpegio parejo y batería a la mitad), `efectosDb` (cuántos dB va el pico de un "pop" sobre la música; 20 por
  defecto, 10 = muy sutiles) y `realceDb` (cuánto sube la música en la portada y el cierre, con rampas de 1 s).
  `--lufs` en la línea de comandos gana sobre `audio.lufs`.

Sin esas opciones, los videos de talleres salen como siempre (embudo del giro, vehículo, correo en el cierre,
música completa a −20 LUFS).

## Historia "cotizaciones" (para cerrar una venta; ejemplo: `demo/automotriz-muro.json`)

Con `"historia": "cotizaciones"` el video cuenta otra historia (≈ 69 s), pensada para cerrar la venta con un taller
que cotiza por WhatsApp. `demo/automotriz-muro.json` y `demo/automotriz-hernandez.json` usan todas sus opciones.

| Escena | Segundos | Texto en pantalla (por defecto) | Qué se ve |
| --- | --- | --- | --- |
| El problema | 5 | "Cotizas por WhatsApp…" → "…y muchas se quedan en 'lo pienso'" | Ilustración de un chat (no es la app ni WhatsApp) que se arma en 3 pasos, con un "pop" por mensaje. |
| Registrar | ~15 | "Registra una cotización en segundos" | "Agregar rápido" escrito a velocidad humana; corte justo después de "Agregar" (más ágil que ver cerrarse el panel) y la tarjeta nueva de cerca. |
| Tablero | 13 | "Cada etapa, con su dinero en juego" | El total en juego y el total de cada etapa abierta, de cerca. |
| Seguimientos | 7 | "Hoy te dice a quién escribirle" | La cotización más atrasada (`"abrir": true`). |
| WhatsApp | 10 | "El mensaje ya va escrito" | Plantilla elegida, mensaje listo y "Abrir WhatsApp" resaltado sin abrirse. |
| Ganada | 18 | "Cierras la venta y el total sube" | El total de la columna ganada, "Mover a…" en la cotización con `"ganar": true`, el total nuevo; luego "Ventas registradas" en Inicio. |
| Cierre | 5 | nombre del taller + `cierre` | Firma después de " · ". |

Lo que cambia respecto a la historia clásica:

- `oportunidades`: de 4 a 12 (más la de "Agregar rápido"). Exactamente una con `"abrir": true` (seguimiento
  `"vencido"`) y una con `"ganar": true` (en una etapa abierta, distinta de la que se abre).
- Fechas: `creadaHace` (días desde que se registró, 0–60) y `seguimientoDias` (de −30 a −1 si está `"vencido"`; de 1 a
  30 si está `"programado"`). Sin ellos: vencido ayer y programado en 2 días.
- `problema.chat`: los 3 mensajes del chat (`de`: `"cliente"` o `"taller"`, `texto` de máximo 60 caracteres, `foto`
  opcional en el primero).
- `subtitulos`: `problema`, `problemaRemate`, `agregar`, `tablero`, `seguimientos`, `whatsapp`, `ganar`; máximo 8
  palabras cada uno (el comando falla si no).
- Un aviso fijo "Ejemplo con datos ficticios" bajo el celular durante todo el video. La portada (`-portada.jpg`) se
  sigue generando como miniatura, pero no sale en el video, salvo con `"portada": true` (ver abajo).
- Cambios de escena con fundido por blanco (dentro del celular) y por negro (problema → app → cierre): nunca se ven
  dos pantallas, ni sus textos, encimadas.
- Acercamientos con enfoque: solo el elemento acercado (el monto, el total, el botón) tiene que verse completo; lo
  que lo rodea puede salir del cuadro, como en un acercamiento de cámara. En el tablero, la columna de al lado (que ya
  se ve cortada) no cuenta.
- Capturas: problema, tablero, WhatsApp, ganada y cierre (con `"portada": true`, primero la portada).

### Con portada (`"portada": true`; ejemplos: `demo/sg-nitrocolor.json`, `demo/auto-repair-center-body-shop.json`, `demo/gared.json`)

El video abre con la misma portada de los videos de prospección ("Así se vería … en CierreFlow", con "Ejemplo con
datos ficticios", 3.5 s) y después sigue la historia de siempre. Para que el inicio no se alargue, el problema va un
poco más corto: 4.5 s en vez de 5 (el chat se arma igual, en 3 pasos). El inicio completo dura 8 s y el video ≈ 72 s.

| Segundo | Qué se ve |
| --- | --- |
| 0 – 2.9 | Portada. |
| 2.9 – 3.5 | Fundido por negro (con "whoosh") de la portada al problema. |
| 3.5 | Primer mensaje del chat ("pop"). |
| 4.6 | Segundo mensaje. |
| 5.8 | Tercer mensaje y el remate ("…y muchas se quedan en 'lo pienso'"). |
| 7.4 – 8 | Fundido por negro a la app. |

Sin `"portada"` (o con `false`), la historia sale como antes: `automotriz-muro` y `automotriz-hernandez` no cambian.

Los nombres de los clientes son comunes ("Carlos Cantú"), no "… Demo": el usuario lo pidió para que el video sea
creíble, y el aviso fijo dice que los datos son ficticios. Los teléfonos siguen en el rango ficticio.

## Reglas del JSON

| Campo                                 | Regla                                                                                              |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `oportunidades`                       | Exactamente 4 (de 4 a 12 con `"historia": "cotizaciones"`), con servicio y vehículo distintos.     |
| `seguimiento`                         | Exactamente una `"vencido"` (la que se abre en Seguimientos; en "cotizaciones", la de `"abrir"`). Ganado y Perdido llevan `"sin"`. |
| `etapa`                               | Debe existir en el embudo del giro. Con `"sector": "general"`: Nuevo, Contactado, Cotización enviada, Negociación, Ganado, Perdido. Al menos una en Ganado (ventas del mes). |
| Teléfonos                             | Solo del rango ficticio +1 202 555 0101–0199. Si no pones `telefono`, se asigna uno.               |
| `sector`                              | Código del giro en CierreFlow (`general` por defecto). Ojo: `auto_repair` no tiene "Negociación". |
| `usuario`                             | Nombre del saludo "Hola, …" de Inicio (por defecto "Equipo").                                      |
| `subtitulos` (opcional)               | Cambia el texto de una escena: `inicio`, `tablero`, `agregar`, `seguimientos`, `whatsapp`, `ventas`. Se parten solos en líneas parejas (máximo 8 palabras y ~26 caracteres); si aun así no caben, la letra se achica y, si no cabe ni chica, el comando falla. |

Si `plantilla.nombre` ya existe en las plantillas del giro (por ejemplo "Seguimiento de cotización"), se usa con el
texto del JSON.

Ya hay JSON para los 5 talleres con puntaje 10 de la prospección: `gt-body-shop`, `autowax`, `chaps-automotriz`,
`el-garaje-bodyshop` y `revolution-detailing`. Sus clientes, vehículos y montos son inventados; los mensajes solo
usan lo que cada taller dice en sus páginas (por ejemplo, "envíanos tus fotos y te cotizamos").

Además de las 4 oportunidades, el negocio temporal lleva 6 contactos de relleno ("Andrea Demo", "Luis Demo"…), sin
oportunidades, para que Inicio no se vea vacío.

## Opciones

- `--copiar-a <ruta.mp4>`: copia el video ahí (tiene prioridad sobre `copiarA`).
- `--sin-build`: no vuelve a compilar la app (más rápido al repetir). Igual revisa que `dist/` apunte a Supabase
  local.
- `--conservar-cuadros`: deja la carpeta de trabajo `demo/videos/.trabajo-<taller>/` (cuadros, línea de tiempo y
  grafos de ffmpeg) para revisar un problema.
- `--musica on|off` y `--efectos on|off` (las dos en `on` por defecto). Con las dos en `off` y sin voz, el video va sin
  audio.
- `--lufs <número>`: volumen final (−20 por defecto; más negativo = más bajo).

## Audio: música, efectos y voz

**Todo el audio es original y se genera con código** (`scripts/lib/demo-video/audio.mjs`): osciladores (onda cuadrada,
triángulo y seno) y ruido, calculados muestra por muestra en JavaScript. No se descarga ninguna canción, no se usa
ningún sample ni banco de sonidos y no hay licencias de terceros: cada nota y cada efecto sale de una fórmula de ese
archivo, con una semilla fija (el mismo video suena igual cada vez).

**Música** (chiptune de 8 bits, como los paisajes pixel de CierreFlow):

- Do mayor, 116 BPM, progresión I–V–vi–IV (Do–Sol–Lam–Fa), sin cambios bruscos.
- Instrumentos: melodía en onda cuadrada al 25 % con un poco de vibrato, arpegio en cuadrada al 50 %, bajo en
  triángulo de 16 escalones (como el de las consolas de 8 bits) con su octava muy baja para que se oiga en la bocina
  de un celular, y batería de ruido (bombo, caja y platillo).
- Estructura con la duración exacta del video: un _sting_ de entrada en la portada (arpegio ascendente y un brillo),
  el loop en secciones de 8 compases que alternan melodía y solo acompañamiento (para que no canse), y un cierre IV–V
  que resuelve en un acorde de Do justo en la tarjeta final.
- Volumen: su nivel RMS va 20 dB debajo del pico de un "pop" (`MUSIC_BELOW_EFFECTS_DB`).

**Efectos**, sincronizados con lo que Playwright hizo de verdad (`record.mjs` anota la hora de cada evento con el
mismo reloj que los cuadros):

| Efecto                          | Cuándo                                                             | Cómo se genera                                  |
| ------------------------------- | ------------------------------------------------------------------ | ----------------------------------------------- |
| "Pop" suave                     | Cada toque (el `pointerdown` real del navegador)                   | Seno que cae de tono, 70 ms                     |
| "Whoosh"                        | Cada cambio de escena, de la portada a la app y de la app al cierre | Ruido con un filtro pasabanda que barre         |
| Teclitas                        | Cada tecla en "Agregar rápido" (el `keydown` real)                 | Clic de ruido de 18 ms con un tono agudo        |
| "Ding"                          | Cuando aparece la vista previa del mensaje de WhatsApp             | Campana de parciales armónicos (Mi6)            |
| Moneda de 8 bits                | Al llegar a la oportunidad ganada en el tablero y al ver las ventas del mes | Cuadrada: Si5 corto y Mi6 que se apaga |

**Voz:** si existe `demo/voz.m4a` (no se sube a Git), se mezcla desde el segundo 0 (se recorta o se completa con
silencio) y la música baja 8 dB mientras se oye la voz (_ducking_), con subida rápida y bajada lenta. Ojo: es el
mismo archivo para todos los talleres.

**Mezcla final:** se quitan graves que un celular no reproduce (pasa altos de 90 Hz), se lleva a **−20 LUFS**
integrados (`--lufs` lo cambia, de −30 a −10) con un limitador para que el pico verdadero no pase de −1.5 dBTP, y se
codifica en AAC estéreo de 48 kHz a 128 kb/s. El comando mide el audio ya codificado y, si se desvía más de 0.5 LU o
el pico se pasa, ajusta y vuelve a codificar. El final imprime la medición, por ejemplo
`Audio: -20.1 LUFS, pico -2.1 dBTP`.

Primero se usó −16 LUFS (lo típico de redes), pero en la bocina de un celular se oía muy fuerte; con −20 todo baja
parejo. A ese nivel el limitador no toca los efectos: el pico de un "pop" queda 20 dB arriba del nivel de la música, y
el comando lo imprime. Si subes el volumen (por ejemplo `--lufs -16`), el limitador recorta los picos de los efectos
y esa distancia baja a unos 17 dB.

## Qué hace por dentro

1. Compila la app con la URL y la llave publicable de `supabase status` y se niega a grabar si el build apunta a otra
   base (`scripts/demo-video.mjs`).
2. Sirve el build en `http://localhost:4180` y toma la huella de la base local (como el guardián de la seed de E2E).
3. Crea un negocio temporal: cuenta owner `demo.video.…@example.com`, el negocio con su giro, la plantilla, los
   clientes y sus oportunidades (`scripts/lib/demo-video/local.mjs`).
4. Graba las 5 escenas con Playwright en 390×844 con densidad 2 (`record.mjs`): toques y deslizamientos visibles,
   escritura a velocidad humana, el botón "Abrir WhatsApp" resaltado **sin abrirse**. El navegador bloquea todo lo
   que no sea local (incluido wa.me) y oculta los avisos emergentes.
   Antes de grabar cada escena espera a que no haya nada cargando a la vista (skeletons, indicadores girando, avisos
   emergentes, imágenes sin cargar); si en 10 s no se calma, lo avisa. Los acercamientos nunca cortan texto a lo
   ancho: la escala baja hasta que el elemento y todo el texto que se ve en esa franja caben con margen (si no se
   puede acercar al menos 4 %, no se acerca).
5. Borra el negocio y la cuenta, y compara la huella: si la base cambió, el comando falla.
6. Arma el video con ffmpeg (`compose.mjs`, `cards.mjs`): celular con marco y esquinas redondeadas sobre el paisaje
   pixel art, fundidos de 0.6 s entre escenas, acercamientos suaves, subtítulos grandes en la franja superior que
   entran y salen con un fundido corto (nunca dos encimados), portada de 3.5 s ("Así se vería … en CierreFlow", con
   la nota "Ejemplo con datos ficticios"; el nombre del taller nunca se parte entre renglones del título: va completo
   en un renglón o, si no cabe, en dos parejos, y si ni así cabe la letra del título se achica) y cierre de 4.5 s con la frase del JSON y, si `cierreContacto` no es
   `false`, "CierreFlow · cierreflow.contacto@gmail.com". Al final arma la hoja de contacto.

Los emojis de la plantilla (👋) se dibujan con la fuente de emojis de Windows si existe
(`C:\Windows\Fonts\seguiemj.ttf`); WSL no trae una.

## Cuidado

- Después de correrlo, `dist/` queda compilado contra Supabase local (igual que después de `pnpm test:e2e`). Antes de
  desplegar, compila con las variables de producción (`DEPLOYMENT.md`).
- Los clientes, montos y teléfonos del video son inventados: preséntalo como un ejemplo, no como datos del taller.

## Si falla

| Mensaje                                         | Qué hacer                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| "Supabase local no está encendido"              | Enciende Docker Desktop y corre `pnpm db:start`.                                            |
| "El servidor local no arrancó en …:4180"        | Algo usa el puerto 4180 (otro `vite preview`): ciérralo.                                    |
| "No encontré ffmpeg"                            | Instálalo (ver arriba) o define `FFMPEG`.                                                   |
| "El negocio demo quedó incompleto"              | Alguna `etapa` no existe en el embudo del `sector` elegido.                                 |
| "La base local cambió después de borrar…"       | No debería pasar: el negocio se borra aunque la grabación falle. Revisa la tabla que nombra. |
| Se interrumpió con Ctrl+C                        | El negocio temporal se borra al salir; si se cortó la luz, búscalo por correo `demo.video.%@example.com`. |
