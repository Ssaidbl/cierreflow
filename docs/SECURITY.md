# Seguridad — diseño

> Estado: **aprobado** (diseño de la sesión 0; dudas resueltas por el usuario el 2026-11-17). Complementa a `docs/DATABASE.md`.

## 1. Modelo de amenazas (resumen)

| Actor | Qué no debe poder hacer |
| --- | --- |
| Visitante sin sesión (`anon`) | Leer o escribir cualquier tabla. |
| Usuario autenticado sin membresía (`outsider`) | Ver o tocar datos de cualquier organización. |
| Miembro de la organización A | Ver o tocar datos de B; escalar su propio rol; hacer acciones de admin/owner en A. |
| Admin de A | Quitar o degradar owners; cambiar roles; cambiar el plan. |
| Atacante con XSS en el navegador | Obtener la llave secreta (no existe en el frontend). Con el JWT robado solo obtiene lo que ese usuario puede hacer. |
| Desarrollador o agente con un descuido | Crear una tabla sin RLS o una función `security definer` insegura sin que las pruebas lo detecten. |

Principio: **la base de datos es la frontera de seguridad.** La interfaz oculta botones por comodidad, pero toda regla se aplica con RLS, privilegios, constraints, triggers o RPC.

## 2. Roles de Postgres y privilegios

| Rol | Uso | Privilegios en `public` |
| --- | --- | --- |
| `anon` | Peticiones sin sesión | **Ninguno** sobre tablas. Solo `EXECUTE` en `get_invitation(token)`, para mostrar la pantalla "Te invitaron a…" antes de iniciar sesión (aprobado el 2026-11-17). Solo responde con un token válido y devuelve únicamente el nombre del negocio, el rol y la vigencia. |
| `authenticated` | Usuario con sesión (frontend con la llave publicable) | `SELECT/INSERT/UPDATE/DELETE` solo donde haya política. `UPDATE` otorgado **por columna**: nunca incluye `id`, `organization_id`, `created_by`, `created_at`, `role`, `deleted_by`, `email` (en `profiles`) ni columnas calculadas. |
| `service_role` / llave secreta | Solo el Worker (secret de Cloudflare) | Ignora la RLS. Se usa únicamente para operaciones de servidor (webhooks de pagos futuros, tareas administrativas). Nunca para CRUD de usuarios. |

Medidas en la primera migración:

- `revoke all on all tables in schema public from anon, authenticated;` y luego `GRANT` explícito tabla por tabla.
- `alter default privileges in schema public revoke all on tables from anon, authenticated;` y lo mismo para funciones y secuencias. Así una tabla nueva no queda expuesta por accidente.
- `revoke execute on all functions in schema public from public, anon;` y `GRANT` explícito a `authenticated` en cada RPC.
- `alter table ... enable row level security;` en **todas** las tablas de `public`. Una prueba pgTAP falla si alguna no la tiene.

## 3. Funciones `security definer` y su justificación

Todas llevan `set search_path = ''`, nombres totalmente calificados (`public.x`, `extensions.digest`), validan `(select auth.uid()) is not null` cuando aplica y tienen `EXECUTE` revocado a `public`/`anon`.

| Función | Por qué necesita `definer` |
| --- | --- |
| `private.is_org_member`, `private.has_org_role`, `private.shares_org_with` | Leen `organization_members` desde las políticas. Con `invoker`, la política de `organization_members` se llamaría a sí misma (recursión) y además sería más lenta. Solo devuelven `boolean` sobre el usuario actual. |
| `private.handle_new_user`, `private.sync_profile_email` (triggers en `auth.users`) | Se ejecutan en el contexto de Supabase Auth, que no tiene privilegios en `public.profiles`. |
| `private.audit_row_change`, `private.record_usage_event`, `private.log_stage_change` | Escriben en `audit_logs`, `usage_events` y `activities` (tipo `stage_change`). Desde la sesión 9, `audit_row_change` pasa `changes` por `private.redact_audit_changes` (invoker, `immutable`, sin `EXECUTE` para `authenticated`) antes de guardar: sin valores personales (S9-3, §8). Desde la sesión 7, `audit_row_change` también guarda `actor_label` y `subject_label` con la función auxiliar `private.profile_label` (invoker, sin `EXECUTE` para `authenticated`: solo la llama este trigger) y decide la acción del equipo (`member_join`, `member_leave`, `member_remove`, `ownership_transfer`, `invitation_create`, `invitation_revoke`). Ningún usuario tiene política de inserción ahí (en `activities`, la política excluye `stage_change`), a propósito: así no pueden falsificar la bitácora ni el historial. `log_stage_change` (sesión 5) es un trigger `AFTER UPDATE OF stage_id`: corre cuando la RLS ya aceptó el cambio, solo inserta y no devuelve datos. |
| `private.enforce_plan_limits` | Necesita leer `organization_subscriptions` y `plans`, que un member no puede ver, y contar todas las filas de la organización. **Primero verifica que quien inserta tenga el rol necesario en esa organización** (embudos e invitaciones —desde la sesión 7—: owner o admin; contactos, desde la sesión 4, y oportunidades, desde la sesión 5: `is_org_member`) y, si no, responde `42501` igual que la RLS: un trigger `BEFORE` se ejecuta antes que el `WITH CHECK` y, sin esa verificación, revelaba el plan de una organización ajena (revisión de seguridad, 2026-11-17). |
| `private.revoke_invitations_of_departed_member` (trigger `after delete` en `organization_members`) | Revoca las invitaciones pendientes que creó quien sale o es removido del negocio (decisión del usuario, 2026-11-17). Quien sale ya no pasa la RLS de `organization_invitations` (y un member nunca tuvo `UPDATE` ahí). Solo revoca las de ese negocio y no devuelve datos. |
| `private.revoke_invitations_of_deleted_account` (trigger `before delete` en `profiles`) | Lo mismo al borrar una cuenta: la FK `on delete set null` pondría `invited_by = null` antes de que el trigger anterior encontrara las invitaciones. Corre antes de las cascadas. |
| `private.ensure_owner_remains` | Trigger por sentencia que comprueba, al terminar un `update` o `delete` en `organization_members`, que la organización sigue teniendo su owner. Tiene que leer la organización y sus miembros aunque quien ejecuta ya no sea miembro (p. ej. el owner que intenta salirse): con `invoker`, la RLS le ocultaría la organización y el owner podría irse. Solo lanza un error; no devuelve datos. |
| `private.audit_row_change` en el `delete` en cascada | Igual que el resto de la bitácora; además omite el registro cuando la organización ya no existe (borrado en cascada desde `organizations`), para no romper la FK de `audit_logs`. |
| `public.create_organization` | Inserta en `organization_members` y `organization_subscriptions`, donde el usuario no tiene permiso de inserción. Garantiza que el creador quede como owner, que no sea owner de más de 2 organizaciones (decisión del usuario, 2026-11-17) y que todo se cree en una sola transacción. Desde 2026-11-18 recibe `p_request_id` (envíos repetidos): solo busca entre los negocios con `created_by = auth.uid()`, así que el `request_id` de otra cuenta nunca devuelve un negocio ajeno (pgTAP `940` 2.7). Desde la preparación del piloto (2026-11-18) también recibe `p_sector`: valida el giro contra `business_sectors` y copia sus etapas y sus 5 plantillas de mensaje (`993`). |
| `public.import_contacts` (2026-11-18) | Escribe `contact_imports` y la bitácora (`audit_logs`), donde nadie tiene permiso de escritura: así el registro de la importación no se puede falsificar, y las 1,000 entradas que el trigger escribiría (una por contacto) se reemplazan por una sola con conteos. **Antes de tocar nada verifica que quien llama sea Owner/Admin de ese negocio** (`42501`, el mismo mensaje para un negocio ajeno o inexistente). Inserta contactos solo en ese negocio, con `created_by` de quien llama y sin `owner_id`; los triggers de siempre (límite del plan, uso, bitácora) se ejecutan. Toma el candado del límite de contactos del negocio, así que el conteo del plan y la búsqueda de duplicados no cambian a mitad de la importación. La respuesta solo trae números de fila y códigos, nunca valores. pgTAP `991`. |
| `public.start_data_export` (2026-11-19) | Escribe la entrada `data_export` en `audit_logs`, donde nadie tiene permiso de escritura: así nadie puede inventar o editar el registro de una exportación. **Antes de nada verifica que quien llama sea Owner/Admin de ese negocio** (`42501`, el mismo mensaje para un negocio ajeno o inexistente). Solo cuenta filas de ese negocio (con los mismos filtros que las funciones de exportación, que son `invoker`) y guarda el formato y los conteos, nunca datos. La app la llama **después** de recibir todos los lotes y de armar el archivo, justo antes de descargarlo. **Límite:** como es una llamada aparte, un Owner o Admin que pida los lotes directamente por la API (con su sesión) puede no registrarlo; es el mismo acceso que ya tiene para ver esos datos en pantalla. pgTAP `996`. |
| `public.accept_invitation` | Inserta la membresía tras validar token, expiración, revocación y correo confirmado. |
| `public.get_invitation` | Necesita leer `organization_invitations` y `organizations` para alguien que todavía no es miembro (incluido `anon`). Con un token válido devuelve solo el nombre del negocio, el rol y la vigencia; con uno inválido no devuelve nada. Aprobado el 2026-11-17. |
| `public.change_member_role`, `public.transfer_ownership` | Cambian `role`, columna sin privilegio de `UPDATE` para nadie. Desde la sesión 7, `transfer_ownership` ya no inserta en `audit_logs` a mano: lo registra el trigger (una sola fila `ownership_transfer`). Validan internamente que quien llama sea owner de **esa** organización. `change_member_role` nunca asigna ni quita el rol `owner`: eso solo lo hace `transfer_ownership`, que intercambia los dos roles en una sola sentencia. Desde la sesión 9, `transfer_ownership` también respeta el máximo de 2 negocios como propietario del destino (hallazgo S9-1, §8), con el mismo bloqueo por usuario que `create_organization`. |

Las purgas programadas (`private.purge_audit_logs`, `private.purge_trash`, `private.purge_usage_events`) son `invoker`: las ejecuta `pg_cron` como `postgres`, dueño de las tablas, y nadie más tiene `EXECUTE` (`930`, `960`).

Las funciones del administrador para los planes (`private.admin_set_plan`, `private.admin_cancel_plan`, `private.admin_find_organizations`) y `private.organization_terms_status` (2026-11-19) también son `invoker` y **no tienen `EXECUTE` para `anon`, `authenticated` ni `service_role`**: solo funcionan con los privilegios de `postgres`, es decir, desde el Editor de SQL del panel o con `pnpm admin:set-plan`, que usa la sesión de la CLI de Supabase del administrador (nunca la llave secreta, regla 5 de `CLAUDE.md`). Excepción: `admin_find_organizations` (solo lee) se puede ejecutar como `supabase_read_only_user`, el rol con que la CLI corre `db query --remote --read-only` y que ya lee todas las tablas; no es un rol de la API. Ningún usuario de la app puede asignarse un plan o alargar su fecha (pgTAP `995` 3.1–3.7). **La llave secreta (`service_role`) sí puede escribir `organization_subscriptions` directamente** (tiene privilegios de tabla y se salta la RLS), sin pasar por esas funciones ni dejar la entrada "CierreFlow" en la bitácora: se conserva porque el cobro automático de la fase 4 la usará desde el Worker. Hoy el Worker no tiene esa llave (`DEPLOYMENT.md` §6).

Las funciones `invoker` (`create_invitation`, `add_pipeline_stage`, `reorder_pipeline_stages` —sesión 7—, `restrict_stage_delete_with_leads` y los demás triggers) respetan la RLS del usuario y no necesitan justificación. `add_pipeline_stage` y `reorder_pipeline_stages` verifican además, antes de tocar nada, que quien llama sea Owner/Admin del negocio del embudo, y responden `42501` "No tienes permiso para editar este embudo." igual para un embudo ajeno que para uno inventado.

## 4. Políticas por tabla

Notación:

- **M** = `private.is_org_member(organization_id)`.
- **OA** = `private.has_org_role(organization_id, array['owner','admin'])`.
- **O** = `private.has_org_role(organization_id, array['owner'])`.
- **uid** = `(select auth.uid())`.
- Todas las políticas son `to authenticated`. "—" significa que no hay política y la operación está denegada.

### `profiles`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | `id = uid or private.shares_org_with(id)` | Su propio perfil y los de compañeros de alguna organización |
| insert | — (trigger) | Nadie |
| update | using y with check `id = uid`; columnas `full_name`, `avatar_url` | Cada usuario, solo el suyo |
| delete | — (cascada desde `auth.users`) | Nadie |

### `plans`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | `is_active` | Todo usuario autenticado |
| insert / update / delete | — | Nadie (solo migraciones o la llave secreta) |

### `organizations`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | `private.is_org_member(id)` | Miembros |
| insert | — (RPC `create_organization`) | Cualquier usuario autenticado, vía RPC |
| update | using y with check `private.has_org_role(id, array['owner','admin'])`; solo columnas de datos del negocio | Owner, Admin |
| delete | — | Nadie en el MVP (decisión del usuario, 2026-11-17) |

### `organization_members`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | M | Miembros (ven a todo el equipo) |
| insert | — (RPC `create_organization`, `accept_invitation`) | Nadie directo |
| update | — (RPC `change_member_role`, `transfer_ownership`) | Nadie directo |
| delete | `O or (private.has_org_role(organization_id, array['admin']) and role = 'member') or user_id = uid`, más el trigger `ensure_owner_remains` | Owner quita a admins y members; **Admin solo quita members** (decisión del usuario, 2026-11-17); cualquiera, excepto el owner, puede salir |

### `organization_invitations`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | OA | Owner, Admin |
| insert | with check `OA and invited_by = uid and (role = 'member' or O)` (vía RPC invoker `create_invitation`, que genera el token). `INSERT` solo en las columnas `organization_id`, `email`, `role` y `token_hash`: la vigencia y el estado no se pueden fijar a mano. | Owner invita como admin o member; **Admin solo como member** (decisión del usuario, 2026-11-17) |
| update | using y with check OA; solo la columna `revoked_at`. Un trigger impide deshacer una revocación o revocar una invitación ya aceptada. | Owner, Admin |
| delete | OA | Owner, Admin |

Además, cuando quien creó una invitación sale o es removido del negocio, o se borra su cuenta, sus invitaciones pendientes en ese negocio se revocan solas (triggers de §3). Cambiar de rol no las revoca.

### `organization_settings`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | M | Miembros |
| insert | — (RPC) | Nadie directo |
| update | using y with check OA | Owner, Admin |
| delete | — (cascada) | Nadie |

### `contacts` y `leads` (misma estructura)
| Op. | Regla | Quién |
| --- | --- | --- |
| select | `(M and deleted_at is null) or OA` | Miembros ven los activos; Owner y Admin también ven los borrados (para restaurar) |
| insert | with check `M and created_by = uid and deleted_at is null` | Todos los miembros |
| update | **una sola política** `contacts_update`: using y with check `(M and deleted_at is null) or OA` | Members: editan los activos, pero no pueden borrar ni restaurar (la fila nueva también debe quedar activa). Owner, Admin: editan, borran (`deleted_at = now()`) y restauran (`deleted_at = null`) |
| delete | — (no hay borrado físico por la API) | Nadie |

En el diseño eran dos políticas de `UPDATE` (members y OA); en la sesión 4 se unieron en una equivalente porque el advisor de Supabase (0006, *multiple permissive policies*) avisa que Postgres evalúa todas en cada fila. Además, como el `UPDATE` lleva `WHERE`, Postgres aplica la política `SELECT` a la fila nueva: un member que intenta poner `deleted_at` recibe `42501` por dos caminos (comprobado con una prueba de mutación).

`deleted_at` y `deleted_by` los pone el trigger `private.set_deleted_by` (invoker): la fecha siempre es `now()` (no la que envía el cliente) y `deleted_by` es quien borró; al restaurar se limpian los dos. `deleted_by` no es editable.

**Implementado para `contacts` en la sesión 4** (`20261117190000_contacts_and_activities.sql`) y **para `leads` en la sesión 5** (`20261117200000_leads.sql`, política única `leads_update`).

En `leads`, además (sesión 5):
- `status`, `closed_at` y `stage_changed_at` no tienen privilegio de escritura: los pone el trigger `prepare_lead_row` desde la etapa.
- La etapa debe ser del embudo de la oportunidad y el embudo de su organización (FK compuestas); el contacto y el responsable, de la misma organización (FK compuestas). Verificado en la base, no solo en la interfaz.
- Una oportunidad que pasa a estar activa necesita un contacto activo (`prepare_lead_row`, mensaje propio). Si quien escribe no es miembro, el trigger no responde nada propio: decide la RLS.
- La vista `lead_list` es `security_invoker`: aplica la RLS de `leads` y `contacts` de quien consulta (prueba meta: todas las vistas de `public` son `security_invoker`).
- La vista `contact_timeline` (historial combinado del contacto) también es `security_invoker` y de solo lectura: un usuario solo ve las actividades que la RLS de `activities` ya le deja ver (nada de otro negocio; un member, nada de un contacto u oportunidad en la papelera). Pruebas: `105_contact_timeline.test.sql` (21 aserciones) e integración con sesiones reales.

Un contacto con oportunidades activas no se puede borrar: el trigger `prevent_contact_delete_with_active_leads` (sesión 5, invoker) lo rechaza con un mensaje que dice cuántas tiene y qué hacer (decisión del usuario, 2026-11-17). A quien no es Owner/Admin no le responde nada propio: lo rechaza la RLS por su rol.

### `pipelines` y `pipeline_stages`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | M | Miembros |
| insert | with check OA (`pipelines` además `created_by = uid`) | Owner, Admin |
| update | using y with check OA | Owner, Admin |
| delete | OA, más los triggers de integridad y las FK `restrict` | Owner, Admin |

### `activities`
**Se adelantó a la sesión 4** (notas e historial de la ficha del contacto). **Sesión 5:** `lead_id`; cada actividad es de un contacto **o** de una oportunidad (`num_nonnulls = 1`), y `occurred_at` no puede ser futura (trigger).

| Op. | Regla | Quién |
| --- | --- | --- |
| select | `M and (contact_id is null or exists (contacto visible)) and (lead_id is null or exists (oportunidad visible))` | Miembros. Las subconsultas pasan por la RLS de `contacts` y `leads`: un member no ve el historial de algo en la papelera; Owner y Admin sí |
| insert | with check `M and created_by = uid and type <> 'stage_change' and (contacto activo, si es de contacto) and (oportunidad no borrada, si es de oportunidad)` | Miembros (`stage_change` solo por trigger); nadie agrega historial a algo en la papelera |
| update | using y with check `M and created_by = uid and type <> 'stage_change'` | Solo el autor (decisión del usuario, 2026-11-17) |
| delete | `(created_by = uid or OA) and M and type <> 'stage_change'` | El autor, Owner, Admin (decisión del usuario, 2026-11-17) |

### `tasks`
**Sesión 6:** `contact_id` y `lead_id` (FK compuestas: del MISMO negocio; a lo más uno de los dos). Se fijan al crear: sin privilegio de `UPDATE` y en `prevent_immutable_changes`. "Visible" = el contacto o la oportunidad ligada pasa la RLS de quien consulta (un member no ve lo que está en la papelera; Owner y Admin sí).

| Op. | Regla | Quién |
| --- | --- | --- |
| select | `M and (contacto visible, si tiene) and (oportunidad visible, si tiene)` | Miembros. Un member no ve las tareas de algo en la papelera |
| insert | with check `M and created_by = uid and (contacto no borrado) and (oportunidad no borrada)` | Miembros; nadie crea tareas de algo en la papelera |
| update | using `M and vínculo visible`; with check `M` | Miembros (editar, priorizar, completar, reabrir) |
| delete | `OA or (created_by = uid and M and vínculo visible)` | Owner y Admin borran cualquiera; **un member solo las que creó** (decisión del usuario, 2026-11-17) |

Un vínculo a otro negocio, a un id inventado o a algo en la papelera responde el mismo `42501` (la RLS se evalúa antes que la FK): no revela si el registro existe. Sin RLS (llave secreta), la FK compuesta lo impide igual (`23503`).

### `task_assignments`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | `M and exists (tarea visible)` | Miembros. La subconsulta pasa por la RLS de `tasks` |
| insert | with check `M and assigned_by = uid and exists (tarea visible)`. La FK compuesta `(organization_id, user_id) → organization_members` exige que el responsable sea miembro del MISMO negocio (`23503` si no). | Miembros |
| update | — | Nadie (se borra y se vuelve a crear) |
| delete | `M and exists (tarea visible)` | Miembros |

Si alguien sale del negocio, sus asignaciones se borran en cascada (las tareas se quedan).

### RPC `create_task` y `update_task` (sesión 6)
**`security invoker`** (no `definer`): corren con los permisos de quien llama, así que aplican las mismas políticas, privilegios por columna y FK que un `insert`/`update` directo. Solo agrupan en una transacción la tarea y sus responsables (CLAUDE.md: operaciones atómicas de varias tablas por RPC): si un responsable no es del negocio, no queda la tarea a medias. `update_task` responde `"Esta tarea ya no está disponible."` (P0001) si la RLS filtró la fila, sin distinguir entre otro negocio, papelera o inexistente. `anon` no las ejecuta. La vista `task_list` es `security_invoker`.

### Panel de Inicio (sesión 8)
`dashboard_summary`, `dashboard_pipeline_value`, `dashboard_recent_activity` y `unpaid_charges` son **`security invoker`**: cada conteo pasa por la RLS de quien consulta, así que nadie obtiene números de filas que no puede ver (p. ej. un member no cuenta las tareas de algo en la papelera). Antes de contar verifican `is_org_member` y, si no, responden `42501` "No tienes acceso a este negocio." igual para un negocio ajeno que para uno inventado. `anon` no las ejecuta. Solo devuelven totales (y las últimas actividades visibles), nunca filas para calcular en el navegador. Pruebas: `140_dashboard` y la integración `tests/integration/db/dashboard.test.ts`.

### `organization_subscriptions`, `usage_events`, `audit_logs`
| Op. | Regla | Quién |
| --- | --- | --- |
| select | OA | Owner, Admin ("Ver el plan y su uso") |
| insert / update / delete | — | Nadie por la API. Los escriben triggers `definer`, la RPC `create_organization` o la llave secreta. |

### `account_deletions` (borrado de cuentas, 2026-11-18)

| Op. | Regla | Quién |
| --- | --- | --- |
| select / insert / update / delete | — (RLS activada, sin políticas ni privilegios) | Nadie por la API. Solo la escribe `private.delete_account`, que ejecuta el administrador en el Editor de SQL. |

Sin datos personales: fecha, motivo y conteos (`DATABASE.md` §3.17). `private.delete_account` y `private.account_deletion_preview` son `invoker` y no tienen `EXECUTE` para `anon` ni `authenticated`: una cuenta no puede borrarse a sí misma ni borrar a otra por la API (`42501`, pgTAP `980` 1.9–1.10). El botón "Delete user" del panel sigue fallando con una cuenta propietaria por `ensure_owner_remains` (§3), a propósito: un negocio nunca queda sin dueño y un clic no borra un negocio entero.

"Cambiar el plan" no existe en la app. **Desde el 2026-11-19 el cobro es manual** (Plan Fundador, por transferencia): el plan, el estado y "pagado hasta" solo los cambia el administrador con las funciones `private.admin_*` (§3), y cada cambio deja una entrada en la bitácora del negocio con autor "CierreFlow". "Plan y uso" solo los muestra, con el contacto para pagos. Cuando haya un procesador de pagos (fase 4), irá por el Worker, que verificará que quien llama es owner antes de usar la llave secreta.

**Ningún plan se activa desde el navegador** (auditoría de cumplimiento, 2026-11-18; `995` desde el 2026-11-19 para el Plan Fundador, "pagado hasta" y el inicio del precio fijo): `950_plan_activation` comprueba que `organization_subscriptions` y `plans` no tienen privilegios de `INSERT`/`UPDATE`/`DELETE` para `anon` ni `authenticated`, que el owner y el admin reciben `42501` al intentar cambiar el plan, el estado, el periodo o la referencia de pago, y que de todo lo que la API puede ejecutar solo `create_organization` escribe la suscripción (siempre con el plan `free`). El contrato de cobro (`worker/integrations/payments.ts`, sin implementación) exige un webhook con firma válida **y** una consulta directa al proveedor que coincidan con lo que el servidor espera cobrar (`confirmsActivation`); la URL de regreso del checkout nunca activa nada. Diseño completo: `INTEGRATIONS.md` §2.

### `business_sectors`, `sector_message_templates` (catálogo de giros, 2026-11-18)

| Op. | Regla | Quién |
| --- | --- | --- |
| select | `true` | Cualquier usuario con sesión (también sin negocio: "Crea tu negocio" lo necesita) |
| insert / update / delete | — | Nadie por la API (solo migraciones) |

### `message_templates` (2026-11-18)

| Op. | Regla | Quién |
| --- | --- | --- |
| select | M | Todos los miembros (las usan para escribir por WhatsApp) |
| insert | with check `OA and created_by = uid`; columnas `organization_id`, `name`, `body`, `sort_order`, `template_key`, `source_sector` | Owner, Admin |
| update | using y with check OA; columnas `name`, `body`, `sort_order` | Owner, Admin |
| delete | OA | Owner, Admin |

`organization_id`, `template_key`, `source_sector` y `created_by` no cambian (privilegio por columna y `prevent_immutable_changes`). Máximo 50 por negocio. pgTAP `990`: aislamiento A/B, permisos por rol, restricciones, bitácora sin el texto.

### `contact_imports` (2026-11-18)

| Op. | Regla | Quién |
| --- | --- | --- |
| select | OA | Owner, Admin |
| insert / update / delete | — | Nadie por la API; la escribe `import_contacts` (§3) |

### `terms_versions`, `terms_acceptances` (Términos y condiciones, 2026-11-19)

| Tabla | Op. | Regla | Quién |
| --- | --- | --- | --- |
| `terms_versions` | select | `true` | Todo usuario autenticado |
| `terms_versions` | insert / update / delete | — | Nadie por la API (migraciones) |
| `terms_acceptances` | select | `user_id = (select auth.uid())` | **Cada quien, solo lo suyo**: ni el Owner ve las del equipo |
| `terms_acceptances` | insert | a su nombre y solo la versión vigente; privilegio solo sobre `terms_version` (usuario y fecha los pone la base) | Todo usuario autenticado |
| `terms_acceptances` | update / delete | — (sin privilegio) y trigger `protect_terms_acceptances` | **Nadie**, ni el administrador; solo se borran en cascada con la cuenta |

La pantalla de aceptación está en la app (`RequireTermsAccepted`): no deja usar `/app` sin aceptar la versión vigente. **La base no bloquea las demás consultas** de quien no ha aceptado (habría que agregarlo a todas las políticas, pendientes de reescribirse por rendimiento; `ROADMAP.md`): lo que sí garantiza la base es que el registro de aceptación es real (usuario y fecha no falsificables, versión vigente, inmutable) y que un plan de pago no se asigna sin la aceptación del Owner (`admin_set_plan`, `995` 4.7). Riesgo aceptado (§7).

### Exportación de datos (2026-11-19)

- `export_contacts`, `export_leads`, `export_tasks` y `export_activities` son `invoker` (la RLS de quien llama aplica) y **primero exigen Owner o Admin** de ese negocio: un Member recibe `42501` aunque vea esos datos en pantalla para trabajar. El mismo error para un negocio ajeno o inexistente (`996` §2–3).
- No exportan nada de la papelera. Lotes de 1 a 1,000 filas por `id`.
- `start_data_export` (definer, §3) deja la entrada de la bitácora con **solo conteos**; pedir los lotes no escribe nada.
- El archivo se arma en el navegador (no pasa por el Worker). CSV con la protección contra fórmulas (§7).
- **`/exportar/:orgId` está fuera de la pantalla de aceptación de los Términos, a propósito:** los Términos (§5 y §11) prometen que el negocio puede llevarse sus datos cuando quiera, también si no acepta una versión nueva. La página solo se muestra si `useMyOrganizations()` dice que la persona es Owner o Admin de ese negocio (nunca consulta otro), y la base vuelve a exigir el rol en cada lote; **la base no exige haber aceptado los Términos para exportar**. Desde la pantalla de aceptación, "¿No estás de acuerdo?" lleva ahí. Pruebas: `tests/e2e/terms.spec.ts` (Owner sin aceptar descarga y no queda aceptación; Member sin aceptar no ve botones).

### WhatsApp con enlaces (2026-11-18)

- **Sin API ni envío automático.** La app arma un enlace `https://wa.me/<número>?text=<mensaje>` y lo abre en una pestaña nueva (`rel="noopener noreferrer"`); la persona envía el mensaje desde su WhatsApp. Es la función oficial "click to chat" de WhatsApp. Es lo que permite la regla 6 de `CLAUDE.md` (cambiada por el usuario el 2026-11-19): en el MVP solo enlaces `wa.me`; la API oficial es Fase 4; nunca integraciones no oficiales ni envíos automáticos sin consentimiento.
- **Nada falso:** CierreFlow no sabe si el mensaje se envió. Pregunta "¿Enviaste el mensaje?" y, solo si la persona dice que sí, guarda una actividad `whatsapp` con `metadata = {"via": "wa_link"}`, mostrada como "Registrado por {autor}. CierreFlow no puede confirmar que se envió.". Nadie puede escribir otra metadata (check `activities_metadata_shape_check` y privilegio solo de `insert (metadata)`).

### `payment_requests`, `payments`, `payment_webhook_events` (cobro con CoDi, 2026-12-04)

| Tabla | select | insert | update | delete |
| --- | --- | --- | --- | --- |
| `payment_requests` | Miembros que ven la oportunidad | Miembros: solo borradores, a su nombre, 4 columnas | **Nadie** por la API | Miembros: solo borradores |
| `payments` | Miembros que ven la oportunidad | **Nadie** | **Nadie** | **Nadie** |
| `payment_webhook_events` | **Nadie** | **Nadie** | **Nadie** | **Nadie** |

- **Un usuario no puede marcar un pago como pagado.** `authenticated` no tiene `UPDATE` sobre ninguna columna de `payment_requests` ni escritura alguna en `payments`; `apply_pey_payment` solo la ejecuta `service_role`; y ninguna función que la API pueda ejecutar escribe esas tablas (pgTAP `997` 1.1–1.7, 2.9–2.13, 3.1).
- **El historial no se falsifica:** las actividades `payment` solo las inserta `apply_pey_payment`; nadie las crea, edita ni borra a mano, ni el Owner (`997` 5.1–5.2).
- **Aislamiento:** un aviso de pago solo escribe en el negocio de su solicitud. Si el `organization_id` del aviso no es el de la solicitud, no liga y no cambia nada en ningún negocio (`997` 4.3, 4.9; Worker: "de otra organización").
- **Sin cobro doble:** un cobro en curso por oportunidad (índice único parcial); el Worker reclama el borrador con un `update … where status = 'draft'` antes de llamar a pey, así que dos peticiones simultáneas mandan un solo cobro; y cada transacción del banco se registra una vez (`unique (provider, provider_transaction_id)` y `unique (provider, event_id)`).
- **Datos del pagador:** no se guarda su teléfono en estas tablas ni su CLABE en ningún lado. El aviso de pey trae `metadata.clabe`: el Worker no lo lee, no lo guarda y nunca registra el cuerpo del aviso.
- `apply_pey_payment` es **invoker** (no necesita justificación de `definer`): corre con los privilegios de `service_role`.

### `quote_links` (liga pública de la cotización, 2026-12-04)

| Op. | Regla | Quién |
| --- | --- | --- |
| select | Miembro y ve la oportunidad; **sin la columna `token_hash`** | Todos los roles del negocio |
| insert | A su nombre, oportunidad visible y fuera de la papelera (mejor con `create_quote_link`) | Todos los roles del negocio |
| update | Solo `revoked_at`, una vez | Todos los roles del negocio |
| delete | — | Nadie (se borra con la oportunidad) |

- **anon no tiene ningún privilegio nuevo.** La página pública habla con el Worker, que busca la liga por el sha256 del token con la llave secreta y solo devuelve: nombre del negocio, servicio, total, anticipo, vigencia, los **últimos 4 dígitos** del celular registrado y el estado del cobro. Nunca ids internos, nombre del contacto ni el teléfono completo (pruebas del Worker).
- **Token:** 256 bits aleatorios. Se guarda solo su sha256 (como `organization_invitations`). Viaja en el **fragmento** de la dirección (`/cotizacion#…`), que el navegador no envía al servidor ni pone en el `Referer`, y en el **cuerpo** de los `POST` al Worker, nunca en una URL: no queda en registros ni en cachés.
- `token_hash` está en el `INSERT` de `authenticated` porque `create_quote_link` es invoker: quien lo inserte a mano elige el token de una liga de **su** negocio; no abre nada de otro.
- Una liga cancelada, vencida, de una oportunidad cerrada o en la papelera, o inexistente responde lo mismo (`404`): no se distingue un caso de otro. **Excepción (2026-12-05):** una liga vencida o de una oportunidad cerrada sigue abriéndose si la oportunidad ya tiene pagos confirmados, para cobrar el saldo o mostrar el comprobante; una liga cancelada nunca se abre.
- **El cliente no elige monto ni teléfono:** cobra el anticipo de la liga, al celular que registró el negocio o por QR (decisión del usuario: así nadie puede mandar solicitudes de cobro a números ajenos). Un cobro en curso por oportunidad y como máximo 10 cobros por liga en 24 h.

## 5. Worker (`/api/v1/...`)

> **Estado (2026-12-04):** además de `GET /api/v1/health`, el Worker tiene las rutas del cobro con CoDi (`API.md` §2.1): dos autenticadas bajo `/api/v1/organizations/:orgId/…` y el webhook `POST /api/v1/webhooks/pey`. "Autenticación" y "Autorización" ya están implementadas para esas rutas (`worker/routes/payments.ts`); CORS sigue sin middleware (mismo origen).

- **Webhook de pey (`worker/routes/pey-webhook.ts`):** sin JWT; su única autenticación es la firma Standard Webhooks. Lee el **cuerpo crudo**, rechaza más de 256 KB, verifica el HMAC-SHA256 de `id.timestamp.cuerpo` con `crypto.subtle.verify` (comparación en tiempo constante) contra cada firma `v1`, y exige una marca de tiempo a **no más de 5 minutos**, hacia atrás o hacia adelante. Firma inválida → `401` sin procesar ni registrar el contenido. Sin el secreto configurado → `503` (pey reintenta). Pruebas: `tests/integration/worker/pey-webhook.test.ts` (válida, inválida, cuerpo alterado, fuera de tolerancia, repetida, de otra organización).
- **Secretos del cobro:** `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` y `SUPABASE_SECRET_KEY`, solo como secrets del Worker. La URL del API de pey solo se puede cambiar por una dirección local (doble de pruebas): una variable mal puesta no manda la llave a otro servidor.
- **Frenos:** `PEY_CHARGES_ENABLED` (pausa cobros nuevos; los avisos se siguen procesando), `PEY_MAX_AMOUNT_MXN` (tope por cobro, $0.01 por omisión) y `PEY_ALLOWED_ORG_IDS` (negocios que pueden cobrar; vacío = ninguno). Este último existe porque, sin cuenta bancaria por negocio, pey deposita en la cuenta de la API key: evita cobrar a favor de una cuenta que no es del negocio.
- **Lo que el navegador no decide:** monto, teléfono y estado. La ruta de envío solo recibe el id del borrador; lo demás lo lee de la base con el JWT de la persona.
- **Liga pública (`worker/routes/public-quote.ts`, 2026-12-04):** `POST /api/v1/public/quote` y `/quote/charge`, sin JWT; la llave es el token de la liga (§4 `quote_links`). Pasan por el límite de peticiones de toda la API.

- **Autenticación (diseño):** el frontend enviará `Authorization: Bearer <JWT de Supabase>`. El Worker lo verificará con `supabase.auth.getClaims(jwt)`:
  - con llaves asimétricas, valida localmente contra el JWKS (`/auth/v1/.well-known/jwks.json`);
  - con llaves simétricas, consulta al servidor de Auth.

  Así funciona igual en local y en la nube. **Comprobado en la sesión 2 (2026-11-17):** la CLI local 3.2.0 ya firma los JWT de usuario con llave asimétrica (cabecera `alg` = `ES256`), así que `getClaims` validará contra el JWKS también en local. Además se revisan `aud = authenticated` y `exp`. Nunca se confía en `user_metadata`. La alternativa `hono/jwk` queda descartada mientras no se confirme que en local funcionan las llaves asimétricas.
- **Autorización:** cuando una ruta recibe `organization_id`, el Worker consulta la membresía con el JWT del usuario (cliente de Supabase con la llave publicable más ese JWT, sujeto a RLS). Solo usa la llave secreta después de haber verificado el rol.
- **Secretos:** solo como secrets de Cloudflare (`wrangler secret put`), y en local en `.dev.vars`, que está en `.gitignore`. El frontend solo recibe `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`.
- **Cabeceras:**
  - En las respuestas de la API, el middleware `secureHeaders` de Hono.
  - En los estáticos, un archivo `public/_headers` con CSP, `X-Content-Type-Options`, `Referrer-Policy` y `frame-ancestors 'none'`.
- **CORS:** mismo origen. Hoy no hay middleware de CORS: las respuestas no llevan `Access-Control-Allow-Origin` y `OPTIONS` responde 404, así que un navegador en otro sitio no puede leerlas. Cuando haga falta, se habilita solo el dominio propio, nunca `*`.
- **Registros (Workers Logs, desde 2026-11-18):** activos en el plan gratuito, sin los registros automáticos por petición (`invocation_logs: false`: traerían IP, cabeceras y URL) y sin query string. Solo se guarda lo que escribe `worker/services/log.ts`: evento, método, ruta y, en los errores, nombre y mensaje limpios de correos, teléfonos, tokens, llaves e identificadores. Prueba: `tests/integration/worker/log.test.ts`. Detalle: `MONITORING.md` §2.3.
- **Rate limiting (sesión 8; sesión 9: todo `/api/*`, hallazgo S9-2; 2026-12-04: Durable Object):** en todo `/api/*` (cabeceras de seguridad incluidas): 60 peticiones por minuto por IP y, en un conteo aparte, 600 por minuto por IP para `/api/v1/webhooks/*`; `429` con `Retry-After` y mensaje en español. Exacto por llave y guardado en el almacenamiento del objeto. Si el objeto falla o tarda más de 2 s, deja pasar y lo registra. **No cubre** el tráfico directo del navegador a Supabase. Detalle: `ARCHITECTURE.md` §5.3. Prueba: `tests/integration/worker/rate-limit.test.ts` (workerd). El binding anterior no se aplicaba en la cuenta Free (`DEPLOYMENT.md` §4); el Durable Object se comprobó en producción el 2026-12-04 (la 61.ª petición seguida recibió `429`).

## 6. Pruebas de acceso cruzado (pgTAP, `supabase/tests/`)

Escenario fijo en cada archivo de prueba:

- **Org A:** `owner_a`, `admin_a` y `member_a`.
- **Org B:** `owner_b`.
- **Sin membresía:** `outsider`.
- **Sin sesión:** `anon`.

Las pruebas cambian de rol con `set local role` y `request.jwt.claims`.

**Meta (estructura)**
1. Todas las tablas de `public` tienen `relrowsecurity = true`.
2. Cada tabla tiene exactamente las políticas documentadas (`policies_are`).
3. `anon` no tiene privilegios sobre ninguna tabla de `public` (`table_privs_are`).
4. `authenticated` no tiene `UPDATE` sobre `organization_id`, `created_by`, `role`, `deleted_by` ni `profiles.email` (`column_privs_are`).
5. Ninguna función `security definer` de `public` o `private` tiene `search_path` vacío o ausente en `proconfig`.
6. El esquema `private` no está en la lista de esquemas expuestos de `supabase/config.toml` (prueba de integración).

**Lectura cruzada**
7. `anon`: 0 filas o error de permiso en cada tabla.
8. `outsider`: 0 filas en todas las tablas de organización; solo ve su propio perfil y los planes.
9. `member_a`: 0 filas de la Org B en cada tabla (contacts, leads, pipelines, pipeline_stages, activities, tasks, task_assignments, organization_members, organization_settings, organizations).
10. `member_a` no ve el perfil de `owner_b`; sí ve el de `admin_a`.
11. `member_a` ve 0 filas en `organization_subscriptions`, `usage_events`, `audit_logs` y `organization_invitations`. `admin_a` ve solo las de la Org A.

**Escritura cruzada**
12. `member_a` no puede insertar en ninguna tabla con `organization_id` de la Org B (error 42501).
13. `member_a` no puede actualizar ni borrar filas de la Org B (0 filas afectadas).
14. `member_a` no puede cambiar el `organization_id` de un contacto propio (error de privilegio de columna y trigger).
15. FK compuestas:
    - oportunidad de A con contacto de B → violación de FK;
    - oportunidad con una etapa de otro embudo → violación de FK;
    - tarea de A asignada a `owner_b` → violación de FK.
16. `member_a` no puede insertarse en `organization_members` de la Org B ni de la Org A.
17. Insertar con `created_by` de otro usuario → error de RLS.

**Roles dentro de la Org A**
18. `member_a` no puede hacer borrado lógico de contactos ni oportunidades, ni ver los borrados. `admin_a` sí puede borrar, ver y restaurar.
19. Nadie puede borrar físicamente contactos ni oportunidades.
20. `member_a` no puede editar `organizations`, `organization_settings`, `pipelines` ni `pipeline_stages`. `admin_a` sí.
21. `member_a` no puede invitar. `admin_a` invita como `member`, pero **no** como `admin`. `owner_a` invita como `admin` o `member`. Invitar como `owner` falla por el check.
22. `admin_a` no puede quitar a `owner_a` **ni a otro admin**; sí puede quitar a `member_a`. `owner_a` puede quitar a un admin y a un member. `admin_a` y `member_a` pueden salir por su cuenta.
23. `change_member_role`: falla si la llama `admin_a` o `member_a`; funciona con `owner_a`; falla si `owner_a` la usa sobre la Org B.
24. No se puede quitar ni degradar al owner, ni que este salga de la organización. Nunca hay dos owners (restricción de exclusión). `transfer_ownership` deja al destino como owner y al anterior como admin.
25. `member_a` no puede cambiar su propio `role` con un `UPDATE` directo.

**RPC e invitaciones**
26. `create_organization`: falla con `anon`. Con un usuario válido crea la organización, la membresía owner, la configuración, la suscripción free y el embudo con 6 etapas.
27. `accept_invitation` falla con:
    - un token inválido;
    - una invitación expirada;
    - una invitación revocada;
    - una invitación ya usada;
    - un correo distinto al invitado;
    - un correo sin confirmar.

    Con una invitación válida crea la membresía con el rol de la invitación.
28. `get_invitation` no revela nada sin un token válido.

**Integridad**
29. Nadie puede insertar, actualizar ni borrar en `plans`, `organization_subscriptions`, `usage_events` ni `audit_logs`.
30. Una actividad `stage_change` no se puede crear, editar ni borrar a mano. Mover una oportunidad de etapa genera exactamente una.
31. Duplicados:
    - el mismo correo con otras mayúsculas en la misma organización falla;
    - el mismo correo en otra organización está permitido;
    - un contacto borrado libera su correo y teléfono.
32. Un teléfono que no está en E.164 es rechazado.
33. No se puede borrar la etapa `won` ni la `lost`, ni el embudo por defecto.
34. `admin_a` no puede borrar lógicamente un contacto con oportunidades activas; sí puede cuando todas están ganadas, perdidas o borradas.
35. Tareas: `member_a` borra una tarea que él creó, pero no una creada por `admin_a`; `admin_a` y `owner_a` borran cualquiera. Notas: solo las edita su autor y las borran el autor, `owner_a` o `admin_a`.
36. Límite de miembros del plan (3, incluido el owner): `create_invitation` falla si miembros + invitaciones vigentes llegan a 3; `accept_invitation` vuelve a validar.
37. Un usuario no puede ser owner de más de 2 organizaciones: la tercera llamada a `create_organization` falla.
38. Límite de embudos del plan (1): `admin_a` no puede crear un segundo embudo.

**Dónde están (sesión 2):** `supabase/tests/database/`: `001_meta` (1–5), `010_read_isolation` (7–11), `020_write_isolation` (12–17, 20, 25, 29), `030_members_and_roles` (22–24), `040_invitations` (21, 27, 28, 36), `050_organizations_and_pipelines` (26, 33, 37, 38), `060_tasks` (35, parte de tareas) y `070_audit_and_usage`. La prueba meta 6 está en `tests/config/supabase-config.test.ts` (Vitest). **Sesión 4:** `090_contacts` cubre 9, 12–15, 17–19, 31 y 32 para `contacts`, el límite de contactos del plan y las notas (parte de 35) en `activities`; `900_security_review` extiende A4 a `contacts` (A4d–A4g). **Sesión 5:** `100_leads` cubre 9, 12–15 (etapa de otro embudo, embudo, contacto y responsable de otra organización), 17–19, 30 (`stage_change` exactamente una vez, no se crea, edita ni borra a mano) y 34 (contacto con oportunidades activas), además de `closed_at`, el motivo de pérdida, la fecha real de las actividades y el límite de oportunidades activas al crear, restaurar y reabrir (119 aserciones). `900_security_review` extiende A4 a `leads` (A4h–A4l). `001_meta` incluye `leads`, la vista y sus columnas protegidas. **Sesión 6:** `120_task_links_and_assignments` (88 aserciones) cubre 9, 12, 13, 15 (tarea asignada a `owner_b` o a alguien sin negocio → FK; contacto u oportunidad de otro negocio), 17 (`assigned_by` de otra persona), 35 (borrado por rol con tareas ligadas), la visibilidad de tareas de algo en la papelera, la vista `task_list` y las RPC `create_task`/`update_task` (todo o nada). `001_meta` incluye `task_assignments` y las dos RPC.

**Sesión 7:** `130_team_and_settings` (62 aserciones): bitácora del equipo con acciones explícitas y nombres legibles (cambio de rol, transferencia registrada una sola vez, salir, quitar, entrar), invitaciones (crear, cancelar, aceptar), **límite de usuarios en la base** (la RPC y un `INSERT` directo fallan con 2 miembros + 1 invitación vigente; cancelar libera el lugar; una vencida no cuenta), sin oráculo (outsider, owner_b y un negocio inventado reciben el mismo `42501`), un admin no invita como admin ni por `INSERT` directo (pruebas 16 y 21), un member no ve invitaciones ni invita, el editor del embudo (agregar, nombre repetido, reordenar, lista incompleta/con Ganado/con repetidas, renombrar, un member u otro negocio no editan, una etapa con oportunidades —también en la papelera— no se borra, Ganado y Perdido no se borran, numeración sin huecos), datos del negocio (pruebas 20 y teléfono E.164) y que el owner no puede salir (prueba 24). Se ajustaron `070` y `080` a las acciones nuevas (`member_remove`, `invitation_create`, `invitation_revoke`), `001_meta` a las dos RPC nuevas y `010` (la invitación de prueba de la Org A, que ya tiene 3 de 3, ahora es una vencida). **Pruebas de mutación:** sin el trigger de límite en invitaciones fallan 2.3 y 2.5–2.7; sin `restrict_stage_delete_with_leads` fallan 3.19 y 3.20.

**Sesión 8:** `140_dashboard` (47 aserciones): cada número del panel contra datos conocidos (clientes, activas, pendientes, tareas vencidas, ventas, ganadas/perdidas, tasa de cierre, valor por etapa, actividad), los bordes de fecha en hora de CDMX (31-oct 23:59:59 es octubre, 1-nov 00:00 es noviembre; los 90 días empiezan el 20-ago 00:00), que una cotización y una ganada en la papelera no son venta, que B no obtiene nada de A (`42501`, también con un negocio inventado), outsider y anon, que las funciones son `invoker` y que respetan la RLS por rol; además, RFC, dirección y código postal (checks de `organizations`). **Mutación:** con 90 días en vez de 89 y contando la papelera fallan 2.2, 2.3 y 6.3.

**Auditoría de cumplimiento (2026-11-18):**
- `940_idempotent_creates` (38): `request_id` en negocios, contactos, oportunidades y tareas; repetir devuelve el mismo registro (también con el máximo de 2 negocios); el `request_id` de otra cuenta u otro negocio no entrega nada ajeno (`42501` o `23505`, nunca el registro); nadie lo cambia; no entra a la bitácora. **Mutación:** sin `contacts_request_id_key` fallan 4.1 y 4.2.
- `950_plan_activation` (15): ver §4, `organization_subscriptions`. **Mutación:** con una política y privilegio de `UPDATE (plan_id)` fallan 1.2, 2.1 y 2.8–2.10.
- `960_trash_and_usage_purge` (34): papelera a 30 días (bordes de 29, 30 y 31 días, de cualquier negocio, con oportunidades, notas, tareas y responsables), `usage_events` a 12 meses, la bitácora registra el borrado sin datos personales, nadie las ejecuta por la API y nadie borra físicamente por la API. **Mutación:** con 29 días y 11 meses fallan 2.1, 2.3, 2.13, 3.1, 3.3 y 4.5.
- `970_business_timezone` (14): los periodos del Inicio en la zona del negocio (una venta del 1-nov 06:30 UTC es de noviembre en CDMX y de octubre en Tijuana); un member y el owner de otro negocio no cambian la zona; zona inexistente `22023`; días de seguimiento hasta 365.
- `980_account_deletion` (64, 2026-11-18): la causa del error del panel (borrar directo una cuenta propietaria da `P0001` y no borra nada); vista previa sin cambios; protecciones (número de negocios distinto a la vista previa, motivo inválido, correo inexistente o vacío); dueña de 2 negocios y admin de un tercero: sus negocios desaparecen de todas las tablas, el tercero conserva todos sus datos (sin autor ni responsable), sus invitaciones se borran, las que ella creó quedan canceladas, y **no queda su id, su correo ni su nombre en ninguna tabla de `public` ni de `auth`** (búsqueda en todas las filas); la bitácora del tercero solo agrega `member_remove`; un miembro (su negocio se queda) y una cuenta sin negocios; ningún negocio sin dueño; un registro por cancelación sin datos personales. **Mutación:** sin limpiar `actor_label` fallan 5.19, 5.22 y 8.4; sin borrar las invitaciones a su correo, 5.15 y 5.19; sin la bitácora de Auth, 5.19; sin el control del número de negocios, 4.1 y 4.6; sin limpiar los efectos secundarios en la bitácora, 5.19–5.21.

- `990_message_templates` (129, 2026-11-18): catálogo de giros (6 giros con sus etapas exactas, 5 plantillas por giro, solo variables permitidas, de solo lectura); `organizations.sector` (FK, Owner/Admin sí, member y otro negocio no); `message_templates` (aislamiento A/B, lectura de todos los miembros, escritura de Owner/Admin, columnas inmutables, nombre único sin importar mayúsculas, límites de texto, máximo 50, bitácora con el nombre y sin el texto); metadata de la actividad de WhatsApp (solo `{"via":"wa_link"}` con `template_name` opcional; **sin `via` o con `via` null se rechaza**: lo encontró esta prueba); columnas nuevas de `lead_list` y `task_list` sin fugas entre negocios. **Mutación** (hecha por quien escribió la prueba): con el texto en la bitácora, un member que inserta, sin el límite y sin la inmutabilidad, fallan 17 aserciones.
- `991_contact_import` (78): permisos (anon, member, otro negocio, negocio inexistente), validación del arreglo, vista previa sin escribir nada, estados por fila (obligatorio, correo, teléfono, origen, duplicado contra activos por correo o teléfono, duplicado en el archivo, `+521` viejo), un contacto en la papelera no cuenta, importación real con valores normalizados, **una sola entrada de bitácora con conteos y ninguna por contacto**, repetición con el mismo `request_id`, límite del plan (nada se importa) y ningún valor en la respuesta. **Mutación:** 9 implementaciones equivocadas, cada una detectada (p. ej. duplicados sin filtrar por negocio: 12 aserciones).
- `992_quick_add` (62): firma e invoker, permisos, contacto y oportunidad con sus valores (teléfono normalizado, primera etapa abierta, seguimiento a las 10:00 de la zona del negocio), **todo o nada** cuando la oportunidad falla por el límite, validaciones, teléfono repetido, contacto existente (activo, en la papelera, de otro negocio), repetición y que otra cuenta con el mismo `request_id` nunca recibe lo ajeno. **Mutación:** 12 de 13 variantes detectadas (la que no, quitar el filtro de papelera, la sigue rechazando `prepare_lead_row` con el mismo mensaje).
- `993_sector_templates` (82): una sola firma de `create_organization`, un negocio por giro con sus etapas y plantillas, giro inexistente, repetición, permisos de `apply_sector_template`, bloqueo por oportunidades (también en la papelera) sin cambiar nada, resultado (agregadas, quitadas, conservadas), ids conservados de Ganado/Perdido y de las etapas que se quedan, plantillas existentes intactas, aplicar dos veces, al cambiar de giro se agregan los mensajes del giro nuevo (con el giro entre paréntesis si el nombre existe), Ganado/Perdido con el nombre de una etapa del giro (mensaje claro, nada cambia) y el máximo de 50 (entran los que caben; las etapas se aplican igual). Las tres últimas las encontró la revisión independiente del 2026-11-18. **Mutación:** sin el bloqueo fallan 42 y 45; comparando nombres sin minúsculas, el orden; sin agregar plantillas, 55, 58 y 60.
- `994_terms_acceptance` (55; 2026-11-21: versión 3 `2026-11-21.1` vigente, formato `.1`–`.9`, y **quien aceptó la versión 2 tiene que aceptar la 3**, sección 5B): privilegios (anon nada; `authenticated` inserta solo la versión; sin `UPDATE`/`DELETE`; nadie publica versiones), primera aceptación con su fecha, doble clic sin duplicar, versión vieja o inventada rechazada, no se registra a nombre de otro ni con otra fecha, nadie la edita ni la borra (tampoco el administrador), cada quien ve solo lo suyo (ni el admin del mismo negocio ve la del owner), aceptación del negocio = la del Owner, cambio de versión (hay que aceptar otra vez; se conservan las dos), y la aceptación se va con la cuenta (`delete_account` con el motivo `service_ended` y "Delete user"). **Mutación:** borrado directo permitido → 7 fallan; tampoco en cascada → 5; política sin versión vigente → 3.5; `accept_terms` sin validar la versión → 2.7, 2.8 y 6.2.
- `995_founder_plan` (67; 2026-11-21: sin garantía, la descripción de `admin_cancel_plan` dice "sin reembolso"): catálogo (precios del Plan Fundador y **mismos límites que `free`**), columnas nuevas sin privilegios de escritura, las funciones `admin_*` no se ejecutan desde ningún rol de la API (owner y admin `42501`), validaciones (negocio o plan inexistente, sin fecha, fecha pasada o a más de 13 meses, referencia larga, **owner sin aceptar los términos**), asignar (valores y **una** entrada de bitácora con autor "CierreFlow"), lo que ve cada rol (owner y admin sí, member y otro negocio no) y que nadie cambia su fecha, el límite de 3 personas sigue con Fundador, renovar, cancelar (efectiva al terminar el último día pagado), reactivar, volver a `free`, búsqueda, la garantía (termina hoy), la **cancelación por falta de pago** (el servicio termina hoy, "pagado hasta" no se mueve y quedan 30 días completos para exportar), que renovar o reactivar **no reinicia el precio fijo** (`plan_started_on`) y que el rol de solo lectura de la CLI busca negocios pero no asigna ni cancela. **Mutación:** sin exigir los términos → 6 fallan; sin reemplazar el registro genérico de la bitácora → 3; suscripción editable → 7; `admin_set_plan` ejecutable por `authenticated` → 3.1.
- `996_data_export` (41, 2026-11-19): anon y member no exportan (las 4 funciones y el registro), aislamiento A/B (el owner de B no exporta A; de B solo B), negocio inexistente, contenido y nombres legibles, lotes de 1 en orden sin repetir ni saltar, límites del lote, nada de la papelera (también las tareas y actividades ligadas a un contacto o a una oportunidad borrados), un cambio de etapa se exporta como "De Nuevo a Perdido. Motivo: …", el admin exporta, conteos iguales a lo exportado, **una** entrada de bitácora con formato y conteos y **sin nombres, correos ni teléfonos**. **Mutación:** `export_contacts` sin exigir Owner/Admin → 4 fallan; `start_data_export` sin exigirlo → 5; `export_tasks` con la papelera → 6.1.

**Fuera de pgTAP**
- Pendiente para cuando exista la primera ruta autenticada del Worker: prueba de integración de que un JWT inválido, expirado o con otra firma devuelve 401 (hoy no hay rutas autenticadas).
- Contrato de cobro: `tests/integration/worker/payments.test.ts` (un plan solo se activa si el webhook y la consulta al proveedor coinciden con lo esperado).
- Envíos repetidos: `tests/integration/db/idempotent-creates.test.ts` (la misma petición en paralelo o repetida crea un solo registro) y `tests/e2e/double-submit.spec.ts` (doble clic, envíos simultáneos del formulario y la petición duplicada en la red, en los cinco formularios de creación).
- Prueba de build: `pnpm check:secrets` (sesión 3) revisa `dist/client` buscando llaves secretas reales, JWT y los valores de `.dev.vars`. Se comprobó que detecta una llave plantada a propósito (código 1).
- **Secretos en todo el repositorio (2026-11-18):** `pnpm check:repo-secrets` corre gitleaks 8.30.1 (MIT, binario verificado por SHA-256, sin instalación global) sobre **todo el historial de Git** con las reglas de gitleaks más dos de Supabase (`sb_secret_…` y cadenas de Postgres con contraseña), en `.gitleaks.toml`. GitHub Actions lo corre en cada push y PR de cualquier rama (`secretos.yml`), sin excluir documentación.
  - **Única excepción:** las 3 llaves locales por defecto de la CLI de Supabase (secret, publicable y la cadena `postgres:postgres@127.0.0.1:54322`), comparadas por valor exacto.
  - `.gitleaksignore`: 5 hallazgos **históricos** revisados a mano (contraseñas de cuentas desechables de las E2E y la llave inventada de `b45ed13`); cada línea ignora solo ese commit, archivo, regla y línea.
  - **Autodiagnóstico en cada corrida:** genera en una carpeta temporal llaves inventadas con formato real (Supabase, GitHub, Stripe y una que difiere en un carácter de la local permitida) y exige que gitleaks las detecte todas y que deje pasar solo las locales. Si no, falla: el escaneo no puede pasar en verde por estar roto.
  - Comprobado: un commit con una `sb_secret_` inventada en un clon desechable → "leaks found: 1", código 1; el repositorio actual → sin hallazgos.
  - En las pruebas, cualquier llave de ejemplo se arma en tiempo de ejecución, nunca escrita.
- E2E (Playwright): un usuario de la Org A que abre `/app/<orgB>/contacts` ve "No tienes acceso" y no ve ningún dato.

## 7. Riesgos conocidos y mitigación

| Riesgo | Mitigación |
| --- | --- |
| Tabla nueva sin RLS o expuesta por los privilegios por defecto | `alter default privileges ... revoke`, más las pruebas meta 1 a 4, más los avisos del Security Advisor de Supabase en la revisión. |
| `security definer` con `search_path` manipulable | `set search_path = ''`, nombres calificados, prueba meta 5 y justificación obligatoria en §3. |
| Recursión o lentitud de la RLS | Funciones auxiliares `definer` y `stable`; `(select auth.uid())`; índices con `organization_id` como primer campo; revisar `explain analyze` con datos de volumen en la sesión 9. |
| Fuga de la llave secreta | Solo en secrets del Worker; `.dev.vars` en `.gitignore`; `vite.config.ts` falla si una `VITE_*` contiene `sb_secret_`; `pnpm check:secrets` sobre el build; `pnpm check:repo-secrets` (gitleaks) sobre todo el historial, también en GitHub Actions en cada push. |
| Enumerar cuentas desde el frontend (sesión 3) | Registro y recuperación muestran el mismo mensaje exista o no la cuenta ("Revisa tu correo", "Si hay una cuenta con ese correo…"). Login: "El correo o la contraseña no son correctos." |
| Redirección abierta con `?next=` (sesión 3) | `safeNextPath` solo acepta rutas que empiezan con `/` (no `//`, `/\` ni caracteres de control). Pruebas unitarias en `tests/unit/safe-redirect.test.ts` y E2E con 18 variantes en un navegador real (`tests/e2e/security-review.spec.ts`). |
| Mensajes técnicos al usuario (sesión 3) | `toUserMessage` traduce los códigos de Auth y de Postgres. Solo los errores `P0001`/`22023` de nuestras funciones SQL muestran su texto, que ya está en español; un `42501` de RLS nunca muestra el texto en inglés. |
| XSS que roba el JWT de `localStorage` | Sin `dangerouslySetInnerHTML`; CSP en `public/_headers` (`script-src 'self'`, sin `unsafe-inline` ni `eval` para scripts; `connect-src` solo a la app y a Supabase); dependencias auditadas (`pnpm audit`). Aun con el JWT robado, la RLS limita el daño a ese usuario. Zod corre con `jitless` (`src/lib/zod-config.ts`) para no necesitar `eval`. `style-src` permite `'unsafe-inline'` porque Radix y sonner usan estilos en línea. |
| Clickjacking (revisión de seguridad, 2026-11-17) | `public/_headers`: `X-Frame-Options: DENY` y CSP `frame-ancestors 'none'`, más `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy` y `Cross-Origin-Opener-Policy`. `_headers` no admite variables: el build (`vite.config.ts`) sustituye `__SUPABASE_CONNECT_SRC__` con el origen de `VITE_SUPABASE_URL` (HTTP y WebSocket) y falla si no puede. Así, el build de producción incluye la URL de Supabase de producción. `/api/*` lo sirve el Worker con `secureHeaders`. Pruebas E2E: cabeceras, iframe desde otro sitio (con control positivo) y la app completa sin violaciones de la CSP. |
| El access token sigue sirviendo después de cerrar sesión (revisión de seguridad, 2026-11-17; **riesgo aceptado** por el usuario) | El access token de Supabase es un JWT sin estado: cerrar sesión revoca el refresh token (comprobado: `400`) y borra la sesión del navegador, pero un JWT ya copiado vale hasta su `exp` (`jwt_expiry = 3600` s, sin cambios). El riesgo es bajo porque **los permisos no van en el token**: cada consulta los vuelve a verificar en la base de datos (RLS con `organization_members`). Si a alguien lo quitan del negocio, ese mismo JWT deja de ver los datos de inmediato; el token solo da lo que ese usuario puede hacer en ese momento y nunca más de 1 h. Prueba E2E: refresh revocado, `localStorage` limpio y `exp − iat ≤ 3600`. |
| Cambiar la contraseña con una sesión robada (revisión de seguridad, 2026-11-17) | `secure_password_change = true`. Comportamiento real comprobado con GoTrue v2.198.0: con una sesión de **más de 24 h**, `PUT /auth/v1/user` responde `400 reauthentication_needed` y exige el código de 6 dígitos que se envía al correo (`reauthenticate`); un código falso da `422 reauthentication_not_valid`. **Límite de Supabase:** con una sesión de menos de 24 h no pide código. Para esa ventana, cada cambio de contraseña envía al dueño el aviso "Tu contraseña de CierreFlow cambió" (`[auth.email.notification.password_changed]`). "Mi perfil" pide el código cuando hace falta. En la nube, estas opciones y plantillas se configuran en el panel de Supabase. |
| Oráculo por triggers `BEFORE` con `security definer` (revisión de seguridad, 2026-11-17) | Regla: todo trigger `BEFORE INSERT/UPDATE` con `security definer` en una tabla con `INSERT`/`UPDATE` para `authenticated` verifica primero el permiso de quien llama en esa organización (`is_org_member` o `has_org_role`) y, si no lo tiene, responde `42501` igual que la RLS. Los triggers `invoker` con mensajes propios (`prepare_lead_row`, `prevent_contact_delete_with_active_leads`) tampoco responden a quien no es miembro o no tiene el rol. Prueba pgTAP 900 (A4, A4h–A4l para `leads`) y E2E. Prueba de mutación (sesión 5): sin `is_org_member` para `leads`, fallan A4i y A4j. |
| Token de invitación en la URL, el historial o el Referer (sesión 7) | El enlace lleva el token en el **fragmento** (`/invitacion#token=…`), que el navegador nunca envía al servidor ni en el `Referer` (además, `Referrer-Policy: no-referrer`). La pantalla lo lee antes de pintar, lo quita de la barra de direcciones y de esa entrada del historial (`history.replaceState`) y lo guarda en `localStorage` hasta 7 días mientras la persona inicia sesión o crea su cuenta (el correo de confirmación puede abrirse en otra pestaña). Se borra al aceptar, al rechazar o si la invitación ya no es válida. Aun robado, el token solo sirve con la cuenta del correo invitado y confirmado. Prueba E2E: después de abrir el enlace, `location.hash` está vacío y la URL no contiene `token`. |
| Nombres en la bitácora (sesión 7) | `actor_label`/`subject_label` guardan nombre y correo en el momento del cambio, para que la bitácora se entienda cuando alguien ya salió. Solo los ven Owner y Admin, nadie los escribe por la API y se purgan con la bitácora a los 12 meses (pendiente de la sesión 9; incluirlo en el aviso de privacidad). El nombre lo escribe cada usuario, por eso siempre va con el correo. |
| Invitaciones de quien ya no está en el negocio | Se revocan automáticamente al salir, ser removido o borrar la cuenta (§3). Pruebas pgTAP `080_invitation_revocation`. |
| `redirect_to` de los correos de Auth | Supabase solo acepta URLs de `site_url`/`additional_redirect_urls` (comprobado en local: un `redirect_to` externo se reemplaza por `site_url`). En producción la lista se configura en el panel de Supabase, sin comodines amplios. |
| Manipular `:orgId` en la URL | La RLS devuelve 0 filas; la interfaz muestra "No tienes acceso". Prueba E2E. |
| Robo o reutilización del token de invitación | Solo se guarda su hash SHA-256; expira en 7 días; es de un solo uso; exige que el correo confirmado coincida. |
| Enumerar usuarios por correo | La invitación no revela si el correo ya tiene cuenta; los mensajes de login y recuperación son genéricos. |
| Organización sin owner o con dos | Restricción de exclusión (máximo un owner), trigger `ensure_owner_remains` (mínimo uno) y las pruebas 22 a 24. |
| Escalada de rol | `role` sin privilegio de `UPDATE`; solo cambia por RPC que valida al owner; invitaciones limitadas a `admin`/`member`. |
| Registros masivos o abuso del plan gratuito | Límites de Auth de Supabase y confirmación de correo obligatoria. **Sin CAPTCHA en el MVP** (decisión del usuario, 2026-11-17); se decide antes de producción (Turnstile es gratuito). |
| Datos personales (Ley Federal de Protección de Datos Personales en Posesión de los Particulares, LFPDPPP) | Lo borrado lógicamente sigue en la base de datos. Antes de producción: aviso de privacidad, purga física programada de lo borrado y proceso para atender los derechos ARCO (acceso, rectificación, cancelación y oposición). **Entregable aparte, obligatorio antes del lanzamiento** (decisión del usuario, 2026-11-17; ver `ROADMAP.md`). |
| Cancelación (ARCO) y respaldos (2026-11-18) | `private.delete_account` borra la cuenta, sus negocios como dueña y su rastro personal (`OPERACION-PILOTO.md` §5 y §5A). Los respaldos cifrados conservan lo borrado hasta 90 días, y restaurar uno anterior a una cancelación la revierte: el registro `account_deletions` no dice de quién era (a propósito), así que el administrador repite el borrado con las solicitudes que guarda fuera de la base (§5A). Lo que hay en los registros de Supabase (Auth, API) fuera de la base de datos se borra con su retención (1 día en el plan Free). |
| Importar archivos (2026-11-18) | Los archivos se leen **en el navegador** (CSV con papaparse, Excel con read-excel-file) y al servidor solo llegan las filas, validadas otra vez por `import_contacts`. Límites: 5 MB y 1,000 filas; lectura de Excel con tiempo máximo. La descarga de "filas con error" antepone un apóstrofo a las celdas que empiezan con `=`, `+`, `-` o `@` (inyección de fórmulas). Para leer Excel grandes, la librería usa Web Workers `blob:`: la CSP agrega `worker-src 'self' blob:`; un worker `blob:` solo lo puede crear código de la propia app (`script-src 'self'`). |
| Enlaces de WhatsApp (2026-11-18) | El enlace lleva el texto del mensaje en la URL de `wa.me` (es como funciona "click to chat"): lo ven WhatsApp y el navegador de la persona, igual que si lo escribiera. No pasa por nuestros servidores ni por los registros del Worker. |
| Crecimiento de `audit_logs` y `usage_events` (500 MB gratis) | Diff solo de las columnas cambiadas, sin `notes`. **Bitácora purgada a los 12 meses** (sesión 9B): `private.purge_audit_logs()` (invoker, sin `EXECUTE` para `anon`/`authenticated`) con `pg_cron` diario; pgTAP `930`. `usage_events` todavía sin purga. |
| Rate limiting del Worker | Durable Object desde el 2026-12-04, exacto por IP. Deja pasar si el objeto falla (prefiere disponibilidad) y no cubre el tráfico directo a Supabase. Las IP compartidas comparten el límite. Comprobado en producción el 2026-12-04. |
| Avisos de los advisors de Supabase Cloud (lints 0028/0029, sesión 9A) | 6 avisos por funciones `SECURITY DEFINER` ejecutables por la API: `get_invitation` (también `anon`), `accept_invitation`, `create_organization`, `change_member_role` y `transfer_ownership`. Son las RPC justificadas en §3; validan por dentro a quien llama. Riesgo aceptado; detalle en `DEPLOYMENT.md` §7. |
| Respaldos (sesión 9B; diarios desde el 2026-11-19) | Diarios (antes semanales), cifrados con age (llave pública en el repo, privada solo con el usuario); GitHub solo guarda el `.age` 90 días (`RESPALDOS.md`). **Restaurar con el `schema.sql` del dump es inseguro**: la prueba de restauración mostró que un proyecto nuevo deja a `anon` con 133 privilegios, a `authenticated` con `UPDATE` sobre columnas protegidas y sin los triggers de `auth.users`. Se restaura con las migraciones y luego solo los datos; así pasan las 850 pruebas pgTAP (`OPERACION-PILOTO.md` §6). |
| Piloto cerrado sin correo (sesión 9B) | Registro público cerrado (`signup_disabled`); las cuentas las crea el administrador ya confirmadas, y las contraseñas olvidadas se restablecen por SQL después de confirmar la identidad por un canal conocido (`OPERACION-PILOTO.md` §3). Con una sesión de más de 24 h, cambiar la contraseña pide volver a iniciar sesión en lugar de un código por correo. |
| Correo de Auth en producción sin SMTP propio (sesión 9A) | El correo incluido de Supabase solo entrega al equipo de Supabase, 2 por hora, y en el plan Free no deja cambiar las plantillas (llegan en inglés). No se abre la app a clientes hasta tener SMTP propio (9B). |
| Exportación CSV con inyección de fórmulas | Desde 2026-11-18 existe una exportación: "Descargar filas con error" de la importación de contactos. Antepone un apóstrofo a las celdas que empiezan con `=`, `+`, `-` o `@` (`src/features/contacts/import/errors-export.ts`, prueba unitaria `contact-import.test.ts`). Cualquier exportación futura debe hacer lo mismo. **2026-11-19:** "Exportar datos" (Owner/Admin) usa la misma protección en el CSV (`src/features/data-export/`). En el **Excel (.xlsx)** los textos van como celdas de texto, que Excel no evalúa como fórmula al abrir el archivo, así que no llevan el apóstrofo (se vería en cada teléfono, `'+52 …`). Si la persona guarda esa hoja como CSV por su cuenta, ese CSV ya no lleva la protección. |
| Términos aceptados solo en la app (2026-11-19, **riesgo aceptado**) | La pantalla de aceptación bloquea `/app`, pero alguien que llame a la API directamente con su sesión no pasa por ella. La base garantiza que el registro es auténtico e inmutable y que un plan de pago no se asigna sin la aceptación del Owner. Bloquearlo en la base exigiría tocar todas las políticas (pendiente de la reescritura por rendimiento). |
| Asignar planes y fechas (2026-11-19) | Solo con funciones del esquema `private` sin `EXECUTE` para la API; el script `admin:set-plan` usa la sesión de la CLI de Supabase del administrador en su máquina (nada en el navegador, nada en el Worker, sin llave secreta). Valida las entradas en JS y en SQL, pide confirmación escribiendo SI y cada cambio queda en la bitácora del negocio. |
| Un Member saca los datos sin exportar (2026-11-19) | Un Member ve contactos y oportunidades para trabajar (matriz de roles), así que podría copiarlos de la pantalla o de la API. Lo que la base impide es la exportación masiva con las funciones de exportación y su registro. Si hiciera falta más, sería con límites por rol en las consultas (fuera del MVP). |

## 8. Revisión de seguridad independiente (sesión 9, 2026-11-17)

**Cerrada:** los 4 hallazgos están corregidos y sin marcas TODO ni `it.fails` (sesión 9, 2026-11-18).

Alcance: las 15 migraciones (RLS, privilegios por columna, funciones `definer` e `invoker`, triggers), las funciones del Inicio, invitaciones por enlace, editor del embudo, bitácora, sesión, redirecciones, cabeceras y CSP, el Worker (rate limiting) y el uso de llaves. Cada hallazgo tiene una prueba que lo demostró antes de corregirlo (o que lo sigue demostrando, si espera una decisión).

| Id | Gravedad | Hallazgo | Estado | Prueba |
| --- | --- | --- | --- | --- |
| S9-1 | Media | **Límite del plan:** `transfer_ownership` no revisaba que el destino ya fuera owner de 2 negocios. Con transferencias, una cuenta llegaba a ser owner de 3 o más (comprobado: owner_b quedó con 3). | ✅ Corregido (`20261118000000_security_review_s9.sql`) | pgTAP `910` 1.1–1.7 |
| S9-2 | Baja | **Worker:** las cabeceras de seguridad y el rate limiting estaban en el `basePath` `/api/v1`, pero `run_worker_first` manda todo `/api/*` al Worker: `/api/x` o `/api/v2/x` respondían sin `nosniff`/`X-Frame-Options` y sin contar en el límite (61 peticiones seguidas: 404, nunca 429). | ✅ Corregido (`worker/index.ts`) | `tests/integration/worker/security-review.test.ts` |
| S9-3 | Baja (privacidad) | **Bitácora:** cada alta o edición de un contacto copiaba nombre, correo, teléfono, empresa y puesto (y el valor anterior) a `audit_logs.changes`. La interfaz no muestra contactos en la bitácora, Owner y Admin podían leerlos por la API y quedaban aunque el contacto se borrara. Afectaba los derechos ARCO. | ✅ Corregido (decisión del usuario): en `contacts`, `leads` y `organizations` solo qué campos cambiaron, quién y cuándo; en invitaciones, sin el correo. Se limpiaron los registros anteriores (103 en la base local). `20261118010000_audit_and_search_privacy.sql` | pgTAP `910` 2.1–2.19, `070` |
| S9-4 | Baja (privacidad) | **Logs de la API:** la búsqueda de duplicados mandaba el correo y el teléfono en la URL (`GET …&email_normalized=eq.…`) y el gateway registra la URL completa (Kong en local; los "API logs" del proyecto en Supabase Cloud). La búsqueda de contactos y oportunidades y el selector de contacto también mandaban el término en la URL, y las listas lo guardaban en la URL de la página (`?q=`). | ✅ Corregido (decisión del usuario): RPC `search_contacts`, `search_leads` y `find_contact_duplicates` (invoker) por POST; el término de las listas vive en `history.state`, no en la URL | pgTAP `920`; integración (logs del gateway) y E2E (ninguna URL del navegador lleva datos personales) |

**Revisado y sin hallazgo (con prueba en esta sesión):**
- owner.b contra la Org A por la API real (PostgREST, RPC, GraphQL): las 3 funciones del Inicio responden `42501` con el mismo mensaje que para un negocio inventado; 16 tablas y vistas (incluidas `audit_logs`, `usage_events`, `contact_timeline`, `task_list`) devuelven 0 filas; su bitácora completa (REST y GraphQL) no trae nada de A; inserts, updates, borrado lógico, deletes y 7 RPC fallan o afectan 0 filas, y una huella de los datos de A no cambia.
- Límite de usuarios: 8 invitaciones simultáneas a un negocio con 2 lugares libres crean exactamente 2.
- Las políticas de autor de `activities` no repiten "contacto visible": se apoyan en que un `UPDATE`/`DELETE` con `WHERE` aplica también la política `SELECT`. Sin `WHERE` un member autor sí editaría o borraría su nota de un contacto en la papelera (comprobado con `set role`), pero la API lo rechaza siempre (`pg-safeupdate` cargado para `authenticator`; prueba de integración). Si algún día se agrega una RPC `invoker` con un `UPDATE`/`DELETE` sin `WHERE` sobre `activities`, hay que repetir ahí la visibilidad.
- Ya cubierto por pruebas anteriores y revisado otra vez: escalada de rol (columnas `role` sin `UPDATE`, RPC solo del owner), invitaciones (un solo uso, otro correo, correo sin confirmar, vencida, revocada, admin no invita admins), oráculos de triggers `BEFORE`, `token_hash` ilegible, funciones de `private` no expuestas, redirecciones con `?next=`, CSP y cabeceras, sesión, llaves (ninguna llave secreta en Git ni en `dist/client`).

**Por decisión de diseño (no son hallazgos):** un Admin cancela o borra cualquier invitación, también las de Admin creadas por el Owner; cambiar de rol no revoca las invitaciones que alguien creó; el límite de contactos cuenta solo los activos (la papelera no ocupa lugar hasta que exista la purga).

**Otras consultas revisadas por datos personales en la URL (S9-4):** las demás peticiones a la API solo filtran por ids, estados y fechas; Auth (inicio de sesión, registro, recuperación, cambio de contraseña) manda correo y contraseña en el cuerpo, y en la URL solo va `redirect_to` con una ruta de la app; las RPC (`create_invitation`, `get_invitation`, `accept_invitation`, …) van por POST. La prueba E2E de `security-review.spec.ts` captura todas las peticiones del navegador al buscar, revisar duplicados y elegir un contacto, y falla si alguna URL contiene el nombre, el correo o el teléfono.

**Riesgos para antes del despliegue:** `Strict-Transport-Security` con dominio propio (pendiente anotado en `DEPLOYMENT.md` §3); el rate limiting deja pasar si el binding falla (decisión de la sesión 8).

