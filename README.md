# CierreFlow

SaaS B2B multiempresa para pymes mexicanas: contactos (CRM), embudo de oportunidades con tablero Kanban, tareas y seguimientos, equipo con roles y panel de Inicio con datos reales. Una plataforma, muchas organizaciones, datos aislados por organización con Row Level Security en Postgres.

- **Producción (piloto cerrado):** https://cierreflow.cierreflow.workers.dev (`docs/DEPLOYMENT.md`, `docs/OPERACION-PILOTO.md`).
- **Estado comprobado del proyecto:** `docs/PROGRESS.md`. Fases y pendientes: `docs/ROADMAP.md`.
- **Reglas para agentes y decisiones de arquitectura:** `CLAUDE.md`.

## Stack

React 19 + TypeScript estricto + Vite 8 + Tailwind CSS 4 + shadcn/ui (Radix), React Router, TanStack Query, React Hook Form y Zod. Un Cloudflare Worker con Hono sirve la API (`/api/v1/...`) y los archivos estáticos. Supabase (Postgres, Auth, RLS); en desarrollo, Supabase local con la CLI. Pruebas con Vitest, pgTAP y Playwright. Versiones exactas y compatibilidad: `docs/ARCHITECTURE.md` §3.

## Requisitos

- Node.js 26.13 o posterior (`engines` en `package.json`) y pnpm 12.21 (`corepack enable`).
- Docker (Docker Desktop con integración WSL en Windows) para Supabase local.
- Nada de pago: todo corre en local. La CLI de Supabase, Wrangler y Playwright vienen como dependencias del repo.

## Instalación

```bash
pnpm install
pnpm db:start        # Supabase local (Postgres, Auth, API, Mailpit); aplica migraciones y la seed
pnpm env:local       # escribe .env.local con la URL y la llave PUBLICABLE de Supabase local
pnpm exec playwright install chromium   # solo para las pruebas E2E
```

`.env.example` documenta las variables. Nunca pongas una llave secreta en `.env*` ni en Git: la llave secreta de Supabase solo existe como secret del Worker (`docs/SECURITY.md` §5).

## Ejecutar

```bash
pnpm dev             # http://localhost:5173 (SPA + Worker con @cloudflare/vite-plugin)
```

Cuentas de prueba (solo local, contraseña `CierreFlow-Demo-2026`): `owner.a@example.com`, `admin.a@example.com`, `member.a@example.com` ("Taller Demo A") y `owner.b@example.com` ("Taller Demo B"). Los correos de confirmación y recuperación se ven en Mailpit: http://127.0.0.1:54324. Studio: http://127.0.0.1:54323.

## Comprobar (en este orden)

```bash
pnpm typecheck
pnpm lint
pnpm test            # Vitest: unitarias, integración contra Supabase local y Worker en workerd
pnpm exec supabase test db   # pgTAP: RLS, permisos, funciones y purgas
pnpm build
pnpm test:e2e        # Playwright contra el build de producción (máximo 2 navegadores)
```

Además: `pnpm format:check`, `pnpm check:secrets` (sin llaves en el build), `pnpm check:repo-secrets` (gitleaks sobre todo el historial de Git; córrelo antes de cada push) y `pnpm db:reset` para volver a la seed. GitHub Actions corre la misma suite en cada push a `main` (`.github/workflows/pruebas.yml`) y el escaneo de secretos en cada push a cualquier rama (`.github/workflows/secretos.yml`).

## Estructura

```text
src/        frontend: app/, components/{ui,layout,shared}/, features/<módulo>/, hooks/, lib/, types/
worker/     Worker de Cloudflare: index.ts, middleware/, integrations/ (contratos, sin proveedores conectados)
supabase/   migrations/, seed.sql (solo local), tests/database/ (pgTAP)
tests/      unit/, integration/{db,worker}/, e2e/
docs/       ARCHITECTURE, DATABASE, SECURITY, API, DEPLOYMENT, ROADMAP, PROGRESS, INTEGRATIONS, MONITORING…
```

## Documentación

| Documento                                       | Contenido                                                                                         |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `docs/ARCHITECTURE.md`                          | Arquitectura, versiones y límites de los planes gratuitos                                         |
| `docs/DATABASE.md`                              | Modelo de datos, funciones y purgas programadas                                                   |
| `docs/SECURITY.md`                              | RLS, funciones `security definer`, pruebas de acceso cruzado, riesgos                             |
| `docs/API.md`                                   | Rutas del Worker, tablas, vistas y RPC que puede llamar la app                                    |
| `docs/DEPLOYMENT.md`                            | Despliegue en Cloudflare y Supabase, paso a paso                                                  |
| `docs/INTEGRATIONS.md`                          | WhatsApp Cloud API, Stripe, Mercado Pago, IA y correo: requisitos, webhooks, costos y riesgos     |
| `docs/MONITORING.md`                            | Propuesta de monitoreo gratuito de errores y caídas                                               |
| `docs/RESPALDOS.md`, `docs/OPERACION-PILOTO.md` | Respaldos cifrados y operación del piloto                                                         |
| `docs/DESIGN.md`                                | Sistema de diseño                                                                                 |
| `docs/GUIA-USUARIO.md`, `docs/PILOTO-PLAN.md`   | Guía para el dueño del negocio (capturas: `pnpm docs:screenshots`) y plan del piloto de 4 semanas |
