# Roadmap del MVP

> Estado: **aprobado por el usuario el 2026-11-17** (sesiones 1 a 9).

Reglas para todas las sesiones (de CLAUDE.md):

- Una sesión no está terminada si falla alguno de estos comandos: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm supabase test db` (si se tocó SQL) o `pnpm build`.
- Al cerrar cada módulo, además, `pnpm test:e2e`.
- Cada criterio "pasa" se acompaña del comando y su salida en el reporte de la sesión.
- Si la sesión toca la base de datos, las pruebas pgTAP de acceso se escriben **antes** de la implementación.

## Sesión 0 — Auditoría y diseño ✅
- Documentos `ARCHITECTURE.md`, `DATABASE.md`, `SECURITY.md` y `ROADMAP.md`.
- Sin código de la aplicación.

## Sesión 1 — Esqueleto del proyecto y herramientas ✅
**Backlog**
- `git init`, `.gitignore` (incluye `.dev.vars`, `.env*.local`, `supabase/.temp`).
- `package.json`:
  - versiones exactas de ARCHITECTURE §3;
  - `packageManager: pnpm@12.21.0`;
  - `engines.node`;
  - `allowBuilds` (`supabase`, `workerd`, `esbuild`).
- Vite + React + TS strict + Tailwind v4 + shadcn (`--base radix`), con alias `@/`.
- `worker/index.ts` con Hono, `basePath('/api/v1')`, `GET /health`, `secureHeaders`.
- `wrangler.jsonc` con assets SPA y `run_worker_first: ["/api/*"]`. Tipos con `wrangler types`.
- ESLint (typescript-eslint, react-hooks), Prettier, Vitest 5 (+ `@cloudflare/vitest-plugin` para el Worker), Playwright.
- `pnpm supabase init`; `config.toml` con `auto_expose_new_tables = false`, `[analytics] enabled = false` y `[local_smtp]`.
- Scripts: `dev`, `build`, `preview`, `typecheck`, `lint`, `format`, `test`, `test:e2e`, `db:start`, `db:reset`, `db:test`, `db:types`.

**Criterios de aceptación**
1. `pnpm install` en limpio termina sin errores ni peer warnings no resueltos.
2. `pnpm typecheck`, `pnpm lint`, `pnpm test` y `pnpm build` terminan con código de salida 0.
3. Con `pnpm dev`:
   - `curl -s localhost:5173/api/v1/health` responde `200` y `{"status":"ok"}`;
   - `curl -s localhost:5173/app/x` responde `200` con el HTML de la SPA.
4. Prueba Vitest del Worker: `/api/v1/health` = 200 y una ruta inexistente `/api/v1/nope` = 404 en JSON.
5. Prueba E2E: la página de inicio carga y muestra el nombre "CierreFlow".
6. `pnpm supabase start` (excluyendo servicios, ver ARCHITECTURE §6) levanta y `pnpm supabase status` muestra la API en `:54321`.
7. `grep -r "sb_secret_" dist/` no encuentra nada.
8. Primer commit hecho; `git status` limpio.

## Sesión 2 — Base de datos: núcleo multiempresa ✅
**Backlog**
- Primero, pruebas pgTAP para:
  - `profiles`, `plans`, `organizations`, `organization_members`, `organization_settings`, `organization_subscriptions`, `organization_invitations`, `pipelines` y `pipeline_stages`;
  - las pruebas meta 1–5 de SECURITY §6.
- Migraciones:
  - esquema `private` y funciones auxiliares;
  - revocación de privilegios por defecto;
  - tablas anteriores, sus triggers (`updated_at`, inmutables, último owner, `handle_new_user`, auditoría) y GRANTs;
  - RPC `create_organization`, `change_member_role`, `transfer_ownership`, `create_invitation`, `get_invitation` y `accept_invitation`.
- `audit_logs` y `usage_events` (tablas y triggers genéricos).
- **Agregado por decisión del usuario (2026-11-17):**
  - `tasks` se adelanta (sin `contact_id` ni `lead_id`, que llegan en la sesión 6) para probar el borrado: un member solo borra las tareas que creó; owner y admin, cualquiera;
  - quitar miembros: un admin solo quita members; el owner quita admins y members;
  - exactamente un owner por organización;
  - un admin solo invita como member;
  - límites: 3 miembros (contando invitaciones vigentes al invitar), 1 embudo, máximo 2 organizaciones como owner por usuario.
- `seed.sql` con la Org A, la Org B y los usuarios de prueba `@example.com`.
- `pnpm db:types` genera `src/types/database.ts`.

**Criterios de aceptación**
1. `pnpm supabase db reset` aplica todas las migraciones y la seed sin errores.
2. `pnpm supabase test db`: todas las pruebas de SECURITY §6 de las tablas de esta sesión pasan (≥ 60 aserciones), 0 fallos. Incluye las pruebas 21, 22 (quitar miembros) y 35 (borrar tareas), 36, 37 y 38 (límites).
3. Prueba meta: el 100 % de las tablas de `public` tiene RLS y las 4 operaciones cubiertas o denegadas explícitamente.
4. `create_organization` crea exactamente 1 organización, 1 owner, 1 configuración, 1 suscripción `free`, 1 embudo y 6 etapas (verificado con pgTAP).
5. El Security Advisor o lint de la base de datos local no reporta problemas de severidad alta.

## Sesión 3 — Autenticación, onboarding y layout ✅
**Backlog**
- Registro, inicio de sesión, cierre de sesión, recuperación de contraseña y confirmación de correo (Mailpit en local).
- Rutas protegidas.
- "Crear tu negocio" (RPC `create_organization`).
- Selector de organización.
- Layout `/app/:orgId` con sidebar, menú móvil y "No tienes acceso" si el usuario no es miembro.
- `QueryClient`, toasts con sonner, skeletons, `ErrorBoundary`.

**Criterios de aceptación**
1. E2E: un usuario nuevo se registra, confirma su correo (con el enlace leído desde Mailpit), crea su organización y llega a `/app/<id>` en menos de 6 pasos.
2. E2E: con el usuario de la Org A, abrir `/app/<orgB>` muestra "No tienes acceso" y la red no devuelve datos de la Org B.
3. E2E: cerrar sesión y volver atrás redirige a `/login`.
4. Contraseñas de mínimo 8 caracteres con letras y números (decisión del usuario, 2026-11-17), en `config.toml` y en el esquema Zod.
5. Formularios con validación en línea (Zod). Los errores de Supabase se muestran en español y sin códigos técnicos.
6. Todo el flujo se completa solo con el teclado (prueba E2E con `keyboard.press`).
7. Pruebas unitarias de los esquemas Zod de autenticación con cobertura ≥ 90 % de líneas en `features/auth/schemas`.

## Sesión 4 — Contactos

**Estado: ✅ cerrada (2026-11-17).** Además del backlog: notas e historial en la ficha (se adelantó `activities`), papelera y filtros. Ver `PROGRESS.md`.

**Backlog**
- Migración y pruebas pgTAP de `contacts`.
- Listado con búsqueda, paginación (25 por página) y orden.
- Crear, editar y ver detalle.
- Normalización de teléfonos (+52) con libphonenumber-js.
- Aviso de duplicado antes de guardar y traducción del error `23505`.
- Borrado lógico y restauración (solo Owner/Admin).
- Estado vacío con llamada a la acción.

**Criterios de aceptación**
1. pgTAP:
   - pruebas 9, 12–15, 17–19, 31 y 32 de SECURITY §6 para `contacts`, en verde;
   - un member no puede borrar;
   - un correo duplicado con otras mayúsculas falla.
2. Pruebas unitarias de normalización: `"55 1234 5678"` → `"+525512345678"`, `"+1 415 555 0100"` → `"+14155550100"`, `"123"` → error.
3. E2E: crear, editar, buscar, borrar (admin) y restaurar un contacto. Con el usuario member el botón "Eliminar" no aparece.
4. E2E: capturar un correo ya existente muestra la advertencia antes de guardar.
5. Con 1,000 contactos de seed, el listado responde en menos de 300 ms en local (medido con `explain analyze` de la consulta).

## Sesión 5 — Embudos y oportunidades (Kanban)

**Estado: ✅ cerrada (2026-11-17).** Además del backlog: lista con filtros, papelera de oportunidades, fecha real de las actividades y actualización optimista con reversión. `won_at`/`lost_at` se sustituyeron por `closed_at` + `status` (prompt de la sesión); el criterio 3 se comprueba con `closed_at`. Ver `PROGRESS.md`.

**Backlog**
- Migraciones y pruebas de `leads` y del trigger de cambio de etapa.
- `activities`: agregar `lead_id` (FK compuesta), reemplazar `activities_target_check` por `contact_id is not null or lead_id is not null` y ajustar `activities_select`/`activities_insert`, que hoy exigen un contacto visible (pendiente de la sesión 4).
- Contactos: trigger `prevent_contact_delete_with_active_leads` (depende de `leads`) y mensaje claro en la interfaz.
- Orden de las tarjetas: por próximo seguimiento, vencidas primero; sin orden manual.
- Kanban con arrastrar y soltar, que también funcione con teclado y en móvil (columnas con scroll horizontal y "Mover a…").
- Detalle de la oportunidad, ganar o perder (con motivo), valores en MXN con `Intl`. El campo se etiqueta "Valor sin IVA (MXN)".
- `enforce_plan_limits` en `leads`: al crear, restaurar y reabrir (200 activas).
- Indicador de "pendiente".

**Criterios de aceptación**
1. pgTAP: prueba 15 (etapa de otro embudo, contacto de otra organización), prueba 30 (`stage_change` exactamente una vez), prueba 34 (contacto con oportunidades activas) y pruebas de borrado lógico, en verde.
2. Unitarias: las funciones "activa", "pendiente" y "venta registrada" coinciden con las definiciones de CLAUDE.md, con al menos 8 casos.
3. E2E: mover una tarjeta de "Nuevo" a "Ganado" con el mouse **y** con el teclado actualiza la columna y registra `closed_at` (antes `won_at`; cambio de la sesión 5).
4. E2E en un viewport de 390×844: el Kanban se puede usar y mover una tarjeta con "Mover a…" funciona.
5. Los montos se muestran como `$12,500.00` (formato es-MX, MXN).

## Sesión 6 — Actividades y tareas
**Estado:** cerrada el 2026-11-17 (ver `PROGRESS.md`). Además del backlog: vista "Seguimientos pendientes", contador en la barra lateral, aviso al entrar y el tipo `FollowUpChannel` con un solo canal (`in_app`).

**Backlog**
- Migraciones y pruebas de `task_assignments`; migración que agrega `contact_id` y `lead_id` a `tasks` (la tabla se creó en la sesión 2). `activities` y el historial del contacto ya existen desde la sesión 4; la sesión 5 agrega `lead_id`.
- Historial (timeline) en la oportunidad.
- Tareas: crear, asignar a miembros, completar.
- Vistas "Mis tareas", "Vencidas" y "Próximas".
- Fechas en `America/Mexico_City`.

**Criterios de aceptación**
1. pgTAP: asignar una tarea a un usuario de otra organización falla; prueba 35 (un member borra tareas; un member no edita ni borra la nota de otro; owner/admin sí la borran); `stage_change` no se puede falsificar.
2. Unitarias: "tarea vencida" con 6 casos de borde (sin fecha, `done`, `cancelled`, vence hace 1 minuto, vence dentro de 1 minuto, cambio de día en CDMX).
3. E2E: crear una tarea con vencimiento ayer la muestra en "Vencidas"; completarla la quita de ahí.
4. E2E: una nota agregada aparece arriba en el historial con la fecha en formato es-MX.

## Sesión 7 — Equipo y configuración
**Estado: ✅ cerrada (2026-11-17).** Además del backlog (según el prompt de la sesión): límite de usuarios aplicado en la base también a las invitaciones, "Plan y uso" (solo lectura), bitácora con pantalla de consulta y página de integraciones "Próximamente" (se adelantaron de la sesión 8). Cambios respecto al backlog: los datos del negocio editables son nombre, sector, ciudad, estado y teléfono (el prompt no pidió RFC ni dirección; la base ya valida el RFC con un `check`, criterio 5 pendiente en la interfaz); los colores de las etapas no se editan todavía. El criterio 2 se comprueba invitando como Administrador a una cuenta ya existente (iniciar sesión desde el enlace); el registro desde el enlace usa el mismo `next=/invitacion`. Ver `PROGRESS.md`.

**Backlog**
- Miembros: lista, invitar (enlace para copiar y compartir a mano, sin correo en el MVP; decisión del usuario, 2026-11-17), aceptar la invitación, cambiar el rol, quitar, salir y transferir la propiedad.
- Datos del negocio (RFC, dirección).
- Editor del embudo por defecto y sus etapas (renombrar, crear y borrar etapas, reordenar, colores). Sin "Crear embudo" en el MVP (decisión del usuario, 2026-11-17).
- En "Invitar", un admin solo ve la opción de rol "Member".

**Criterios de aceptación**
1. pgTAP: pruebas 16 y 20–28 de SECURITY §6 en verde.
2. E2E: el owner invita a un correo nuevo; ese usuario se registra con el enlace y queda como member; un admin no ve la opción "Cambiar rol".
3. E2E: intentar quitar al único owner muestra un mensaje claro y no lo quita.
4. E2E: reordenar etapas persiste el nuevo orden después de recargar.
5. Un RFC inválido se rechaza en la interfaz y en la base de datos (check). ✅ Cerrado en la sesión 8.

## Sesión 8 — Panel, plan y uso
**Estado: ✅ cerrada (2026-11-17).** Panel de Inicio con datos reales calculados en SQL (funciones `security invoker`), selector de periodo (este mes, mes pasado, últimos 90 días; cortes en CDMX), estado vacío con los pasos para empezar, rate limiting del Worker con el binding de Cloudflare, y RFC y dirección del negocio (pendiente de la sesión 7, criterio 5). "Plan y uso" y la bitácora se hicieron en la sesión 7. Ver `PROGRESS.md`.

**Backlog**
- Dashboard:
  - ventas registradas del mes (suma y conteo);
  - oportunidades activas y pendientes;
  - tareas vencidas;
  - embudo por etapa.
- ~~"Plan y uso" (Owner/Admin): límites y consumo. "Cambiar plan" muestra "Próximamente".~~ Hecho en la sesión 7.
- Triggers `enforce_plan_limits` con mensajes claros.
- ~~Bitácora de auditoría visible para Owner/Admin.~~ Hecho en la sesión 7 (equipo, invitaciones, embudo y negocio; falta mostrar contactos y oportunidades).
- **Pendiente movido aquí por decisión del usuario (2026-11-17): rate limiting del Worker.**
  - Confirmar en la documentación si el binding de Rate Limiting de Cloudflare existe en el plan Free.
  - Elegir el mecanismo: binding, Durable Objects o solo los límites de Supabase Auth.
  - Aplicarlo a `/api/v1/*`.
  - Sin crear recursos en la nube sin autorización.

**Criterios de aceptación**
1. Pruebas que comparan cada métrica del dashboard contra una consulta SQL independiente sobre la seed: diferencia 0.
2. pgTAP: al superar `max_contacts` del plan, `insert` falla con un mensaje propio; un member no ve plan, uso ni bitácora.
3. E2E: un member no ve el menú "Plan y uso"; un admin sí, y no puede cambiar el plan.
4. Una cotización enviada (etapa abierta) **no** suma a las ventas registradas (prueba explícita).
5. Rate limiting: queda documentada en ARCHITECTURE la fuente sobre su disponibilidad en Free. Si se implementa, una prueba de Vitest del Worker comprueba que, al superar el límite configurado, `/api/v1/*` responde `429` con un mensaje en español.

## Sesión 9 — Endurecimiento y preparación del despliegue
**Backlog**
- Revisión de seguridad completa (`/security-review`).
- CSP y cabeceras en `_headers` (el rate limiting se resuelve en la sesión 8).
- Accesibilidad (axe en E2E); rendimiento de la RLS con `explain analyze` sobre 10k filas.
- `docs/DEPLOYMENT.md` y `docs/API.md`.
- Elegir el proveedor SMTP de producción (decisión del usuario: se decide en esta sesión).
- Mecanismo de purga de `audit_logs` a 12 meses.
- Lista de lo que hace falta de tu parte para producción (cuentas, SMTP, dominio, plan Pro).
- **Sin desplegar** sin tu autorización.

**Criterios de aceptación**
1. `pnpm test:e2e` completo en verde, con 0 violaciones axe "serious" o "critical" en las 8 pantallas principales.
2. Las consultas de los listados principales con 10,000 filas por organización usan índices (sin `Seq Scan` sobre la tabla completa) y tardan menos de 50 ms en local.
3. `curl -I` a `/` y a `/api/v1/health` muestra CSP, `X-Content-Type-Options: nosniff`, `Referrer-Policy` y `frame-ancestors 'none'`.
4. `pnpm audit --prod` sin vulnerabilidades altas ni críticas.
5. La revisión de seguridad termina con 0 hallazgos altos abiertos.
6. `DEPLOYMENT.md` permite que una persona sin contexto despliegue a staging siguiendo los pasos (revisado por ti).

## Fase "Lanzamiento abierto" — cuando haya el primer cliente pagando

Hoy la app corre como **piloto cerrado** (sesión 9B, `OPERACION-PILOTO.md`): sin dominio, sin proveedor de correo, sin registro público y a costo $0. Esta fase la abre a cualquiera. Cada paso requiere autorización del usuario (regla 4 de `CLAUDE.md`), y los que cuestan dinero se indican.

**En orden** (cada paso depende de los anteriores):
1. **Comprar el dominio** (💲 pago anual) y conectarlo a Cloudflare como zona. La app pasa de `cierreflow.cierreflow.workers.dev` a, por ejemplo, `app.<dominio>`, con una ruta o dominio personalizado del Worker.
2. **Auth con el dominio nuevo:** Site URL y una sola redirección exacta (`https://app.<dominio>/auth/confirmar**`) en `deploy/supabase-production/supabase/config.toml`; `config diff` y luego `config push`.
3. **Resend como SMTP** (plan gratuito para empezar):
   - verificar el dominio (registros SPF, DKIM y DMARC en Cloudflare);
   - configurar `[auth.smtp]` en el `config.toml` de producción, con la llave de Resend solo como secret, nunca en Git.

   Con SMTP propio desaparecen los límites del correo incluido de Supabase (solo al equipo y 2 por hora; `DEPLOYMENT.md` §5).
4. **Plantillas de correo en español** (`supabase/templates/`) y el aviso "Tu contraseña de CierreFlow cambió": agregar `[auth.email.template.*]` y `[auth.email.notification.password_changed]` al `config.toml` de producción. Con SMTP propio, Supabase ya permite cambiarlas en el plan Free.
5. **Cloudflare Turnstile** (gratis) en registro, inicio de sesión y recuperación: CAPTCHA de Supabase Auth (`[auth.captcha]`) y el widget en la app. Ampliar la CSP solo con el origen de Turnstile.
6. **HSTS** en el dominio: `Strict-Transport-Security: max-age=31536000` en `public/_headers` o en Cloudflare. Decidir `includeSubDomains` y `preload` según los subdominios (`DEPLOYMENT.md` §4).
7. **Rate limiting real del Worker**, antes de agregarle rutas: el binding no se aplica en la cuenta Free (`DEPLOYMENT.md` §4). Opciones: regla de rate limiting del WAF en la zona del dominio, o Durable Objects. Prueba: 61 peticiones seguidas → `429`.
8. **Reabrir el registro:**
   - `enable_signup = true` en `[auth]` del `config.toml` de producción, `config push` y `pnpm check:prod-auth` (ajustado para esperar el registro abierto);
   - compilar **sin** `VITE_PILOT_MODE`: vuelven "Crea una gratis", "¿Olvidaste tu contraseña?" y la recuperación por correo;
   - prueba de humo con dos correos cualesquiera, que ya no necesitan ser del equipo de Supabase.

**También antes de abrir:**
- Aviso de privacidad revisado por un abogado (`OPERACION-PILOTO.md` §7).
- **Plan Pro de Supabase** (💲 mensual): respaldos administrados y sin pausa del proyecto. Los respaldos diarios cifrados (`RESPALDOS.md`) pueden seguir como copia adicional.
- ~~Precios, IVA y cobro del plan de pago.~~ Plan Fundador, más IVA, cobro manual (fase "Primeros clientes").

**Criterios de aceptación:**
1. Registro, confirmación y recuperación de contraseña funcionan con un correo cualquiera, en español.
2. `curl -sI https://app.<dominio>/` muestra HSTS, la CSP y las demás cabeceras.
3. 61 peticiones seguidas a `/api/v1/health` → al menos un `429`.
4. Turnstile bloquea un registro sin token por la API.
5. Suite completa en verde, también contra el build sin `VITE_PILOT_MODE`.

## Fase "Primeros clientes" — Plan Fundador (2026-11-19)

**Estado: hecho en local, pendiente de la aprobación del usuario para aplicar la migración y desplegar.** Para cobrar a los primeros clientes (talleres de hojalatería y pintura) sin servicios de pago.

- **Términos y condiciones** (`/terminos`, borrador pendiente de revisión legal) y su aceptación registrada: al entrar por primera vez y con cada versión nueva; la del Owner cuenta como la del negocio (`DATABASE.md` §3.22).
- **Plan Fundador:** $990 de puesta en marcha, $699 al mes fijo 12 meses y después $799, más IVA, por transferencia, con los mismos límites que `free`. Solo el administrador lo asigna, renueva o cancela (`pnpm admin:set-plan`, `OPERACION-PILOTO.md` §5C). "Plan y uso" muestra precio, "pagado hasta" y el contacto; si la fecha pasó, aviso para Owner y Admin sin bloquear.
- **Exportar datos** (Owner y Admin) a Excel y CSV, por lotes; en la bitácora solo conteos.
- **Respaldos diarios** (antes semanales), con el mismo cifrado y 90 días de retención.
- Portada, login e invitación: "Acceso por invitación".

**Criterios de aceptación** (del usuario): typecheck, lint, format:check, pnpm test, supabase test db, test:e2e (con accesibilidad), build, check:secrets, check:repo-secrets, pnpm audit --prod y db advisors en verde.

## Fase 4 — Integraciones comerciales (prompt original §14; fuera del MVP)

**Estado: pendiente. El usuario la decide después del piloto (decisión del 2026-11-18).** No se empieza nada de esta fase antes de esa decisión. Diseño, requisitos, permisos, webhooks, costos y riesgos de cada proveedor: `INTEGRATIONS.md`. Cada paso requiere autorización del usuario (crear cuentas, posibles cargos).

**Adelantado para el Hackatón México 2026 (2026-12-04, autorizado por el usuario):** cobro del anticipo de una oportunidad con CoDi por el API de pey, con webhook firmado, `payment_webhook_events` con `unique (provider, event_id)` y **`organization_id` no nulo** (el aviso se liga a su solicitud antes de guardarse). Implementado y probado en local; falta conectarlo a la cuenta real. Detalle: `INTEGRATIONS.md` §2.7. No cambia el resto de esta fase (cobro de la suscripción, WhatsApp).

**Ya preparado en el MVP:**
- Contrato `PaymentProvider` y la regla `confirmsActivation` (`worker/integrations/payments.ts`, con pruebas), sin implementación.
- Ningún plan se activa desde el navegador (pgTAP `950`).
- Catálogo de planes con límites configurables (`plans`) y el uso real en "Plan y uso".
- Integraciones como "Próximamente" en Configuración, sin botones ni estados falsos.

**Backlog, en orden:**
1. **Decisiones del usuario (después del piloto):** proveedor de pagos (Stripe o Mercado Pago), facturación (CFDI) (ya decidido el 2026-11-19: precios más IVA y cancelación al final del periodo pagado con 30 días para exportar, `/terminos`), si `webhook_events` puede tener `organization_id` nulo (choca con la regla de `CLAUDE.md`) y quién conecta WhatsApp (propuesta: solo el owner).
2. **Webhooks en el Worker:** `POST /api/v1/webhooks/<proveedor>`, cuerpo crudo, firma en tiempo constante, tolerancia de la marca de tiempo, tabla `webhook_events` con `unique (provider, event_id)` (pgTAP primero) y procesamiento idempotente. Antes: rate limiting real del Worker (fase "Lanzamiento abierto", paso 7).
3. **Proveedor de pagos:** implementación de `PaymentProvider` (`worker/integrations/stripe.ts` o `mercadopago.ts`), checkout alojado, "Cambiar plan" para el owner, activación solo con `confirmsActivation`, cancelación y avisos de pago fallido. Pruebas con eventos firmados de prueba.
4. **Suscripciones:** renovaciones, `past_due`, periodo de gracia y qué pasa con los límites al bajar de plan.
5. **WhatsApp Cloud API oficial** (en el MVP solo hay enlaces `wa.me`, donde la persona envía el mensaje; regla 6 de `CLAUDE.md`, cambiada por el usuario el 2026-11-19): Embedded Signup por negocio, credenciales cifradas por organización, consentimiento (opt-in/opt-out), plantillas, ventana de 24 h, verificación `X-Hub-Signature-256`, deduplicación por id de mensaje, apagado por negocio y global.
6. **Control de consumo:** `usage_events` por mensaje y por llamada a proveedores, topes por plan y por negocio, alertas antes de cobrar de más.

**Criterios de aceptación (cuando se haga):** pagar en modo de prueba activa el plan solo después del webhook verificado y la consulta al proveedor; un webhook sin firma o repetido no cambia nada; un owner de otro negocio no puede activar ni cancelar el plan ajeno; WhatsApp se puede apagar por negocio y no manda nada sin consentimiento registrado.

## Fase 5 — Automatización avanzada (prompt original §14; fuera del MVP)

Solo documentada. Depende de la fase 4 para los canales de salida.

**Ya preparado en el MVP:** el tipo `FollowUpChannel` con un solo canal real (`in_app`, `src/features/follow-ups/`), las vistas de seguimientos pendientes y tareas vencidas, y `usage_events` para medir.

**Backlog:**
1. **Seguimientos automatizados:** reglas como "si una oportunidad lleva N días sin seguimiento, crear una tarea" o "recordar el seguimiento el día que vence", ejecutadas con `pg_cron` o un Cron Trigger del Worker. Primero solo dentro de la app; después por correo o WhatsApp (plantillas aprobadas, con consentimiento).
2. **Motor de reglas:** condiciones y acciones configurables por negocio (tabla de reglas con RLS por organización, pruebas pgTAP), con registro de cada ejecución y límite por plan.
3. **Clasificación con IA:** sugerencias que el usuario revisa (prioridad de una oportunidad, resumen del historial, borrador de mensaje), nunca acciones automáticas sobre clientes. Proveedor y modelo se deciden después (`INTEGRATIONS.md` §4), sin mandar datos personales innecesarios y con tope de gasto.
4. **Reportes avanzados:** embudo por periodo, tiempo por etapa, motivos de pérdida, desempeño por responsable y exportación (CSV), calculados en SQL como el Inicio.

**Criterios de aceptación (cuando se haga):** cada automatización se puede apagar por negocio; ninguna escribe en otro negocio (pruebas de acceso cruzado); el consumo de IA y mensajes queda en `usage_events` y respeta los topes.

## Pendientes previos a producción (fuera de las sesiones 1 a 9)

Registrados por decisión del usuario el 2026-11-17. Ninguno bloquea el MVP local, pero **todos** deben resolverse antes de lanzar con clientes reales.

- **LFPDPPP — entregable aparte:** ~~aviso de privacidad~~ borrador publicado en `/privacidad` (sesión 9B, pendiente de revisión legal); ~~proceso ARCO~~ en `OPERACION-PILOTO.md` §7; ~~purga de la bitácora a 12 meses~~ hecha (pg_cron, sesión 9B). ~~Falta la purga física programada de lo borrado lógicamente (la papelera)~~: hecha en la auditoría de cumplimiento (2026-11-18): papelera a 30 días y `usage_events` a 12 meses con `pg_cron`.
- ~~**Repositorio remoto**~~ ✅ Creado el 2026-11-17 con autorización del usuario: https://github.com/Ssaidbl/cierreflow (privado). Sigue sin hacerse push sin que el usuario lo pida.
- **CAPTCHA en registro e inicio de sesión:** sin CAPTCHA en el MVP; se decide antes de producción.
- **Supabase Pro:** se presupuesta cuando haya clientes reales (la pausa a los 7 días y la falta de backups del plan Free no son aceptables en producción).
- ~~**Planes de pago:** precios, IVA y cobro se definen cuando haya cobro. En el MVP solo existe el plan `free`.~~ **2026-11-19:** Plan Fundador con cobro manual por transferencia (fase "Primeros clientes", abajo). El cobro automático sigue en la fase 4.
- **Monitoreo gratuito de errores y caídas** (autorizado el 2026-11-18): Workers Logs activo y sin datos personales; UptimeRobot Free con 3 monitores en Up y prueba de alerta con correo recibido (2026-11-18, `MONITORING.md` §3.6). Los errores del navegador (`/api/v1/client-errors`) esperan al rate limiting real del Worker.
- **Reescritura de las políticas RLS por rendimiento — requisito, no se hace ahora (decisión del usuario, 2026-11-18).** Medido el 2026-11-18 con `scripts/sql/measure-main-lists-10k.sql` (10,000 contactos, oportunidades y tareas en un negocio; caché caliente, como member): contactos 55 ms, búsqueda 66 ms, lista de oportunidades 154 ms, tablero 52 ms, tareas vencidas 77 ms, Inicio 174 ms (meta del criterio 2 de la sesión 9: < 50 ms). Las consultas usan índices, pero las políticas evalúan `private.is_org_member()` fila por fila, y la de `tasks` (vía `task_list`) recorre `contacts` y `leads` completos para saber si lo ligado está en la papelera.
  - **Es obligatoria antes de cualquiera de estos dos casos, lo que ocurra primero:** subir los límites de los planes (hoy 500 contactos y 200 oportunidades activas por negocio), o pasar de **unos 10 negocios activos**.
  - Cómo: el patrón de Supabase `organization_id in (select private.user_org_ids())` (se evalúa una vez por consulta) y subconsultas de `tasks` limitadas al negocio, con todo pgTAP como red de seguridad.
  - Criterio de aceptación: el script de medición < 50 ms en todos los listados y 951+ pruebas pgTAP en verde, también las de acceso cruzado.
- ~~**Accesibilidad automática (axe)**~~ ✅ 2026-11-18: `@axe-core/playwright` autorizado por el usuario; escaneo en las E2E (`tests/e2e/accessibility.spec.ts` y el proyecto `pilot`) con 0 violaciones de WCAG 2.x A/AA. Cierra el criterio 1 de la sesión 9.
