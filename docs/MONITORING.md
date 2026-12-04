# Propuesta de monitoreo gratuito

> Estado (2026-11-18, decisiones del usuario): **Workers Logs activo** en el plan gratuito, sin datos personales (§2.3). **UptimeRobot Free configurado el 2026-11-18** (§3.6): 3 monitores Keyword, los 3 en Up, y prueba de alerta con correo recibido. El endpoint propio para errores del navegador (§2.4) **sigue como propuesta**: es una ruta pública y el rate limiting del Worker no se aplica en la cuenta Free.
>
> Documentación oficial consultada el **2026-11-18** (lista en §6). Los planes gratuitos cambian: se vuelven a revisar antes de activar. Lo que no pude confirmar en una fuente oficial está marcado como **"sin verificar"**.

## 0. Recomendación en una línea

**Errores:** Workers Logs de Cloudflare (`observability.enabled`) más un endpoint propio `POST /api/v1/client-errors` para los errores del navegador, sin terceros y sin cambiar la CSP. **Caídas:** UptimeRobot Free con 3 monitores y alertas a `cierreflow.contacto@gmail.com`. Se pasa a Sentry Developer cuando haga falta recibir alertas de errores, a más tardar en el lanzamiento abierto.

## 1. Estado actual (comprobado el 2026-11-18)

- **Worker (antes del 2026-11-18):** `app.onError` registraba el error con `console.error` (`worker/index.ts`). `wrangler.jsonc` **no** tenía bloque `observability`, así que esos registros solo se veían en vivo con `pnpm exec wrangler tail`. Hoy: §2.3.
- **Navegador:** `RouteErrorPage` (`src/app/routes/route-error-page.tsx`) muestra el error al usuario, pero nadie se entera.
- **Caídas:** no hay monitor. Si la app se cae, nos enteramos cuando un cliente avisa.
- Comprobación manual con `curl` (sin crear nada):

  | URL | Resultado |
  | --- | --- |
  | `https://cierreflow.cierreflow.workers.dev/api/v1/health` | `200` en 0.16 s, cuerpo `{"status":"ok"}` |
  | `https://cierreflow.cierreflow.workers.dev/` | `200` en 0.12 s, HTML con `<title>CierreFlow</title>` |
  | `https://dpqcnkhzsamtifyxiaux.supabase.co/auth/v1/health` sin llave | `401`, `"No API key found in request"`, `"No 'apikey' request header or url param was found."` |

  La URL de Supabase **con** la llave publicable no se probó en esta revisión.

## 2. Errores de la SPA y del Worker

### 2.1 Opciones a $0

| | A. Sentry Developer | B. Workers Logs de Cloudflare | C. Endpoint propio → Workers Logs |
| --- | --- | --- | --- |
| Qué cubre | SPA y Worker | Solo el Worker | Errores de la SPA, que el Worker registra en B |
| Cuenta nueva | Sí (Sentry) | No: ya usamos Cloudflare | No |
| Límite gratuito | 5,000 errores al mes, 1 usuario, 30 días de historial, 5 M de *spans*, 50 repeticiones de sesión, 1 monitor de *cron*, 1 monitor de disponibilidad, 1 GB de adjuntos | **200,000 eventos de log al día, 3 días de retención**; máx. 256 KB por log | Lo de B, más 1 petición del Worker por error (de las 100,000 diarias) |
| Si se rebasa | — | La página **no dice** qué pasa en Free al rebasar 200,000 | Igual que B |
| Agrupa errores repetidos | Sí | No | No |
| Alertas por correo | Sí | La página no menciona alertas | No |
| Mapas de código (*source maps*) | Sí | No | No |
| Dónde quedan los datos | EE. UU. (Iowa) o UE (Fráncfort), se elige al crear la organización y no se puede cambiar | Centros de datos de Cloudflare en cualquier país, salvo que la cuenta tenga un *Customer Metadata Boundary* | Igual que B |
| Cambios en el código | SDK en la SPA y en el Worker; el Worker necesita la bandera `nodejs_compat` | Un bloque en `wrangler.jsonc` | Un listener en la SPA y una ruta en el Worker |
| Cambio de CSP | Sí, salvo con *tunnel* (§2.5) | No | No (mismo origen) |
| Plan de pago siguiente | Team, $29 USD/mes (o $26 anual) | Workers Paid: 20 M eventos al mes incluidos, luego $0.60 USD por millón; 7 días de retención | — |

Otras opciones descartadas:
- **Better Stack:** su plan gratuito incluye 100,000 excepciones al mes, pero la página de precios lo limita a **"proyectos personales"**, y CierreFlow es comercial.
- **Cloudflare Analytics Engine, D1 o Logpush:** más trabajo que B sin ventaja clara a esta escala.

### 2.2 Recomendación: B + C durante el piloto

- **Sin cuentas nuevas ni terceros:** los errores no salen de Cloudflare, que ya procesa todo el tráfico de la app. Es lo más sencillo de explicar en el aviso de privacidad.
- **Sin cambio de CSP:** el navegador solo habla con su propio origen.
- **Suficiente para el piloto** (2 negocios): 200,000 eventos al día sobran.
- **Lo que no da: alertas.** Alguien tiene que revisar los logs. Se revisan lunes y jueves (`OPERACION-PILOTO.md` §8).

**Cuándo cambiar a Sentry Developer** (requiere autorización para crear la cuenta):
- antes de abrir el registro a cualquiera (fase "Lanzamiento abierto" de `ROADMAP.md`);
- o si los errores necesitan agruparse y avisar por correo.

Al cambiar, se usa el *tunnel* por el Worker (§2.5) para no abrir la CSP a un tercero.

### 2.3 Workers Logs (B) — activo desde el 2026-11-18

Configuración real en `wrangler.jsonc` (comprobada en `tests/config/wrangler-config.test.ts`):

```jsonc
"observability": {
  "enabled": true,
  "head_sampling_rate": 1,
  "redact_query_string": true,          // sin ?query en las URL de los registros
  "logs": {
    "enabled": true,
    "invocation_logs": false,           // sin el registro automático de cada petición (IP, cabeceras, URL)
    "persist": true
  },
  "traces": { "enabled": false }
}
```

- **Qué se guarda:** solo lo que escribe `worker/services/log.ts`, una línea JSON por evento con `level`, `event`, `method`, `path` y, en los errores, `error.name` y `error.message`. Antes de escribir, `scrub()` cambia correos, teléfonos, JWT, llaves `sb_…`, `Bearer …`, UUID y tokens hexadecimales por `[correo]`, `[teléfono]`, `[token]`, `[llave]` e `[id]`, y recorta a 300 caracteres.
- **Qué no se guarda:** IP, cabeceras (incluidas `Authorization` y `User-Agent`), cuerpo de la petición, query string ni el objeto de error completo.
- **Eventos hoy:** `unhandled_error` (cualquier error no controlado, desde `app.onError`) y `rate_limiter_unavailable` (si el binding falla). Una ruta que no existe no se registra.
- Pruebas: `tests/integration/worker/log.test.ts` (un error real con correo, teléfono, id, IP, `User-Agent` y query string queda registrado sin ninguno de ellos).
- Dónde verlos: Cloudflare → Workers & Pages → `cierreflow` → **Observability** (o `pnpm exec wrangler tail` en vivo). Se conservan 3 días en el plan gratuito.
- **Revisión:** lunes y jueves, en `OPERACION-PILOTO.md` §8: Workers Logs no manda alertas y el plan gratuito guarda 3 días, así que una revisión semanal perdería errores.
- **Estar en `wrangler.jsonc` no basta (incidente del 2026-11-18).** La configuración de observability es del Worker, no de cada versión.
  - `wrangler deploy` (4.164) sube la versión y después la aplica con otra petición (`PATCH …/script-settings`).
  - Si esa petición falla, wrangler se traga el error y solo avisa *"Could not apply service and environment tags…"*. El despliegue parece correcto.
  - Así pasó: el Worker tenía `observability: null` en la API desde el despliegue `245c7fca`, y el panel mostraba Logs apagado y sugería `"observability": { "enabled": false }`.
  - Por eso se despliega con **`pnpm deploy:worker`**: `wrangler deploy` y luego `pnpm check:worker-observability`. Esa comprobación lee la configuración real en la API de Cloudflare con la sesión de wrangler, sin mostrar el token, y falla si los registros están apagados, si los invocation logs están encendidos o si los traces no coinciden con `wrangler.jsonc`. La lógica está probada en `tests/config/worker-observability.test.ts`.
  - **No cambies Observability desde el panel:** el siguiente despliegue lo regresaría a `wrangler.jsonc`, y entre tanto la comprobación falla.

### 2.4 Endpoint propio para la SPA (C)

**Navegador** (`src/lib/report-error.ts`, propuesto):
- Escucha `window.onerror`, `unhandledrejection` y los errores que ya captura `RouteErrorPage`.
- Envía con `fetch('/api/v1/client-errors', { method: 'POST', keepalive: true, … })`.
- **Máximo 5 reportes por carga de página**, y no repite el mismo error (huella de mensaje + primera línea de la pila en `sessionStorage`, dentro de `try/catch`).
- Nunca lanza un error propio: si el envío falla, lo ignora.

**Cuerpo** (todo limpio de datos personales, §2.6):

| Campo | Contenido | Límite |
| --- | --- | --- |
| `name` | `TypeError`, `ChunkLoadError`… | 100 caracteres |
| `message` | Mensaje limpio | 500 |
| `stack` | Pila limpia, solo `archivo:línea:columna` | 4 KB |
| `route` | Patrón de la ruta, p. ej. `/app/:orgId/contactos/:contactId`; nunca la URL real con su `?query` o `#hash` | 200 |
| `release` | Hash del commit, inyectado en el build | 40 |
| `browser` | Familia y versión mayor (`Chrome 142`), no el *user agent* completo | 50 |

No se envía: id de usuario, correo, id de organización, contenido de formularios ni el campo `details` de los errores de Postgres. Por ejemplo, el error `23505` de un contacto duplicado incluye el correo en `details`.

**Worker** (`worker/routes/client-errors.ts`, propuesto):
- Acepta solo `POST` con `Content-Type: application/json`, cuerpo de 8 KB como máximo y `Origin` igual al de la app. Si algo no cumple, responde `400` o `403` sin registrar.
- Valida con Zod (ya es dependencia del repo) y vuelve a limpiar en el servidor: no confía en la limpieza del navegador.
- Registra **una** línea JSON con `console.warn` y responde `204`.
- No registra la IP (`cf-connecting-ip`) ni las cabeceras.
- No requiere sesión, porque hay errores antes del inicio de sesión.

**Riesgo de abuso:** cualquiera puede llamar a esta ruta, y el rate limiting del Worker **no se aplicaba en la cuenta Free** (`DEPLOYMENT.md` §4; desde el 2026-12-04 lo lleva un Durable Object, comprobado en producción). Un abuso consumiría las 100,000 peticiones diarias del Worker y los 200,000 logs diarios. Mitigaciones:
- respuesta corta, sin acceso a la base;
- variable `CLIENT_ERRORS_ENABLED` en `wrangler.jsonc` para apagar la ruta con un despliegue;
- resolver el rate limiting real antes del lanzamiento abierto, como ya está previsto.

**Pruebas** (cuando se implemente):
- Vitest de limpieza: correos, teléfonos, JWT y llaves salen como `[correo]`, `[teléfono]`, `[token]` y `[llave]`.
- Integración del Worker: `Origin` ajeno → `403`; cuerpo de más de 8 KB → `413`; cuerpo válido → `204` y una línea de log sin datos personales.
- E2E: un error forzado en la SPA genera exactamente un `POST`.

### 2.5 Cambios de CSP según la opción

La CSP actual (`public/_headers`) es `connect-src 'self' __SUPABASE_CONNECT_SRC__`.

| Opción | Cambio en `connect-src` |
| --- | --- |
| B y C (recomendada) | **Ninguno**: `/api/v1/client-errors` es `'self'`. |
| Sentry directo | Agregar el host de ingesta del DSN (formato `https://o<ID>.ingest.us.sentry.io` en la región de EE. UU.; **tomar el host exacto del DSN**, sin verificar aquí). Sin `script-src` nuevo: el SDK va en el bundle, no se carga desde un CDN. |
| Sentry con *tunnel* | **Ninguno**: el SDK envía a una ruta propia (`/api/v1/monitoring/sentry`, propuesta) y el Worker la reenvía a Sentry. La documentación de Sentry recomienda este *tunnel* contra los bloqueadores de anuncios. Cuesta 1 petición del Worker por evento. |
| Monitores de disponibilidad (§3) | Ninguno: consultan desde fuera, no desde el navegador. |

`_headers` no admite variables: un origen nuevo se agrega como `__SUPABASE_CONNECT_SRC__` (sustitución en `vite.config.ts`), con prueba E2E de "sin violaciones de CSP".

### 2.6 Privacidad (LFPDPPP)

- **Sin datos personales en los errores.** Limpieza obligatoria, en el navegador **y** en el Worker:
  - correos (`algo@dominio.tld`) → `[correo]`;
  - teléfonos (secuencias de 8 o más dígitos, con `+`, espacios o guiones) → `[teléfono]`;
  - JWT (`eyJ….….…`) → `[token]`;
  - llaves (`sb_publishable_…`, `sb_secret_…`) → `[llave]`;
  - URL sin `?query` ni `#hash`;
  - textos de más de 500 caracteres, recortados.
- Los UUID (de contactos u oportunidades) se conservan: no identifican a una persona por sí solos y sirven para depurar.
- **Con Sentry:** el SDK de Cloudflare envía por defecto datos de identidad (IP e id del usuario), cuerpos HTTP y parámetros de la URL. Hay que configurarlo para no enviarlos (`dataCollection`, con `userInfo: false`), además de `beforeSend` para limpiar y **sin Session Replay**. En la SPA, confirmar el valor por defecto de `sendDefaultPii` en la documentación vigente y fijarlo en `false`.
- **Ubicación de los datos:** Workers Logs puede guardarse en centros de datos de Cloudflare en cualquier país; en Sentry se elige EE. UU. o la UE al crear la organización, y no se puede cambiar. En los dos casos son transferencias a un encargado: se mencionan en el aviso de privacidad, que ya está pendiente de revisión legal.
- Retención: 3 días en Workers Logs Free y 30 días en Sentry Developer. Menos tiempo, menos riesgo.

## 3. Caídas del sitio (disponibilidad)

### 3.1 Qué revisar

| # | Qué | URL | Se considera arriba si… | Costo para nosotros |
| --- | --- | --- | --- | --- |
| 1 | Worker / API | `https://cierreflow.cierreflow.workers.dev/api/v1/health` | `200` y contiene `"status":"ok"` | 1 petición del Worker por revisión (cada 5 min = 288 al día de 100,000) |
| 2 | SPA (estáticos) | `https://cierreflow.cierreflow.workers.dev/` | `200` y contiene `CierreFlow` | Gratis: los estáticos no ejecutan el Worker |
| 3 | Supabase Auth | `https://dpqcnkhzsamtifyxiaux.supabase.co/auth/v1/health?apikey=<llave publicable>` | contiene `GoTrue` (con `GET`; con `HEAD` responde `405`) | Ninguno |

- Para el #3 se usa la llave **publicable** (`sb_publishable_…`), que es pública por diseño: ya va en el JavaScript de la app. **Nunca la llave secreta.** Sin llave, Supabase responde `401`, y el mensaje indica que acepta la llave en la cabecera o en el parámetro de la URL (comprobado, §1).
- `/api/v1/health` solo demuestra que el Worker responde; no revisa Supabase. Por eso el #3 va aparte.

### 3.2 Opciones a $0

| Opción | Plan gratuito (consultado 2026-11-18) | Problemas | Veredicto |
| --- | --- | --- | --- |
| **UptimeRobot Free** | 50 monitores, cada **5 min**, monitores HTTP y de palabra clave, 1 página de estado básica, 3 meses de historial, "solo 5 integraciones". La tarjeta del plan dice "Good for personal and commercial projects". Alertas por correo: confirmadas en otras páginas de UptimeRobot, no en la tabla de precios | 5 min de intervalo; la lista exacta de canales gratuitos se confirma en el panel | **Recomendada** |
| Better Stack (gratis) | 10 monitores y *heartbeats*, 1 página de estado, alertas por Slack y correo. La página no publica el intervalo (**sin verificar**) | La página de precios dice "Free for personal projects" | Descartada para un SaaS comercial |
| Cloudflare Health Checks | **No incluidas en el plan Free** (0 revisiones); Pro: 10, Business: 50 | Requiere un plan de pago. Además, los planes Pro son por zona (dominio propio), que no tenemos (deducción, no lo dice la página) | Descartada |
| Sentry Developer | Incluye 1 monitor de disponibilidad | Solo 1 URL; tiene sentido si ya se usa Sentry para errores | Complemento futuro |
| GitHub Actions programado | Ver §3.3 | Consume el presupuesto de minutos que usan los respaldos | Descartada |

### 3.3 GitHub Actions: cuánto costaría

- Hoy GitHub Free da **$12 USD de cómputo incluido al mes** en repos privados (lo dice en dólares, no en minutos). A $0.006 por minuto de Linux (2 núcleos), son **≈ 2,000 minutos** (cálculo propio).
- **Cada job se redondea hacia arriba al minuto completo**: un `curl` de 5 segundos cuenta como 1 minuto.
- Sin método de pago, al acabarse lo incluido **se bloquea el uso**. Eso detendría también el **respaldo diario** (`.github/workflows/respaldo-diario.yml`, ≈ 62 minutos al mes), que comparte el mismo presupuesto.
- El mismo presupuesto lo usa la **suite de pruebas** (`.github/workflows/pruebas.yml`, desde 2026-11-18): un solo job por push o PR a `main` que no sea solo de documentación. La primera corrida tardó 5 min 20 s (≈ 6 minutos cobrados, `PROGRESS.md`): 30 corridas al mes serían ≈ 180 minutos, el 9 % de lo incluido. El escaneo de secretos (`secretos.yml`, en cada push a cualquier rama, también de solo documentación) cuesta 1 minuto por push.

| Frecuencia | Ejecuciones al mes | Minutos (mes de 30 / 31 días) | Porcentaje de los ≈ 2,000 |
| --- | --- | --- | --- |
| Cada 5 min (el mínimo que permite GitHub) | 8,640 / 8,928 | 8,640 / 8,928 | 432 % / 446 %: imposible |
| Cada 15 min | 2,880 / 2,976 | 2,880 / 2,976 | 144 % / 149 %: imposible |
| Cada 30 min | 1,440 / 1,488 | 1,440 / 1,488 | 72 % / 74 % |
| Cada hora | 720 / 744 | 720 / 744 | 36 % / 37 % |

Además, GitHub avisa que las ejecuciones programadas pueden **retrasarse o descartarse** cuando hay mucha carga, sobre todo al inicio de cada hora. Un monitor cada hora que puede no correr no sirve para enterarse a tiempo de una caída, y aun así se come más de un tercio del presupuesto. **Descartado.**

### 3.4 Pausa de Supabase Free

- Supabase pausa un proyecto Free si **no recibe suficiente "actividad de base de datos de usuarios" durante 7 días**. Avisa por correo **una semana antes** y otra vez al pausarlo. El proyecto pausado se puede restaurar hasta **1 año** después. Los planes de pago nunca se pausan.
- Para evitarlo, la página sugiere entrar al proyecto desde el panel, hacer llamadas a la API o usar la app conectada.
- **¿Un monitor que consulta `/auth/v1/health` lo mantiene activo? No está garantizado.** El criterio oficial es "actividad de base de datos de usuarios", y esa ruta revisa el servicio de Auth, no necesariamente la base. La página no dice si cuenta, ni si cuentan el trabajo `pg_cron` diario o el respaldo diario (sin verificar en los tres casos). Una consulta a una tabla con la llave publicable devolvería `42501` por la RLS, así que tampoco sería una forma confiable.
- **Propuesta:**
  - no construir un "mantener vivo" artificial;
  - durante el piloto, el uso real de los negocios de prueba y el correo de aviso de Supabase bastan: si llega el aviso, se entra al panel;
  - la solución de fondo ya está decidida: **Supabase Pro antes de tener clientes que dependan de la app** (`ROADMAP.md`, `ARCHITECTURE.md` §5.2).

### 3.5 Recomendación

**UptimeRobot Free** con los 3 monitores de §3.1, cada 5 minutos, con alertas a `cierreflow.contacto@gmail.com`.

- Es la única opción gratuita revisada que permite uso comercial, no requiere dominio y no toca los minutos de GitHub.
- Con 5 minutos de intervalo, una caída se detecta en 5 a 10 minutos.
- Si más adelante se adopta Sentry, su monitor de disponibilidad incluido puede duplicar el #1 como respaldo.

**Qué hacer cuando llegue una alerta** (para agregar a `OPERACION-PILOTO.md`):

| Monitor caído | Qué revisar |
| --- | --- |
| #1 y #2 | Estado de Cloudflare (https://www.cloudflarestatus.com) y el panel del Worker. Si fue un despliegue reciente: `pnpm exec wrangler deployments list` y volver a la versión anterior con `pnpm exec wrangler rollback`. |
| Solo #1 | El Worker falla pero los estáticos no: `pnpm exec wrangler tail` para ver el error. |
| Solo #3 | Estado de Supabase (https://status.supabase.com) y si el proyecto quedó pausado (correo de Supabase o panel). |

### 3.6 Paso a paso para el usuario (UptimeRobot)

> **Autorizado por el usuario el 2026-11-18; la cuenta la crea el usuario.** Plan gratuito, sin tarjeta. Los nombres de los botones pueden cambiar: sigue la interfaz vigente. Toma unos 15 minutos más la espera de la prueba de alerta.

1. Entra a https://uptimerobot.com y regístrate en el plan **Free** con `cierreflow.contacto@gmail.com`. Usa una contraseña única, guárdala en tu gestor de contraseñas y activa la verificación en dos pasos si la ofrece.
2. Confirma el correo con el enlace que te mandan.
3. Revisa que `cierreflow.contacto@gmail.com` aparezca como contacto de alertas (el correo de la cuenta suele quedar por defecto).
4. **Monitor 1, "CierreFlow API":**
   - tipo **Keyword** (palabra clave);
   - URL `https://cierreflow.cierreflow.workers.dev/api/v1/health`;
   - palabra `"status":"ok"`, con la alerta "si la palabra **no** aparece";
   - intervalo de 5 minutos y alerta por correo.
5. **Monitor 2, "CierreFlow app":** tipo Keyword, URL `https://cierreflow.cierreflow.workers.dev/`, palabra `CierreFlow`, alerta "si no aparece", 5 minutos.
6. **Monitor 3, "Supabase Auth":**
   - copia la llave publicable desde el panel de Supabase: proyecto **CierreFlow** → **Project Settings** → **API Keys** → la que empieza con `sb_publishable_` (es pública: ya va en el JavaScript de la app). **Nunca** copies la que empieza con `sb_secret_`;
   - tipo **Keyword** (no HTTP(s)), URL `https://dpqcnkhzsamtifyxiaux.supabase.co/auth/v1/health?apikey=<llave publicable>`, palabra `GoTrue`, alerta "si no aparece", 5 minutos;
   - **por qué Keyword:** el tipo HTTP(s) de UptimeRobot consulta con `HEAD` y esa ruta de Supabase responde `405 Method Not Allowed` a `HEAD` (con `GET`, `200`; comprobado con `curl` el 2026-11-18). El tipo Keyword descarga la página con `GET`;
   - la llave va en la URL: en el plan Free, las cabeceras HTTP personalizadas son Premium (visto en el panel el 2026-11-18).
7. **No publiques una página de estado** por ahora. Si la creas, que no muestre las URL de los monitores.
8. **Prueba de alerta:**
   - crea un monitor temporal tipo HTTP(s) a `https://cierreflow.cierreflow.workers.dev/api/v1/no-existe`, que responde `404`;
   - en 5 a 10 minutos debe llegar el correo de "caído" a `cierreflow.contacto@gmail.com`;
   - borra ese monitor.
9. Avísame cuando esté. Yo lo anoto en `OPERACION-PILOTO.md` y en `PROGRESS.md`, con el resultado de la prueba de alerta.

## 4. Errores del navegador (pendiente)

Workers Logs ya registra los errores del Worker. Los del navegador (§2.4) siguen sin reportarse: el endpoint `/api/v1/client-errors` se implementa cuando haya rate limiting real en el Worker (fase "Lanzamiento abierto", paso 7) o cuando se adopte Sentry con *tunnel*. Pasos y pruebas: §2.4.

## 5. Riesgos y pendientes

- Workers Logs no avisa: un error grave puede pasar días sin que nadie lo vea si no se hace la revisión de lunes y jueves.
- `/api/v1/client-errors` (no implementado) sería una ruta pública sin rate limiting efectivo en la cuenta Free (§2.4).
- No está documentado qué pasa al rebasar los 200,000 logs diarios en Workers Free. Hoy solo se registran errores, así que el volumen es mínimo.
- La pausa de Supabase Free no se resuelve con monitores (§3.4); se resuelve con Pro.
- Faltan por verificar:
  - los canales de alerta exactos del plan gratuito de UptimeRobot;
  - el intervalo del plan gratuito de Better Stack;
  - el host de ingesta de Sentry;
  - el valor por defecto de `sendDefaultPii` en el SDK de navegador de Sentry.

## 6. Fuentes consultadas (2026-11-18)

- Sentry, precios: https://sentry.io/pricing/
- Sentry, ubicación de los datos: https://docs.sentry.io/organization/data-storage-location/
- Sentry, Cloudflare (`nodejs_compat`, datos que envía por defecto): https://docs.sentry.io/platforms/javascript/guides/cloudflare/
- Sentry, datos sensibles: https://docs.sentry.io/platforms/javascript/data-management/sensitive-data/
- Sentry, solución de problemas (*tunnel*): https://docs.sentry.io/platforms/javascript/troubleshooting/
- Cloudflare Workers Logs (límites, `observability`, ubicación de los datos; página modificada el 2026-11-18): https://developers.cloudflare.com/workers/observability/logs/workers-logs/
- Cloudflare Health Checks (disponibilidad por plan): https://developers.cloudflare.com/health-checks/
- UptimeRobot, precios: https://uptimerobot.com/pricing/
- Better Stack, precios: https://betterstack.com/pricing
- GitHub Actions, facturación ($12 incluidos en Free): https://docs.github.com/en/billing/concepts/product-billing/github-actions
- GitHub Actions, precio por minuto y redondeo por job: https://docs.github.com/en/billing/reference/actions-runner-pricing
- GitHub Actions, evento `schedule` (mínimo 5 min, retrasos): https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows
- Supabase, pausa de proyectos Free: https://supabase.com/docs/guides/platform/free-project-pausing
