# API — referencia

> **Última actualización:** 2026-11-18.
>
> **Migraciones cubiertas** (las 21 de `supabase/migrations/` a esa fecha; al agregar una, actualiza este documento, §8):
> `20261117170000_foundation.sql`, `20261117170100_profiles_and_plans.sql`, `20261117170200_organizations_and_members.sql`, `20261117170300_settings_subscriptions_invitations.sql`, `20261117170400_pipelines.sql`, `20261117170500_tasks.sql`, `20261117170600_audit_usage_and_limits.sql`, `20261117170700_rpc_functions.sql`, `20261117180000_security_fixes.sql`, `20261117190000_contacts_and_activities.sql`, `20261117200000_leads.sql`, `20261117205000_contact_timeline.sql`, `20261117220000_task_links_and_assignments.sql`, `20261117230000_team_and_settings.sql`, `20261117240000_dashboard.sql`, `20261118000000_security_review_s9.sql`, `20261118010000_audit_and_search_privacy.sql`, `20261118100000_audit_log_retention.sql`, `20261118200000_idempotent_creates.sql`, `20261118210000_trash_and_usage_retention.sql`, `20261118220000_business_timezone.sql`.
>
> Complementa a `DATABASE.md` (columnas, tipos y diseño) y a `SECURITY.md` (por qué cada regla). Aquí solo está **qué se puede llamar, quién y qué responde**.

## 1. Panorama: quién habla con qué

| Interfaz | Quién la llama | Dónde vive | Sección |
| --- | --- | --- | --- |
| API del Worker, `/api/v1/...` | El mundo exterior (hoy solo hay una ruta de salud). La SPA **no la usa todavía**. | `worker/index.ts` (Hono) | §2 |
| API de datos de Supabase (PostgREST): tablas y vistas | La SPA con `supabase-js`, la llave publicable y el JWT del usuario | `supabase/migrations/*.sql` | §3 |
| RPC (funciones de Postgres en `public`) | La SPA con `supabase.rpc(...)`; `get_invitation` también sin sesión | `supabase/migrations/*.sql` | §4 |
| Supabase Auth | La SPA con `supabase.auth.*` | Supabase | §1.1 |

Regla de CLAUDE.md ("Quién habla con la base de datos"): el CRUD va directo del navegador a Supabase y lo protege la RLS; el Worker solo hace lo que necesita secretos o lógica de servidor; las operaciones atómicas de varias tablas son RPC.

### 1.1 Supabase Auth

La SPA usa `supabase-js` (`src/lib/supabase.ts`) con flujo **PKCE**, `detectSessionInUrl: false` (el código de los correos se canjea en `/auth/confirmar` con `exchangeCodeForSession`) y sesión persistente con renovación automática. Métodos usados: `signUp`, `signInWithPassword`, `signOut`, `resetPasswordForEmail`, `updateUser`, `reauthenticate`, `exchangeCodeForSession`, `getSession` y `onAuthStateChange`. Configuración de producción (registro cerrado en el piloto): `DEPLOYMENT.md` §3 y `OPERACION-PILOTO.md`. Los códigos de error de Auth y su texto: §5.

## 2. API del Worker (`/api/v1`)

Un solo Worker de Cloudflare (`wrangler.jsonc`, `main: worker/index.ts`) sirve la SPA y la API:

- `run_worker_first: ["/api/*"]`: **solo** las rutas que empiezan con `/api/` ejecutan el Worker. Los estáticos y las rutas de la SPA (`/app/:orgId/...`) los sirve Cloudflare sin invocarlo (`not_found_handling: single-page-application` → `index.html`).
- Dentro del Worker, todo `/api/*` pasa primero por las cabeceras de seguridad y después por el rate limiting (en ese orden: un `429` también lleva las cabeceras). Las rutas de la versión 1 se montan con `app.route('/api/v1', v1)`.

### 2.1 Rutas

| Método | Ruta | Autenticación | Respuesta |
| --- | --- | --- | --- |
| `GET` (y `HEAD`) | `/api/v1/health` | Ninguna | `200` `{"status":"ok"}` |
| `GET` | `/api/v1/organizations/:orgId/payments/config` | JWT + miembro del negocio | `200` `{"available": bool, "reason": null \| "not_configured" \| "paused" \| "not_enabled", "maxAmount": number}` |
| `POST` | `/api/v1/organizations/:orgId/payment-requests/:id/send` | JWT + miembro del negocio | `200` `{"id", "status"}`; ver abajo |
| `POST` | `/api/v1/public/quote` | Token de la liga en el cuerpo (sin JWT) | `200` lo que ve el cliente; `404` liga no disponible |
| `POST` | `/api/v1/public/quote/charge` | Token de la liga en el cuerpo (sin JWT) | `200` con el estado del cobro; ver abajo |
| `POST` | `/api/v1/webhooks/pey` | Firma Standard Webhooks (sin JWT) | `200` `{"received":true}`; `401` firma inválida; `413`; `503` sin configurar |

**Cobro del anticipo con CoDi (2026-12-04).** El borrador se crea con `supabase-js` (tabla `payment_requests`, §3.4); estas rutas solo hacen lo que necesita secretos.

- `GET …/payments/config`: dice si este negocio puede cobrar y el tope por cobro. `not_configured`: faltan secretos; `paused`: `PEY_CHARGES_ENABLED` no es `"true"`; `not_enabled`: el negocio no está en `PEY_ALLOWED_ORG_IDS`. La interfaz muestra el motivo en lugar de un botón.
- `POST …/payment-requests/:id/send`: envía a pey un borrador. **No lee nada del cuerpo**: el monto sale de la base, el teléfono del contacto de la oportunidad. Es **idempotente**: si la solicitud ya no es borrador, responde `200` con su estado actual sin volver a llamar a pey. Errores: `401` (sin sesión o vencida), `403` (no es miembro), `404` (no existe o no es de este negocio), `422` `amount_over_limit` o `invalid_phone`, `502` `provider_error` (pey la rechazó; queda `failed`), `503` `payments_unavailable` con `reason`.
- **Liga pública de la cotización (2026-12-04).** `POST /api/v1/public/quote` con `{"token"}` devuelve `{business, service, total, deposit, expiresAt, pushPhoneLast4, canPay, payment}`; `payment` es `null` o `{status, method, expiresAt, paidAt, qrImage}`. `POST /api/v1/public/quote/charge` con `{"token", "method": "push" | "qr"}` cobra el anticipo de la liga (ignora cualquier monto o teléfono del cuerpo) y responde lo mismo. Errores: `400` método inválido, `404` liga no disponible (mismo mensaje para todos los casos), `409` `charge_in_progress`, `422` `invalid_phone`, `429` `too_many_charges` (10 por liga en 24 h), `502` `provider_error`, `503` `payments_unavailable`. Repetir la petición no manda otro cobro. **Saldo (2026-12-05, `20261209100000`):** la vista agrega `stage` (etapa actual: el avance), `paid` (pagos confirmados de la oportunidad, también los de la ficha), `balance` (valor − pagado), `due` (`deposit`, `balance` o `null`) y `dueAmount`; `payment` agrega `kind`. `/charge` recibe además `kind` (`deposit` por omisión); si ya no es lo que toca cobrar, no cobra nada y responde la vista al día. El monto del saldo lo calcula el Worker y la base lo vuelve a exigir (solo completo, sin IVA). `400` `invalid_kind`.
- `POST /api/v1/webhooks/pey`: avisos `codi.pn.payment_received` y `codi.qr.payment_received`. Cabeceras `webhook-id`, `webhook-timestamp`, `webhook-signature`. Un aviso válido se aplica una sola vez (`apply_pey_payment`); repetido, de otro tipo o que no liga con una solicitud → `200` sin cambios. Si la base falla → `500` y pey reintenta.

Cualquier otra ruta o método bajo `/api/*` responde el `404` de §2.2, incluidos `POST /api/v1/health`, `OPTIONS /api/v1/health`, `/api/x` y `/api/v2/...`: nunca cae en `index.html`.

```http
GET /api/v1/health

HTTP/1.1 200 OK
Content-Type: application/json

{"status":"ok"}
```

### 2.2 Formato de errores

Todas las respuestas de error son JSON con la misma forma: un código estable en inglés (`snake_case`) para el código y un texto en español para mostrar.

```json
{ "error": "not_found", "message": "La ruta solicitada no existe." }
```

| Estado | `error` | `message` | Cuándo |
| --- | --- | --- | --- |
| `404` | `not_found` | `La ruta solicitada no existe.` | Ruta o método inexistente bajo `/api/*` (`app.notFound`). |
| `429` | `rate_limited` | `Hiciste demasiadas solicitudes seguidas. Espera un minuto e intenta de nuevo.` | Se rebasó el límite de §2.4. Lleva `Retry-After: 60`. |
| `500` | `internal_error` | `Ocurrió un error inesperado.` | Excepción no controlada (`app.onError`); el detalle solo va a los logs (`console.error`), nunca al cliente. |

### 2.3 Cabeceras de seguridad

`secureHeaders()` de Hono 4.13.19 con sus valores por defecto, en todas las respuestas de `/api/*` (también `404`, `429` y `500`):

| Cabecera | Valor |
| --- | --- |
| `Strict-Transport-Security` | `max-age=15552000; includeSubDomains` |
| `X-Content-Type-Options` | `nosniff` |
| `X-Frame-Options` | `SAMEORIGIN` |
| `Referrer-Policy` | `no-referrer` |
| `Cross-Origin-Opener-Policy` | `same-origin` |
| `Cross-Origin-Resource-Policy` | `same-origin` |
| `Origin-Agent-Cluster` | `?1` |
| `X-DNS-Prefetch-Control` | `off` |
| `X-Download-Options` | `noopen` |
| `X-Permitted-Cross-Domain-Policies` | `none` |
| `X-XSS-Protection` | `0` |

Las cabeceras de la SPA (CSP, `X-Frame-Options: DENY`, `Permissions-Policy`…) no salen de aquí sino de `public/_headers` (`SECURITY.md` §7, `DEPLOYMENT.md` §4).

**CORS:** no hay middleware de CORS. Las respuestas no llevan `Access-Control-Allow-Origin` y un `OPTIONS` (preflight) responde `404`, así que un sitio de otro origen no puede leer la API desde el navegador. La SPA no lo necesita porque está en el mismo origen.

### 2.4 Rate limiting

`worker/middleware/rate-limit.ts` con un Durable Object por llave (`worker/durable-objects/rate-limiter.ts`, binding `RATE_LIMITER`), desde el 2026-12-04:

- **API:** 60 peticiones por 60 s por IP (`cf-connecting-ip`; sin esa cabecera, todas comparten la llave `ip:desconocida`). Cuenta todo `/api/*`, también las rutas inexistentes.
- **Avisos de proveedores** (`/api/v1/webhooks/*`): 600 por 60 s por IP, en un conteo aparte, para no frenar las ráfagas legítimas de un proveedor.
- Al pasarlo: `429` de §2.2 con `Retry-After` en segundos (lo que falta para que termine el minuto).
- El conteo es **exacto** (una instancia por llave) y se guarda en el almacenamiento SQLite del objeto, así que no se reinicia cuando Cloudflare lo saca de memoria. Una petición rechazada no escribe.
- Si el objeto falla o no responde en 2 s, la petición **sigue** y el evento queda en los logs (`rate_limiter_unavailable`).

Sustituye al binding `API_RATE_LIMITER`, que en la cuenta Free se aceptaba pero siempre respondía "permitido" (`DEPLOYMENT.md` §4). Pruebas: `tests/integration/worker/rate-limit.test.ts` (workerd). **Comprobado en producción el 2026-12-04** (`DEPLOYMENT.md` §4).

Tampoco protege el tráfico del navegador a Supabase (otro dominio, límites de Supabase).

### 2.4b Integraciones (contratos, sin rutas)

`worker/integrations/payments.ts` define el contrato `PaymentProvider` (crear cobro, verificar webhook, consultar, cancelar) y la regla `confirmsActivation`. **Ese contrato (cobro de la suscripción) sigue sin implementación.** El cobro del anticipo con CoDi usa otra integración, angosta, en `worker/integrations/pey.ts` (§2.1); el diseño de las rutas `/api/v1/webhooks/<proveedor>` está en `INTEGRATIONS.md`. Ningún plan se activa desde el navegador (pgTAP `950`).

### 2.5 Autenticación

Las rutas bajo `/api/v1/organizations/:orgId/…` (§2.1) están autenticadas, con el diseño de `SECURITY.md` §5: `Authorization: Bearer <JWT de Supabase>`, verificado con `supabase.auth.getClaims`, membresía y rol consultados con el JWT del usuario (sujeto a RLS) y la llave secreta solo después de verificar el rol. Los únicos bindings del Worker hoy son `API_RATE_LIMITER`, `ASSETS`, `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (`worker-configuration.d.ts`); no hay secrets.

## 3. API de datos de Supabase: tablas y vistas

### 3.1 Cómo se llama

La SPA usa el cliente de `src/lib/supabase.ts` (llave **publicable** + JWT de la sesión): `supabase.from('<tabla>').select/insert/update/delete(...)`, que se traduce en `GET/POST/PATCH/DELETE /rest/v1/<tabla>`. Siempre filtra por `organization_id` (el de la URL `/app/:orgId`), pero quien decide es la RLS: un `organization_id` ajeno da 0 filas o `42501`.

Comportamientos que hay que conocer:

- **Escrituras filtradas por la RLS:** un `update` o `delete` sobre una fila que no puedes ver o tocar **no da error**: afecta 0 filas. Por eso la SPA pide `.select()` en las escrituras y, si regresa vacío, lanza `NotAvailableError` (§5).
- **Inserciones que no pasan la RLS:** `42501` (`new row violates row-level security policy…`).
- **Columnas sin privilegio:** escribir una columna que no está en la lista de su tabla da `42501` (`permission denied for table …`), aunque la política lo permita.
- `created_by`, `invited_by` y `assigned_by` tienen `default auth.uid()` y no están en las columnas de `INSERT`: los pone la base.
- `max_rows = 1000` por respuesta (`supabase/config.toml`, local).
- Un `UPDATE`/`DELETE` sin `WHERE` lo rechaza la API (`pg-safeupdate`; `SECURITY.md` §8).
- **Datos personales fuera de la URL:** los filtros de `GET` van en la URL, que el gateway registra. Buscar por nombre, correo o teléfono se hace **solo** con las RPC de búsqueda por POST (§4.3); en la URL solo van ids, estados y fechas (`SECURITY.md` §8, S9-4).

### 3.2 `anon` (sin sesión)

`anon` **no tiene ningún privilegio** sobre tablas ni vistas de `public` (y en funciones, solo `EXECUTE` en `get_invitation`). Cualquier consulta responde `401` con `42501` `permission denied for table …`. Ni siquiera `plans` es legible sin sesión.

### 3.3 Leyenda

- **O** = Owner, **A** = Admin, **M** = Member. "Todos" = los tres roles, solo en negocios donde son miembros.
- "Columnas" = privilegio por columna de `authenticated`. "Todas" = privilegio de tabla.
- "—" = sin privilegio o sin política: nadie lo puede hacer por la API.
- Lo inmutable (`organization_id`, `created_by`, `created_at`… según la tabla) lo rechaza además el trigger `private.prevent_immutable_changes` con `42501` `El campo X no se puede modificar.`, también para la llave secreta.

### 3.4 Tablas

#### `profiles`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Su propio perfil y el de quien comparte algún negocio con él | Incluye `email` de los compañeros. |
| insert | — | — | Lo crea el trigger de `auth.users`. |
| update | `full_name`, `avatar_url` | Cada quien el suyo | `email` se sincroniza desde Auth; no se edita. |
| delete | — | — | Cascada al borrar la cuenta en Auth. |

#### `plans`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Cualquier usuario con sesión, solo `is_active` | `free` y, desde el 2026-11-19, `fundador` ($699 al mes, $990 de puesta en marcha, precio fijo 12 meses y después $799, más IVA), los dos con 3 miembros, 500 contactos, 200 oportunidades activas y 1 embudo. |
| insert / update / delete | — | — | Solo migraciones o la llave secreta. |

#### `organizations`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos | |
| insert | — | — | RPC `create_organization`. |
| update | `name`, `legal_name`, `tax_id`, `business_email`, `business_phone`, `address_line`, `city`, `state`, `postal_code`, `industry`, `sector` | O, A | Checks: nombre de 2 a 120 sin espacios sobrantes, RFC, CP de 5 dígitos, teléfono E.164, correo. |
| delete | — | — | No existe en el MVP. |

#### `organization_members`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos (ven a todo el equipo) | |
| insert | — | — | RPC `create_organization` y `accept_invitation`. Límite del plan (miembros). |
| update | — | — | `role` solo cambia con `change_member_role` y `transfer_ownership`. |
| delete | Fila completa | O quita a A y M; A solo a M; cualquiera se quita a sí mismo (salir) | El owner no puede salir ni ser quitado: `P0001` `El negocio debe tener un propietario. Transfiere la propiedad antes de quitarlo o cambiar su rol.` Al salir, se revocan sus invitaciones pendientes y se borran sus asignaciones de tareas. |

#### `organization_invitations`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas **menos `token_hash`** | O, A | |
| insert | `organization_id`, `email`, `role`, `token_hash` | O invita como `admin` o `member`; A solo como `member` | Úsese la RPC `create_invitation`, que genera el token. Vigencia: 7 días (`expires_at` por defecto, no editable). Límite del plan: miembros + invitaciones vigentes. Una sola invitación pendiente por correo y negocio (`23505`). |
| update | `revoked_at` | O, A | Cancelar. `P0001` `No se puede modificar una invitación aceptada o cancelada.` |
| delete | Fila completa | O, A | |

#### `organization_settings`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos | |
| update | `timezone`, `follow_up_default_days` | O, A | Pantalla Configuración → Preferencias. Zona horaria inexistente: `22023` `La zona horaria "X" no existe.` Días de seguimiento: 0 a 365 (`23514`). `currency` (`MXN`) y `locale` (`es-MX`) son fijos. La zona se usa en todas las fechas de la SPA y en los periodos de `dashboard_summary`. Un member que intenta el `PATCH` recibe `200 []` (la RLS no le deja la fila). |
| insert / delete | — | — | Las crea `create_organization`; se borran en cascada. |

#### `organization_subscriptions`, `usage_events`, `audit_logs`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | O, A ("Ver el plan y su uso") | |
| insert / update / delete | — | — | Las escriben triggers `security definer` y `create_organization`. La suscripción (plan, estado, `paid_until`, `plan_started_on`) solo la cambia el administrador con `private.admin_*` (no se llaman por la API, §4.5). |

- `usage_events.event_type`: `contact.created`, `lead.created`, `lead.won`, `member.added`, `task.created`.
- `audit_logs.action`: `insert`, `update`, `delete`, `soft_delete`, `restore`, `role_change`, `ownership_transfer`, `member_join`, `member_leave`, `member_remove`, `invitation_create`, `invitation_revoke`, `invitation_accept`, `contacts_import`, `plan_assign`, `plan_renew`, `plan_cancel` (autor "CierreFlow"), `data_export` (solo conteos). `changes` no guarda valores personales (S9-3). Se borra a los 12 meses (`private.purge_audit_logs` con `pg_cron`, diario a las 09:17 UTC).

#### `pipelines`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos | |
| insert | `organization_id`, `name`, `position` | O, A | Límite del plan: `P0001` `Tu plan permite hasta 1 embudo.` (el plan `free` ya lo ocupa con el embudo por defecto). Nombre único por negocio (`23505`). |
| update | `name`, `position` | O, A | `is_default` es inmutable. |
| delete | Fila completa | O, A | `P0001` `No se puede eliminar el embudo principal.` |

#### `pipeline_stages`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos | |
| insert | `organization_id`, `pipeline_id`, `name`, `stage_type`, `position`, `color` | O, A, solo `stage_type = 'open'` | La SPA usa la RPC `add_pipeline_stage`. Nombre y posición únicos por embudo (`23505`); `color` `#RRGGBB`; una sola etapa `won` y una `lost` por embudo. |
| update | `name`, `position`, `color` | O, A | `stage_type` y `pipeline_id` inmutables. Para reordenar: RPC `reorder_pipeline_stages`. |
| delete | Fila completa | O, A | `P0001`: `No se puede eliminar la etapa de ventas ganadas ni la de perdidas.` · `El embudo debe tener al menos una etapa abierta.` · `Esta etapa tiene N oportunidad(es)… Muévela(s) a otra etapa antes de eliminarla.` (también cuenta las de la papelera). |

#### `contacts` (borrado lógico)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos ven los activos; O y A también los de la papelera | Para buscar: RPC `search_contacts` (§4.3). |
| insert | `organization_id`, `first_name`, `last_name`, `email`, `phone`, `company_name`, `job_title`, `source`, `notes`, `owner_id`, `request_id` | Todos | Límite del plan: `P0001` `Tu plan permite hasta 500 contactos.` (cuenta los activos). `request_id` (UUID del formulario): un segundo insert con el mismo valor en el negocio da `23505` (`contacts_request_id_key`) y la SPA devuelve el contacto ya creado (§4.4). |
| update | Las de insert sin `organization_id`, más `deleted_at` | Todos editan los activos; **solo O y A** borran (`deleted_at` ≠ null) y restauran (`deleted_at = null`) | La base pone `deleted_at = now()` y `deleted_by` (ignora la fecha que mande el cliente). Restaurar vuelve a revisar el límite del plan y los duplicados. Borrar un contacto con oportunidades activas: `P0001` `Este contacto tiene N oportunidad(es) abierta(s)…` |
| delete | — | — | No hay borrado físico por la API. Lo que lleva más de 30 días en la papelera lo borra `pg_cron` (`private.purge_trash`, diario 09:27 UTC), con sus oportunidades, notas y tareas. |

Calculadas (solo lectura): `display_name`, `email_normalized`, `search_text`. Duplicados entre los activos: mismo `email_normalized` (`23505`, índice `contacts_org_email_unique`) o mismo `phone` (`contacts_org_phone_unique`). `phone` en E.164; `source` ∈ `referral`, `website`, `social_media`, `walk_in`, `phone`, `whatsapp`, `event`, `other`.

#### `leads` (oportunidades, borrado lógico)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Igual que `contacts` | Para listas y búsqueda: vista `lead_list` y RPC `search_leads`. |
| insert | `organization_id`, `pipeline_id`, `stage_id`, `contact_id`, `title`, `value`, `next_follow_up_at`, `owner_id`, `lost_reason`, `request_id` | Todos | `request_id`: igual que en `contacts` (`leads_request_id_key`). Una oportunidad activa necesita un contacto activo: `P0001` `El contacto elegido no existe o está en la papelera.` Límite del plan: `P0001` `Tu plan permite hasta 200 oportunidades activas. Cierra (como ganada o perdida) o elimina alguna para agregar otra.` |
| update | `stage_id`, `contact_id`, `title`, `value`, `next_follow_up_at`, `owner_id`, `lost_reason`, `deleted_at` | Todos editan y mueven de etapa las activas; **solo O y A** borran y restauran | `pipeline_id` es inmutable. Reabrir o restaurar vuelve a revisar el límite. Mover de etapa registra una actividad `stage_change` (y `lead.won` en `usage_events` al ganar). |
| delete | — | — | Sin borrado físico por la API; `private.purge_trash` borra las que llevan más de 30 días en la papelera. |

`status` (`open`/`won`/`lost`), `closed_at` y `stage_changed_at` no se escriben: los calcula el trigger `prepare_lead_row` a partir de la etapa. `lost_reason` solo se conserva si la etapa es `lost`. `value` ≥ 0 (`23514`). FK compuestas: etapa del mismo embudo, contacto y responsable del mismo negocio (`23503`).

#### `activities` (notas e historial)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos, si el contacto u oportunidad ligado es visible para quien consulta | Un member no ve el historial de algo en la papelera. |
| insert | `organization_id`, `contact_id`, `lead_id`, `type`, `body`, `occurred_at` | Todos, salvo `type = 'stage_change'` y salvo en algo de la papelera | Exactamente uno de `contact_id`/`lead_id`. `type` ∈ `note`, `call`, `email`, `meeting`, `whatsapp`, `visit` (`stage_change` solo por trigger). Una nota necesita texto. Fecha futura: `P0001` `La fecha de la actividad no puede estar en el futuro.` |
| update | `type`, `body`, `occurred_at` | Solo el autor | Nunca un `stage_change`. |
| delete | Fila completa | El autor, O, A | Nunca un `stage_change`. |

#### `tasks`

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos, si el contacto u oportunidad ligado es visible | |
| insert | `organization_id`, `title`, `description`, `due_at`, `priority`, `status`, `contact_id`, `lead_id`, `request_id` | Todos, salvo ligada a algo de la papelera | La SPA usa la RPC `create_task` (tarea y responsables juntos). `request_id` único por negocio (`tasks_request_id_key`). |
| update | `title`, `description`, `due_at`, `priority`, `status` | Todos | `completed_at`/`completed_by` los pone la base al pasar a `done`. `contact_id` y `lead_id` se fijan al crear. |
| delete | Fila completa | O y A cualquiera; M solo las que creó | |

`status` ∈ `pending`, `done`, `cancelled`; `priority` ∈ `low`, `normal`, `high`; título de 1 a 200; a lo más uno de `contact_id`/`lead_id`. Un vínculo a otro negocio, inexistente o en la papelera da `42501` (no revela si existe).

#### `task_assignments` (responsables)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos, si la tarea es visible | |
| insert | `organization_id`, `task_id`, `user_id` | Todos, si la tarea es visible | El responsable debe ser miembro del mismo negocio: `23503` (`task_assignments_member_fk`). |
| update | — | — | Se borra y se vuelve a crear. |
| delete | Fila completa | Todos, si la tarea es visible | |

#### `business_sectors`, `sector_message_templates` (catálogo de giros)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Cualquier usuario con sesión | Solo lectura; cambian con migraciones. `PLANTILLAS-GIRO.md`. |

#### `message_templates` (plantillas de mensaje de WhatsApp)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | Todos | |
| insert | `organization_id`, `name`, `body`, `sort_order`, `template_key`, `source_sector` | O, A | `23505` en `message_templates_org_name_key` si el nombre ya existe (sin importar mayúsculas). `P0001` `Puedes tener hasta 50 plantillas de mensaje.` `23514` con nombre o texto vacíos o largos. |
| update | `name`, `body`, `sort_order` | O, A | |
| delete | Fila completa | O, A | |

#### `contact_imports` (resultado de cada importación)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas | O, A | Sin datos personales. Solo la escribe `import_contacts`. |

`organizations.sector` (giro) se edita con `update` como las demás columnas del negocio (O, A); `23503` si el giro no existe. `activities.metadata` se puede escribir solo al insertar y solo como `{"via":"wa_link"}` (+ `template_name`) en una actividad `whatsapp`; cualquier otra forma da `23514`.

#### `terms_versions`, `terms_acceptances` (Términos y condiciones, 2026-11-19)

| Tabla | Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- | --- |
| `terms_versions` | select | Todas | Cualquier usuario con sesión | La vigente es la mayor `version`. |
| `terms_acceptances` | select | Todas | Cada quien, solo las suyas | |
| `terms_acceptances` | insert | `terms_version` | Cualquier usuario con sesión | Solo la versión vigente, a su nombre; mejor con `accept_terms`. |
| `terms_acceptances` | update / delete | — | Nadie | Ni el administrador; se borran solo con la cuenta. |

#### `payment_requests`, `payments` (cobro del anticipo con CoDi, 2026-12-04)

| Tabla | Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- | --- |
| `payment_requests` | select | Todas | Miembros que ven la oportunidad | `status`: `draft`, `sending`, `pending`, `paid`, `expired`, `failed`. |
| `payment_requests` | insert | `organization_id`, `lead_id`, `method`, `amount` | Miembros | Siempre nace `draft`. Un cobro en curso por oportunidad (`23505`); monto ≤ valor de la oportunidad. |
| `payment_requests` | update | — | Nadie | El estado lo cambia el Worker. |
| `payment_requests` | delete | — | Miembros | Solo borradores (cancelar). |
| `payments` | select | Todas | Miembros que ven la oportunidad | Pagos confirmados por el banco. |
| `payments` | insert / update / delete | — | Nadie | Solo `apply_pey_payment` (llave secreta). |

`payment_webhook_events` no es accesible por la API. `apply_pey_payment` tampoco (solo `service_role`).

#### `quote_links` (liga pública de la cotización, 2026-12-04)

| Op. | Columnas | Quién | Notas |
| --- | --- | --- | --- |
| select | Todas menos `token_hash` | Miembros que ven la oportunidad | |
| insert | `organization_id`, `lead_id`, `token_hash`, `deposit_amount` | Miembros | Mejor con la RPC `create_quote_link(p_lead_id, p_deposit_amount)`, que devuelve el token una vez. |
| update | `revoked_at` | Miembros | Cancelar; filtrar por `revoked_at is null` (una cancelada no se vuelve a tocar). |
| delete | — | Nadie | |

### 3.5 Vistas (solo lectura)

Las tres son `security_invoker`: aplican la RLS de las tablas de abajo con los permisos de quien consulta. `authenticated` solo tiene `SELECT`; `anon`, nada.

| Vista | Qué agrega | Uso |
| --- | --- | --- |
| `lead_list` | Columnas de `leads` + `contact_name`, `contact_company`, `search_text` (título y datos del contacto, en minúsculas y sin acentos) y, desde `20261119100000`, `contact_phone` y `contact_first_name` (para el enlace de WhatsApp) | Lista, Kanban y seguimientos. Para buscar por texto, `search_leads`. |
| `task_list` | Columnas de `tasks` + `related_contact_id` (el contacto directo o el de la oportunidad), `contact_name`, `lead_title`, `lead_status` y `assignee_ids uuid[]` | Lista de tareas. **Oculta para todos** (también O y A) las tareas ligadas a algo en la papelera. Desde `20261119100000` también `contact_phone` y `contact_first_name`. |
| `contact_timeline` | Actividades del contacto **y** de sus oportunidades, con `timeline_contact_id` para filtrar, `lead_title` y `lead_deleted_at` | Historial de la ficha del contacto. |

## 4. RPC (funciones en `public`)

### 4.1 Cómo se llaman

```ts
const { data, error } = await supabase.rpc('create_organization', { p_name: 'Taller Demo A' })
```

`supabase.rpc` hace `POST /rest/v1/rpc/<nombre>` con los argumentos con nombre en el cuerpo JSON. **Siempre por POST:** no uses la opción `{ get: true }`, que pondría los argumentos en la URL (y en los logs del gateway). Las funciones que devuelven filas (`search_contacts`, `search_leads`) admiten encadenar `.select()`, filtros, orden, `.range()` y `{ count: 'exact' }`; esos filtros sí van en la URL, por eso solo llevan ids, estados y fechas.

Todas tienen `set search_path = ''`. `EXECUTE` está revocado a `public` y `anon` por defecto (`20261117170000_foundation.sql`) y se otorga explícitamente a `authenticated` en cada una; solo `get_invitation` también a `anon`. Las `security definer` están justificadas en `SECURITY.md` §3.

### 4.2 Resumen

| Función | Devuelve | Seguridad | Quién | Migración (versión vigente) |
| --- | --- | --- | --- | --- |
| `create_organization` | `uuid` | definer | Cualquier usuario con sesión | `20261119100000` |
| `create_invitation` | `text` (token) | invoker | O (admin o member), A (member) | `170700` |
| `get_invitation` | filas | definer | **`anon`** y `authenticated` | `170700` |
| `accept_invitation` | `uuid` | definer | El usuario con el correo invitado | `170700` |
| `change_member_role` | `void` | definer | O | `170700` |
| `transfer_ownership` | `void` | definer | O | `20261118000000` |
| `add_pipeline_stage` | `uuid` | invoker | O, A | `230000` |
| `reorder_pipeline_stages` | `void` | invoker | O, A | `230000` |
| `create_task` | `uuid` | invoker | Todos | `20261118200000` |
| `update_task` | `void` | invoker | Todos | `220000` |
| `dashboard_summary` | 1 fila | invoker, `stable` | Todos | `20261118220000` |
| `dashboard_pipeline_value` | filas | invoker, `stable` | Todos | `240000` |
| `dashboard_recent_activity` | filas | invoker, `stable` | Todos | `240000` |
| `unpaid_charges` | filas | invoker, `stable` | Todos | `20261207100000` |
| `search_contacts` | `setof contacts` | invoker, `stable` | Todos (la RLS decide qué filas) | `20261118010000` |
| `search_leads` | `setof lead_list` | invoker, `stable` | Todos (la RLS decide qué filas) | `20261118010000` |
| `find_contact_duplicates` | filas | invoker, `stable` | Todos (la RLS decide qué filas) | `20261118010000` |
| `import_contacts` | `jsonb` | definer | O, A | `20261119100000` |
| `quick_add_lead` | 1 fila | invoker | Todos | `20261119100000` |
| `apply_sector_template` | `jsonb` | invoker | O, A | `20261119100000` |
| `get_terms_status` | 1 fila | invoker, `stable` | Cualquier usuario con sesión | `20261119200000` |
| `accept_terms` | `timestamptz` | invoker | Cualquier usuario con sesión | `20261119200000` |
| `export_contacts`, `export_leads`, `export_tasks`, `export_activities` | filas | invoker, `stable` | O, A | `20261119200000` |
| `start_data_export` | `jsonb` | definer | O, A | `20261119200000` |

Las versiones cortas son `20261117xxxxxx`. `transfer_ownership` se definió en `170700` y se reemplazó en `230000` y en `20261118000000` (vigente). Ninguna se borró.

Las `invoker` corren con los permisos de quien llama: además de sus errores propios, pueden responder cualquier error de la tabla que tocan (§3.4).

### 4.3 Detalle

Notación de errores: código SQLSTATE y mensaje exacto. Sin código explícito, `raise exception` usa `P0001`.

#### Negocios y equipo

**`create_organization(p_name text, p_request_id uuid default null, p_sector text default 'general') → uuid`**
Desde `20261119100000`, el embudo y 5 plantillas de mensaje salen del giro (`p_sector`, uno de `business_sectors`; `22023` `Elige un giro de la lista.` si no existe). Con `general` las etapas son las 6 de siempre.
Crea, en una transacción, el negocio, la membresía `owner` de quien llama, la configuración, la suscripción `free` (`active`) y el embudo "Embudo de ventas" con las 6 etapas por defecto. Devuelve el id del negocio. Con `p_request_id` (UUID que la SPA genera una vez por formulario), repetir la llamada devuelve el negocio que **esa misma cuenta** ya creó con ese valor, aunque ya tenga el máximo de 2 (envíos repetidos, migración `200000`). Dos llamadas simultáneas se forman con un bloqueo por cuenta.
- `42501` `Debes iniciar sesión.`
- `22023` `El nombre del negocio debe tener entre 2 y 120 caracteres.` (se recorta antes de contar)
- `P0001` `Ya eres propietario de 2 negocios, el máximo permitido.`
- `P0001` `No hay un plan disponible. Intenta más tarde.`

**`create_invitation(p_organization_id uuid, p_email text, p_role text default 'member') → text`**
Genera un token aleatorio (64 caracteres hexadecimales), guarda solo su SHA-256 y **devuelve el token una sola vez**; la SPA arma el enlace `/invitacion#token=…` (el token va en el fragmento, nunca llega al servidor). Si había una invitación vencida para ese correo, la cancela. Vigencia: 7 días.
- `42501` `No tienes permiso para invitar miembros a este negocio.` (no es O/A, o el negocio no existe)
- `22023` `El rol de la invitación debe ser admin o member.`
- `42501` `Solo el propietario puede invitar administradores.`
- `22023` `El correo no es válido.`
- `P0001` `Esa persona ya es miembro del negocio.`
- `P0001` `Ya hay una invitación vigente para ese correo.`
- `P0001` `Tu plan permite hasta 3 miembros, contando las invitaciones pendientes.`

**`get_invitation(p_token text) → table(organization_name text, role text, expires_at timestamptz)`**
Para la pantalla "Te invitaron a…" antes de iniciar sesión. Con un token vigente (sin aceptar, sin cancelar, sin vencer) devuelve **una fila**; con cualquier otro, **cero filas** y ningún error (no revela si existió).

```http
POST /rest/v1/rpc/get_invitation
{"p_token":"nope"}

HTTP/1.1 200 OK
[]
```

**`accept_invitation(p_token text) → uuid`**
Valida la invitación y crea la membresía con el rol invitado; devuelve el id del negocio.
- `42501` `Debes iniciar sesión.`
- `P0001`: `La invitación no es válida.` · `Esta invitación ya fue usada.` · `Esta invitación fue cancelada.` · `Esta invitación venció. Pide una nueva.` · `Confirma tu correo antes de aceptar la invitación.` · `Esta invitación es para otro correo.` · `Ya perteneces a este negocio.` · `Tu plan permite hasta 3 miembros.`

**`change_member_role(p_organization_id uuid, p_user_id uuid, p_role text) → void`**
Cambia a otra persona entre `admin` y `member`. Nunca asigna ni quita `owner`.
- `42501` `Solo el propietario puede cambiar roles.`
- `22023` `El rol debe ser admin o member.`
- `P0001` `Esa persona no es miembro del negocio.`
- `P0001` `Para cambiar al propietario, transfiere la propiedad.`

**`transfer_ownership(p_organization_id uuid, p_new_owner_id uuid) → void`**
El destino pasa a `owner` y quien llama a `admin`, en una sola sentencia. La bitácora registra una fila `ownership_transfer`.
- `42501` `Solo el propietario puede transferir la propiedad.`
- `P0001` `Ya eres el propietario.`
- `P0001` `Esa persona no es miembro del negocio.`
- `P0001` `Esa persona ya es propietaria de 2 negocios, el máximo permitido.`

#### Embudo

**`add_pipeline_stage(p_pipeline_id uuid, p_name text) → uuid`**
Agrega una etapa abierta al final de las abiertas (antes de Ganado y Perdido) y vuelve a numerar sin huecos. Bloquea el embudo mientras edita.
- `42501` `No tienes permiso para editar este embudo.` (igual para un embudo ajeno que para uno inexistente)
- `22023` `Escribe el nombre de la etapa (hasta 60 caracteres).`
- `P0001` `Ya hay una etapa con ese nombre.` (sin importar mayúsculas)

**`reorder_pipeline_stages(p_pipeline_id uuid, p_stage_ids uuid[]) → void`**
Recibe **todas** las etapas abiertas en el orden nuevo y las numera 0..n−1; Ganado queda en n y Perdido en n+1.
- `42501` `No tienes permiso para editar este embudo.`
- `22023` `La lista de etapas no coincide con el embudo. Recarga la página e inténtalo de nuevo.` (incompleta, repetidas, de otro embudo o con Ganado/Perdido)

#### Tareas

**`create_task(p_organization_id uuid, p_title text, p_description text default null, p_due_at timestamptz default null, p_priority text default 'normal', p_contact_id uuid default null, p_lead_id uuid default null, p_assignee_ids uuid[] default '{}', p_request_id uuid default null) → uuid`**
Crea la tarea (siempre `pending`) y sus responsables en una transacción: si algo falla, no queda nada. Descripción vacía → `null`. Con `p_request_id`, repetir la llamada (también en paralelo) devuelve la tarea que quien llama ya creó con ese valor en ese negocio; si el valor lo usó otra persona, `23505`.
- Los de `tasks` y `task_assignments` (§3.4): `42501` (RLS: otro negocio o algo en la papelera), `23503` (responsable que no es del negocio), `23514` (título, prioridad, contacto **y** oportunidad a la vez).

**`update_task(p_task_id uuid, p_title text, p_description text, p_due_at timestamptz, p_priority text, p_assignee_ids uuid[]) → void`**
Todos los argumentos son obligatorios. Reemplaza título, descripción, fecha y prioridad, y deja como responsables **exactamente** `p_assignee_ids`. No cambia el estado (completar o reabrir es un `update` directo de `status`).
- `P0001` `Esta tarea ya no está disponible.` (otro negocio, en la papelera o inexistente: mismo mensaje)
- Los de `tasks` y `task_assignments`.

#### Panel de Inicio

Las tres verifican primero la membresía: `42501` `No tienes acceso a este negocio.` (igual para un negocio ajeno que para uno inexistente). Cada conteo pasa por la RLS de quien llama; nada de la papelera cuenta. Definiciones de negocio: CLAUDE.md.

**`dashboard_summary(p_organization_id uuid, p_period text default 'this_month', p_now timestamptz default now())` → 1 fila**
`p_period` ∈ `this_month`, `last_month`, `last_90_days` (hoy y los 89 días anteriores), cortados en la zona horaria del negocio (`organization_settings.timezone`, por defecto `America/Mexico_City`; migración `220000`); inicio incluido, fin excluido. `p_now` existe para las pruebas. Periodo inválido: `22023` `El periodo no es válido.` Ejemplo real con los datos semilla locales (member de "Taller Demo A"):

```json
[{"period_start":"2026-11-01T06:00:00+00:00","period_end":"2026-12-01T06:00:00+00:00",
  "total_contacts":5,"total_leads":6,"active_leads":4,"pending_leads":2,"overdue_tasks":2,
  "sales_amount":8000.00,"sales_count":1,"lost_count":1,"close_rate":0.5000,"has_won":true}]
```

`close_rate` = `round(ganadas / (ganadas + perdidas), 4)`, `null` sin cierres en el periodo.

Desde `20261206100000` también devuelve `collected_amount` (numeric, 0 si no hay) y `collected_count` (integer): pagos con CoDi que el banco confirmó (`public.payments.paid_at`) dentro del periodo, de oportunidades fuera de la papelera. No son ventas registradas: el Inicio los muestra aparte, en la tarjeta «Ventas registradas», solo si hubo alguno. El ejemplo de arriba es anterior a ese cambio.

**`dashboard_pipeline_value(p_organization_id uuid)` → filas `(stage_id, stage_name, stage_position, lead_count, total_value)`**
Etapas abiertas del embudo por defecto, en orden, con el número y la suma del valor de sus oportunidades no borradas.

**`dashboard_recent_activity(p_organization_id uuid, p_limit integer default 8)` → filas `(id, type, body, metadata, occurred_at, author_name, contact_id, contact_name, lead_id, lead_title)`**
Las últimas actividades visibles, `body` recortado a 200 caracteres; `author_name` es el nombre o, si no tiene, el correo. `p_limit` fuera de 1..50: `22023` `El límite debe estar entre 1 y 50.`

**`unpaid_charges(p_organization_id uuid)` → filas `(lead_id, lead_title, contact_id, contact_name, contact_phone, amount, status, expired_at)`**
Anticipos sin pagar para el Inicio: oportunidades abiertas y fuera de la papelera cuyo último cobro enviado al cliente quedó `expired` o `failed`, sin ningún pago después. No aparecen borradores que nunca salieron ni oportunidades con un cobro nuevo en curso. Las 20 más recientes por `expired_at`. Sin membresía: `42501`. El Inicio pone junto a cada una el botón de WhatsApp de siempre (wa.me; lo envía la persona).

#### Búsqueda (datos personales en el cuerpo, no en la URL)

Existen para que nombres, correos y teléfonos nunca viajen en una URL (`SECURITY.md` §8, S9-4). No lanzan errores propios: un negocio ajeno simplemente da 0 filas (las filtra la RLS).

**`search_contacts(p_organization_id uuid, p_search text default null) → setof contacts`**
Contactos del negocio cuyo `search_text` contiene el término (texto literal con `strpos`, minúsculas y sin acentos; `%`, `_` y `*` no son comodines). Sin término, todos los visibles. Incluye la papelera para O y A: la SPA filtra `deleted_at` encadenando `.is('deleted_at', null)` o `.not('deleted_at', 'is', null)`.

**`search_leads(p_organization_id uuid, p_search text default null) → setof lead_list`**
Lo mismo sobre `lead_list` (título de la oportunidad y datos del contacto).

**`find_contact_duplicates(p_organization_id uuid, p_email text default null, p_phone text default null, p_display_name text default null, p_exclude_id uuid default null)` → filas `(id, display_name, email, phone, reason)`**
Contactos **activos** con el mismo correo (minúsculas), teléfono (E.164 exacto) o nombre (sin importar mayúsculas); hasta 3 por razón, cada contacto una vez con su primera razón (`email` > `phone` > `name`). `p_exclude_id`: el contacto que se está editando. Correo y teléfono repetidos además los rechaza el índice único; el nombre solo es un aviso.

### 4.4 Envíos repetidos (idempotencia)

Crear negocio, contacto, oportunidad y tarea manda un `request_id`: un UUID que la SPA genera **una vez por formulario** (`src/hooks/use-submit-once.ts`). Si la misma petición llega dos veces (doble clic que se escapa del candado de la interfaz, Enter repetido o un reintento después de un corte de red), no se crea un segundo registro:

| Qué | Cómo |
| --- | --- |
| Negocio | `create_organization(…, p_request_id)` devuelve el negocio que esa cuenta ya creó con ese valor (`organizations_request_id_key`, único por `created_by`). |
| Tarea | `create_task(…, p_request_id)` devuelve la tarea ya creada (único por negocio, `tasks_request_id_key`). |
| Contacto, oportunidad | Insert directo con `request_id`. El segundo choca (`23505`) o, si el registro que ya existe llenó el plan, da el error del límite; en ambos casos `insertOnce` (`src/lib/idempotency.ts`) busca por `request_id` y, si existe, devuelve ese id. Si no existe, el error es real y se muestra. |
| Invitación | Ya era única: `organization_invitations_pending_email_key` (una vigente por correo). Repetirla da `P0001` `Ya hay una invitación vigente para ese correo.` (o `23505` si llegan al mismo tiempo); el token solo se entrega una vez. |

Además, la interfaz ignora un segundo envío mientras el primero sigue en curso. `request_id` no se puede cambiar (sin privilegio de `UPDATE`) ni aparece en la bitácora. Pruebas: pgTAP `940`, `tests/integration/db/idempotent-creates.test.ts` y `tests/e2e/double-submit.spec.ts`.

### 4.5 Tareas programadas (no se llaman por la API)

Funciones en `private`, `security invoker`, sin `EXECUTE` para `anon` ni `authenticated`; las ejecuta `pg_cron` como `postgres`:

| Función | Cuándo (UTC) | Qué borra |
| --- | --- | --- |
| `private.purge_audit_logs()` | Diario 09:17 | Bitácora con más de 12 meses (`930`). |
| `private.purge_trash()` | Diario 09:27 | Contactos (con todas sus oportunidades) y oportunidades con más de 30 días en la papelera, con sus notas y tareas (`960`). |
| `private.purge_usage_events()` | Diario 09:37 | `usage_events` con más de 12 meses (`960`). |

**Del administrador** (también en `private`, sin `EXECUTE` para `anon`, `authenticated` ni `service_role`; las ejecuta el administrador desde el Editor de SQL o con `pnpm admin:set-plan`, `OPERACION-PILOTO.md` §5C): `admin_find_organizations(texto)`, `admin_set_plan(org, plan, pagado_hasta, referencia)`, `admin_cancel_plan(org, termina_el)` y `organization_terms_status(org)` (`DATABASE.md` §4.8, pgTAP `995` y `994`).

#### Captura rápida y giros (2026-11-18)

**`import_contacts(p_organization_id uuid, p_rows jsonb, p_request_id uuid default null, p_dry_run boolean default false) → jsonb`**
La SPA la llama **por lotes de 200 filas** (2026-11-19), uno tras otro, para no depender del límite de tamaño de las peticiones: cada lote es una transacción con su propio `p_request_id`, derivado del contenido (SHA-256 del negocio y las filas del lote), así que reintentar un lote que sí se guardó devuelve lo guardado (`replayed`) y nunca duplica. Los duplicados dentro del archivo entre lotes los detecta la SPA antes de enviar (`src/features/contacts/import/batches.ts`); cada lote deja su propia entrada `contacts_import` en la bitácora.
`p_rows`: arreglo de 1 a 1,000 objetos `{row, first_name, last_name, company_name, email, phone, source, notes}` (`row` = número de fila del archivo). Responde `{import_id, dry_run, replayed, total_rows, imported, ready, duplicates, invalid, plan: {max_contacts, active_contacts, new_contacts, exceeds}, rows: [{row, status, field?, code?, of_row?}]}` con `status` en `ready` (vista previa), `imported`, `duplicate_file`, `duplicate_existing` o `invalid`. Sin valores en la respuesta.
- `42501` `Debes iniciar sesión.`
- `42501` `Solo el propietario o un administrador puede importar contactos.` (también negocio ajeno o inexistente)
- `22023` `El archivo debe tener entre 1 y 1,000 filas con datos.`
- `22023` `Falta el identificador de la importación.` (importación real sin `p_request_id`)
- `P0001` `Tu plan permite hasta N contactos. Tienes A y el archivo trae B nuevos: puedes importar C como máximo.` (no importa nada)

**`quick_add_lead(p_organization_id uuid, p_first_name text, p_phone text, p_title text, p_value numeric default null, p_last_name text default null, p_existing_contact_id uuid default null, p_request_id uuid default null) → table(contact_id uuid, lead_id uuid, contact_created boolean)`**
- `42501` `Debes iniciar sesión.` / `No tienes acceso a este negocio.`
- `22023` `Escribe qué le interesa (hasta 150 caracteres).`, `El valor estimado no es válido.`, `Escribe el nombre.`, `Escribe un teléfono válido, por ejemplo 55 1234 5678.`
- `P0001` `El contacto elegido no existe o está en la papelera.` (con `p_existing_contact_id`)
- `23505` en `contacts_org_phone_unique`: ya hay un contacto activo con ese teléfono.
- Los de los triggers (`P0001` del límite de contactos u oportunidades activas): no queda nada creado.

**`apply_sector_template(p_organization_id uuid) → jsonb`**
Responde `{sector, added: [nombres], removed: [nombres], kept: [nombres], templates_added: n, templates_skipped: n}` (`templates_skipped`: mensajes del giro que no cupieron en el máximo de 50).
- `42501` `No tienes permiso para editar este embudo.` (también negocio ajeno o inexistente)
- `P0001` `No se puede aplicar la plantilla: estas etapas tienen oportunidades: Etapa (n), …. Muévelas a otra etapa primero.` (no cambia nada)
- `P0001` `No se puede aplicar la plantilla: tu etapa de ventas ganadas se llama "X", igual que una etapa de tu giro. Cámbiale el nombre y vuelve a intentarlo.` (o perdidas; no cambia nada)

#### Términos y condiciones (2026-11-19)

**`get_terms_status() → table(current_version text, summary text, accepted_at timestamptz, previously_accepted boolean)`**
Una fila: la versión vigente, qué cambió, cuándo la aceptó quien llama (null si no) y si aceptó alguna anterior. La SPA compara `current_version` con su `TERMS_VERSION`: si no coinciden, pide recargar la página.

**`accept_terms(p_version text) → timestamptz`**
Registra la aceptación de quien llama y devuelve su fecha. Repetirla no duplica.
- `42501` `Inicia sesión para aceptar los términos.`
- `22023` `Los términos se actualizaron. Vuelve a cargar la página para leer la versión vigente.`

#### Exportar datos (2026-11-19)

**`export_contacts | export_leads | export_tasks | export_activities (p_organization_id uuid, p_after uuid default null, p_limit integer default 500) → filas`**
Un lote ordenado por `id`: la SPA pide de 500 en 500, pasando el último `id` recibido, hasta que llega un lote incompleto. Sin nada de la papelera. Columnas:
- contactos: `id, first_name, last_name, email, phone, company_name, job_title, source, owner_name, notes, created_at, updated_at`
- oportunidades: `id, title, contact_name, contact_phone, stage_name, status, value, next_follow_up_at, closed_at, lost_reason, owner_name, created_at, updated_at`
- tareas: `id, title, description, status, priority, due_at, completed_at, contact_name, lead_title, assignees, created_by_name, created_at`
- actividades: `id, type, occurred_at, body, contact_name, lead_title, author_name, created_at` (en un cambio de etapa, `body` es "De Nuevo a Perdido" más "Motivo: …" si se perdió)

Errores:
- `42501` `Solo el propietario o un administrador del negocio pueden exportar los datos.` (member, negocio ajeno o inexistente)
- `22023` `Cada lote es de 1 a 1,000 filas.`

**`start_data_export(p_organization_id uuid, p_format text, p_entities text[]) → jsonb`**
La SPA la llama una vez, **después** de recibir todos los lotes y de armar el archivo, justo antes de descargarlo (si algo falla, no la llama y no queda registro): devuelve los conteos (`{"contacts": 120, "leads": 45, …}`) y deja una entrada `data_export` en la bitácora con el formato y esos conteos.
- `42501` el mismo de arriba.
- `22023` `El formato debe ser xlsx o csv.` / `Elige qué exportar: contactos, oportunidades, tareas o actividades.`

## 5. Errores y cómo los muestra la SPA

### 5.1 Convención de la base de datos

| Código | Significado en CierreFlow | Lo lanza |
| --- | --- | --- |
| `42501` | Sin permiso: RLS, privilegio de tabla o columna, función sin `EXECUTE`, columna inmutable, o las verificaciones de rol de nuestras RPC. | Postgres, nuestras RPC y triggers |
| `22023` | Parámetro inválido de una RPC o trigger. **Mensaje en español, para la interfaz.** | Nuestras funciones |
| `P0001` | Regla de negocio (límite del plan, invitación vencida, etapa con oportunidades…). **Mensaje en español, para la interfaz.** | Nuestras funciones y triggers |
| `23505` | Duplicado (índice único). | Postgres |
| `23503` | Referencia a algo que no existe o es de otro negocio (FK compuesta). | Postgres |
| `23514` | Un `check` falló (longitudes, formatos, valores permitidos). | Postgres |
| `23502` | Falta un dato obligatorio. | Postgres |
| `22P02` | Texto con formato inválido (p. ej. un id que no es uuid). | Postgres |
| `PGRST103` | Rango de paginación fuera de los resultados. | PostgREST |
| `PGRST301`, `PGRST303` | JWT inválido o vencido. | PostgREST |

Estados HTTP comprobados contra la API local (§7): `42501` → `401` sin sesión y `403` con sesión; `22023` y `P0001` → `400`. La SPA decide por `code`, no por el estado HTTP.

Regla para funciones nuevas: los errores que la persona debe leer van con `22023` (dato inválido) o `P0001` (regla de negocio) y texto en español claro. Los de permiso van con `42501` y el mismo mensaje sea el recurso ajeno o inexistente, para no revelar qué existe.

### 5.2 Traducción en la SPA (`src/lib/errors.ts`)

`toUserMessage(error)` convierte cualquier error en un texto en español:

1. **Errores de Auth** (`isAuthError`): por `code` con la tabla `AUTH_MESSAGES` (p. ej. `invalid_credentials` → "El correo o la contraseña no son correctos.", `signup_disabled`, `over_email_send_rate_limit`, `reauthentication_needed`…). Fallas de configuración o del servicio (proveedor apagado, URL o llave equivocadas, `5xx`) tienen sus propios textos ("No es un error tuyo…"); un problema de red, "No pudimos conectar con el servidor…".
2. **`P0001` y `22023`:** muestra el `message` tal cual (ya viene en español).
3. **Otros códigos de Postgres/PostgREST:** texto fijo por código (`DB_MESSAGES`): `42501` → "No tienes permiso para hacer esto." (el texto en inglés de Postgres nunca se muestra); `23505`, `23503`, `23502`, `23514`, `22P02`, `PGRST301`, `PGRST303`.
4. Cualquier otro → "Ocurrió un error inesperado. Intenta de nuevo."

Además:
- `errorCode(error)` devuelve el código para casos especiales: las listas tratan `PGRST103` como "volver a la página 1" y las fichas tratan `22P02` como "no encontrado".
- `NotAvailableError` (`code = 'not_available'`): lo lanza la SPA cuando una escritura afectó 0 filas (§3.1), con un mensaje del módulo ("Esta oportunidad ya no está disponible.", "No tienes permiso para editar este embudo."…).
- Los módulos afinan antes de llamar a `toUserMessage`: `src/features/{contacts,leads,tasks,activities}/errors.ts` distinguen por nombre de restricción (p. ej. `contacts_org_email_unique` → "Ya existe un contacto con ese correo en tu negocio.", `task_assignments_member_fk`, `leads_stage_fk`).

## 6. Versionado y cómo agregar una ruta al Worker

### 6.1 Versionado

- **Worker:** todas las rutas viven bajo `/api/v1`. Un cambio compatible (ruta nueva, campo nuevo en la respuesta) se queda en `v1`. Un cambio incompatible (quitar o renombrar campos, cambiar el significado) va en una sub-app nueva montada en `/api/v2` junto a `v1`, que se mantiene mientras algo la use.
- **API de datos y RPC:** no tienen número de versión; cambian con migraciones. Como un navegador puede tener cargada una versión anterior de la SPA, conviene no romper firmas: agregar argumentos con `default`, o crear la función nueva y quitar la vieja en una migración posterior. Nunca se edita una migración ya aplicada (CLAUDE.md).

### 6.2 Antes de agregar una ruta

1. **¿Le toca al Worker?** Solo si necesita un secreto o lógica de servidor (webhooks, integraciones, tareas administrativas, rate limiting). Leer o escribir contactos, oportunidades, tareas, etc. **no**: eso ya lo hace la SPA con RLS (CLAUDE.md, "Quién habla con la base de datos"). Una operación atómica de varias tablas es una RPC, no una ruta.
2. **Rate limiting:** en producción no se aplica (§2.4). Hay que resolverlo antes de la primera ruta real.
3. **Autenticación:** no existe todavía (§2.5). La primera ruta autenticada implementa el diseño de `SECURITY.md` §5 con sus pruebas (JWT inválido, vencido o con otra firma → `401`).

### 6.3 Pasos

1. Crea el router en `worker/routes/<nombre>.ts` (`new Hono<AppEnv>()`) y móntalo en `worker/index.ts` sobre la sub-app de la versión: `v1.route('/<nombre>', router)`. No lo montes en la raíz: las cabeceras y el límite ya se aplican a todo `/api/*`.
2. Valida toda entrada (cuerpo, parámetros, query) con **Zod**, que ya es dependencia (`zod` 4.6.7), con `safeParse`. Si falla, responde `400` con el formato de §2.2 y un mensaje en español. `@hono/zod-validator` **no** está instalado; si se quiere usar, primero revisa su compatibilidad y fija la versión (CLAUDE.md).
3. Errores: siempre `{ "error": "<codigo_en_ingles>", "message": "<texto en español>" }`. Nunca pongas detalles internos ni datos personales en la respuesta; el detalle va a `console.error`.
4. Secretos: `wrangler secret put` en producción y `.dev.vars` (ignorado por Git) en local. Después de agregar un binding, `pnpm cf-typegen` actualiza `worker-configuration.d.ts`.
5. Si la ruta usa la llave secreta de Supabase, solo después de verificar el JWT y el rol en ese negocio (`SECURITY.md` §5).
6. Pruebas en `tests/integration/worker/` (corren en workerd con `@cloudflare/vitest-plugin`; ejemplo: `health.test.ts`, que usa `exports.default.fetch`). Cubre éxito, validación, permisos y cabeceras.
7. Actualiza §2.1 de este documento.

## 7. Cómo se verificó este documento

Todo sale del código de `worker/`, `wrangler.jsonc`, `src/lib/errors.ts` y de la base local, que tenía aplicadas exactamente las 18 migraciones de la cabecera (`supabase_migrations.schema_migrations`). Comandos de solo lectura usados el 2026-11-18:

- Privilegios: `information_schema.role_table_grants` y `information_schema.column_privileges` para `anon` y `authenticated` (`anon`: ninguna fila).
- Políticas: `pg_policies` del esquema `public`.
- Funciones: `pg_proc` con `pg_get_functiondef`, `prosecdef` y `proacl` (16 funciones en `public`); triggers con `pg_get_triggerdef`; vistas con `pg_views` y `reloptions` (`security_invoker=true` en las tres).
- Worker: la app de `worker/index.ts` ejecutada en Node con un binding simulado: `GET`/`HEAD /api/v1/health` → `200`; `POST` y `OPTIONS /api/v1/health` y `GET /api/x` → `404` `not_found`; limitador que niega → `429` con `Retry-After: 60`; limitador que lanza error → `200`. Las cabeceras de §2.3 son las que devolvió.
- API de datos local (`curl` a `http://127.0.0.1:54321`): sin sesión, `create_organization` → `401` `42501`, `contacts` y `plans` → `401` `42501`, `get_invitation` con un token inválido → `200 []`. Con la sesión de `member.a@example.com`: `dashboard_summary` con periodo inválido → `400` `22023`, con un negocio inexistente → `403` `42501`, `change_member_role` → `403` `42501`, `accept_invitation` con token inválido → `400` `P0001`.

## 8. Cómo se mantiene este documento

Actualízalo **en el mismo commit** que:

- una migración que crea, cambia o borra una tabla, vista, columna con privilegio, política, trigger con mensaje propio o función de `public` (§3, §4), o cambia un `GRANT`/`REVOKE`;
- una ruta, middleware o binding nuevo del Worker (§2);
- un cambio en `src/lib/errors.ts` o en la convención de códigos (§5).

Al hacerlo, agrega la migración a la lista de la cabecera y cambia la fecha. Para comprobar privilegios y funciones contra la base, usa las consultas de §7.
