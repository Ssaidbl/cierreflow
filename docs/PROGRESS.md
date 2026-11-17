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
