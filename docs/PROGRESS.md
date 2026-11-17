# Progreso

## Sesión 0 — Auditoría y diseño (2026-11-17)

**Hecho**
- Auditoría del entorno (ver `ARCHITECTURE.md` §1).
- Documentos de diseño:
  - `ARCHITECTURE.md`: versiones, compatibilidad, decisiones y límites de los planes gratuitos;
  - `DATABASE.md`: esquema y diagrama ER;
  - `SECURITY.md`: RLS, funciones `definer`, pruebas de acceso cruzado y riesgos;
  - `ROADMAP.md`: sesiones 1 a 9 con criterios de aceptación.
- No hay código de la aplicación, migraciones ni repositorio Git todavía (`git init` queda para la sesión 1).

**Decisiones del usuario (2026-11-17)**
1. Supabase local: se desactivan en `config.toml` analytics, storage, imgproxy, realtime y edge runtime. Se conservan Postgres, Auth, REST, Studio y Mailpit. → `ARCHITECTURE.md` §6.
2. GRANT explícitos en cada migración, para que funcione con cualquier comportamiento de la Data API. → `ARCHITECTURE.md` §4.1.
3. Rate limiting: pendiente para la sesión 8. → `ROADMAP.md`, `SECURITY.md` §5.

**Verificación de Docker desde la sesión de Claude (2026-11-17)**
- Integración WSL activa: `command -v docker` → `/usr/bin/docker`, que apunta a `/mnt/wsl/docker-desktop/cli-tools/usr/bin/docker`.
- `docker --version` → `Docker version 29.9.3, build 5457199`.
- `docker compose version` → `Docker Compose version v5.7.0`.
- `getent group docker` → `docker:x:1001:bns69`: el usuario ya está en el grupo.
- ❌ `docker run --rm hello-world` desde esta sesión → `permission denied while trying to connect to the docker API at unix:///var/run/docker.sock`.
  - Causa: el proceso de la sesión de Claude arrancó a las 13:53:39 y el socket (`srw-rw---- root:docker`) y el grupo se crearon a las 14:29.
  - Los procesos conservan los grupos con los que iniciaron (`id` no muestra `docker`).
  - `sg` y `newgrp` no están instalados.
- Solución: reiniciar la sesión de Claude Code (o `wsl --shutdown` desde Windows y volver a abrir) para que el proceso tome el grupo `docker`. Después hay que repetir `docker run --rm hello-world` desde la sesión.

**Dudas resueltas por el usuario (2026-11-17)** — ya no queda ninguna marcada como duda en `docs/`:
1. Plan de sesiones: `ROADMAP.md` aprobado (sesiones 1 a 9).
2. Git: `user.name`, `user.email` e `init.defaultBranch=main` configurados por el usuario.
3. shadcn: estilo Nova, color base neutral, primitivas Radix (`--base radix`). → `ARCHITECTURE.md` §3 y §8.
4. Se añade la tabla `organization_invitations`. → `DATABASE.md` §3.5.
5. Invitaciones en el MVP: enlace para copiar y compartir a mano, sin enviar correo.
6. Pantalla "Te invitaron a…" antes de iniciar sesión: `get_invitation` para `anon`, solo con token válido; devuelve nombre del negocio, rol y vigencia. → `SECURITY.md` §2 y §3.
7. Plan free: 3 miembros, 500 contactos, 200 oportunidades activas, 1 embudo. → `DATABASE.md` §3.2.
8. Solo el plan free en el MVP; precios e IVA cuando haya cobro.
9. No se puede borrar una organización en el MVP.
10. No se puede borrar un contacto con oportunidades activas; mensaje claro. → trigger `prevent_contact_delete_with_active_leads` (sesión 5).
11. `leads.contact_id` obligatorio.
12. Cualquier miembro puede borrar tareas.
13. Notas: las edita solo su autor; las borran el autor, Owner o Admin. `stage_change` nunca se edita ni se borra.
14. `audit_logs`: se conserva 12 meses y después se purga.
15. Auth con flujo PKCE, con mensaje claro si el enlace se abre en otro navegador.
16. Kanban sin orden manual: por próximo seguimiento, vencidas primero.
17. Sin CAPTCHA en el MVP; se decide antes de producción.
18. Desarrollo 100 % local con costo $0. Supabase Pro se presupuesta con clientes reales.
19. Proveedor SMTP de producción: se decide en la sesión 9.
20. LFPDPPP: entregable aparte antes del lanzamiento. → `ROADMAP.md`, "Pendientes previos a producción".

## Sesión 1 — Esqueleto del proyecto y herramientas (2026-11-17)

**Estado: ✅ cerrada. 8 de 8 criterios cumplidos** (el criterio 5 se cerró después de que el usuario instaló las librerías del sistema de Chromium).

**Docker:** `docker run --rm hello-world` → `Hello from Docker!`. `id` ya muestra el grupo `docker` (el reinicio de la sesión lo resolvió).

**Hecho**
- `git init` (rama `main`) y `.gitignore` (incluye `.dev.vars*`, `.env*`, `supabase/.temp`).
- `package.json` con versiones exactas de ARCHITECTURE §3 (verificadas otra vez con `npm view` el 2026-11-17; sin cambios), `packageManager: pnpm@12.21.0`, `engines.node >=26.13.0 <27`. `pnpm-workspace.yaml` con `allowBuilds` (esbuild, supabase, workerd) y `saveExact: true`.
- Frontend: Vite 8 + React 19 + TS 6 strict + Tailwind v4 + shadcn (`radix-nova`, `neutral`), alias `@/`, React Router 8 en modo data. Página de inicio con "CierreFlow" y "Próximamente: registro e inicio de sesión"; cualquier otra ruta muestra "No encontramos esta página".
- Worker: Hono con `basePath('/api/v1')`, `GET /health`, 404 y 500 en JSON en español, `secureHeaders`. `wrangler.jsonc` con assets SPA, `run_worker_first: ["/api/*"]`, binding `ASSETS`. Tipos con `pnpm cf-typegen` (`CloudflareBindings`).
- Calidad: ESLint (typescript-eslint con tipos, react-hooks, react-refresh, prettier), Prettier, Vitest 5 con dos proyectos (`unit` en Node y `worker` en workerd con `@cloudflare/vitest-plugin`), Playwright contra `pnpm build && pnpm preview`.
- Supabase local: `supabase init` (Postgres 17); en `config.toml` se desactivaron realtime, storage, imgproxy, edge runtime y analytics, `auto_expose_new_tables = false`, `site_url` y redirects a los puertos 5173/4173.
- Scripts: `dev`, `build`, `preview`, `typecheck`, `lint`, `format`, `format:check`, `test`, `test:watch`, `test:e2e`, `cf-typegen`, `db:start`, `db:stop`, `db:status`, `db:reset`, `db:test`, `db:types`.

**Criterios de aceptación (comprobados el 2026-11-17)**
1. ✅ `rm -rf node_modules && pnpm install --frozen-lockfile` → código 0, 0 líneas con `warn`/`peer`/`ERR_`.
2. ✅ `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` → código 0 los cuatro (ESLint revisa 13 archivos; una prueba con `any` confirmó que las reglas se aplican).
3. ✅ Con `pnpm dev`: `/api/v1/health` → `HTTP 200 {"status":"ok"}`; `/app/x` → `HTTP 200` con el HTML de la SPA. También con `pnpm preview` (build de producción en workerd): mismos resultados.
4. ✅ Vitest del Worker: `/api/v1/health` = 200 + JSON, cabeceras `nosniff` y `SAMEORIGIN`, `/api/v1/nope` = 404 en JSON (5 pruebas en total, 5 pasan).
5. ✅ `pnpm test:e2e` → 2 de 2 pruebas pasan contra el build de producción (`vite build && vite preview`): la página de inicio muestra "CierreFlow" y `/app/x` responde 200 con la página de no encontrado.
   - Primer intento: Chromium no arrancaba (`libnspr4.so: cannot open shared object file`; según `ldd` faltaban `libnspr4`, `libnss3`, `libnssutil3` y `libasound2`).
   - El usuario instaló las dependencias del sistema con `sudo`; `ldd` ya no reporta librerías faltantes.
6. ✅ `pnpm db:start` levanta 7 contenedores; `pnpm db:status` muestra la API en `http://127.0.0.1:54321` y los servicios desactivados como detenidos. `GET /auth/v1/health` → 200.
7. ✅ `grep -r "sb_secret_" dist/` → sin coincidencias (código 1). Tampoco hay `service_role` en `dist/client`.
8. ✅ Commits hechos (ver `git log`); `git status` limpio al cierre.

**Verificación final (después de instalar las librerías):** `pnpm typecheck`, `lint`, `test` (5/5), `build`, `format:check` y `test:e2e` (2/2) → código 0; `grep -r "sb_secret_" dist/` sin coincidencias; Supabase local corriendo con los servicios desactivados detenidos.

**Pendiente:** nada de la sesión 1. Siguiente: sesión 2.

## Decisiones del usuario antes de la sesión 2 (2026-11-17)

Aceptó las 11 recomendaciones de la revisión de pendientes, con dos cambios en la matriz de roles:
1. Un solo owner por organización; se cambia con `transfer_ownership`.
2. Un admin solo invita como member; el owner, como admin o member.
3. Límite de miembros: 3 personas incluido el owner; las invitaciones vigentes cuentan al invitar y se revalida al aceptar.
4. Máximo 2 organizaciones como owner por usuario.
5. En el MVP solo se edita el embudo por defecto; no se muestra "Crear embudo".
6. El límite de 200 oportunidades activas se valida al crear, restaurar y reabrir.
7. No hay borrado de la propia cuenta en el MVP.
8. Contraseñas: mínimo 8 caracteres, con letras y números.
9. El valor de una oportunidad es sin IVA ("Valor sin IVA (MXN)").
10. Las opciones de origen del contacto se conservan.
11. Repositorio remoto privado en GitHub: lo crea el usuario o lo autoriza.
- **Cambio 1:** borrar tareas: un member solo las que creó; owner y admin, cualquiera.
- **Cambio 2:** quitar miembros: un admin solo quita members; solo el owner quita admins.
- Pidió pruebas pgTAP de ambos cambios en la sesión 2 → `tasks` se adelanta a la sesión 2.

Documentos actualizados: `CLAUDE.md` (matriz de roles), `SECURITY.md` (§3, §4 y pruebas 21, 22, 24 y 35–38), `DATABASE.md` (§3.4, §3.5, §3.8, §3.10, §3.12, §4 y §7), `ROADMAP.md` y `ARCHITECTURE.md` §8.
