# Despliegue

> Estado: **piloto cerrado en producción (sesión 9B, 2026-11-18)**, a costo $0:
> - sin dominio y sin proveedor de correo;
> - **registro público cerrado**: las cuentas se crean en el panel (`OPERACION-PILOTO.md`);
> - aviso de privacidad en borrador;
> - respaldos diarios cifrados (`RESPALDOS.md`; semanales hasta el 2026-11-19).
>
> El paso a clientes abiertos está en `ROADMAP.md`, fase "Lanzamiento abierto".

## 1. Producción hoy

| Pieza | Valor |
| --- | --- |
| App (Worker + estáticos) | **https://cierreflow.cierreflow.workers.dev** (Cloudflare Workers, plan Free, worker `cierreflow`) |
| Supabase | Proyecto "CierreFlow", ref `dpqcnkhzsamtifyxiaux`, región `us-west-2`, Postgres 17, plan Free |
| URL de la API de Supabase | `https://dpqcnkhzsamtifyxiaux.supabase.co` |
| Llave del frontend | La **publicable** (`sb_publishable_…`), que es pública por diseño. Se lee con `supabase projects api-keys`. |
| Secrets del Worker | **Ninguno todavía.** Desde el 2026-12-04 el Worker tiene las rutas del cobro con CoDi, pero sin `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` ni `SUPABASE_SECRET_KEY` responden "no configurado" y los cobros están apagados (`PEY_CHARGES_ENABLED: "false"`). Se suben cuando el usuario tenga la cuenta de pey activa (§6). |
| Modo | **Piloto cerrado** (sesión 9B): `enable_signup = false` en `[auth]` (el proveedor de correo sigue encendido) y la app compilada con `VITE_PILOT_MODE=closed`. Contacto publicado: `cierreflow.contacto@gmail.com`. |
| Migraciones | **28 de 28** (2026-12-04: `20261205100000_quote_links`, liga pública de la cotización, vacía; `20261204100000_codi_payments`, tablas del cobro con CoDi, vacías. 2026-11-21: `20261121100000_terms_version_3`, Términos versión 3 `2026-11-21.1`, sin garantía ni reembolsos. 2026-11-19: `20261119200000_terms_founder_plan_export` y `20261119210000_terms_version_2`: Términos con aceptación registrada, Plan Fundador, exportación de datos). Antes, sesión 9B: `20261118100000_audit_log_retention`, con el trabajo `pg_cron` `cierreflow-purge-audit-logs` diario a las 09:17 UTC. |
| Seed | **No se cargó.** `db push` no la incluye (`"seeds": []` en el dry-run) y nunca se usa `--include-seed`. |

`supabase/config.toml` solo aplica a Supabase local. Las migraciones viajan con `db push`. La configuración de Auth de la nube está en `deploy/supabase-production/supabase/config.toml` (§3).

## 2. Cómo se desplegó (sesión 9A) — y cómo repetirlo

Lo que pide abrir el navegador lo corre el usuario en su terminal. La contraseña de la base nunca se escribe en el chat ni en un archivo.

1. **Iniciar sesión** (usuario): `pnpm exec supabase login` y `pnpm exec wrangler login`.
2. **Vincular** (usuario, pide la contraseña de la base): `pnpm exec supabase link --project-ref dpqcnkhzsamtifyxiaux`. El vínculo queda en `supabase/.temp/`, que está en `.gitignore`.
3. **Migraciones.** La CLI 3.2.0 entra con un rol temporal ("Initialising login role…") usando la sesión del paso 1, así que estos comandos no pidieron la contraseña:
   - `pnpm exec supabase db push --remote --dry-run`: muestra las migraciones pendientes y `"seeds": []`;
   - `pnpm exec supabase db push --remote --yes`: aplicó las 17 migraciones;
   - `pnpm exec supabase migration list --remote`: **17 de 17 coinciden** con las locales, en el mismo orden.
4. **Build de producción** con las variables de producción en el entorno (no se toca `.env.local`). Desde la sesión 9B incluye el **piloto cerrado** (`src/lib/pilot.ts`); si falta el contacto o no es válido, el build se detiene:
   ```bash
   VITE_SUPABASE_URL=https://dpqcnkhzsamtifyxiaux.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=<llave publicable> VITE_PILOT_MODE=closed VITE_PILOT_CONTACT=cierreflow.contacto@gmail.com VITE_PILOT_CONTACT_URL=mailto:cierreflow.contacto@gmail.com pnpm build
   pnpm check:secrets
   ```
   Comprobado:
   - `dist/client/_headers` lleva `connect-src 'self' https://dpqcnkhzsamtifyxiaux.supabase.co wss://…`;
   - 0 referencias a `127.0.0.1:54321`;
   - "Sin secretos en dist/client (131 archivos revisados)".
5. **Desplegar:** `pnpm deploy:worker`, que corre `wrangler deploy` con la configuración que genera el build (`dist/cierreflow/wrangler.json`) y después `pnpm check:worker-observability`, que confirma en la API de Cloudflare que los registros quedaron encendidos y sin invocation logs. Si la comprobación falla, el despliegue no está terminado (`MONITORING.md` §2.3). Detalles:
   - el subdominio `cierreflow.workers.dev` se creó con el primer despliegue;
   - el certificado TLS tardó unos 2 minutos (antes: `TLS alert, handshake failure`);
   - bindings: `API_RATE_LIMITER` (60 por 60 s) y `ASSETS`.
6. **Auth:** primero el diff, que no cambia nada, y después el push (§3):
   ```bash
   pnpm exec supabase config diff --workdir deploy/supabase-production --remote=dpqcnkhzsamtifyxiaux
   pnpm exec supabase config push --workdir deploy/supabase-production --remote=dpqcnkhzsamtifyxiaux
   ```
7. **Advisors:** `pnpm exec supabase db advisors --remote --type security --level info` (§7).

**Para redesplegar solo la app:** pasos 4 y 5. **Para una migración nueva:** paso 3 y luego `pnpm exec supabase db advisors --remote`.

## 3. Supabase Auth en producción

`deploy/supabase-production/supabase/config.toml` declara **solo** lo que va a la nube: `config push` no toca lo que el archivo no declara. Es un archivo aparte del `config.toml` de local porque la nube rechaza todo el push si incluye las plantillas (§5).

| Ajuste | Valor en producción | Antes (valor de fábrica) |
| --- | --- | --- |
| Site URL | `https://cierreflow.cierreflow.workers.dev` | `http://localhost:3000` |
| Redirect URLs | Solo `https://cierreflow.cierreflow.workers.dev/auth/confirmar**`: la única ruta de los enlaces de correo (`src/features/auth/redirects.ts`). Sin comodines de dominio, sin `http://` y sin `localhost`. | vacía |
| Confirmación de correo | Activada (`mailer_autoconfirm: false`) | igual |
| Cambio de correo con doble confirmación | Activado | igual |
| Contraseña | 8 caracteres o más, con letras y dígitos | 6 caracteres, sin reglas |
| `secure_password_change` | Activado | desactivado |
| Código OTP del correo | 6 dígitos, vence en 3600 s (la app pide 6) | 8 dígitos |
| Frecuencia mínima de correos | 60 s por dirección | — |
| MFA TOTP | Desactivado (la app no lo usa) | activado |
| Registro anónimo / vinculación manual | Desactivados | igual |
| JWT | 3600 s, rotación del refresh token (10 s) | igual |
| Data API | Solo `public` y `graphql_public` | igual |

**Comprobado desde fuera, con la llave publicable:**
- `GET /auth/v1/settings` → `mailer_autoconfirm: false`, `disable_signup: false`, `anonymous_users: false`, `phone: false`.
- Registro con una contraseña sin números → `422 weak_password` ("at least one character of each…"); con 7 caracteres → `422 weak_password` ("at least 8 characters"). No se crea la cuenta.
- `Accept-Profile: private` (tabla) y `Content-Profile: private` (RPC `is_org_member`) → `PGRST106 Invalid schema: private`. GraphQL: "pg_graphql extension is not enabled".
- `organizations` sin sesión → `42501 permission denied`.
- Después del push, `config diff` solo muestra 4 ajustes `remote_only` que este archivo no declara y que **no se tocaron**: el pool de conexiones (15/200, el del plan Free), `storage.vector` (apagado) y `auth.sms.enable_confirmations` (SMS está apagado).

**Sesión 9B — registro cerrado:** `enable_signup = false` **solo en `[auth]`**. En `[auth.email]` va `enabled = true`.

> ⚠️ **No pongas `enable_signup = false` en `[auth.email]`.** Ahí es el nombre antiguo del interruptor del proveedor de correo: en `false` apaga **todo** el inicio de sesión con correo, no solo el registro. Pasó en la 9B: el registro quedó cerrado, pero el login respondía `422 email_provider_disabled` ("Email logins are disabled") y la app mostraba "Ocurrió un error inesperado". Se corrigió con un `config push` (diff: un solo cambio, `auth.email` de `false` a `true`).

Comprobación, después de cada `config push` de Auth:

```bash
SUPABASE_URL=https://dpqcnkhzsamtifyxiaux.supabase.co SUPABASE_PUBLISHABLE_KEY=<llave publicable> pnpm check:prod-auth
```

Resultado real tras la corrección:
- registro cerrado (`disable_signup=true`);
- login con correo encendido (`external.email=true`);
- `POST /auth/v1/signup` → `422 signup_disabled`, sin crear ninguna cuenta;
- login con una cuenta inexistente → `400 invalid_credentials`.

Además, el usuario cerró sesión y volvió a entrar con la cuenta de Tienda A: `last_sign_in_at` quedó en 21:38 UTC.

Las cuentas se crean en el panel con "Auto Confirm User" (`OPERACION-PILOTO.md` §1).

**Ajustes que sigue sin cubrir `config.toml`:** Storage, Realtime y Edge Functions no se usan (`ARCHITECTURE.md` §6). No se crean buckets ni funciones.

## 4. Cloudflare — cabeceras y rate limiting

Comprobado con `curl -sI https://cierreflow.cierreflow.workers.dev/` (sesión 9A):
- `content-security-policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https://dpqcnkhzsamtifyxiaux.supabase.co wss://dpqcnkhzsamtifyxiaux.supabase.co; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`
- Desplegada después: versión `154d9b2e` (2026-11-19, Términos, Plan Fundador y exportación), con la misma CSP.
- Desplegada después: versión `7d1be424` (2026-11-21, Términos versión 3 sin garantía ni reembolsos), con la misma CSP.
- Desde la preparación del piloto (desplegada el 2026-11-19, versión `abd8a18c`) la CSP agrega `worker-src 'self' blob:`: la lectura de archivos de Excel grandes en la importación de contactos usa Web Workers `blob:` (`SECURITY.md` §7).
- `x-frame-options: DENY`, `x-content-type-options: nosniff`, `referrer-policy: no-referrer`, `permissions-policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()`, `cross-origin-opener-policy: same-origin`.
- `/app/<id>` devuelve `index.html` (200). `/api/v1/health` → `{"status":"ok"}` con `nosniff`. `/api/x` → 404 con `nosniff`.

Reglas:
- Las cabeceras de la SPA salen de `public/_headers`; `/api/*` las pone el Worker (`secureHeaders`).
- `_headers` no admite variables: `pnpm build` sustituye `__SUPABASE_CONNECT_SRC__` con el origen de `VITE_SUPABASE_URL`. **El build de producción debe hacerse con la URL de producción**; si no, la CSP bloquea Supabase.
- No agregues "Transform Rules" ni reglas de página que sobrescriban estas cabeceras.
- **`Strict-Transport-Security`:** en `*.workers.dev` no hace falta, porque todo `.dev` está en la lista de precarga HSTS de los navegadores. Con dominio propio hay que activarlo: en Cloudflare (SSL/TLS → Edge Certificates → HSTS) o agregando a `_headers` `Strict-Transport-Security: max-age=31536000`. `includeSubDomains` y `preload` se deciden según los subdominios. Comprobación: `curl -sI https://app.<dominio>/ | grep -i strict-transport-security`.

**Rate limiting del Worker: NO funciona en esta cuenta Free (comprobado).** Wrangler aceptó el binding (`env.API_RATE_LIMITER (60 requests/60s)`), pero ninguna de las pruebas recibió un `429`:
- 70 peticiones seguidas;
- 150 en paralelo (15 a la vez);
- 30 más;
- 90 más, varios minutos después.

`wrangler tail` mostró 121 peticiones de la misma IP en la misma ubicación (ATL) en 25 s, todas `ok` y sin errores: el binding no falla, responde "permitido". La documentación (consultada el 2026-11-18) no dice si el binding funciona en el plan Free; solo que es aproximado y por ubicación.

**Resuelto y comprobado en producción el 2026-12-04** (versión `5acece3f`): el límite lo lleva un Durable Object (`ARCHITECTURE.md` §5.3). El despliegue creó la clase `RateLimiter` (migración `v1` de `wrangler.jsonc`; plan Free, sin cargo). Prueba con `curl` desde una misma IP: 70 peticiones seguidas a `/api/v1/health` (más una previa) → las primeras 60 respondieron `200` y desde la 61.ª, `429` con `Retry-After: 44` y el mensaje en español; al terminar el minuto volvió a responder `200`. `POST /api/v1/webhooks/pey` no se frenó con la IP agotada (conteo aparte).

Riesgo antes del 2026-12-04: bajo. La API del Worker solo tenía `/api/v1/health`, y los datos van directo del navegador a Supabase, que aplica sus propios límites. **Hay que resolverlo antes de agregar rutas reales al Worker (webhooks, integraciones):** Durable Objects o una regla de rate limiting del WAF, que requiere dominio propio. Decisión del usuario en la 9B.

### Registros (Workers Logs)

Desde el 2026-11-18, `observability` está activo en `wrangler.jsonc` (plan gratuito: 200,000 registros al día, 3 días): sin `invocation_logs` y con `redact_query_string`, para no guardar datos personales. Se aplica con cada `wrangler deploy` (el build lo copia a `dist/cierreflow/wrangler.json`), pero **wrangler puede fallar al aplicarlo sin decirlo** (pasó con la versión `245c7fca`): por eso se despliega con `pnpm deploy:worker`, que lo comprueba en la API de Cloudflare. Comprobación aislada: `pnpm check:worker-observability`. Revisión: `OPERACION-PILOTO.md` §8; detalle: `MONITORING.md` §2.3.

## 5. Límites del plan gratuito que nos afectan (comprobados en la sesión 9A)

| Límite | Efecto real | Qué hacer |
| --- | --- | --- |
| **Correo incluido de Supabase: solo entrega a direcciones del equipo** de la organización en Supabase ("Email address not authorized" para las demás). Fuente: [auth-smtp](https://supabase.com/docs/guides/auth/auth-smtp). | En la prueba de humo, el correo de la cuenta B (del equipo) llegó; el de la cuenta A (fuera del equipo) nunca llegó, aunque Supabase lo registró como enviado. **Hoy un cliente real no puede confirmar su cuenta.** | **SMTP propio antes de abrir la app (9B).** |
| **Correo incluido: 2 mensajes por hora en todo el proyecto**, sin garantía de entrega ("puede cambiar sin aviso"). | Con 2 registros se agotó; el tercer intento mostró "Enviamos demasiados correos" (`over_email_send_rate_limit`). Volver a registrar un correo existente reenvía la confirmación y cuenta. | SMTP propio (9B). |
| **Plantillas de correo: no se pueden cambiar** en el plan Free con el correo incluido. `config push` respondió `400 entitlement_required: auth.email_templates`. | Los correos (confirmación, recuperación, código de verificación, aviso de contraseña cambiada) llegan **en inglés**, con las plantillas de fábrica. Las plantillas en español (`supabase/templates/`) solo se usan en local. | Con SMTP propio se agregan las secciones `[auth.email.template.*]` a `deploy/supabase-production/supabase/config.toml`. |
| Base de datos de 500 MB, pausa del proyecto tras 1 semana sin actividad, sin respaldos automáticos descargables | Por ahora nada (2 negocios de prueba). | Ver `ARCHITECTURE.md` §5.2. Plan Pro antes de tener clientes que dependan de la app. |
| Workers Free: 100,000 peticiones por día | Las peticiones a los estáticos no cuentan (`run_worker_first` solo para `/api/*`). | — |
| Rate limiting del Worker | El binding no se aplicaba (§4). | Durable Object desde el 2026-12-04, comprobado en producción. |

## 6. Secretos

- **En producción todavía no hay ningún secret en el Worker** (lo desplegado no usa la llave secreta de Supabase). Para ponerla: `pnpm exec wrangler secret put SUPABASE_SECRET_KEY`, pegando el valor en la terminal del usuario, nunca en el chat. Nunca en `VITE_*`, en `wrangler.jsonc` ni en Git.
- **Cobro con CoDi (desplegado el 2026-12-04 sin secretos, apagado):** tres secrets, cada uno con `pnpm exec wrangler secret put NOMBRE` pegando el valor en la terminal: `SUPABASE_SECRET_KEY`, `PEY_API_KEY` y `PEY_WEBHOOK_SECRET`. Las variables no secretas están en `wrangler.jsonc` (`vars`): `PEY_CHARGES_ENABLED` (`"false"` por omisión), `PEY_MAX_AMOUNT_MXN` (`"0.01"`) y `PEY_ALLOWED_ORG_IDS` (vacío). Orden para el primer cobro real: aplicar la migración `20261204100000`, poner los tres secrets, registrar en el portal de pey el webhook `https://<dominio de producción>/api/v1/webhooks/pey`, poner el id del negocio dueño de la cuenta en `PEY_ALLOWED_ORG_IDS` y `PEY_CHARGES_ENABLED` en `"true"`, y desplegar. En local: `.dev.vars` (plantilla en `.dev.vars.example`).
- Antes de cada despliegue: `pnpm build` (con las variables de producción) y `pnpm check:secrets`. Antes de cada push: `pnpm check:repo-secrets` (gitleaks sobre todo el historial; GitHub Actions lo repite en cada push con `.github/workflows/secretos.yml`).
- La sesión de las CLIs (`supabase login`, `wrangler login`) vive en la máquina del usuario (`~/.config/.wrangler/`, llavero del sistema) y no en el repo.

## 7. Advisors de seguridad en la nube

`supabase db advisors --remote --type security --level info` (sesión 9A): **0 errores, 6 avisos (WARN)**. Todos son la misma familia, lints 0028/0029: funciones `SECURITY DEFINER` que se pueden ejecutar por la API.

| Función | Quién la llama | Por qué es intencional |
| --- | --- | --- |
| `get_invitation` | `anon` y `authenticated` | Quien abre una invitación puede no tener cuenta. Con token válido solo devuelve nombre del negocio, rol y vigencia; con uno inválido, nada. |
| `accept_invitation`, `create_organization` | `authenticated` | Insertan en tablas donde el usuario no tiene `INSERT`, después de validar token, correo o límite de negocios. |
| `change_member_role`, `transfer_ownership` | `authenticated` | Cambian `role`, que nadie puede actualizar directamente, y validan que quien llama sea owner de ese negocio. |

Justificación completa en `SECURITY.md` §3. Revocar `EXECUTE` rompería las invitaciones y la creación de negocios, así que se aceptan. El linter local no tiene estas dos reglas (en sesiones anteriores daba "No issues found"). Rendimiento: "No issues found".

**2026-11-19:** 0 errores y 10 avisos: los 6 de arriba, `import_contacts` y `start_data_export` (justificadas en `SECURITY.md` §3) y los 2 de Auth de abajo.

**Sesión 9B:** además aparecen 2 avisos de Auth, sin errores:
- `auth_leaked_password_protection`: la revisión de contraseñas filtradas es una función de los planes de pago;
- `auth_insufficient_mfa_options`: TOTP está apagado porque la app no tiene MFA.

Quedan para el lanzamiento abierto (`ROADMAP.md`).

## 8. Prueba de humo en producción (sesión 9A, con el usuario)

1. **Cuenta B, con el correo del equipo de Supabase:** registro en `/registro` → correo de confirmación (en inglés) → el enlace abrió la app → "Crea tu negocio" → "Tienda B" → Inicio con "Empieza en 3 pasos".
2. **Cuenta A, con un correo fuera del equipo:** el correo nunca llegó (§5). El usuario borró esa cuenta sin confirmar y la creó en el panel de Supabase con "Auto Confirm User". Después: `/login` → "Crea tu negocio" → "Tienda A".
3. **Aislamiento:** en la ventana de B, la dirección de Tienda A (`/app/faa0b3aa-…`) mostró **"No tienes acceso"**. Confirmado en la base (solo lectura) que ese id es el de Tienda A.
4. **Estado de la base después de la prueba:**
   - 2 cuentas confirmadas;
   - 2 negocios, cada uno con 1 membresía (su owner) y su embudo por defecto de 6 etapas;
   - 0 contactos;
   - ningún dato de la seed.
5. **Cuentas de prueba borradas (2026-11-18):** las 2 cuentas y Tienda A y Tienda B se borraron con `private.delete_account` (`OPERACION-PILOTO.md` §5), con autorización del usuario. Producción quedó con 0 cuentas y 0 negocios, y `account_deletions` con los folios 1 y 2 (`test_account`).

Lectura de la base de producción, solo conteos y sin datos personales: `pnpm exec supabase db query --remote --read-only "<consulta>"`.

## 9. Pendiente

- **9B (antes de clientes reales):**
  - SMTP propio y plantillas en español;
  - rate limiting del Worker;
  - CAPTCHA (Turnstile) si se decide;
  - revisión legal del aviso de privacidad (`SECURITY.md` §7). El proceso de cancelación ARCO ya existe: `OPERACION-PILOTO.md` §5A.
- **Dominio propio** (no autorizado todavía): Site URL y redirección, `Strict-Transport-Security`, regla de rate limiting del WAF.
- **Plan Pro de Supabase** (respaldos, sin pausa) antes de depender de la app.
