# Base de datos — diseño

> Estado: **aprobado** (diseño de la sesión 0; dudas resueltas por el usuario el 2026-11-17, ver §7). **Implementado en la sesión 2** (`supabase/migrations/20261117170000…170700`): `profiles`, `plans`, `organizations`, `organization_members`, `organization_invitations`, `organization_settings`, `organization_subscriptions`, `pipelines`, `pipeline_stages`, `tasks` (sin `contact_id`/`lead_id`), `audit_logs` y `usage_events`. **Sesión 4** (`20261117190000_contacts_and_activities.sql`): `contacts` y `activities` (adelantada; solo con `contact_id` por ahora). **Sesión 5** (`20261117200000_leads.sql`): `leads`, la vista `lead_list`, `activities.lead_id` y la fecha real de las actividades. **Sesión 6** (`20261117220000_task_links_and_assignments.sql`): `tasks.contact_id`/`lead_id`, `task_assignments`, la vista `task_list` y las RPC `create_task`/`update_task`. **Sesión 8** (`20261117240000_dashboard.sql`): funciones del panel (§4.2) e índices `leads (organization_id, closed_at)` parcial (cerradas, sin papelera) y `activities (organization_id, occurred_at desc)`. **Sesión 9** (`20261118000000_security_review_s9.sql`, `20261118010000_audit_and_search_privacy.sql`): máximo de 2 negocios también al transferir, bitácora sin valores personales y RPC de búsqueda. **Sesión 7** (`20261117230000_team_and_settings.sql`): acciones explícitas y nombres legibles en `audit_logs`, límite de usuarios también en `organization_invitations` (trigger), RPC `add_pipeline_stage` y `reorder_pipeline_stages`, y el trigger `restrict_stage_delete_with_leads`. **Auditoría de cumplimiento, 2026-11-18** (`20261118200000_idempotent_creates.sql`, `20261118210000_trash_and_usage_retention.sql`, `20261118220000_business_timezone.sql`): `request_id` contra envíos repetidos (§4.5), purga de la papelera a 30 días y de `usage_events` a 12 meses (§4.4), y el Inicio en la zona horaria del negocio. **Borrado de cuentas, 2026-11-18** (`20261119000000_account_deletion.sql`): `account_deletions` (§3.17) y `private.delete_account` (§4.6). **Preparación del piloto, 2026-11-18** (`20261119100000_pilot_capture_whatsapp_sectors.sql`): catálogo de giros (§3.18), `organizations.sector`, plantillas de mensaje (§3.19), registro de importaciones (§3.20), metadata de WhatsApp en `activities`, teléfono del contacto en `lead_list` y `task_list`, y las RPC `import_contacts`, `quick_add_lead`, `apply_sector_template` y `create_organization` con giro (§4.7). **Cobro a los primeros clientes, 2026-11-19** (`20261119200000_terms_founder_plan_export.sql`): Términos y condiciones con aceptación registrada (§3.22), Plan Fundador y suscripción con "pagado hasta" (§3.2, §3.14), funciones del administrador para asignar, renovar y cancelar planes, exportación de datos por lotes (§4.8) y el motivo `service_ended` al borrar cuentas (§3.17).

Motor: PostgreSQL de Supabase (local con la CLI; versión mayor en `docs/ARCHITECTURE.md`).

## 1. Convenciones

| Tema | Regla |
| --- | --- |
| Nombres | Tablas y columnas en inglés, `snake_case`, tablas en plural. |
| Llaves primarias | `id uuid primary key default gen_random_uuid()`. Excepciones: tablas 1:1 (`organization_settings`, `organization_subscriptions` usan `organization_id` como PK), tablas puente (PK compuesta) y bitácoras de alto volumen (`usage_events`, `audit_logs` usan `bigint generated always as identity`). |
| Aislamiento | Toda tabla con datos de una organización tiene `organization_id uuid not null` con FK a `organizations(id) on delete cascade` e índice cuyo primer campo es `organization_id`. |
| Coherencia entre organizaciones | Las FK entre tablas de una organización son **compuestas** e incluyen `organization_id` (p. ej. `(organization_id, contact_id) → contacts(organization_id, id)`). Así la base de datos impide que una oportunidad de la organización A apunte a un contacto de la organización B, aunque la RLS fallara. Por eso cada tabla referenciada declara `unique (organization_id, id)`. |
| Fechas | `timestamptz` para instantes (se guardan en UTC y se muestran en `America/Mexico_City`); `date` para fechas sin hora (ninguna en el MVP por ahora). |
| Auditoría mínima | `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` (trigger `private.set_updated_at`). |
| `created_by` | `uuid default auth.uid()` con FK a `profiles(id) on delete set null`. La política de insert exige `created_by = (select auth.uid())`. No se puede actualizar (sin privilegio de columna). |
| Dinero | `numeric(14,2)` con `check (>= 0)`, en la moneda de la organización (MXN en el MVP). No se usa `float`. |
| Enumeraciones | `text` + `check (col in (...))`, no tipos `enum` de Postgres: añadir un valor es una migración simple y no bloquea. |
| Longitudes | Todo `text` capturado por usuarios lleva `check (char_length(col) <= N)`. |
| Teléfonos | Se guardan ya normalizados en E.164: `check (phone ~ '^\+[1-9][0-9]{7,14}$')`. La normalización (+52 por defecto) se hace en el cliente con Zod; la base de datos solo acepta el formato final. |
| Correos | Columna `email` tal como se capturó + columna generada `email_normalized text generated always as (lower(trim(email))) stored` para unicidad y búsqueda. |
| Borrado | Lógico (`deleted_at`, `deleted_by`) en `contacts` y `leads`. Físico en todo lo demás. |
| Inmutables | `organization_id`, `created_by` y `role` no se pueden cambiar por la API: (1) se revoca `UPDATE` de tabla a `authenticated` y se otorga `UPDATE` solo sobre las columnas editables; (2) además, el trigger `private.prevent_immutable_changes` rechaza cualquier cambio de `organization_id` (defensa en profundidad, también frente al rol de servicio). `role` solo cambia mediante RPC. |
| Privilegios | `anon` no tiene ningún privilegio sobre tablas de `public`. `authenticated` recibe `GRANT` explícito tabla por tabla y columna por columna. Ver `docs/SECURITY.md`. |

## 2. Esquemas

| Esquema | Expuesto por la API | Contenido |
| --- | --- | --- |
| `public` | Sí | Tablas de negocio, vistas `security_invoker` y las 19 RPC públicas (lista completa en §4.2 y en `API.md` §4). |
| `private` | **No** | Funciones auxiliares de RLS, triggers y las purgas programadas con `pg_cron` (§4.4). `authenticated` tiene `USAGE` en el esquema y `EXECUTE` solo en las funciones que usan las políticas. |

## 3. Tablas

Leyenda: **PK** llave primaria · **FK** llave foránea · **UQ** único · **NN** not null.

### 3.1 `profiles` — datos públicos del usuario (1:1 con `auth.users`)

No pertenece a una organización: un usuario puede estar en varias.

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK, FK → `auth.users(id) on delete cascade` |
| `email` | text | NN. Copia de `auth.users.email`, sincronizada por trigger; **no editable** por el usuario. |
| `full_name` | text | null, `char_length <= 120` |
| `avatar_url` | text | null, `char_length <= 500` |
| `created_at`, `updated_at` | timestamptz | NN |

- Se crea con el trigger `private.handle_new_user()` (`after insert on auth.users`), que también sincroniza el correo (`after update of email`).
- Índices: PK.

### 3.2 `plans` — catálogo de planes (global)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `code` | text | NN, UQ, `check (code ~ '^[a-z0-9_]{2,40}$')` (p. ej. `free`) |
| `name` | text | NN, `<= 60` |
| `description` | text | null, `<= 500` |
| `price_monthly` | numeric(14,2) | NN, default 0, `>= 0` (MXN, **sin IVA**: el IVA se agrega al facturar; decisión del usuario, 2026-11-19) |
| `setup_fee` | numeric(14,2) | NN, default 0, `>= 0`. Puesta en marcha (pago único, MXN, sin IVA). 2026-11-19 |
| `price_lock_months` | smallint | null, `1..120`. Meses de precio fijo desde `organization_subscriptions.plan_started_on`. 2026-11-19 |
| `price_monthly_after_lock` | numeric(14,2) | null, `>= 0`. Mensualidad al terminar el precio fijo. `check ((price_lock_months is null) = (price_monthly_after_lock is null))`. 2026-11-19 |
| `max_members` | integer | null = ilimitado, `> 0` |
| `max_contacts` | integer | null = ilimitado, `> 0` |
| `max_active_leads` | integer | null = ilimitado, `> 0` |
| `max_pipelines` | integer | null = ilimitado, `> 0` |
| `is_active` | boolean | NN, default true |
| `sort_order` | smallint | NN, default 0 |
| `created_at`, `updated_at` | timestamptz | NN |

- Solo se escribe por migración/seed o con la llave secreta.
- Plan `free` ("Gratis", decisión del usuario, 2026-11-17): `max_members = 3`, `max_contacts = 500`, `max_active_leads = 200`, `max_pipelines = 1`, `price_monthly = 0`. Es el de los negocios del piloto.
- **Plan `fundador`** ("Fundador", decisión del usuario, 2026-11-19): `price_monthly = 699`, `setup_fee = 990`, `price_lock_months = 12`, `price_monthly_after_lock = 799`, más IVA, y **los mismos límites que `free`** (la migración los copia; pgTAP `995` 1.2). Subirlos exige antes reescribir la RLS (`ROADMAP.md`, "Pendientes previos a producción").
- Los planes se insertan en **migraciones** (no en `seed.sql`), porque `create_organization` necesita `free` también en producción.

### 3.3 `organizations`

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `name` | text | NN, `char_length between 2 and 120` |
| `legal_name` | text | null, `<= 200` (razón social) |
| `tax_id` | text | null, RFC: `check (tax_id ~ '^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$')` |
| `business_email` | text | null, `<= 254` |
| `business_phone` | text | null, E.164 |
| `address_line` | text | null, `<= 300` |
| `city` | text | null, `<= 100` |
| `state` | text | null, `<= 100` |
| `postal_code` | text | null, `check (postal_code ~ '^[0-9]{5}$')` |
| `industry` | text | null, `<= 100` |
| `created_by` | uuid | FK → `profiles(id) on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |

- Solo se crea con la RPC `create_organization`.
- No se borra desde la API en el MVP (decisión del usuario, 2026-11-17). Más adelante: solo el owner, mediante RPC y con confirmación.

### 3.4 `organization_members`

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `organization_id` | uuid | PK (1/2), FK → `organizations(id) on delete cascade` |
| `user_id` | uuid | PK (2/2), FK → `profiles(id) on delete cascade` |
| `role` | text | NN, `check (role in ('owner','admin','member'))` |
| `invited_by` | uuid | null, FK → `profiles(id) on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |

- Índices:
  - PK `(organization_id, user_id)`.
  - `(user_id)`, para "mis organizaciones" y para las funciones de RLS.
- **Exactamente un owner** por organización (decisión del usuario, 2026-11-17):
  - máximo uno: restricción de exclusión `exclude using btree (organization_id with =) where (role = 'owner') deferrable initially immediate` (se comprueba al final de cada sentencia, para que `transfer_ownership` pueda intercambiar los roles en un solo `update`);
  - mínimo uno: trigger `private.ensure_owner_remains` (`after update`/`after delete`, por sentencia, `security definer`), que falla si la organización sigue existiendo y se quedó sin owner. Por eso el owner no puede salir ni ser quitado, y tampoco se puede borrar su cuenta (decisión del usuario: no hay borrado de cuenta en el MVP).
- Triggers:
  - `private.ensure_owner_remains` (ver arriba).
  - `private.enforce_plan_limits`: antes de `insert`, falla si la organización ya tiene `plans.max_members` miembros (3 en `free`, **incluido el owner**).
  - `private.revoke_invitations_of_departed_member`: después de `delete`, revoca las invitaciones pendientes que la persona creó en ese negocio (decisión del usuario, 2026-11-17).
  - `private.prevent_immutable_changes` (`organization_id`, `user_id`, `invited_by`, `created_at`).
- `role` solo cambia con `change_member_role` (admin ↔ member) o `transfer_ownership`.
- Quitar miembros: el owner quita admins y members; un admin solo quita members; cualquiera, excepto el owner, puede salir (decisión del usuario, 2026-11-17).

### 3.5 `organization_invitations`

Aprobada por el usuario el 2026-11-17. "Invitar miembros" la necesita: el invitado puede no tener cuenta todavía.

**Entrega en el MVP:** la RPC devuelve un enlace que el owner o admin copia y comparte a mano (WhatsApp, correo propio, etc.). **No se envía correo** (decisión del usuario, 2026-11-17).

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `email` | text | NN, `<= 254` |
| `email_normalized` | text | generada `lower(trim(email))` |
| `role` | text | NN, `check (role in ('admin','member'))`. Nunca se invita como owner; la propiedad se transfiere. |
| `token_hash` | text | NN, UQ. SHA-256 del token; el token en claro solo existe en el enlace. |
| `invited_by` | uuid | FK → `profiles(id) on delete set null` |
| `expires_at` | timestamptz | NN, default `now() + interval '7 days'` |
| `accepted_at`, `revoked_at` | timestamptz | null |
| `accepted_by` | uuid | null, FK → `profiles(id) on delete set null` |
| `created_at` | timestamptz | NN |

- Índices:
  - UQ parcial `(organization_id, email_normalized) where accepted_at is null and revoked_at is null`.
  - `(organization_id, created_at desc)`.
- Se acepta con la RPC `accept_invitation(token)`. Verifica:
  - que el hash coincida;
  - que la invitación no haya expirado ni se haya revocado;
  - que el correo **confirmado** del usuario autenticado coincida con `email_normalized`;
  - que el usuario no sea ya miembro;
  - que no se rebase el límite de miembros (lo vuelve a comprobar el trigger de `organization_members`).
- Quién invita a qué rol (decisión del usuario, 2026-11-17): el owner invita como `admin` o `member`; un admin **solo como `member`**.
- Límite de miembros: miembros **más invitaciones vigentes** (sin aceptar, sin revocar y sin vencer) no pueden pasar de `max_members`. Así no se pueden repartir más enlaces que lugares. **Desde la sesión 7 lo aplica la base** (`enforce_plan_limits`, `before insert` en `organization_invitations`), también para un `INSERT` directo sin la RPC; `create_invitation` conserva su propia validación para dar el mismo mensaje antes. Miembros e invitaciones comparten el bloqueo por negocio (`pg_advisory_xact_lock`), así que aceptar e invitar al mismo tiempo no rebasan el límite. Una invitación ya vencida, cancelada o aceptada no ocupa lugar.
- Si ya hay una invitación vencida para el mismo correo, `create_invitation` la revoca y crea otra; si hay una vigente, falla con un mensaje claro.
- Trigger `private.protect_invitation`: no se puede deshacer una revocación ni revocar una invitación ya aceptada; las columnas distintas de `revoked_at`, `accepted_at` y `accepted_by` son inmutables.
- Revocación automática (decisión del usuario, 2026-11-17): cuando quien creó una invitación sale o es removido del negocio, sus invitaciones pendientes de ese negocio se revocan (`revoke_invitations_of_departed_member`); si se borra su cuenta, se revocan todas las suyas (`revoke_invitations_of_deleted_account`, `before delete` en `profiles`, antes de que la FK ponga `invited_by = null`). Cambiar de rol no las revoca.
- El `token_hash` nunca se devuelve a la interfaz (`SELECT` por columnas, sin `token_hash`) ni se guarda en `audit_logs`. Consecuencia para el frontend: `select=*` sobre esta tabla falla; hay que listar las columnas.
- `create_invitation` guarda el correo ya normalizado (minúsculas, sin espacios). El token son 32 bytes aleatorios (`extensions.gen_random_bytes`) en hexadecimal; el hash es `sha256` de Postgres.
- `check (accepted_at is null or revoked_at is null)`: una invitación no puede estar aceptada y cancelada a la vez.

### 3.6 `organization_settings` (1:1 con `organizations`)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `organization_id` | uuid | PK, FK → `organizations(id) on delete cascade` |
| `timezone` | text | NN, default `'America/Mexico_City'`. Se valida con un trigger contra `pg_timezone_names`; un `check` no puede consultar tablas. |
| `locale` | text | NN, default `'es-MX'`, `check (locale in ('es-MX'))` |
| `currency` | char(3) | NN, default `'MXN'`, `check (currency = 'MXN')` en el MVP |
| `follow_up_default_days` | smallint | NN, default 3, `between 0 and 365`. Días que se proponen para el próximo seguimiento. |
| `created_at`, `updated_at` | timestamptz | NN |

### 3.7 `contacts` (borrado lógico)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK; UQ `(organization_id, id)` |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `first_name` | text | NN, `char_length between 1 and 100` |
| `last_name` | text | null, `<= 100` |
| `display_name` | text | generada `trim(first_name || ' ' || coalesce(last_name, ''))` |
| `email` | text | null, `<= 254`, formato básico `~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'` |
| `email_normalized` | text | generada `lower(trim(email))` |
| `phone` | text | null, E.164 |
| `company_name` | text | null, `<= 150` |
| `job_title` | text | null, `<= 100` |
| `source` | text | null, `check (source in ('referral','website','social_media','walk_in','phone','whatsapp','event','other'))` |
| `notes` | text | null, `<= 5000` |
| `owner_id` | uuid | null. FK compuesta `(organization_id, owner_id)` → `organization_members(organization_id, user_id) on delete set null (owner_id)`. Responsable del contacto; si sale de la organización, queda sin responsable. |
| `created_by` | uuid | FK → `profiles(id) on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |
| `deleted_at` | timestamptz | null |
| `deleted_by` | uuid | null, FK → `profiles(id) on delete set null` |

- Índices:
  - UQ parcial `(organization_id, email_normalized) where deleted_at is null and email_normalized is not null`: duplicado por correo.
  - UQ parcial `(organization_id, phone) where deleted_at is null and phone is not null`: duplicado por teléfono.
  - `(organization_id, created_at desc) where deleted_at is null`: listado.
- Trigger `private.prevent_contact_delete_with_active_leads` (sesión 5): impide poner `deleted_at` si el contacto tiene oportunidades activas (decisión del usuario, 2026-11-17).
  - `(organization_id, display_name) where deleted_at is null`: orden alfabético.
  - `(organization_id, owner_id)`.
  - `(organization_id, deleted_at desc) where deleted_at is not null`: papelera.
  - **Búsqueda (sesión 4):** columna generada `search_text` = nombre, apellidos, correo, teléfono y empresa en minúsculas y sin acentos (`translate`). La interfaz normaliza el término igual (`src/features/contacts/search.ts`) y busca con `ilike '%…%'`. **Sin `pg_trgm`:** con 1,005 contactos en una organización el listado tarda menos de 6 ms (`scripts/sql/measure-contacts-list.sql`, `explain analyze` como `authenticated`), y el plan free limita a 500 contactos por organización. Se reevalúa con planes de más contactos.
- La interfaz advierte el duplicado antes de guardar (consulta previa). El índice único es la garantía final; el error `23505` se traduce a un mensaje claro.
- Un contacto borrado libera su correo y teléfono. Restaurarlo falla si mientras tanto se creó otro con los mismos datos; la interfaz lo explica.

### 3.8 `pipelines` (embudos)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK; UQ `(organization_id, id)` |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `name` | text | NN, `char_length between 1 and 80`; UQ `(organization_id, name)` |
| `is_default` | boolean | NN, default false |
| `position` | integer | NN, default 0 |
| `created_by` | uuid | FK → `profiles(id) on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |

- Índices:
  - UQ parcial `(organization_id) where is_default`: como máximo un embudo por defecto.
  - `(organization_id, position)`.
- Trigger: no se puede borrar el embudo por defecto ni un embudo con oportunidades (la FK de `leads` es `restrict`).
- `is_default` solo lo pone `create_organization`; no tiene privilegio de `INSERT` ni `UPDATE`.
- **En el MVP solo existe el embudo por defecto** (decisión del usuario, 2026-11-17): se renombra y se editan sus etapas y colores, pero la interfaz no muestra "Crear embudo". `enforce_plan_limits` rechaza un segundo embudo (`max_pipelines = 1`).

### 3.9 `pipeline_stages` (etapas)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK; UQ `(organization_id, id)`; UQ `(pipeline_id, id)` |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `pipeline_id` | uuid | NN. FK compuesta `(organization_id, pipeline_id)` → `pipelines(organization_id, id) on delete cascade` |
| `name` | text | NN, `char_length between 1 and 60`; UQ `(pipeline_id, name)` |
| `stage_type` | text | NN, default `'open'`, `check (stage_type in ('open','won','lost'))` |
| `position` | integer | NN, `>= 0`; UQ `(pipeline_id, position) deferrable initially immediate`: se comprueba al final de cada sentencia, así que reordenar con un solo `UPDATE` funciona y el error llega en la misma petición. Una RPC de reordenamiento puede diferirla con `set constraints`. (Cambio de la sesión 2: antes decía `initially deferred`.) |
| `color` | text | null, `check (color ~ '^#[0-9a-fA-F]{6}$')` |
| `created_at`, `updated_at` | timestamptz | NN |

- Índices:
  - UQ parcial `(pipeline_id) where stage_type = 'won'` y otro igual para `lost`: como máximo una etapa ganada y una perdida por embudo.
- Trigger: no se puede borrar la única etapa `won` ni la única `lost` de un embudo, y siempre debe quedar al menos una etapa `open`.
- No se puede borrar una etapa con oportunidades, **incluidas las de la papelera**: el trigger `restrict_stage_delete_with_leads` (sesión 7, invoker) responde con un mensaje claro ("Esta etapa tiene 2 oportunidades (1 en la papelera). Muévelas a otra etapa antes de eliminarla. …"); la FK `restrict` desde `leads` lo impediría de todos modos. Corre después de `protect_pipeline_integrity` (orden alfabético), así que Ganado y Perdido responden primero que no se borran.
- Editor del embudo (sesión 7): renombrar con `UPDATE` directo (RLS: Owner/Admin); agregar con `add_pipeline_stage` (queda al final de las abiertas, antes de Ganado y Perdido, y vuelve a numerar sin huecos); reordenar con `reorder_pipeline_stages` (recibe **todas** las etapas abiertas; Ganado y Perdido siempre al final); borrar con `DELETE` directo. Los colores no se editan todavía en la interfaz.
- Embudo por defecto que crea `create_organization`:

| position | name | stage_type |
| --- | --- | --- |
| 0 | Nuevo | open |
| 1 | Contactado | open |
| 2 | Cotización enviada | open |
| 3 | Negociación | open |
| 4 | Ganado | won |
| 5 | Perdido | lost |

### 3.10 `leads` (oportunidades, borrado lógico)

**Implementada en la sesión 5** (`20261117200000_leads.sql`). Cambios respecto al diseño de la sesión 0, pedidos en el prompt de la sesión: `closed_at` en lugar de `won_at`/`lost_at`, y `status` (copia del tipo de la etapa) para no unir con `pipeline_stages` en cada consulta. Se quitó `expected_close_date`: ninguna pantalla la usa (CLAUDE.md: nada de capas que todavía no se usan).

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK; UQ `(organization_id, id)` |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `contact_id` | uuid | NN. FK compuesta `leads_contact_fk` `(organization_id, contact_id)` → `contacts(organization_id, id) on delete restrict` |
| `pipeline_id` | uuid | NN. FK compuesta `leads_pipeline_fk` `(organization_id, pipeline_id)` → `pipelines(organization_id, id) on delete restrict`. Sin privilegio de `UPDATE` e inmutable (trigger). |
| `stage_id` | uuid | NN. FK compuesta `leads_stage_fk` `(pipeline_id, stage_id)` → `pipeline_stages(pipeline_id, id) on delete restrict`. Garantiza que la etapa es del embudo de la oportunidad, y el embudo, de su organización. |
| `title` | text | NN, `char_length(trim(title)) between 1 and 150`. En la interfaz: "Servicio de interés". |
| `value` | numeric(14,2) | NN, default 0, `>= 0`. **Valor estimado en MXN, sin IVA** (decisión del usuario, 2026-11-17); la interfaz lo etiqueta "Valor estimado sin IVA (MXN)". |
| `next_follow_up_at` | timestamptz | null |
| `owner_id` | uuid | null. FK compuesta `leads_owner_fk` a `organization_members on delete set null (owner_id)`: el responsable debe ser miembro de la misma organización. |
| `status` | text | NN, default `'open'`, `check in ('open','won','lost')`. Tipo de la etapa actual; **lo pone la base** (trigger), sin privilegio de escritura. `pipeline_stages.stage_type` es inmutable, así que nunca se desincroniza. |
| `stage_changed_at` | timestamptz | NN, default now() (trigger al cambiar de etapa) |
| `closed_at` | timestamptz | null. Se guarda al pasar a una etapa `won` o `lost` (nuevo cierre si pasa de ganada a perdida o al revés) y se limpia al reabrir. Sin privilegio de escritura. |
| `lost_reason` | text | null, `<= 500`, opcional. Se guarda sin espacios de más; se limpia al salir de la etapa `lost`. |
| `created_by` | uuid | FK → `profiles(id) on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |
| `deleted_at` | timestamptz | null |
| `deleted_by` | uuid | null, FK → `profiles(id) on delete set null` |

- Constraints: `leads_closed_check` `(status = 'open') = (closed_at is null)` y `leads_lost_reason_status_check` `status = 'lost' or lost_reason is null`.
- Triggers:
  - `prepare_lead_row` (`before insert or update`, invoker): con la etapa nueva pone `status`, `closed_at`, `stage_changed_at` y limpia `lost_reason`; si la etapa no cambia, conserva esos valores (ni la llave secreta los altera). Además, una oportunidad que **pasa a estar activa** (crear, cambiar de contacto, restaurar o reabrir) necesita un contacto activo; si no: `El contacto elegido no existe o está en la papelera.` Bloquea la fila del contacto (`for share`) para no chocar con un borrado simultáneo. Si quien escribe no es miembro, no responde nada propio: decide la RLS.
  - `log_stage_change` (`after update of stage_id`, definer): inserta **una** actividad `stage_change` con `metadata` `{from_stage_id, from_stage_name, from_stage_type, to_stage_id, to_stage_name, to_stage_type}` y, si se perdió, el motivo como `body`.
  - `enforce_plan_limits` (`before insert or update of deleted_at, stage_id`, definer): ver §4.3.
  - `set_deleted_by`, `set_updated_at`, `prevent_immutable_changes` (`id`, `organization_id`, `pipeline_id`, `created_by`, `created_at`), `audit_row_change`, `record_usage_event` (`lead.created`; `lead.won` al crear en una etapa ganada o al pasar a ella).
- Índices:
  - `(organization_id, stage_id, next_follow_up_at) where deleted_at is null`: Kanban.
  - `(organization_id, next_follow_up_at) where deleted_at is null and status = 'open'`: pendientes.
  - `(organization_id, closed_at) where deleted_at is null and status = 'won'`: ventas por periodo.
  - `(organization_id, contact_id)`, `(organization_id, pipeline_id)`, `(pipeline_id, stage_id)`, `(organization_id, owner_id)`, papelera `(organization_id, deleted_at desc) where deleted_at is not null`, `created_by`, `deleted_by`.
- Definiciones (CLAUDE.md), implementadas en `src/features/leads/rules.ts` y en las consultas:
  - **Venta registrada:** `status = 'won'` y `deleted_at is null`; se suma `value`.
  - **Activa:** `status = 'open'` y `deleted_at is null`.
  - **Pendiente:** activa y (`next_follow_up_at is null` o `next_follow_up_at < now()`).
- Orden dentro de una columna del Kanban: sin orden manual. Por `next_follow_up_at` ascendente (las vencidas quedan primero), después las que no tienen fecha; empate por `created_at` (decisión del usuario, 2026-11-17). El tablero muestra todas las abiertas y las ganadas o perdidas de los últimos 30 días; las demás están en la lista.

**Vista `contact_timeline`** (migración `20261117205000_contact_timeline.sql`, decisión del usuario, 2026-11-17): historial combinado de un contacto. `UNION ALL` de las actividades del contacto y las de sus oportunidades (unidas por `leads.contact_id`), con `timeline_contact_id`, `lead_id`, `lead_title` y `lead_deleted_at`. `security_invoker` y solo `SELECT` (no es actualizable: escribir da `55000`): aplica la RLS de `activities`, `leads` y `contacts`. Las actividades siguen a su oportunidad: si esta cambia de contacto, su historial aparece en el contacto nuevo. La interfaz omite las de oportunidades en la papelera (un member ni las recibe; así todos ven la misma línea). Cada rama usa sus índices (`activities_org_contact_occurred_idx`; `leads_org_contact_idx` + `activities_org_lead_occurred_idx`).

**Vista `lead_list`** (`security_invoker = true`, solo `SELECT` para `authenticated`): las columnas de `leads` más `contact_name`, `contact_company` y `search_text` (servicio sin acentos ni mayúsculas + `contacts.search_text`). Aplica la RLS de `leads` y `contacts` de quien consulta. La usan la lista, el tablero y la ficha.

### 3.11 `activities` (historial de interacciones)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `contact_id` | uuid | null. FK compuesta → `contacts(organization_id, id) on delete cascade` |
| `lead_id` | uuid | null. FK compuesta → `leads(organization_id, id) on delete cascade` |
| `type` | text | NN, `check (type in ('note','call','email','meeting','whatsapp','visit','stage_change'))`. `whatsapp` es solo un registro manual, sin integración. |
| `body` | text | null, `<= 5000` |
| `occurred_at` | timestamptz | NN, default now() |
| `metadata` | jsonb | NN, default `'{}'` (p. ej. `{from_stage_id, to_stage_id}`); `check (jsonb_typeof(metadata) = 'object')` |
| `created_by` | uuid | FK → `profiles(id) on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |

- **Implementada en la sesión 4** (adelantada de la 6); la sesión 5 agregó `lead_id` (FK compuesta `activities_lead_fk`).
- Constraint `activities_target_check`: `num_nonnulls(contact_id, lead_id) = 1`. **Cambio de la sesión 5:** el diseño decía `contact_id is not null or lead_id is not null`; con exactamente uno, la visibilidad de cada actividad es clara (la del contacto o la de la oportunidad). El usuario aceptó mantener este modelo y pidió que la ficha del contacto muestre una línea de tiempo combinada: vista `contact_timeline` (abajo).
- `occurred_at` es la **fecha real** (p. ej. una llamada de ayer): el trigger `check_activity_occurred_at` rechaza fechas futuras (tolerancia de 5 minutos por relojes desfasados): `La fecha de la actividad no puede estar en el futuro.`; el check `activities_occurred_at_check` rechaza fechas antes del 2000. La interfaz captura fecha y hora en `America/Mexico_City` (`src/lib/datetime.ts`).
- Constraint `activities_note_body_check`: una nota (`type = 'note'`) siempre tiene texto; una llamada o visita puede registrarse sin él.
- `contact_id` y `lead_id` no se pueden cambiar (sin privilegio de columna y en `prevent_immutable_changes`).
- Las actividades `stage_change` solo las crea el trigger y no se pueden editar.
- Índices:
  - `(organization_id, contact_id, occurred_at desc)`.
  - `(organization_id, lead_id, occurred_at desc)`.

### 3.12 `tasks`

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK; UQ `(organization_id, id)` |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `title` | text | NN, `char_length between 1 and 200` |
| `description` | text | null, `<= 5000` |
| `due_at` | timestamptz | null |
| `status` | text | NN, default `'pending'`, `check (status in ('pending','done','cancelled'))` |
| `priority` | text | NN, default `'normal'`, `check (priority in ('low','normal','high'))` |
| `completed_at` | timestamptz | null; `check ((status = 'done') = (completed_at is not null))` |
| `completed_by` | uuid | null, FK → `profiles(id) on delete set null` |
| `contact_id` | uuid | null. FK compuesta → `contacts(organization_id, id) on delete cascade` |
| `lead_id` | uuid | null. FK compuesta → `leads(organization_id, id) on delete cascade` |
| `created_by` | uuid | FK → `profiles(id) on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |

- Índices:
  - `(organization_id, status, due_at)`: vencidas y próximas.
  - `(organization_id, contact_id)`.
  - `(organization_id, lead_id)`.
- **Tarea vencida:** `status = 'pending' and due_at < now()`.
- **Se adelanta a la sesión 2** (decisión del usuario, 2026-11-17: las pruebas de borrado de tareas van en esa sesión). En la sesión 2 se crea sin `contact_id` ni `lead_id`; la sesión 6 los agrega con una migración nueva, junto con `task_assignments`.
- **Sesión 6:**
  - `tasks_target_check`: `num_nonnulls(contact_id, lead_id) <= 1` (de un contacto, de una oportunidad o de nada). El contacto de una oportunidad se obtiene a través de ella.
  - FK compuestas `tasks_contact_fk` y `tasks_lead_fk` (`on delete cascade`). El vínculo se fija al crear: sin privilegio de `UPDATE` y en `prevent_immutable_changes`.
  - `tasks_due_at_check`: `due_at >= '2000-01-01'`.
  - Índices parciales `(organization_id, contact_id)`, `(organization_id, lead_id)` y `(organization_id, due_at) where status = 'pending'` (vencidas, próximas y el contador).
  - Una tarea de un contacto u oportunidad en la papelera se trata como su historial: un member no la ve (RLS) y la vista `task_list` la oculta a todos hasta que se restaure.
  - **Vista `task_list`** (`security_invoker`): la tarea con `related_contact_id` (el contacto ligado o el de la oportunidad), `contact_name`, `lead_title`, `lead_status` y `assignee_ids` (arreglo ordenado por fecha de asignación). "Mis tareas" filtra con `assignee_ids @> {uid}`; "Sin responsable", con `assignee_ids = '{}'`.
  - **RPC `create_task(...)` y `update_task(...)`** (`security invoker`): la tarea y sus responsables en una transacción.
  - **Próxima** (interfaz): pendiente y vence desde ahora hasta el final del día que está a 7 días de hoy, hora de `America/Mexico_City` (`src/features/tasks/rules.ts`).
- `completed_at` y `completed_by` los pone el trigger `private.set_task_completion` cuando `status` cambia a `done` (y los limpia si deja de serlo); no tienen privilegio de escritura.
- Borrado: owner y admin borran cualquier tarea; un member solo las que creó (decisión del usuario, 2026-11-17).

### 3.13 `task_assignments` (responsables de una tarea, N:M)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `task_id` | uuid | PK (1/2). FK compuesta `(organization_id, task_id)` → `tasks(organization_id, id) on delete cascade` |
| `user_id` | uuid | PK (2/2). FK compuesta `(organization_id, user_id)` → `organization_members(organization_id, user_id) on delete cascade`. Solo se asignan miembros de la misma organización. |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `assigned_by` | uuid | FK → `profiles(id) on delete set null`, default `auth.uid()` |
| `created_at` | timestamptz | NN |

- Índice `(organization_id, user_id)`: "mis tareas".
- Sin `update`: para cambiar la asignación se borra la fila y se inserta otra.
- **Implementada en la sesión 6.** Índices `(organization_id, user_id)`, `(organization_id, task_id)` y `(assigned_by)`. Si alguien sale del negocio, sus asignaciones se borran (FK `on delete cascade`).

### 3.14 `organization_subscriptions` (1:1, plan actual)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `organization_id` | uuid | PK, FK → `organizations(id) on delete cascade` |
| `plan_id` | uuid | NN, FK → `plans(id) on delete restrict` |
| `status` | text | NN, `check (status in ('trialing','active','past_due','canceled'))` |
| `current_period_start` | timestamptz | NN |
| `current_period_end` | timestamptz | null. Reservada para un procesador de pagos (fase 4); el cobro manual usa `paid_until`. |
| `cancel_at` | timestamptz | null |
| `provider` | text | null, `check (provider in ('manual'))`. Se amplía cuando exista un procesador de pagos. |
| `provider_reference` | text | null, `<= 200`. Con el cobro manual: el folio de la transferencia del último pago (sin datos personales). |
| `paid_until` | date | null. **"Pagado hasta"**: último día cubierto por el pago (incluido), en la zona horaria del negocio. null = sin cobro (`free`). 2026-11-19 |
| `plan_started_on` | date | NN, default hoy (Ciudad de México). Día en que el negocio entró a su plan actual; con `plans.price_lock_months` da el fin del precio fijo. Las filas existentes tomaron su `created_at`. 2026-11-19 |
| `created_at`, `updated_at` | timestamptz | NN |

- Se crea en `create_organization` con el plan `free`. **Solo la cambia el administrador de CierreFlow** con `private.admin_set_plan` y `private.admin_cancel_plan` (§4.8; `pnpm admin:set-plan`), que dejan una entrada clara en la bitácora. Ni `anon` ni `authenticated` pueden escribirla (pgTAP `950`, `995`); la llave secreta (`service_role`) sí, porque la usará el cobro automático de la fase 4 (hoy el Worker no la tiene). Cuando haya un procesador de pagos (fase 4), lo hará el Worker tras un webhook verificado.
- **Pago vencido:** `paid_until` anterior a hoy en la zona del negocio. No hay un trabajo que cambie `status`: la app lo calcula y muestra un aviso a Owner y Admin, sin bloquear nada (decisión del usuario, 2026-11-19).
- **Cancelada:** `status = 'canceled'` y `cancel_at` = el día siguiente al último día de servicio, a las 00:00 en la zona del negocio. Después hay 30 días para exportar los datos (Términos y condiciones §5).
- Índice `(plan_id)`.

### 3.15 `usage_events` (consumo, solo inserción)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | bigint | PK, `generated always as identity` |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `event_type` | text | NN, `check (event_type in ('contact.created','lead.created','lead.won','member.added','task.created'))` |
| `quantity` | integer | NN, default 1, `> 0` |
| `actor_id` | uuid | null, FK → `profiles(id) on delete set null` |
| `occurred_at` | timestamptz | NN, default now() |
| `metadata` | jsonb | NN, default `'{}'` |

- Lo escriben triggers `security definer` (los usuarios no pueden insertar directamente). Ver `docs/SECURITY.md`.
- Índice `(organization_id, event_type, occurred_at)`.
- Los **límites del plan** se validan contra conteos reales (p. ej. `count(*)` de contactos no borrados), no contra estos eventos: así no pueden desincronizarse. `usage_events` sirve para el historial y la gráfica de uso.
- Retención: **12 meses** (`private.purge_usage_events()`, §4.4; auditoría de cumplimiento 2026-11-18).

### 3.16 `audit_logs` (bitácora, solo inserción)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | bigint | PK, `generated always as identity` |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `actor_id` | uuid | null, FK → `profiles(id) on delete set null` (null = sistema) |
| `action` | text | NN, `check (action in ('insert','update','delete','soft_delete','restore','role_change','ownership_transfer','member_join','member_leave','member_remove','invitation_create','invitation_revoke','invitation_accept','contacts_import','plan_assign','plan_renew','plan_cancel','data_export'))` (acciones del equipo e invitaciones: sesión 7; `contacts_import`: piloto; plan y exportación: 2026-11-19) |
| `actor_label` | text | null, `<= 500`. "Nombre (correo)" de quien hizo el cambio, guardado en ese momento (sesión 7). Solo para mostrar: la identidad es `actor_id`. Siempre lleva el correo, que nadie puede editar, para que un nombre copiado no confunda. |
| `subject_label` | text | null, `<= 500`. De quién o de qué trata: la persona ("Nombre (correo)"), el correo invitado, la etapa, el embudo o el negocio (sesión 7). Así la bitácora se entiende aunque la persona ya haya salido. |
| `table_name` | text | NN |
| `record_id` | text | NN. Texto porque algunas PK son compuestas. |
| `changes` | jsonb | NN, default `'{}'`. Solo las columnas cambiadas: `{col: [old, new]}`. **Sesión 9 (S9-3, decisión del usuario):** en `contacts`, `leads` y `organizations` solo QUÉ columnas cambiaron, `{col: true}`, sin valor anterior ni nuevo; en `organization_invitations`, `email` y `email_normalized` también van como `true` (el rol y las fechas conservan sus valores). Lo aplica `private.redact_audit_changes`, la misma función con que se limpiaron los registros anteriores. |
| `created_at` | timestamptz | NN, default now() |

- Tablas auditadas: `organizations`, `organization_members`, `organization_invitations`, `organization_settings`, `organization_subscriptions`, `pipelines`, `pipeline_stages`, `contacts`, `leads`. En `contacts` y `leads`, `notes` se omite del diff, por tamaño y privacidad.
- Lo escribe el trigger genérico `private.audit_row_change()` (`security definer`).
- Acciones del equipo (sesión 7), todas por trigger:
  - `organization_members`: `member_join` (alta: aceptar una invitación o crear el negocio), `member_leave` (quien sale es el mismo actor), `member_remove` (otra persona lo quitó; también al borrarse una cuenta, sin actor), `role_change` (admin ↔ member) y `ownership_transfer` (una sola fila, la del nuevo owner, con `{"role": [anterior, "owner"]}`; la fila del owner anterior no se registra aparte porque ocurre en la misma sentencia). `transfer_ownership` ya no escribe la bitácora a mano.
  - `organization_invitations`: `invitation_create`, `invitation_revoke` (a mano o automática al salir quien invitó) e `invitation_accept`.
  - `pipelines`/`pipeline_stages`: `insert`, `update` y `delete` (renombrar, reordenar, agregar, eliminar). Reordenar registra solo las etapas que cambiaron de lugar.
- Pantalla "Bitácora" (Owner y Admin, sesión 7): equipo, invitaciones, embudo, datos del negocio y plan. Los registros de contactos y oportunidades siguen guardándose, pero no se muestran en esa pantalla.
- Datos personales (sesión 9, S9-3): la bitácora guarda quién (`actor_id`, `actor_label`), cuándo (`created_at`) y qué campos cambiaron, nunca los valores personales. Las tablas sin datos personales (equipo: ids y rol; embudo; configuración; plan) conservan `[old, new]` para que la pantalla diga "de Miembro a Administrador" o "Renombró la etapa A a B". `actor_label` y `subject_label` (nombre y correo de un miembro, correo invitado) se conservan por la decisión de la sesión 7; en contactos y oportunidades `subject_label` siempre es null.
- Al borrar una cuenta con `private.delete_account` (§4.6), en los negocios que se quedan su nombre y correo pasan a "Cuenta eliminada" (`actor_label`, `subject_label`), su id sale de `record_id` (`cuenta-eliminada`) y de `changes` (`null`), y se borran las entradas que el propio borrado genera (los `set null` y las invitaciones a su correo). Solo se agrega `member_remove` sin actor.
- **Plan y exportación (2026-11-19):** `plan_assign`, `plan_renew` y `plan_cancel` los escriben las funciones del administrador (§4.8): `actor_id` null, `actor_label = 'CierreFlow'`, `subject_label` = nombre del plan y `changes` con `plan`, `status` y `paid_until` (`[antes, después]`). Reemplazan el registro genérico del trigger, que no diría qué pasó. `data_export` lo escribe `start_data_export`: `table_name = 'organizations'`, quién exportó y `changes` con el formato y **solo conteos** (`{"format": "xlsx", "contacts": 120, …}`).
- Índice `(organization_id, created_at desc)`.
- Retención: se conservan **12 meses** y después se purgan (decisión del usuario, 2026-11-17), para cuidar los 500 MB del plan gratuito. Mecanismo: `private.purge_audit_logs()` con `pg_cron`, a diario (sesión 9B, §4.4).

### 3.17 `account_deletions` (registro de cuentas borradas, sin datos personales)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | bigint | PK, `generated always as identity`. Es el **folio** que se le da a la persona. |
| `deleted_at` | timestamptz | NN, default now() |
| `reason` | text | NN, `check (reason in ('arco_request','service_ended','test_account'))`. `service_ended` (2026-11-19): el cliente canceló o dejó de pagar y pasaron sus 30 días para exportar. |
| `organizations_deleted` | integer | NN, `>= 0`. Negocios donde era la dueña, borrados con sus datos. |
| `memberships_removed` | integer | NN, `>= 0`. Negocios de los que salió (se quedan). |

- Sin `organization_id`: no es dato de un negocio, y los negocios borrados ya no existen.
- Sin correo, nombre ni id de la cuenta, a propósito (cancelación ARCO). La constancia de quién lo pidió la guarda el administrador fuera de la base (`OPERACION-PILOTO.md` §5A).
- RLS activada, sin políticas y sin privilegios para `anon` ni `authenticated`: nadie la lee ni la escribe por la API. Solo la escribe `private.delete_account`. Está en `public` (y no en `private`) para que entre en el respaldo diario, que copia `auth` y `public`.
- Se conserva indefinidamente: no tiene datos personales.

### 3.18 `business_sectors` y `sector_message_templates` (catálogo de giros, solo lectura)

`business_sectors`:

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `code` | text | PK, `^[a-z_]{2,40}$` (`auto_repair`, `aesthetic_clinic`, `barbershop`, `gym`, `agency`, `general`) |
| `name` | text | NN, 1..60 ("Taller automotriz"…) |
| `description` | text | NN, `<= 300` |
| `stages` | text[] | NN, 1..8 etapas **abiertas** en orden, sin nulos. Ganado y Perdido se agregan siempre al final. |
| `sort_order` | smallint | NN |
| `created_at`, `updated_at` | timestamptz | NN |

`sector_message_templates`: PK `(sector_code, template_key)`; `sector_code` FK → `business_sectors on delete cascade`; `template_key` en (`first_contact`, `quote_follow_up`, `appointment_reminder`, `reactivation`, `thanks`); `name` 1..60 sin espacios a los lados; `body` 1..1000; `sort_order`. 5 por giro, 30 en total.

- Las dos tienen RLS con una política `select` `using (true)` para `authenticated` y solo `SELECT`: el catálogo es igual para todos y solo cambia con migraciones (como `plans`).
- Contenido completo, para revisar: `PLANTILLAS-GIRO.md`.
- `organizations.sector` (text NN, default `'general'`, FK → `business_sectors`, índice `organizations_sector_idx`): el giro del negocio. Owner y Admin lo cambian (`grant update (sector)`). Cambiarlo **no** cambia el embudo: para eso está `apply_sector_template` (§4.7). La columna `industry` (texto libre) se conserva con sus datos, pero la interfaz ya no la usa.

### 3.19 `message_templates` (plantillas de mensaje de WhatsApp por negocio)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `organization_id` | uuid | NN, FK → `organizations(id) on delete cascade` |
| `name` | text | NN, 1..60, sin espacios a los lados |
| `body` | text | NN, 1..1000 (sin contar espacios a los lados) |
| `template_key` | text | null; una de las 5 claves de §3.18 si vino de la plantilla de un giro |
| `source_sector` | text | null, FK → `business_sectors`; el giro del que vino. `check ((source_sector is null) = (template_key is null))`: las dos nulas en una plantilla hecha a mano |
| `sort_order` | smallint | NN, default 100, 0..1000 |
| `created_by` | uuid | default `auth.uid()`, FK → `profiles on delete set null` |
| `created_at`, `updated_at` | timestamptz | NN |

- Índices: UQ `message_templates_org_name_key (organization_id, lower(name))` (nombre único sin importar mayúsculas), UQ parcial `message_templates_org_sector_key_key (organization_id, source_sector, template_key) where source_sector is not null` (un mensaje de cada tipo **por giro**: al cambiar de giro, los del nuevo se agregan junto a los anteriores), `(created_by)`, `(source_sector)`.
- Variables en el texto: `{nombre}`, `{negocio}`, `{servicio}`, `{monto}`, `{responsable}` (`src/features/message-templates/variables.ts`). Se llenan en el navegador al escribirle a un cliente.
- Triggers: `limit_message_templates` (máximo 50 por negocio, `P0001`), `prevent_immutable_changes` (`id`, `organization_id`, `template_key`, `source_sector`, `created_by`, `created_at`), `set_updated_at` y `audit_row_change` (asunto = nombre; el texto se guarda solo como `true`).
- Todos los miembros las leen; Owner y Admin las crean, editan y borran (`SECURITY.md` §4).

### 3.20 `contact_imports` (importaciones de contactos)

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK; es el `record_id` de la entrada `contacts_import` de la bitácora |
| `organization_id` | uuid | NN, FK → `organizations on delete cascade` |
| `request_id` | uuid | NN; UQ `contact_imports_request_id_key (organization_id, request_id)` |
| `created_by` | uuid | FK → `profiles on delete set null`, índice |
| `created_at` | timestamptz | NN |
| `total_rows`, `imported`, `duplicates`, `invalid` | integer | NN, `>= 0` (`total_rows <= 1000`) |
| `result` | jsonb | NN, objeto: la misma respuesta de `import_contacts` (estado de cada fila por número de fila y código), **sin valores** |

- Solo la escribe `import_contacts`. Owner y Admin la leen. Sin datos personales; se conserva.

### 3.21 Cambios en tablas y vistas existentes (preparación del piloto)

- `activities`: nuevo check `activities_metadata_shape_check`. `metadata` es `{}`, salvo en `stage_change` (trigger) y en un `whatsapp` con `{"via": "wa_link"}` más `"template_name"` opcional (texto de 1..60): **la persona dijo que envió el mensaje que CierreFlow le abrió en WhatsApp**; CierreFlow no puede confirmar el envío. `authenticated` recibe `insert (metadata)`, nunca `update`. Las comparaciones usan `coalesce` porque un `CHECK` que da `NULL` deja pasar la fila (lo encontró pgTAP `990` 9.11).
- `audit_logs.action` admite `contacts_import`.
- `lead_list` agrega al final `contact_phone` y `contact_first_name`; `task_list`, `contact_phone` y `contact_first_name` (del contacto de la tarea o, si no tiene, del de su oportunidad). Siguen `security_invoker`.

### 3.22 `terms_versions` y `terms_acceptances` (Términos y condiciones, 2026-11-19)

`terms_versions` (catálogo global; solo cambia con migraciones):

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `version` | text | PK, `^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[1-9])?$`: fecha en que entra en vigor y, para distinguir las de un mismo día, `.1` a `.9` (migraciones `20261119210000` y `20261121100000`). La vigente es la mayor como texto. Debe ser igual a `TERMS_VERSION` en `src/features/legal/terms-content.tsx`. Vigente: `2026-11-21.1` (versión 3: sin garantía ni reembolsos; antes `2026-11-19` y `2026-11-19.2`) |
| `summary` | text | NN, 1..500. Qué cambió; la app lo muestra al pedir aceptar una versión nueva |
| `published_at` | timestamptz | NN |

`terms_acceptances` (de la persona, no de un negocio: sin `organization_id`):

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | bigint | PK, identity |
| `user_id` | uuid | NN, default `auth.uid()`, FK → `profiles on delete cascade` |
| `terms_version` | text | NN, FK → `terms_versions on delete restrict`, índice |
| `accepted_at` | timestamptz | NN, default now() |

- UQ `(user_id, terms_version)`: aceptar dos veces no duplica.
- RLS: cada quien **ve solo sus aceptaciones**; inserta solo a su nombre y solo la versión vigente. `authenticated` tiene `INSERT` **solo sobre `terms_version`**: el usuario y la fecha los pone la base. Sin `UPDATE` ni `DELETE`.
- Trigger `private.protect_terms_acceptances` (`before update or delete`): **nadie las edita ni las borra, ni el administrador**. Solo se borran en cascada con la cuenta (borrado ARCO o "Delete user"): la FK las borra desde su propio trigger, con `pg_trigger_depth() > 1`.
- La aceptación del **Owner** cuenta como la del negocio (`private.organization_terms_status`, §4.8). `admin_set_plan` no asigna un plan de pago si el Owner no aceptó la versión vigente.
- Se conserva mientras exista la cuenta.

### 3.23 Cobro del anticipo con CoDi: `payment_requests`, `payments`, `payment_webhook_events` (2026-12-04)

Migración `20261204100000_codi_payments.sql`, pruebas pgTAP `997`. Quién escribe qué: el navegador solo **prepara** el cobro (borrador) y lo cancela; el Worker, con la llave secreta, lo envía a pey y aplica el pago cuando llega el aviso firmado del banco. Nadie marca un pago como pagado desde el navegador (mismo criterio que `organization_subscriptions`, §3.14).

`payment_requests` (solicitudes de cobro):

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `organization_id` | uuid | NN, FK → `organizations on delete cascade` |
| `lead_id` | uuid | NN, FK compuesta `(organization_id, lead_id)` → `leads on delete cascade` |
| `provider` | text | NN, solo `'pey'` |
| `method` | text | NN, `push` (solicitud al celular) o `qr` |
| `amount` | numeric(14,2) | NN, `> 0` y `<= 1000000` (MXN). No mayor que el valor de la oportunidad (trigger) |
| `status` | text | NN, `draft` → `sending` → `pending` → `paid` / `expired` / `failed` |
| `expires_at` | timestamptz | NN. Borrador: 10 minutos. Al enviarlo, la vigencia que se le pidió a pey (10 minutos) |
| `sent_at`, `paid_at` | timestamptz | `paid_at` no nulo ⇔ `status = 'paid'` (check) |
| `provider_reference` | text | Id que devolvió pey (`transactionId` del push o id del QR), ≤ 100 |
| `qr_image` | text | PNG en base64 que devuelve pey para el QR, ≤ 200,000 |
| `failure_code` | text | Tipo de error de pey si no aceptó la solicitud (sin datos personales) |
| `created_by`, `created_at`, `updated_at` | | Como el resto del esquema |

- Índice único parcial `payment_requests_one_active_idx (lead_id) where status in ('draft','sending','pending')`: **una oportunidad tiene, como mucho, un cobro en curso**.
- Trigger `private.check_payment_request` (invoker, `before insert`): la oportunidad debe estar abierta y fuera de la papelera, y el anticipo no supera su valor.
- `prevent_immutable_changes`: ni la llave secreta cambia negocio, oportunidad, método o monto de una solicitud.
- RLS: quien es del negocio y ve la oportunidad **lee**; **inserta** solo borradores a su nombre (`INSERT` solo sobre `organization_id`, `lead_id`, `method`, `amount`); **borra** solo borradores (cancelar). **Sin `UPDATE`**: ni política ni privilegio.
- No se guarda el teléfono del pagador: el Worker lo lee del contacto al enviar.

`payments` (pagos confirmados por el banco):

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `organization_id`, `lead_id`, `payment_request_id` | uuid | NN, FK compuestas con `organization_id` (`on delete cascade`) |
| `provider_transaction_id` | text | NN. UQ `(provider, provider_transaction_id)`: una transacción se registra una sola vez |
| `amount` | numeric(14,2) | NN, `> 0` |
| `paid_at` | timestamptz | NN (fecha del banco) |
| `tracking_key` | text | Clave de rastreo de la transferencia. **Nunca la CLABE ni otros datos bancarios del pagador** |

- RLS: lectura para quien es del negocio y ve la oportunidad. **Sin privilegios de escritura para la API**: solo `apply_pey_payment`.
- Un QR pagado dos veces genera dos filas (dos transacciones reales); la solicitud y la oportunidad solo cambian con la primera.

`payment_webhook_events` (avisos ya vistos): `provider`, `event_id` (cabecera `webhook-id`), `event_type`, **`organization_id` NN**, `payment_request_id`, `status` (`processed` / `ignored`), `detail`, `received_at`. UQ `(provider, event_id)`. RLS activada **sin políticas y sin privilegios** para `anon` ni `authenticated`. No guarda el cuerpo del aviso.

- **`organization_id` nunca es nulo** (cierra el pendiente de `ROADMAP.md` fase 4 sin la excepción a `CLAUDE.md`): al crear el cobro, CierreFlow manda a pey `metadata = { payment_request_id, organization_id }`, que vuelve en cada aviso. El aviso solo se guarda después de encontrar esa solicitud en ese negocio; uno que no liga con nada responde `200` y no deja fila.

`activities` admite el tipo **`payment`** ("Pago recibido"), con `metadata = { amount, method, payment_id, payment_request_id }`. Igual que `stage_change`, solo lo escribe la base: las políticas de insert, update y delete lo excluyen.

**Funciones:**
- `public.apply_pey_payment(event_id, event_type, organization_id, payment_request_id, transaction_id, amount, paid_at, tracking_key) → text`. **Invoker; `EXECUTE` solo para `service_role`.** En una transacción: bloquea la solicitud, registra el aviso (si ya existía → `duplicate`), valida que no sea un borrador y que el monto coincida (si no → `ignored`), inserta el pago (si la transacción ya existía → `duplicate`), agrega la actividad y, con el primer pago, marca la solicitud como pagada y mueve la oportunidad a la etapa abierta llamada «Autorizado» si el embudo la tiene y está más adelante. Nunca a «Ganado». Acepta el pago tardío de una solicitud vencida o fallida (el dinero llegó). Devuelve `applied`, `duplicate`, `unknown_request` o `ignored`.
- `private.expire_payment_requests()` (invoker, solo `postgres`): marca `expired` lo que pasó de su vigencia. `pg_cron` `cierreflow-expire-payment-requests`, cada minuto.
- `private.is_org_member` ahora también es ejecutable por `service_role`: el trigger `prepare_lead_row` la llama al mover una oportunidad. Con la llave secreta no hay usuario y devuelve `false`.

**Borrado:** todo cuelga de la oportunidad con `on delete cascade`. Cuando la purga de la papelera (§4.4) borra definitivamente una oportunidad a los 30 días, se van también sus solicitudes y pagos. Pendiente de decidir si los pagos deben conservarse más tiempo (riesgo anotado en `PROGRESS.md`).

### 3.24 `quote_links` — liga pública de la cotización (2026-12-04)

Migración `20261205100000_quote_links.sql`, pruebas pgTAP `998`. Decisiones del usuario (2026-12-04): la liga muestra lo que ya existe (negocio, servicio, total más IVA y anticipo); el cliente paga con una solicitud a su celular registrado o con QR; dura 7 días y se puede cancelar.

| Columna | Tipo | Restricciones |
| --- | --- | --- |
| `id` | uuid | PK |
| `organization_id`, `lead_id` | uuid | NN, FK compuesta → `leads on delete cascade` |
| `token_hash` | text | NN, UQ, `^[0-9a-f]{64}$`: **sha256 del token**, nunca el token |
| `deposit_amount` | numeric(14,2) | NN, `> 0` y `<= 1000000`; no mayor que el valor de la oportunidad (trigger) |
| `expires_at` | timestamptz | NN, default `now() + 7 días`. Inmutable |
| `revoked_at`, `revoked_by` | | Cancelación; `revoked_by` lo pone la base |
| `created_by`, `created_at` | | Como el resto |

- Índice único parcial `quote_links_one_open_idx (lead_id) where revoked_at is null`: **una liga abierta por oportunidad**.
- Trigger `private.check_quote_link` (invoker): al crear, oportunidad abierta y anticipo ≤ valor; al actualizar, solo se cancela una vez (una cancelada no se reabre ni cambia de fecha). `prevent_immutable_changes` protege todo lo demás, también de la llave secreta.
- RLS: miembros que ven la oportunidad leen (sin `token_hash`: no tienen `SELECT` sobre esa columna), insertan a su nombre y cancelan (`UPDATE` solo de `revoked_at`). Sin `DELETE`: se borran con la oportunidad. **anon no tiene acceso**.
- `public.create_quote_link(lead_id, deposit) → text` (invoker, `authenticated`): busca la oportunidad con la RLS de quien llama (ajena o inexistente → `42501` "No encontramos esa oportunidad."), cancela la liga abierta anterior, genera 32 bytes aleatorios (`extensions.gen_random_bytes`) y guarda su sha256. Devuelve el token en claro una sola vez.
- `payment_requests.quote_link_id` (nueva): liga desde la que el cliente pidió el cobro. La escribe solo el Worker; inmutable. FK compuesta sin acción al borrar (liga y cobros se borran juntos con la oportunidad; pgTAP `998` 7.1).

### 3.25 Saldo del trabajo (2026-12-05, `20261209100000`)

- `payment_requests.kind`: `deposit` (anticipo, por omisión) o `balance` (saldo). Solo lo escribe la llave secreta (sin grant para `authenticated`) y no cambia después (`prevent_immutable_changes`).
- `private.check_payment_request`: un `balance` exige al menos un pago previo (`El saldo se cobra después del anticipo.`) y un monto igual a valor − pagos (`El saldo debe ser exactamente lo que falta por pagar.`). Decisiones del dueño: sin IVA, solo completo.
- `apply_pey_payment`: si con el pago la suma de pagos llega al valor, la oportunidad pasa a la primera etapa `won` de su embudo (venta registrada); si no, un anticipo la mueve a «Autorizado» como antes. La actividad dice «Anticipo recibido» o «Saldo recibido» y lleva `kind` en `metadata`.
- `unpaid_charges`: ya no exige que la oportunidad no tenga pagos (escondía los saldos vencidos); basta con que el último cobro enviado haya vencido o fallado.
- pgTAP `999_balance` (17).

## 4. Funciones

### 4.1 Auxiliares de RLS (esquema `private`, `security definer`, `stable`, `set search_path = ''`)

| Función | Devuelve |
| --- | --- |
| `private.is_org_member(org_id uuid)` | `true` si `(select auth.uid())` es miembro de `org_id`. |
| `private.has_org_role(org_id uuid, roles text[])` | `true` si el rol del usuario en `org_id` está en `roles`. |
| `private.shares_org_with(other_user uuid)` | `true` si el usuario actual y `other_user` comparten al menos una organización (para ver perfiles). |

Son `security definer` para leer `organization_members` sin volver a disparar su propia RLS (evita recursión infinita) y porque se evalúan en cada fila.

### 4.2 RPC públicas (esquema `public`)

| RPC | Seguridad | Qué hace |
| --- | --- | --- |
| `create_organization(name text, request_id uuid)` → uuid | definer | Crea en una transacción: organización, membresía `owner`, `organization_settings`, suscripción `free` y embudo por defecto con 6 etapas. Requiere `auth.uid()`. Falla si el usuario ya es owner de **2 organizaciones** (decisión del usuario, 2026-11-17; ser miembro de otras no cuenta). Con el mismo `request_id`, devuelve el negocio que esa cuenta ya creó (envíos repetidos, §4.5). |
| `create_invitation(org_id, email, role)` → text | **invoker** | Genera un token aleatorio, guarda su hash y devuelve el token una sola vez (para armar el enlace). Verifica el rol de quien invita (`42501`), que no haya otra invitación vigente para ese correo (`P0001`) y el límite del plan; además la RLS de `organization_invitations` lo vuelve a comprobar. |
| `get_invitation(token text)` | definer | Con el token de una invitación vigente devuelve `organization_name`, `role` y `expires_at`; con cualquier otro token, 0 filas. Sirve para la pantalla "Te invitaron a…". |
| `accept_invitation(token text)` → uuid | definer | Valida la invitación y crea la membresía. |
| `change_member_role(org_id, user_id, new_role)` | definer | Solo owner. `new_role in ('admin','member')`. No toca al owner ("Para cambiar al propietario, transfiere la propiedad."). |
| `transfer_ownership(org_id, new_owner_id)` | definer | Solo owner. El destino debe ser miembro y no ser ya owner de 2 negocios (sesión 9, S9-1); pasa a `owner` y el owner actual pasa a `admin`. |
| `reorder_pipeline_stages(pipeline_id, stage_ids uuid[])` | **invoker** | **Implementada en la sesión 7.** Recibe todas las etapas abiertas en el orden nuevo y las numera 0..n−1; Ganado y Perdido quedan en n y n+1. Rechaza una lista incompleta, con repetidas o con Ganado/Perdido (`22023`). Solo Owner/Admin del negocio del embudo (`42501` con el mismo mensaje para un embudo ajeno o inventado). Bloquea el embudo (`for update`) mientras edita. |
| `add_pipeline_stage(pipeline_id, name)` → uuid | **invoker** | Sesión 7. Agrega una etapa abierta al final de las abiertas (antes de Ganado y Perdido) y vuelve a numerar sin huecos, en una transacción. Nombre de 1 a 60 caracteres (`22023`) y sin repetir dentro del embudo, sin importar mayúsculas (`P0001`). Mismos permisos y bloqueo que la anterior. |
| `dashboard_summary(org_id, period, now)` | **invoker** | Sesión 8. Una fila: inicio y fin del periodo, clientes, oportunidades registradas, activas, pendientes, tareas vencidas, ventas registradas (suma y número), perdidas, tasa de cierre (`round(won / (won + lost), 4)`, null sin cierres) y si ya hubo alguna venta. Definiciones de CLAUDE.md; nada en la papelera cuenta. `period`: `this_month`, `last_month`, `last_90_days` (hoy y los 89 días anteriores), cortados en la zona horaria del negocio (`organization_settings.timezone`, por defecto `America/Mexico_City`; migración `20261118220000`), inicio incluido y fin excluido; otro valor → `22023`. `now` solo existe para probar bordes. Sin membresía → `42501`. Desde `20261206100000` (pgTAP `999`): `collected_amount` y `collected_count`, pagos con CoDi confirmados en el periodo (no son ventas). |
| `dashboard_pipeline_value(org_id)` | **invoker** | Sesión 8. Etapas abiertas del embudo por defecto, en orden, con el número y la suma del valor de sus oportunidades activas. |
| `search_contacts(org_id, search)` → setof `contacts` | **invoker** | Sesión 9 (S9-4). Contactos del negocio cuyo `search_text` contiene el término (texto literal con `strpos`, en minúsculas y sin acentos; `%`, `_` y `*` no son comodines). Sin término, todos los visibles. La RLS de quien llama decide (un member no ve la papelera). La interfaz la llama por POST y encadena filtros sin datos personales (origen, responsable, papelera, orden, página). |
| `search_leads(org_id, search)` → setof `lead_list` | **invoker** | Sesión 9 (S9-4). Igual sobre `lead_list` (servicio y datos del contacto). |
| `find_contact_duplicates(org_id, email, phone, display_name, exclude_id)` | **invoker** | Sesión 9 (S9-4). Contactos activos con el mismo correo (minúsculas), teléfono (E.164) o nombre (sin importar mayúsculas), hasta 3 por razón, cada uno una vez con la primera razón (correo, teléfono, nombre). `exclude_id`: el contacto que se edita. |
| `dashboard_recent_activity(org_id, limit)` | **invoker** | Sesión 8. Las últimas actividades visibles (1 a 50), con autor, contacto u oportunidad y el texto recortado a 200 caracteres. |
| `unpaid_charges(org_id)` | **invoker** | `20261207100000` (pgTAP `999_unpaid_charges`). Oportunidades abiertas cuyo último cobro enviado venció o fue rechazado, sin pago después (máx. 20), con su contacto. |

| `create_task(org_id, title, description, due_at, priority, contact_id, lead_id, assignee_ids, request_id)` → uuid | **invoker** | Sesión 6. La tarea y sus responsables en una transacción. Con el mismo `request_id`, devuelve la tarea que quien llama ya creó en ese negocio (también si llegan en paralelo). |
| `update_task(task_id, title, description, due_at, priority, assignee_ids)` | **invoker** | Sesión 6. Cambia la tarea y deja como responsables exactamente `assignee_ids`. |

Cada función `security definer` está justificada en `docs/SECURITY.md` §3.

### 4.3 Triggers (esquema `private`)

| Trigger | Tablas | Tipo |
| --- | --- | --- |
| `set_updated_at` | todas las que tienen `updated_at` | invoker |
| `prevent_immutable_changes` | todas las que tienen `organization_id`, más `profiles` | invoker. Recibe la lista de columnas inmutables. Única excepción: deja que la FK `on delete set null` ponga `null` en `created_by`/`invited_by` cuando la cuenta referida ya no existe (si no, borrar una cuenta fallaría; lo detectó la prueba 24 en la sesión 2). |
| `handle_new_user` / `sync_profile_email` | `auth.users` | definer (escribe en `public.profiles`). El nombre viene de `raw_user_meta_data.full_name`, recortado a 120 caracteres: solo es un nombre para mostrar, nunca da permisos. |
| `ensure_owner_remains` | `organization_members` | **definer**, por sentencia (ver §3.4 y `SECURITY.md` §3) |
| `prepare_lead_row` | `leads` | invoker; `status`, `closed_at`, `stage_changed_at` y `lost_reason` desde la etapa, y contacto activo para una oportunidad activa (sesión 5; en el diseño se llamaba `on_lead_stage_change`) |
| `log_stage_change` | `leads` (`after update of stage_id`) | definer: registra la actividad `stage_change`, porque nadie puede insertarla directamente |
| `check_activity_occurred_at` | `activities` | invoker; la fecha real no puede ser futura |
| `set_deleted_by` | `contacts`, `leads` | invoker; pone o limpia `deleted_by` cuando cambia `deleted_at` |
| `prevent_contact_delete_with_active_leads` | `contacts` | invoker; rechaza el borrado lógico si hay oportunidades activas, con un mensaje que dice cuántas y qué hacer (sesión 5). A quien no es Owner/Admin lo deja pasar para que lo rechace la RLS por su rol, sin revelar nada. |
| `protect_pipeline_integrity` | `pipelines`, `pipeline_stages` | invoker |
| `restrict_stage_delete_with_leads` | `pipeline_stages` (`before delete`) | invoker; una etapa con oportunidades (también en la papelera) no se borra, con mensaje claro (sesión 7) |
| `validate_timezone` | `organization_settings` | invoker |
| `audit_row_change` | tablas auditadas | definer |
| `record_usage_event` | `contacts`, `leads`, `organization_members`, `tasks` | definer |
| `enforce_plan_limits` | `contacts`, `leads`, `organization_members`, `organization_invitations` (sesión 7), `pipelines` | definer (lee el plan y cuenta filas de toda la organización). Antes de leer el plan verifica el permiso de quien inserta (en `pipelines` y `organization_invitations`: owner o admin; en `contacts`/`leads`: miembro) y, si no lo tiene, responde `42501` como la RLS. Miembros y embudos desde la sesión 2; **contactos desde la sesión 4: al crear y al restaurar** (`before insert or update of deleted_at`, cuenta los no borrados); **oportunidades desde la sesión 5**: cuenta las activas y valida cuando una oportunidad **pasa a estar activa**: al crear en una etapa abierta, **al restaurar** (`deleted_at` → null) y **al reabrir** (de `won`/`lost` a `open`) (decisión del usuario, 2026-11-17). Mensaje: `Tu plan permite hasta N oportunidades activas. Cierra (como ganada o perdida) o elimina alguna para agregar otra.` |
| `protect_invitation` | `organization_invitations` | invoker |
| `revoke_invitations_of_departed_member` | `organization_members` (`after delete`) | definer (ver `SECURITY.md` §3) |
| `revoke_invitations_of_deleted_account` | `profiles` (`before delete`) | definer (ver `SECURITY.md` §3) |
| `set_task_completion` | `tasks` | invoker |

### 4.4 Purgas programadas (`pg_cron`, esquema `private`)

`security invoker`, sin `EXECUTE` para `anon` ni `authenticated`; `pg_cron` las ejecuta como `postgres` (dueño de las tablas). Cada una acepta `p_now` para probarla con una fecha fija.

| Función | Cuándo (UTC) | Qué hace | Prueba |
| --- | --- | --- | --- |
| `purge_audit_logs()` | Diario 09:17 | Borra la bitácora con más de 12 meses. | `930` |
| `purge_trash()` → jsonb | Diario 09:27 | Borra definitivamente los contactos que llevan **más de 30 días** en la papelera, con **todas** sus oportunidades (las abiertas no pueden existir; las cerradas no pueden quedarse sin contacto), y las oportunidades con más de 30 días en la papelera. Notas, tareas y responsables se van por las FK `on delete cascade`. Devuelve `{"contacts": n, "leads": n}`. La bitácora registra cada borrado (`delete`, sin actor, sin valores personales). La interfaz lo avisa al eliminar y en las dos papeleras ("Se borra a partir del …"). **Excepción (`20261208100000`):** no borra oportunidades con un pago de CoDi de los últimos 5 años (plazo para conservar la contabilidad) ni el contacto de esas oportunidades; siguen en la papelera hasta 5 años después del último pago. La interfaz y el aviso de privacidad lo dicen. | `960`, `999_purge_keeps_payments` |
| `purge_usage_events()` → integer | Diario 09:37 | Borra los eventos de uso con más de 12 meses. | `960` |

### 4.5 Envíos repetidos (`request_id`)

`organizations`, `contacts`, `leads` y `tasks` tienen `request_id uuid` (migración `20261118200000`): el UUID que la SPA genera una vez por formulario de creación. Índices únicos: `(created_by, request_id)` en negocios y `(organization_id, request_id)` en los demás (NULL no choca). Sin privilegio de `UPDATE` para nadie y fuera de la bitácora. Detalle de cómo lo usa cada creación: `API.md` §4.4.

### 4.6 Borrado de cuentas (esquema `private`, sesión del 2026-11-18)

`security invoker`, sin `EXECUTE` para `anon` ni `authenticated`. Las ejecuta el administrador en el Editor de SQL del panel (rol `postgres`). Paso a paso: `OPERACION-PILOTO.md` §5.

| Función | Qué hace | Prueba |
| --- | --- | --- |
| `account_deletion_preview(email)` → `(item, name, detail)` | Sin cambiar nada, lista la cuenta, los negocios donde es la dueña (con conteos y cuántas personas más pierden acceso), los negocios de los que solo sale (con su rol) y "Negocios que se borran: N". Correo sin importar mayúsculas ni espacios; si no existe, `P0002`. | `980` |
| `delete_account(email, organizations_to_delete, reason)` → `(folio, organizations_deleted, memberships_removed)` | En una transacción y de una en una (`pg_advisory_xact_lock`): verifica que `organizations_to_delete` coincida con la vista previa; borra los negocios donde es la dueña (cascada); borra las invitaciones a su correo en los demás; la quita de los demás negocios; limpia sus datos personales de `audit_logs` y `usage_events` de esos negocios; borra sus entradas de `auth.audit_log_entries`, `auth.flow_state` y `auth.refresh_tokens` y la cuenta (`auth.users`, que en cascada borra perfil, identidades y sesiones); escribe `account_deletions`. `reason`: `arco_request` o `test_account`. | `980` |

**Por qué "Delete user" del panel falla con una cuenta propietaria:** hace `delete from auth.users`; la cascada borra la membresía `owner` y `ensure_owner_remains` rechaza la sentencia porque el negocio sigue existiendo sin dueño (`P0001`, "El negocio debe tener un propietario…"). GoTrue lo reporta como `500 unexpected_failure` y el panel como "Database error deleting user". El trigger no se cambió: un negocio nunca queda sin dueño. `delete_account` borra primero el negocio y después la cuenta.

### 4.7 Preparación del piloto: importación, agregar rápido y giros (2026-11-18)

| Función | Seguridad | Qué hace | Prueba |
| --- | --- | --- | --- |
| `import_contacts(org, rows jsonb, request_id, dry_run)` → jsonb | **definer** | Owner/Admin (`42501` igual para un negocio ajeno o inexistente). 1..1,000 filas (`22023`). Normaliza (trim, correo en minúsculas, teléfono sin separadores y `+521…` → `+52…`), valida cada fila (`invalid` con `field` y `code`), marca duplicados contra contactos **activos** (`duplicate_existing`, por correo o teléfono) y dentro del archivo (`duplicate_file`, `of_row`), y revisa el límite del plan. `dry_run`: no escribe nada. Real: una importación a la vez por negocio y con el candado del límite de contactos; inserta fila por fila, reemplaza las entradas de la bitácora por contacto por una sola `contacts_import` con conteos, y guarda `contact_imports`. Repetir el `request_id` devuelve el resultado guardado (`replayed`). La respuesta nunca trae valores. La SPA la llama por lotes de 200 filas, cada uno con su `request_id` derivado del contenido (`API.md` §4.3). | `991` |
| `quick_add_lead(org, first_name, phone, title, value, last_name, existing_contact_id, request_id)` → `(contact_id, lead_id, contact_created)` | invoker | Cualquier miembro. En una transacción: crea el contacto (teléfono obligatorio, normalizado como arriba; el índice único rechaza un teléfono repetido con `23505`) o usa uno existente y activo, y crea la oportunidad en la primera etapa abierta del embudo, con el próximo seguimiento en N días a las 10:00 de la zona del negocio (N = `follow_up_default_days`). Con `request_id`, repetir devuelve lo mismo. | `992` |
| `create_organization(name, request_id, sector default 'general')` → uuid | definer | Igual que antes (§4.2) más el giro: guarda `organizations.sector`, crea las etapas del giro + Ganado + Perdido y copia sus 5 plantillas de mensaje (con `source_sector`). Giro inexistente: `22023` "Elige un giro de la lista.". Con `general`, las mismas 6 etapas de siempre. | `050`, `940`, `993` |
| `apply_sector_template(org)` → jsonb | invoker | Owner/Admin. Con el giro guardado: conserva las etapas abiertas cuyo nombre coincide (sin importar mayúsculas ni espacios), agrega las que faltan, quita las demás y ordena como el giro; Ganado y Perdido no se tocan. Si una etapa que se quitaría tiene oportunidades (también en la papelera), `P0001` con la lista y no cambia nada. Si Ganado o Perdido se llaman como una etapa del giro, `P0001` pidiendo cambiarle el nombre (el nombre es único por embudo). Agrega los mensajes del giro que el negocio no tiene **de ese giro** (por `source_sector` y `template_key`), junto a los que ya tiene; si el nombre ya existe, el nuevo lleva el giro entre paréntesis ("Primer contacto (Barbería)"). Inserta solo los que caben en el máximo de 50, así el límite nunca rechaza la operación. No borra ni cambia mensajes. Devuelve `{sector, added, removed, kept, templates_added, templates_skipped}`; aplicarla otra vez no cambia nada. | `993` |

`private.normalize_phone_text` (invoker, sin `EXECUTE` para nadie más que el dueño) la usa `import_contacts`; `quick_add_lead` repite la expresión porque es invoker. `private.limit_message_templates` es el trigger de §3.19.

### 4.8 Términos, Plan Fundador y exportación (2026-11-19)

| Función | Seguridad | Qué hace | Prueba |
| --- | --- | --- | --- |
| `get_terms_status()` → `(current_version, summary, accepted_at, previously_accepted)` | invoker | La versión vigente, qué cambió, cuándo la aceptó quien llama (null si falta) y si aceptó alguna anterior. | `994` |
| `accept_terms(version)` → timestamptz | invoker | Registra la aceptación de quien llama. Si `version` ya no es la vigente: `22023` "Los términos se actualizaron. Vuelve a cargar la página…". Repetirla no duplica. | `994` |
| `export_contacts`, `export_leads`, `export_tasks`, `export_activities` `(org, after uuid, limit int default 500)` | invoker | **Owner/Admin** (`42501` "Solo el propietario o un administrador del negocio pueden exportar los datos.", el mismo para un negocio ajeno o inexistente). Un lote ordenado por `id`, después de `after`; `limit` 1..1,000 (`22023`). Sin nada de la papelera (contactos y oportunidades borrados, ni las tareas o actividades ligadas a ellos). Devuelven nombres legibles (responsable, contacto, etapa, responsables de la tarea, autor). En las actividades, un cambio de etapa trae como descripción "De Nuevo a Perdido" (las etapas están en `metadata`) más "Motivo: …" si se perdió. | `996` |
| `start_data_export(org, format, entities text[])` → jsonb | **definer** | Owner/Admin. `format` `xlsx`/`csv`; `entities` ⊆ contactos, oportunidades, tareas, actividades. Cuenta lo exportado (mismos filtros) y deja **una** entrada `data_export` en la bitácora con solo conteos. La SPA la llama después de recibir los lotes y de armar el archivo, justo antes de descargarlo, así que una exportación que falla no queda registrada como hecha. | `996` |

**Del administrador** (esquema `private`, `security invoker`, **sin `EXECUTE` para `anon`, `authenticated` ni `service_role`**; las ejecuta `postgres` desde el Editor de SQL o `pnpm admin:set-plan`; `OPERACION-PILOTO.md` §5C):

| Función | Qué hace | Prueba |
| --- | --- | --- |
| `admin_find_organizations(texto)` | Hasta 20 negocios cuyo nombre o correo del dueño contiene el texto (sin importar mayúsculas), o con ese id: dueño, plan, estado, "pagado hasta" y si el dueño aceptó los términos vigentes. Solo lee: también la puede ejecutar `supabase_read_only_user` (el rol de `supabase db query --remote --read-only`, que no es de la API). | `995` |
| `admin_set_plan(org, plan, pagado_hasta, referencia)` → jsonb | Asigna o renueva (mismo plan, activo, de pago) un plan. Plan de pago: "pagado hasta" obligatoria, entre hoy y 400 días (`22023`), y el Owner debe haber aceptado los términos vigentes (`P0001`). Plan gratuito: sin fecha. Pone `status = 'active'`, `provider = 'manual'` y la referencia (≤ 200); `plan_started_on` cambia solo si cambia el plan. Una entrada `plan_assign`/`plan_renew` en la bitácora. Negocio inexistente: `P0002`. | `995` |
| `admin_cancel_plan(org, termina_el date default null)` → jsonb | `status = 'canceled'`. El servicio termina en "pagado hasta"; si el pago ya venció (o no hay fecha), **hoy**, para que los 30 días para exportar cuenten completos; o en `termina_el`, entre hoy y ese último día, si el cliente pide terminar antes (baja "pagado hasta" a ese día; no hay reembolso, Términos §3 desde la versión `2026-11-21.1`). "Pagado hasta" nunca sube. `cancel_at` = el día siguiente al último de servicio, 00:00 en la zona del negocio. Devuelve `service_ends_on` y `export_until` (+30 días). Una entrada `plan_cancel` con `service_ends_on`. Cancelar dos veces: `P0001`. | `995` |
| `organization_terms_status(org)` | Correo del Owner, versión vigente y cuándo la aceptó (null si no). | `994` |

## 5. Diagrama ER

```mermaid
erDiagram
    AUTH_USERS ||--|| profiles : "1:1"
    profiles ||--o{ organization_members : "pertenece"
    organizations ||--o{ organization_members : "tiene"
    organizations ||--|| organization_settings : "1:1"
    organizations ||--|| organization_subscriptions : "1:1"
    plans ||--o{ organization_subscriptions : "plan"
    organizations ||--o{ organization_invitations : "invita"
    organizations ||--o{ contacts : ""
    organizations ||--o{ pipelines : ""
    pipelines ||--|{ pipeline_stages : "etapas"
    contacts ||--o{ leads : "oportunidades"
    pipelines ||--o{ leads : ""
    pipeline_stages ||--o{ leads : "etapa actual"
    organization_members |o--o{ contacts : "responsable"
    organization_members |o--o{ leads : "responsable"
    contacts |o--o{ activities : ""
    leads |o--o{ activities : ""
    organizations ||--o{ tasks : ""
    contacts |o--o{ tasks : ""
    leads |o--o{ tasks : ""
    tasks ||--o{ task_assignments : "asignada a"
    organization_members ||--o{ task_assignments : ""
    organizations ||--o{ usage_events : ""
    organizations ||--o{ audit_logs : ""

    profiles {
        uuid id PK "FK auth.users"
        text email
        text full_name
    }
    organizations {
        uuid id PK
        text name
        text tax_id
        uuid created_by FK
    }
    organization_members {
        uuid organization_id PK,FK
        uuid user_id PK,FK
        text role "owner|admin|member"
    }
    organization_invitations {
        uuid id PK
        uuid organization_id FK
        text email_normalized
        text role "admin|member"
        text token_hash UK
        timestamptz expires_at
    }
    organization_settings {
        uuid organization_id PK,FK
        text timezone
        char currency "MXN"
    }
    plans {
        uuid id PK
        text code UK
        numeric price_monthly
        int max_members
        int max_contacts
    }
    organization_subscriptions {
        uuid organization_id PK,FK
        uuid plan_id FK
        text status
    }
    contacts {
        uuid id PK
        uuid organization_id FK
        text display_name
        text email_normalized "UQ parcial por org"
        text phone "E.164, UQ parcial por org"
        uuid owner_id FK
        timestamptz deleted_at
    }
    pipelines {
        uuid id PK
        uuid organization_id FK
        text name
        bool is_default
    }
    pipeline_stages {
        uuid id PK
        uuid organization_id FK
        uuid pipeline_id FK
        text stage_type "open|won|lost"
        int position
    }
    leads {
        uuid id PK
        uuid organization_id FK
        uuid contact_id FK
        uuid pipeline_id FK
        uuid stage_id FK
        numeric value
        timestamptz next_follow_up_at
        text status "open|won|lost"
        timestamptz closed_at
        timestamptz deleted_at
    }
    activities {
        uuid id PK
        uuid organization_id FK
        uuid contact_id FK
        uuid lead_id FK
        text type
        timestamptz occurred_at
    }
    tasks {
        uuid id PK
        uuid organization_id FK
        text status "pending|done|cancelled"
        timestamptz due_at
        uuid contact_id FK
        uuid lead_id FK
    }
    task_assignments {
        uuid task_id PK,FK
        uuid user_id PK,FK
        uuid organization_id FK
    }
    usage_events {
        bigint id PK
        uuid organization_id FK
        text event_type
        int quantity
    }
    audit_logs {
        bigint id PK
        uuid organization_id FK
        uuid actor_id FK
        text action
        text table_name
        jsonb changes
    }
```

Se omiten del diagrama las FK `created_by`, `deleted_by`, `invited_by`, `assigned_by` y `completed_by` hacia `profiles`, para que sea legible.

## 6. Datos semilla (`supabase/seed.sql`, solo local y pruebas)

- El plan `free` **no** va en la seed: lo crea una migración (ver §3.2).
- Usuarios `owner.a@example.com`, `admin.a@example.com`, `member.a@example.com`, `owner.b@example.com` y `outsider@example.com`, con identidad de correo para poder iniciar sesión. Contraseña (solo local): `CierreFlow-Demo-2026`.
- Organizaciones "Taller Demo A" (con owner, admin y member: llega al límite de 3) y "Taller Demo B", creadas con la RPC `create_organization`, y tareas de prueba. Contactos de prueba (sesión 4): 5 en la Org A (con correo, teléfono, origen y responsable variados, uno con número de EE. UU.) y 1 en la Org B, más una nota. Oportunidades de prueba (sesión 5): 6 en la Org A (una con seguimiento vencido, una sin fecha, una ganada, una perdida con motivo y una movida de etapa con su historial) y 1 en la Org B.
- Todos los usuarios de la seed ya aceptaron la versión vigente de los Términos (2026-11-19), para que las pruebas E2E entren directo; `tests/e2e/terms.spec.ts` prueba la pantalla de aceptación con cuentas nuevas.
- Las pruebas pgTAP **no** dependen de la seed: crean sus propios usuarios (`test.*@example.com`, UUID `f…`) dentro de una transacción que se deshace.

## 7. Decisiones del usuario (2026-11-17)

Antes eran dudas abiertas; quedaron resueltas así:

1. **`organization_invitations`:** sí se añade (§3.5).
2. **Envío de la invitación:** enlace para copiar y compartir a mano, sin correo en el MVP.
3. **Planes:** solo `free` en el MVP, con 3 miembros, 500 contactos, 200 oportunidades activas y 1 embudo. ~~Precios e IVA se definen cuando haya cobro.~~ **2026-11-19:** Plan Fundador ($990 de puesta en marcha, $699 al mes fijo 12 meses y después $799, más IVA, por transferencia), con los mismos límites; lo asigna solo el administrador.
4. **Borrar la organización:** no se permite en el MVP.
5. **Contacto con oportunidades activas:** no se puede borrar (lógicamente) mientras tenga oportunidades activas. Lo impide el trigger `private.prevent_contact_delete_with_active_leads`, y la interfaz muestra un mensaje claro ("Este contacto tiene oportunidades abiertas. Ciérralas o elimínalas antes de eliminar el contacto.").
6. **Borrar tareas:** ~~cualquier miembro~~ → sustituida por la decisión 20.
7. **Notas (actividades):** las edita solo su autor; las borra el autor, el Owner o un Admin. Las de tipo `stage_change` nunca se editan ni se borran.
8. **`leads.contact_id`:** obligatorio.
9. **Retención de `audit_logs`:** 12 meses y después se purga.
10. **Orden de tarjetas en el Kanban:** sin orden manual; se ordenan por próximo seguimiento, con las vencidas primero.
11. **Owner:** exactamente uno por organización; se cambia con `transfer_ownership`.
12. **Invitaciones por rol:** el owner invita como admin o member; un admin solo como member.
13. **Límite de miembros:** 3 personas incluido el owner; las invitaciones vigentes cuentan al invitar y se vuelve a validar al aceptar.
14. **Organizaciones por usuario:** máximo 2 donde sea owner; ser miembro de otras no cuenta.
15. **Embudos:** en el MVP solo se edita el embudo por defecto; no se muestra "Crear embudo".
16. **Límite de oportunidades activas:** se valida al crear, al restaurar y al reabrir.
17. **Borrar la propia cuenta:** no en el MVP; se atiende como solicitud de cancelación dentro del entregable LFPDPPP.
18. **Valor de la oportunidad:** sin IVA, con la etiqueta "Valor sin IVA (MXN)".
19. **Origen del contacto:** se conservan las opciones actuales; se separarán Facebook, Instagram y Google cuando haya usuarios reales.
20. **Borrar tareas:** owner y admin cualquiera; un member solo las que creó (cambia la decisión 6).
21. **Quitar miembros:** el owner quita admins y members; un admin solo members.
