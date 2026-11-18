# Despliegue

> Estado: **borrador**. La guía completa de despliegue (staging y producción) es parte de la sesión 9. Hoy este documento contiene solo la **configuración manual que no viaja con el repositorio** y que hay que hacer a mano en cada proyecto de Supabase en la nube y en Cloudflare. Nada de esto se ha hecho todavía: no existe ningún proyecto en la nube (regla 4 de `CLAUDE.md`).

## 1. Por qué hay configuración manual

`supabase/config.toml` **solo aplica a Supabase local** (la CLI). En un proyecto de Supabase Cloud, la autenticación, las plantillas de correo y la Data API se configuran en el panel (o con la Management API). Si no se replican, producción queda con valores por defecto menos seguros que los que se probaron en local.

Las migraciones (`supabase/migrations/`) sí se aplican igual en la nube (`supabase db push`), así que RLS, funciones y triggers no necesitan configuración manual.

## 2. Supabase Cloud — lista de configuración manual

Marca cada punto al configurarlo y vuelve a comprobarlo después de cada cambio de proyecto.

### 2.1 Auth → URL Configuration

| Ajuste | Valor | Por qué |
| --- | --- | --- |
| Site URL | El dominio de producción, p. ej. `https://app.<dominio>` | Base de los enlaces de los correos. |
| Redirect URLs | Solo `https://app.<dominio>/**` (y el de staging en su propio proyecto) | Supabase solo redirige a URLs de esta lista. **Sin comodines amplios** (nada de `https://*.<dominio>` ni `http://`), ni `localhost`. Comprobado en local: un `redirect_to` externo se reemplaza por `site_url` (`SECURITY.md` §7). |

### 2.2 Auth → Providers → Email y políticas

| Ajuste | Valor | Equivalente en `config.toml` |
| --- | --- | --- |
| Confirm email | Activado | `enable_confirmations = true` |
| Secure password change | **Activado** | `secure_password_change = true` (revisión de seguridad, 2026-11-17). Con una sesión de más de 24 h, cambiar la contraseña exige el código del correo. |
| Secure email change (double confirm) | Activado | `double_confirm_changes = true` |
| Minimum password length | 8 | `minimum_password_length = 8` |
| Password requirements | Letras y dígitos | `password_requirements = "letters_digits"` |
| Email OTP length / expiry | 6 dígitos / 3600 s | `otp_length`, `otp_expiry` |
| Anonymous sign-ins | Desactivado | `enable_anonymous_sign_ins = false` |
| Manual linking | Desactivado | `enable_manual_linking = false` |
| JWT expiry | 3600 s (sin cambios) | `jwt_expiry = 3600` (riesgo aceptado del access token, `SECURITY.md` §7) |
| Refresh token rotation | Activado, reuse interval 10 s | `enable_refresh_token_rotation`, `refresh_token_reuse_interval` |
| Flujo | PKCE | Lo fija el cliente (`src/lib/supabase.ts`, `flowType: 'pkce'`); no hay ajuste en el panel. |

`max_frequency = "1s"` y `email_sent = 2` son valores **de desarrollo**; en la nube se dejan los límites por defecto de Supabase hasta elegir el SMTP (sesión 9).

### 2.3 Auth → Email Templates (en español)

Copiar asunto y cuerpo desde `supabase/templates/`. Las plantillas usan las mismas variables de Go que la nube.

| Plantilla del panel | Asunto | Archivo | Variable |
| --- | --- | --- | --- |
| Confirm signup | Confirma tu correo en CierreFlow | `confirmation.html` | `{{ .ConfirmationURL }}` |
| Reset password | Restablece tu contraseña de CierreFlow | `recovery.html` | `{{ .ConfirmationURL }}` |
| Reauthentication | Tu código de verificación de CierreFlow | `reauthentication.html` | `{{ .Token }}` |

### 2.4 Auth → Notificaciones de seguridad

| Aviso | Estado | Asunto | Archivo |
| --- | --- | --- | --- |
| Password changed | **Activado** | Tu contraseña de CierreFlow cambió | `password_changed_notification.html` (`{{ .Email }}`) |

Es la mitigación para la ventana de menos de 24 h en la que Supabase no pide código (`SECURITY.md` §7).

### 2.5 Data API

| Ajuste | Valor | Por qué |
| --- | --- | --- |
| Exposed schemas | Solo `public` y `graphql_public` | `private` **nunca** se expone (prueba meta 6 en local). |
| Automatically expose new tables | Desactivado | `auto_expose_new_tables = false`; cada migración da sus `GRANT` explícitos. |

### 2.6 Servicios que no se usan

Storage, Realtime y Edge Functions no se usan en el MVP (`ARCHITECTURE.md` §6). No hace falta crear buckets ni funciones.

### 2.7 Comprobación después de configurar

1. Registro con un correo real → llega "Confirma tu correo en CierreFlow" en español y el enlace abre `https://app.<dominio>/auth/confirmar`.
2. `curl -s "https://<proyecto>.supabase.co/auth/v1/settings" -H "apikey: <llave publicable>"` → `mailer_autoconfirm: false`, `disable_signup: false`.
3. Un `redirect_to=https://ejemplo.com` en la recuperación termina en el Site URL.
4. Cambiar la contraseña → llega "Tu contraseña de CierreFlow cambió".
5. `GET /rest/v1/` con `Accept-Profile: private` → `PGRST106`.

## 3. Cloudflare — cabeceras de seguridad

- Las cabeceras de la SPA salen de `public/_headers` (Workers Static Assets): `X-Frame-Options: DENY`, CSP con `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` y `COOP`. `/api/*` lo sirve el Worker con `secureHeaders`.
- `_headers` no admite variables: `pnpm build` sustituye `__SUPABASE_CONNECT_SRC__` con el origen de `VITE_SUPABASE_URL`. **El build de producción debe hacerse con `VITE_SUPABASE_URL` de producción**; si no, la CSP bloqueará las llamadas a Supabase. El build falla si la variable falta.
- No agregues reglas de "Transform Rules" o de página que sobrescriban estas cabeceras.
- **Pendiente para cuando haya dominio propio: `Strict-Transport-Security`** (revisión de seguridad de la sesión 9). Hoy no está en `public/_headers`. En `*.workers.dev` no hace falta: todo el dominio `.dev` está en la lista de precarga HSTS de los navegadores, que ya obligan HTTPS. Con un dominio propio (p. ej. `.com.mx`) sí: activarlo en Cloudflare (SSL/TLS → Edge Certificates → HSTS) o agregar a `_headers` `Strict-Transport-Security: max-age=31536000`. Decidir `includeSubDomains` y `preload` según los subdominios que existan, porque después es difícil deshacerlo. Comprobación: `curl -sI https://app.<dominio>/ | grep -i strict-transport-security`.
- Comprobación: `curl -sI https://app.<dominio>/ | grep -iE "x-frame-options|content-security-policy"` debe mostrar `DENY` y `frame-ancestors 'none'`, con el origen de Supabase de producción en `connect-src`.

## 4. Secretos

- La llave secreta de Supabase solo como secret del Worker: `wrangler secret put SUPABASE_SECRET_KEY`. Nunca en `VITE_*`, en `wrangler.jsonc` ni en Git.
- Antes de desplegar: `pnpm build && pnpm check:secrets`.

## 5. Pendiente (sesión 9)

Pasos de creación de proyectos, `supabase link` y `db push`, despliegue del Worker, dominio, SMTP de producción, CAPTCHA y plan Pro. Requieren autorización del usuario (regla 4 de `CLAUDE.md`).
