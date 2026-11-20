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

Si algo del JSON no cumple, el comando lo dice todo junto antes de tocar la base.

## Reglas del JSON

| Campo                                 | Regla                                                                                              |
| ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `oportunidades`                       | Exactamente 4, con servicio y vehículo distintos.                                                  |
| `seguimiento`                         | Exactamente una `"vencido"` (la que se abre en Seguimientos). Ganado y Perdido llevan `"sin"`.     |
| `etapa`                               | Debe existir en el embudo del giro. Con `"sector": "general"`: Nuevo, Contactado, Cotización enviada, Negociación, Ganado, Perdido. Al menos una en Ganado (ventas del mes). |
| Teléfonos                             | Solo del rango ficticio +1 202 555 0101–0199. Si no pones `telefono`, se asigna uno.               |
| `sector`                              | Código del giro en CierreFlow (`general` por defecto). Ojo: `auto_repair` no tiene "Negociación". |
| `usuario`                             | Nombre del saludo "Hola, …" de Inicio (por defecto "Equipo").                                      |
| `subtitulos` (opcional)               | Cambia el texto de una escena: `inicio`, `tablero`, `agregar`, `seguimientos`, `whatsapp`, `ventas`. Máximo 8 palabras por línea (se parten solos). |

Además de las 4 oportunidades, el negocio temporal lleva 6 contactos de relleno ("Andrea Demo", "Luis Demo"…), sin
oportunidades, para que Inicio no se vea vacío.

## Opciones

- `--copiar-a <ruta.mp4>`: copia el video ahí (tiene prioridad sobre `copiarA`).
- `--sin-build`: no vuelve a compilar la app (más rápido al repetir). Igual revisa que `dist/` apunte a Supabase
  local.
- `--conservar-cuadros`: deja la carpeta de trabajo `demo/videos/.trabajo-<taller>/` (cuadros, línea de tiempo y
  grafos de ffmpeg) para revisar un problema.

## Voz y música

Sin música, para no tener problemas de licencias. Si existe `demo/voz.m4a`, se mezcla como voz en off (se recorta o
se completa con silencio a la duración del video); si no, el video va sin audio. `demo/voz.m4a` no se sube a Git.

## Qué hace por dentro

1. Compila la app con la URL y la llave publicable de `supabase status` y se niega a grabar si el build apunta a otra
   base (`scripts/demo-video.mjs`).
2. Sirve el build en `http://localhost:4180` y toma la huella de la base local (como el guardián de la seed de E2E).
3. Crea un negocio temporal: cuenta owner `demo.video.…@example.com`, el negocio con su giro, la plantilla, los
   clientes y sus oportunidades (`scripts/lib/demo-video/local.mjs`).
4. Graba las 5 escenas con Playwright en 390×844 con densidad 2 (`record.mjs`): toques y deslizamientos visibles,
   escritura a velocidad humana, el botón "Abrir WhatsApp" resaltado **sin abrirse**. El navegador bloquea todo lo
   que no sea local (incluido wa.me) y oculta los avisos emergentes.
5. Borra el negocio y la cuenta, y compara la huella: si la base cambió, el comando falla.
6. Arma el video con ffmpeg (`compose.mjs`, `cards.mjs`): celular con marco y esquinas redondeadas sobre el paisaje
   pixel art, acercamientos suaves, subtítulos grandes en la franja superior, portada de 3 s ("Así se vería … en
   CierreFlow", con la nota "Ejemplo con datos ficticios") y cierre de 4 s con la frase del JSON y
   "CierreFlow · cierreflow.contacto@gmail.com".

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
