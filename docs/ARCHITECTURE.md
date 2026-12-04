# Arquitectura

> Estado: **aprobado** (diseño de la sesión 0; dudas resueltas por el usuario el 2026-11-17, ver §8). Documentación y npm consultados el **2026-11-17**.
> Las versiones se fijarán exactas (sin `^`) en `package.json` durante la sesión 1. Si para entonces hay versiones nuevas, se vuelve a comprobar la compatibilidad antes de cambiarlas.

## 1. Entorno de desarrollo auditado (2026-11-17)

| Elemento | Valor | Estado |
| --- | --- | --- |
| Sistema | Ubuntu 26.04.1 LTS sobre WSL2 (kernel 6.6.87.2-microsoft-standard-WSL2), distro `Ubuntu` | ✅ |
| CPU / RAM / disco en WSL | 16 núcleos / 7.6 GiB (laptop con 16 GB; WSL usa ~8 GB) / 954 GB libres | ✅ Con los servicios desactivados de §6 |
| Git | 2.53.0; `user.name`, `user.email` e `init.defaultBranch=main` configurados por el usuario | ✅ |
| Node.js | v26.13.1 (LTS "Lithium", vía nvm 0.41.0) | ✅ |
| pnpm | 12.21.0 (vía corepack 0.36.0) | ✅ |
| Docker | CLI 29.9.3, Compose v5.7.0 (integración WSL de Docker Desktop); el usuario está en el grupo `docker` | ✅ `docker run --rm hello-world` funciona desde la sesión de Claude (comprobado en la sesión 1, 2026-11-17). |
| Supabase CLI | 3.2.0 como `devDependency` del repo (no global); se ejecuta con `pnpm supabase` o los scripts `db:*` | ✅ |
| Playwright (Chromium) | Navegador descargado en `~/.cache/ms-playwright` | ✅ Librerías del sistema (`libnspr4`, `libnss3`, `libnssutil3`, `libasound2`) instaladas por el usuario con `sudo`; `pnpm test:e2e` funciona |

## 2. Vista general

```mermaid
flowchart LR
  B[Navegador<br/>SPA React] -- "supabase-js + llave publicable + JWT<br/>(CRUD con RLS)" --> S[(Supabase<br/>Postgres + Auth)]
  B -- "GET /, /app/*, /assets/*" --> W[Cloudflare Worker]
  B -- "/api/v1/* + Bearer JWT" --> W
  W -- "estáticos (gratis, sin ejecutar el Worker)" --> A[Workers Static Assets]
  W -- "getClaims(JWT) y llave secreta solo tras verificar" --> S
```

- **Un Worker** (`worker/index.ts`, Hono) con `assets`:
  - `not_found_handling: "single-page-application"`;
  - `run_worker_first: ["/api/*"]`;
  - `binding: "ASSETS"`.

  Solo `/api/*` ejecuta el Worker. El resto (HTML, JS, CSS y las rutas de la SPA) se sirve como estático, y esas peticiones son gratuitas e ilimitadas.
- **CRUD:** el navegador habla directamente con Supabase. La RLS protege todo.
- **Worker:** solo hace lo que necesita secretos o lógica de servidor. En el MVP: `GET /api/v1/health`, y más adelante administración o webhooks.
- **Organización activa** en la URL: `/app/:orgId/...`.

## 3. Versiones elegidas y compatibilidad

Las versiones vienen de `npm view <paquete> version` y los rangos de `npm view <paquete> peerDependencies engines`, ambos consultados el 2026-11-17.

| Paquete | Versión | Por qué esta versión / compatibilidad |
| --- | --- | --- |
| Node.js | 26.13.1 LTS | Cumple todos los `engines`: react-router `>=22.22`, vitest `^22.12 \|\| ^24 \|\| >=26`, wrangler `>=22.12`, supabase-js `>=22`, @vitejs/plugin-react `>=22.12`. |
| pnpm | 12.21.0 | Fijado con `packageManager` en `package.json`. pnpm 10+ bloquea los scripts `postinstall`; hay que aprobar en `pnpm-workspace.yaml` (`allowBuilds`) `supabase` (descarga su binario), `workerd` y `esbuild`. |
| **typescript** | **6.0.3** (no 7.0.2) | `typescript-eslint` 8.73.0 exige `typescript >=4.8.4 <6.1.0`. TypeScript 7 (versión nativa) aún no tiene API programática y Microsoft recomienda que las herramientas que la necesitan sigan en 6.0. |
| react / react-dom | 19.3.1 | react-router 8 exige `>=19.2.7`. TanStack Query (`^18 \|\| ^19`) y RHF (`^19`) son compatibles. |
| @types/react / @types/react-dom | 19.3.0 | Compatibles con react-router 8, que exige `>=19.2.0`. |
| vite | 8.3.8 | Con Rolldown/Oxc. Es compatible con @cloudflare/vite-plugin (`^6.1 \|\| ^7 \|\| ^8`), @tailwindcss/vite (`… \|\| ^8`), vitest 5 (`… \|\| ^8`) y @vitejs/plugin-react 6 (`^8`). |
| @vitejs/plugin-react | 6.3.0 | Requiere Vite 8. No usa Babel. |
| @cloudflare/vite-plugin | 1.70.0 (v1 estable) | Peer `wrangler ^4.163.0`. La v2 está en beta (`cf deploy`, `cloudflare.config.ts`) y **no se usa**. |
| wrangler | 4.164.0 | Cumple el peer del plugin. `run_worker_first` con patrones requiere wrangler ≥4.20. |
| hono | 4.13.19 | Sin peers. Middleware `cors` y `secureHeaders` incluidos. |
| tailwindcss / @tailwindcss/vite | 4.3.5 | Tailwind v4 sin `tailwind.config.js`. Navegadores mínimos: Chrome 111, Safari 16.4, Firefox 128. |
| shadcn (CLI) | 4.23.0 | Desde julio de 2026, `init` usa **Base UI** por defecto. Por la decisión del stack (Radix) se inicializa con `--base radix`, **estilo Nova y color base neutral** (decisión del usuario, 2026-11-17). Los componentes importan del paquete unificado `radix-ui` (1.8.1). Formularios con el componente `Field` + `Controller` de RHF; el antiguo `Form` ya no aparece en la documentación. Notificaciones con `sonner` 2.0.8. |
| react-router | 8.5.1 | Modo **data** (`createBrowserRouter` y `RouterProvider` desde `react-router/dom`). `react-router-dom` ya no existe en v8. ESM-only. |
| @tanstack/react-query | 5.108.0 | Peer React `^18 \|\| ^19`. |
| react-hook-form | 7.92.0 | Peer React `^19`. |
| @hookform/resolvers | 7.0.7 | Peer `zod ^3.25 \|\| ^4`, `react-hook-form ^7.55`. Import: `@hookform/resolvers/zod`. |
| zod | 4.6.7 | Zod 4: `z.email()`, opción `error` en vez de `message`. |
| @supabase/supabase-js | 2.119.0 | Node ≥22. Soporta llaves `sb_publishable_` / `sb_secret_` y `auth.getClaims()`. |
| supabase (CLI) | 3.2.0 | **v3 (salió el 2026-11-02):** los comandos apuntan a local por defecto, `--local` ya no hace falta, `[inbucket]` pasa a llamarse `[local_smtp]` (Mailpit). Se instala en el repo y se ejecuta con `pnpm supabase`. |
| eslint | 10.15.0 | Compatible con typescript-eslint (`^10`) y eslint-plugin-react-hooks 7.1.1. |
| typescript-eslint | 8.73.0 | Ver la fila de TypeScript. |
| prettier | 3.10.1 | — |
| vitest | 5.1.0 | Peer Vite `^8`. Para el Worker se usa **`@cloudflare/vitest-plugin` 1.8.4** (peer `vitest ^4.1 \|\| ^5`), que sustituye a `@cloudflare/vitest-pool-workers`; este último solo admite vitest 4. |
| @playwright/test | 1.65.1 | Node ≥20. Los navegadores se descargan en la carpeta del usuario; puede pedir dependencias del sistema con `sudo` (te lo diré si pasa). |
| libphonenumber-js | 1.13.16 | Normaliza teléfonos a E.164 (+52) en el cliente. |
| Añadidas por `shadcn init` (sesión 1) | `cn` 0.5.2 (MIT, de shadcn: sustituye a clsx + tailwind-merge), `class-variance-authority` 0.7.1 (Apache-2.0), `lucide-react` 1.73.0 (ISC), `tw-animate-css` 1.4.0 (MIT), `@fontsource-variable/geist` 5.3.0 (OFL-1.1) | Licencias revisadas con `npm view`. `shadcn` 4.23.0 queda en `devDependencies` (CLI y CSS de build). |
| Añadidas en la sesión 3 | `next-themes` 0.4.6 (MIT; la usa el componente de toasts de shadcn), `@vitest/coverage-v8` 5.1.0 (MIT; peer exacto `vitest 5.1.0`). Componentes shadcn: button, input, label, card, field, sidebar, dropdown-menu, select, sonner, skeleton, separator, alert, avatar, badge, spinner, tooltip, sheet. | Licencias y peers revisados con `npm view` el 2026-11-17. Los textos en inglés para lectores de pantalla de los componentes (`Loading`, `Toggle Sidebar`, `Close`…) se tradujeron. `use-mobile` se reescribió con `useSyncExternalStore` (la regla `react-hooks/set-state-in-effect` lo marcaba). |
| Añadidas en la sesión 10 (diseño) | `@fontsource-variable/geist-mono` 5.3.0 (OFL-1.1, autoalojada), `sharp` 0.35.5 (Apache-2.0, solo `devDependencies`: procesa los paisajes en `pnpm pixelate`; sus binarios de libvips no llegan al build) | Versiones y licencias revisadas con `npm view` el 2026-11-18. `next-themes` se quitó (sesión 10, segunda parte): los toasts van siempre en claro porque la app no tiene modo oscuro. Sistema de diseño: `DESIGN.md`. |
| Añadida el 2026-11-18 (autorizada por el usuario) | `@axe-core/playwright` 4.14.0 (MPL-2.0, solo `devDependencies`; publicada el 2026-10-15; peer `playwright-core >= 1.0.0`, el repo usa 1.65.1). Su dependencia `axe-core` se fija en 4.14.0 con `overrides` en `pnpm-workspace.yaml` porque la 4.14.1 salió dos días antes. | Solo se usa en las E2E (`tests/e2e/support/axe.ts`); no llega al build. La licencia MPL-2.0 es de copyleft por archivo: no aplica a nuestro código mientras no se modifiquen ni distribuyan sus archivos. |
| Añadidas el 2026-11-18 (pedidas por el usuario: importar contactos de CSV y Excel) | `papaparse` 5.7.0 (MIT, sin dependencias; lee CSV), `read-excel-file` 9.3.14 (MIT; lee .xlsx en el navegador), `write-excel-file` 4.1.1 (MIT; arma la plantilla .xlsx), `@types/papaparse` 5.5.2 (MIT, solo `devDependencies`). Transitivas fijadas con `overrides` en `pnpm-workspace.yaml` porque su última versión tenía menos de 2 semanas: `worker-f` 0.1.21 y `graceful-fs` 4.2.11. | Elegidas el 2026-11-18 tras comparar con `exceljs` 4.4.0 (falla `pnpm audit`: `uuid`) y `xlsx` 0.18.5 de npm (2 avisos altos sin versión corregida en npm). `pnpm audit --prod`: "No known vulnerabilities found". Se cargan solo en la pantalla de importar (`import()`), así que no pesan en el resto de la app. La lectura de Excel grandes usa Web Workers `blob:` (CSP `worker-src 'self' blob:`). |
| Herramientas de lint (sesión 1) | `@eslint/js` 10.0.1 (peer `eslint ^10`), `eslint-plugin-react-refresh` 0.5.8 (peer `eslint ^9 \|\| ^10`), `eslint-config-prettier` 10.1.8, `globals` 17.14.0, `@types/node` 26.6.6 | Peers comprobados con `npm view` el 2026-11-17. |
| `compatibility_date` del Worker | `2026-11-16` | No puede ser posterior a lo que soporta el `workerd` instalado (1.20261116.1 en wrangler; 1.20261117.1 en `@cloudflare/vitest-plugin`). |
| Tipos del Worker | `wrangler types` | La documentación recomienda `wrangler types` en lugar de `@cloudflare/workers-types`. Genera `worker-configuration.d.ts` con `--env-interface CloudflareBindings`, para no chocar con el `Env` de Hono. Se versiona en Git y se regenera con `pnpm cf-typegen` tras cambiar `wrangler.jsonc`. |

## 4. Decisiones técnicas que salen de la documentación

1. **Tablas no expuestas por defecto.** Supabase anunció que las tablas nuevas ya no se exponen solas en la Data API; sin `GRANT`, la API devuelve el error `42501`. El calendario de despliegue en la nube no es claro: un mantenedor dijo el 2026-10-27 que se había retrasado. Por eso **cada migración incluye sus `GRANT` explícitos** y `config.toml` declara `[api] auto_expose_new_tables = false`. Así el resultado es el mismo con cualquiera de los dos comportamientos. *Confirmado por el usuario el 2026-11-17.*
2. **Funciones ejecutables por `PUBLIC` por defecto.** Se revoca y se otorga explícitamente, incluidas las funciones auxiliares de RLS (si no, las políticas fallan).
3. **Verificación del JWT en el Worker** con `supabase.auth.getClaims(jwt)`, que funciona con llaves simétricas y asimétricas (ver SECURITY §5).
4. **Llaves nuevas.** El frontend usa `sb_publishable_…` y el Worker `sb_secret_…`. La llave secreta no es un JWT: va en la cabecera `apikey`, y Supabase la rechaza si la petición viene de un navegador. Las llaves heredadas anon/service_role se retiran a fines de 2026 y no se usan.
5. **Secretos locales del Worker** en `.dev.vars` (en `.gitignore`), con `secrets.required` en `wrangler.jsonc`. Las variables `VITE_*` del frontend van en `.env.local`. **No se usa `.env` para el Worker**, para no mezclar valores públicos y secretos.
   - **Sesión 3:** `pnpm env:local` escribe `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` en `.env.local` a partir de `supabase status`, y se niega a escribir una llave que no sea `sb_publishable_`. `.env.example` documenta las variables. `vite.config.ts` falla si faltan, o si alguna `VITE_*` contiene `sb_secret_`. `src/lib/env.ts` las valida con Zod al arrancar.
   - **Sesión 3:** `pnpm check:secrets` revisa `dist/client` buscando llaves reales (`sb_secret_` + caracteres de llave), JWT y los valores de `.dev.vars`. Sustituye al `grep sb_secret_` de la sesión 1, que da un falso positivo desde que supabase-js está en el bundle (la librería contiene ese prefijo en su código).
6. **Cabeceras de seguridad de los estáticos** en `public/_headers`, porque el middleware de Hono no ve las respuestas de estáticos.
7. **Flujo de Auth en la SPA:** sesión en `localStorage` (por defecto) y `onAuthStateChange` para reaccionar a `SIGNED_IN`, `SIGNED_OUT`, `PASSWORD_RECOVERY` y `TOKEN_REFRESHED`. **Flujo PKCE** (decisión del usuario, 2026-11-17). Si el enlace del correo se abre en otro navegador, falta el `code_verifier` y el intercambio falla: la SPA muestra un mensaje claro ("Abre el enlace en el mismo navegador donde lo pediste, o solicita uno nuevo").
   - **Implementación (sesión 3):** `detectSessionInUrl: false`. Los enlaces de los correos llegan a `/auth/confirmar?next=…&code=…` y la página canjea el código a mano (`exchangeCodeForSession`), para poder distinguir el error `pkce_code_verifier_not_found` (otro navegador) y mostrar el mensaje que corresponde: en un registro, "Tu correo quedó confirmado, inicia sesión"; en una recuperación, "pide otro enlace". `next` solo acepta rutas internas (`safeNextPath`, contra redirecciones abiertas).
   - Cerrar sesión usa `signOut({ scope: 'local' })`: cierra la sesión de este navegador, no la de los demás dispositivos.
   - Local: `enable_confirmations = true`, `minimum_password_length = 8`, `password_requirements = "letters_digits"`, `additional_redirect_urls` con `/**` para los puertos 5173 y 4173, y plantillas de correo en español (`supabase/templates/`). **En la nube, esto se configura en el panel de Supabase** (sesión 9).
8. **Supabase local:** `[analytics] enabled = false`, porque en Windows Analytics exige exponer el daemon de Docker en `tcp://localhost:2375`, que no queremos. Correos de prueba en Mailpit (`http://127.0.0.1:54324`). Puertos: API 54321, DB 54322, Studio 54323.
9. **Versión de Postgres local:** `supabase init` (CLI 3.2.0) escribió `major_version = 17`; la imagen es `postgres:17.12.0.000` (comprobado con `select version()` en la sesión 1). El diseño necesita Postgres ≥15 (`on delete set null (columna)` en FK compuestas).
10. **Versión desfasada tras un despliegue:** una pestaña con HTML viejo puede pedir JS que ya no existe. Mitigación: si falla la carga de un chunk, la SPA recarga la página una vez.
    - **Implementado en la sesión 3:** la parte autenticada (`/app/*`, `/restablecer`) se carga con `lazy` de React Router. `RouteErrorPage` detecta el error de carga de un módulo y recarga una sola vez por minuto (marca en `sessionStorage`). Carga inicial: `index` 117 KB + `supabase` 95 KB comprimidos (antes de dividir: 315 KB en un solo archivo).

## 5. Límites de los planes gratuitos que nos afectan

### 5.1 Cloudflare Workers Free (consultado 2026-11-17)

| Límite | Free | Cuándo nos afecta | Fuente |
| --- | --- | --- | --- |
| Peticiones al Worker | 100,000/día; al pasarlo, error 1027 (o 429 en rutas `run_worker_first`) hasta medianoche UTC. **No cobra**: falla. | Solo cuentan `/api/*`; los estáticos son gratis e ilimitados. | [limits](https://developers.cloudflare.com/workers/platform/limits/) (actualizada 2026-11-13), [static assets billing](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) |
| CPU por petición | 10 ms | Verificar el JWT + 1–2 llamadas a Supabase cabe. Procesar archivos grandes o criptografía pesada no. | limits |
| Subpeticiones | 50 por petición | Sin impacto en el MVP | limits |
| Memoria | 128 MB | Sin impacto | limits |
| Tamaño del Worker | 64 MiB sin comprimir (antes eran 3 MB en Free) | Sin impacto | limits |
| Variables + secrets | 64 por Worker, 5 KB cada una | Sin impacto | limits |
| Archivos estáticos | 20,000 por versión, 25 MiB cada uno | Sin impacto | limits |
| Rate Limiting binding | Revisado otra vez el 2026-11-17 (sesión 8): la documentación oficial **sigue sin indicar** el plan (página del binding actualizada 2026-11-12; `limits` 2026-11-13, sin mención). Una respuesta en el foro de la comunidad de Cloudflare dice que está en Free; no es fuente oficial. Ver §5.3. | Rate limiting de `/api/v1/*` | [rate-limit](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [comunidad](https://community.cloudflare.com/t/are-workers-rate-limiting-bindings-free-on-the-workers-free-plan/967562) |
| Plan Paid | Desde **5 USD/mes**: 10 M peticiones y 30 M CPU-ms al mes | — | [pricing](https://developers.cloudflare.com/workers/platform/pricing/) |

**Nos obligaría a pagar Cloudflare:**

- más de 100,000 llamadas diarias a `/api/*`;
- un endpoint que necesite más de 10 ms de CPU;
- un rate limiting estricto (Durable Objects entran en Free con topes diarios; ver §5.3).

### 5.3 Rate limiting del Worker (sesión 8)

Opciones gratuitas evaluadas el 2026-11-17:

| Opción | Costo | Precisión | Veredicto |
| --- | --- | --- | --- |
| **Binding de Rate Limiting** (`ratelimits` en `wrangler.jsonc`) | Sin cargo documentado; no crea recursos (el `namespace_id` es un número que elegimos). Disponibilidad en Free: ver §5.1 | Aproximada: cada ubicación de Cloudflare cuenta por su lado y se sincroniza después. Periodos de 10 o 60 s | Elegida en la sesión 8; **retirada el 2026-12-04**: en la cuenta Free no se aplica (`DEPLOYMENT.md` §4). Es lo más simple, corre en local (Miniflare) y se prueba en workerd. |
| Durable Objects (SQLite) | Incluidos en Workers Free desde abril de 2025, con topes diarios (100,000 peticiones, 100,000 filas escritas) | Exacta (un objeto por llave) | **Elegida el 2026-12-04** (al agregar el cobro con CoDi). Más código y consume la cuota de peticiones. [changelog](https://developers.cloudflare.com/changelog/post/2025-04-07-durable-objects-free-tier/), [precios](https://developers.cloudflare.com/durable-objects/platform/pricing/) |
| Reglas de rate limiting del WAF | Requieren una zona (dominio propio) en Cloudflare; no aplican a `*.workers.dev` | Por ubicación | Se revisa en la sesión 9, cuando haya dominio. No se verificó cuántas reglas da el plan Free. |
| Contador en memoria del Worker | $0 | Ninguna: cada isolate tiene su propia memoria y se reinicia | Descartada. |

**Implementado:** binding `API_RATE_LIMITER`, 60 peticiones por minuto por IP (`cf-connecting-ip`), en todo `/api/*` (también las rutas inexistentes, para que no se esquive con URLs al azar). **Sesión 9 (revisión de seguridad):** el middleware estaba en el `basePath` `/api/v1`, pero `run_worker_first` manda todo `/api/*` al Worker, así que `/api/x` o `/api/v2/x` respondían sin cabeceras de seguridad y sin contar en el límite; ahora las cabeceras y el límite se aplican en la raíz de la app de Hono y las rutas de la versión 1 se montan con `app.route('/api/v1', …)` (prueba `tests/integration/worker/security-review.test.ts`). Al pasarlo responde `429` con `Retry-After: 60` y un mensaje en español. Si el binding falla, la petición sigue (se registra el error): preferimos que la API responda. `worker/middleware/rate-limit.ts`; prueba `tests/integration/worker/rate-limit.test.ts`.

**Desde el 2026-12-04 (Durable Object):** `worker/durable-objects/rate-limiter.ts`, un objeto por llave (`ip:<IP>` o `webhook:<IP>`), clase SQLite declarada con `migrations[].new_sqlite_classes` (la cuenta Free solo admite SQLite y una clase desplegada no puede pasar a SQLite después). Ventana fija de 60 s guardada con la API síncrona `ctx.storage.kv`; 60 por minuto en la API y 600 en `/api/v1/webhooks/*`. Documentación consultada el 2026-12-04 ([precios](https://developers.cloudflare.com/durable-objects/platform/pricing/), [límites](https://developers.cloudflare.com/durable-objects/platform/limits/), [estado en memoria](https://developers.cloudflare.com/durable-objects/reference/in-memory-state/)):
- Disponibles en Workers Free, solo con SQLite. Topes diarios de Free: 100,000 peticiones, 13,000 GB-s de duración, 100,000 filas escritas, 5 millones leídas; se reinician a las 00:00 UTC. Al pasarlos, "further operations of that type will fail with an error": el limitador deja pasar (falla abierto) y se registra.
- Cada llamada al objeto cuenta como una petición de Durable Objects, y cada petición permitida escribe una fila: en la práctica el límite diario es el mismo que el de Workers Free (100,000 peticiones a `/api/*`).
- **Por qué en almacenamiento y no en memoria:** un objeto sin peticiones por 10 s se hiberna y pierde su memoria; con un contador en memoria, una ráfaga con pausas cortas pasaría del límite.
- La documentación no dice si la llamada al objeto cuenta como subpetición (Free: 50 por petición); el middleware hace una sola.

**Qué protege y qué no:**
- Protege las rutas del Worker (hoy solo `/api/v1/health`; después webhooks, integraciones y tareas administrativas) contra ráfagas desde una IP.
- **No** protege el tráfico del navegador a Supabase (Auth, REST, RPC): va directo a otro dominio y lo limitan los límites de Supabase (Auth: §5.2; la API de datos no tiene un límite por usuario configurable en Free).
- Desde el 2026-12-04 el contador es exacto por llave (antes, con el binding, era aproximado por ubicación).
- Las IP compartidas (una oficina detrás del mismo router) comparten el límite. Cuando haya rutas autenticadas, la llave pasará a ser el usuario.

**Antes de desplegar (sesión 9):** confirmar en el panel de Cloudflare que el binding se acepta en la cuenta Free; si no, el despliegue lo dirá y se decide entre Durable Objects o reglas del WAF.

**No hay que activar "Workers Caching"**: con él, incluso los estáticos en caché se cobran por petición.

### 5.2 Supabase Free (consultado 2026-11-17)

| Límite | Free | Cuándo nos afecta | Fuente |
| --- | --- | --- | --- |
| Proyectos activos | 2 (sumando todas las organizaciones donde seas Owner o Admin; los pausados no cuentan) | Staging + producción = 2. El desarrollo es local y no cuenta. | [pricing](https://supabase.com/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase) |
| Base de datos | 500 MB por proyecto | Bitácoras (`audit_logs`, `usage_events`) y borrado lógico | pricing |
| Egress | 5 GB + 5 GB en caché | Listados grandes sin paginar | pricing |
| Usuarios activos al mes (MAU) | 50,000 | Lejano | pricing |
| Pausa | Tras **7 días sin actividad** | **Inaceptable en producción** | pricing |
| Backups | **Ninguno automático** | **Inaceptable en producción** con datos de clientes | pricing |
| Retención de logs | 1 día | Investigar incidentes | pricing |
| Peticiones a la API | Ilimitadas | — | pricing |
| SMTP integrado | Solo envía a correos del equipo de la organización de Supabase, **2 correos/hora**, sin SLA. Con SMTP propio, 30/hora por defecto (ampliable). | **Bloquea en producción:** confirmación de registro, recuperación de contraseña e invitaciones por correo | [auth-smtp](https://supabase.com/docs/guides/auth/auth-smtp) |
| Rate limits de Auth | Registro e inicio de sesión: 30 peticiones por 5 min por IP | Pruebas E2E contra la nube (no aplica en local) | [rate-limits](https://supabase.com/docs/guides/auth/rate-limits) |
| Plan Pro | Desde **25 USD/mes** (incluye 10 USD de cómputo): sin pausa, backups diarios (7 días), 8 GB de disco, 100k MAU, 250 GB de egress, tope de gasto activado por defecto | — | pricing |

**Nos obligaría a pagar Supabase:**

- **tener clientes reales en producción**, por la pausa a los 7 días y la falta de backups (para producción, Pro es prácticamente obligatorio);
- más de 2 proyectos en la nube;
- más de 500 MB de datos.

**Nos obligaría a crear otra cuenta externa:** el SMTP propio para producción. Hay proveedores con plan gratuito, pero requiere tu autorización.

## 6. Desarrollo local: requisitos

- **Docker Desktop** con la integración WSL activada para la distro `Ubuntu` (hecho el 2026-11-17).
- **RAM — decisión del usuario (2026-11-17):** Supabase recomienda "al menos 7 GB" para levantar todos los servicios, y WSL tiene ~8 GB de una laptop de 16 GB. Al inicializar Supabase local en la sesión 1, los servicios que todavía no usamos se desactivan **en `supabase/config.toml`**. Así un `pnpm supabase start` normal ya los omite, sin depender de banderas `-x`.

  | Servicio | Estado | Clave en `config.toml` (se confirmará contra el archivo que genere `supabase init` v3) |
  | --- | --- | --- |
  | Postgres | ✅ Activo | `[db]` |
  | Auth (GoTrue) | ✅ Activo | `[auth]` |
  | REST (PostgREST) | ✅ Activo | `[api]` (+ `auto_expose_new_tables = false`) |
  | Studio (+ postgres-meta) | ✅ Activo | `[studio]` |
  | Buzón de correos de prueba (Mailpit) | ✅ Activo | `[local_smtp]` (antes `[inbucket]`) |
  | Analytics (logflare, vector) | ❌ Desactivado | `[analytics] enabled = false` |
  | Storage | ❌ Desactivado | `[storage] enabled = false` |
  | Imgproxy (transformación de imágenes) | ❌ Desactivado | `[storage.image_transformation] enabled = false` |
  | Realtime | ❌ Desactivado | `[realtime] enabled = false` |
  | Edge Runtime | ❌ Desactivado | `[edge_runtime] enabled = false` |

  **Comprobado en la sesión 1 (2026-11-17):** `pnpm db:status` lista como detenidos realtime, storage, imgproxy, edge runtime, analytics, vector y pooler; corren 7 contenedores (db, auth, rest, kong, studio, pg_meta, inbucket/Mailpit). Uso de RAM de WSL con todo arriba: ~1.9 GiB de 7.6 GiB. En `[auth]` se ajustaron `site_url = http://localhost:5173` y los redirects de `pnpm dev` (5173) y `pnpm preview` (4173).

  Para volver a activar un servicio cuando una sesión lo necesite (p. ej. Storage para logos o avatares), se cambia la clave en `config.toml` y se anota aquí. Si algún día falta memoria, la opción es subir el límite de WSL en `%UserProfile%\.wslconfig` (`[wsl2] memory=10GB`), en Windows.
- **Playwright con máximo 2 workers — pedido del usuario (sesión 9):** con toda la suite en paralelo, Docker Desktop se apagó dos veces en la laptop de 16 GB (WSL con ~8 GB, más Supabase local, `workerd` y los navegadores). `playwright.config.ts` fija `workers` en 2; `E2E_WORKERS=1 pnpm test:e2e` lo baja a 1 si hace falta, y ningún valor lo sube de 2. Con 2 workers la suite completa (50 pruebas) tarda ~51 s.
- **Las pruebas E2E no modifican la seed (sesión 10):** toda prueba que crea, edita o borra datos usa su propio negocio: la fixture `tenant` (`tests/e2e/support/fixtures.ts` → `createTenant()` en `support/local-db.ts`) crea tres cuentas nuevas y una copia de los datos de "Taller Demo A", y lo borra todo al terminar, aunque la prueba falle. Las cuentas que se registran por la interfaz se borran en `afterEach`. `support/seed-guard.ts` (globalSetup) toma la huella de cada tabla de `public` y de `auth.users` antes de la suite y la corrida falla si algo cambió o quedó sin borrar.

## 7. Enlaces consultados (2026-11-17)

**Cloudflare**
- https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/
- https://developers.cloudflare.com/workers/static-assets/binding/
- https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/
- https://developers.cloudflare.com/workers/configuration/compatibility-flags/
- https://developers.cloudflare.com/workers/vite-plugin/
- https://developers.cloudflare.com/workers/vite-plugin/get-started/
- https://developers.cloudflare.com/workers/vite-plugin/tutorial/
- https://developers.cloudflare.com/workers/vite-plugin/reference/static-assets/
- https://developers.cloudflare.com/workers/vite-plugin/reference/secrets/
- https://developers.cloudflare.com/workers/vite-plugin/v2-beta/
- https://developers.cloudflare.com/workers/configuration/secrets/
- https://developers.cloudflare.com/workers/languages/typescript/
- https://developers.cloudflare.com/workers/testing/
- https://developers.cloudflare.com/workers/testing/vitest-integration/migration-guides/migrate-to-vitest-plugin/
- https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/databases/third-party-integrations/supabase/

**Hono**
- https://github.com/honojs/website/blob/main/docs/getting-started/cloudflare-workers.md
- https://github.com/honojs/website/blob/main/docs/api/routing.md
- https://github.com/honojs/website/blob/main/docs/guides/testing.md
- https://github.com/honojs/website/blob/main/docs/middleware/builtin/secure-headers.md
- https://github.com/honojs/website/blob/main/docs/middleware/builtin/jwt.md

**Supabase**
- https://supabase.com/docs/guides/local-development/cli/getting-started
- https://supabase.com/docs/guides/local-development/cli/migrating-to-v3
- https://supabase.com/docs/guides/local-development/cli/config
- https://supabase.com/docs/reference/cli/introduction
- https://supabase.com/docs/guides/database/testing
- https://supabase.com/docs/guides/api/api-keys
- https://supabase.com/docs/guides/api/securing-your-api
- https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically
- https://github.com/supabase/cli/issues/7286
- https://github.com/supabase/cli/releases/tag/v3.0.0
- https://supabase.com/docs/guides/auth/signing-keys
- https://supabase.com/docs/reference/javascript/auth-getclaims
- https://supabase.com/docs/guides/auth/sessions/pkce-flow
- https://supabase.com/docs/guides/auth/sessions/implicit-flow
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/reference/javascript/auth-onauthstatechange
- https://supabase.com/docs/guides/database/postgres/row-level-security
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/auth/rate-limits
- https://supabase.com/docs/guides/platform/billing-on-supabase
- https://supabase.com/pricing

**Frontend**
- https://ui.shadcn.com/docs/installation/vite
- https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default
- https://ui.shadcn.com/docs/changelog/2026-03-cli-v4
- https://ui.shadcn.com/docs/components-json
- https://ui.shadcn.com/docs/forms/react-hook-form
- https://ui.shadcn.com/docs/dark-mode/vite
- https://ui.shadcn.com/docs/components/radix/sidebar
- https://ui.shadcn.com/docs/components/radix/sonner
- https://tailwindcss.com/docs/installation/using-vite
- https://tailwindcss.com/docs/compatibility
- https://reactrouter.com/changelog
- https://reactrouter.com/start/modes
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
- https://typescript-eslint.io/users/dependency-versions/
- https://vite.dev/blog/announcing-vite8
- https://vite.dev/guide/migration
- https://zod.dev/v4

## 8. Decisiones de arquitectura del usuario (2026-11-17)

Antes eran dudas abiertas; quedaron resueltas así:

1. **Auth:** flujo PKCE, con un mensaje claro si el enlace se abre en otro navegador (ver §4.7).
2. **Rate limiting:** resuelto en la sesión 8 con el binding de Rate Limiting (ver §5.3).
3. **shadcn:** estilo Nova, color base neutral y primitivas Radix (`--base radix`).
4. **SMTP de producción:** el proveedor se decide en la sesión 9. En local basta Mailpit.
5. **Costo:** desarrollo 100 % local, con costo $0. Supabase Pro se presupuesta cuando haya clientes reales.
6. **CAPTCHA:** no en el MVP; se decide antes de producción.
7. **Git:** el usuario ya configuró `user.name`, `user.email` e `init.defaultBranch=main`.
8. **Contraseñas:** mínimo 8 caracteres, con letras y números (`[auth] minimum_password_length = 8`, `password_requirements = "letters_digits"`; se aplica en la sesión 3). La protección contra contraseñas filtradas solo existe en Supabase Pro.
9. **Borrar la propia cuenta:** no en el MVP. Se atiende como solicitud de cancelación (LFPDPPP).
10. **Repositorio remoto:** privado en GitHub, creado el 2026-11-17 con autorización del usuario (`gh repo create --private`): https://github.com/Ssaidbl/cierreflow. `origin`, rama `main`.
