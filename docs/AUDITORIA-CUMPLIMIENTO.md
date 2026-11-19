# Auditoría de cumplimiento contra el prompt maestro

> Fecha: **2026-11-18**. Fuente: `docs/PROMPT-ORIGINAL.md`, sección por sección, contra el código, las pruebas y la documentación. "Corregido hoy" = estaba en Parcial o Falta al empezar la auditoría y quedó cumplido en esta sesión (commits del 2026-11-18, `PROGRESS.md`, "Auditoría de cumplimiento").
>
> Suite usada como evidencia (base local recién reiniciada): `pnpm typecheck` 0 · `pnpm lint` 0 · `pnpm format:check` 0 · `pnpm test` 339/339 · `supabase test db` 951/951 (23 archivos) · `pnpm build` 0 · `pnpm check:secrets` sin secretos · `pnpm test:e2e` 80/80 · `supabase db lint` y `db advisors --level warn` sin hallazgos · `pnpm audit --prod` sin vulnerabilidades.

| Sección del prompt | Requisito | Estado | Evidencia |
| --- | --- | --- | --- |
| §1 Rol | Subagentes cuando aporten, sin tocar los mismos archivos; integrar y verificar | Cumplido | Esta sesión: dos subagentes escribieron `API.md` e `INTEGRATIONS.md`/`MONITORING.md` (solo `docs/`); revisados y corregidos antes del commit |
| §2 Visión | Varios sectores sin código distinto | Cumplido | Catálogo de giros en la base (`business_sectors` y `sector_message_templates`, docs/PLANTILLAS-GIRO.md): cada giro trae sus etapas y mensajes como datos; el mismo código para todos |
| §3.1–3 | $0 fijo, sin suscripciones de pago, sin cargos | Cumplido | Supabase Free, Workers Free, GitHub Free (`DEPLOYMENT.md` §5); ningún recurso de pago creado |
| §3.4 | Sin WhatsApp no oficial | Cumplido | No hay integración; diseño solo con Cloud API oficial (`INTEGRATIONS.md` §3) |
| §3.5 | Sin llaves privadas en frontend ni Git | Cumplido | `pnpm check:secrets` "Sin secretos en dist/client (137 archivos)"; `git diff origin/main..main` sin `sb_secret_`/JWT antes del push |
| §3.6 | Sin dependencias innecesarias de proveedores | Cumplido | Contrato `PaymentProvider` (`worker/integrations/payments.ts`) |
| §3.7 | Sin microservicios ni Kubernetes | Cumplido | Un Worker + Supabase (`ARCHITECTURE.md` §2) |
| §3.8 | Sin datos ficticios para aparentar | Cumplido | Seed solo local (`seed.sql`); módulos futuros como "Próximamente" |
| §3.9–10 | Preparado para migrar a pago; límites gratuitos documentados | Cumplido | `ARCHITECTURE.md` §5, `DEPLOYMENT.md` §5, `ROADMAP.md` "Lanzamiento abierto" |
| §4 Stack | React, TS estricto, Vite, Tailwind, shadcn/Radix, Router, Query, RHF, Zod; Workers + Hono; Supabase; pnpm, ESLint, Prettier, Vitest, Playwright | Cumplido | `package.json` (versiones fijas), `tsconfig.*.json` (`strict`) |
| §4 Stack | APIs versionadas | Cumplido | `/api/v1` (`worker/index.ts`); política en `API.md` §6 |
| §4 Stack | GitHub Actions dentro de los límites gratuitos | Corregido hoy | `.github/workflows/pruebas.yml` (un job, sin docs, cancela corridas viejas, 30 min); resultado en GitHub: ver `PROGRESS.md` |
| §4 Stack | Variables por ambiente | Cumplido | `.env.local` (local) vs variables de build de producción (`DEPLOYMENT.md` §2.4); `.env.example` completado hoy |
| §4 Stack | HTTPS obligatorio | Parcial | `http://…workers.dev/` respondía 200: corregido hoy con redirección en la SPA (`src/lib/https.ts`, unitarias). Falta HSTS, que requiere dominio propio (ROADMAP "Lanzamiento abierto" paso 6) |
| §5 Repositorio | Estructura propuesta | Cumplido | `src/`, `worker/`, `supabase/`, `tests/`, `docs/` (`README.md`) |
| §6 Multiempresa | Las 15 entidades | Cumplido | Migraciones `20261117170000…`; pgTAP `001_meta` (todas con RLS) |
| §6 Multiempresa | Políticas separadas por operación | Cumplido | `001_meta` (`policies_are` por tabla) |
| §6 Multiempresa | No confiar en `organization_id`, pertenencia y rol, campos de autorización protegidos, sin metadatos editables, `definer` justificadas | Cumplido | pgTAP `010`, `020`, `030`, `900`, `910`; `SECURITY.md` §3 |
| §6 Multiempresa | Pruebas de acceso cruzado | Cumplido | `900_security_review` (47), E2E `organization-access`, `security-review` |
| §6 Multiempresa | Roles documentados | Cumplido | `CLAUDE.md` (matriz), pantalla Equipo "qué puede hacer cada rol" |
| §7 A Auth | Registro, login, recuperación, verificación, cierre, rutas protegidas, estados, sesiones | Cumplido | E2E `onboarding`, `password-and-links`, `home`. En producción, registro y recuperación cerrados a propósito (piloto, `OPERACION-PILOTO.md`) |
| §7 A Auth | Login que falla por configuración: mensaje claro | Corregido hoy | `src/lib/errors.ts` (`AUTH_CONFIG`); unitarias `errors.test.ts`; E2E `home.spec.ts` con la respuesta real `422 email_provider_disabled` |
| §7 B Onboarding | Crear negocio atómico, owner, dashboard; invitaciones | Cumplido | RPC `create_organization` (pgTAP `050`); invitaciones (`040`, E2E `team`) |
| §7 C Dashboard | Las 7 métricas con datos reales; cotización ≠ venta | Cumplido | pgTAP `140`, integración `dashboard.test.ts` (diferencia 0 contra SQL independiente) |
| §7 D CRM | Crear, editar, consultar, buscar, filtrar, correo/teléfono, notas, duplicados, actividad | Cumplido | pgTAP `090`, `920`; E2E `contacts` |
| §7 E Oportunidades | Embudo por defecto, campos, lista y Kanban, etapa persistida | Cumplido | pgTAP `100`; E2E `leads` (mouse, teclado y celular) |
| §7 F Seguimiento | Tareas, vencimiento, prioridad, estados, responsable, vencidas, alertas; interfaces para automatizar | Cumplido | pgTAP `060`, `120`; E2E `tasks`; `FollowUpChannel` |
| §7 G Configuración | Negocio, usuarios y roles, organización activa, plan, integraciones sin simular | Cumplido | E2E `team`; `integrations-page.tsx` ("Próximamente", sin botones) |
| §7 G Configuración | Preferencias básicas, incluida la zona horaria | Corregido hoy | Configuración → Preferencias (`preferences-page.tsx`); la zona se usa en todas las fechas y en el Inicio (pgTAP `970`, unitarias `preferences.test.ts`, E2E `preferences.spec.ts`) |
| §8 Interfaz | Sidebar, tablas con filtros, vacíos, toasts, skeletons, responsive, componentes reutilizables | Cumplido | `DESIGN.md`; E2E `design`, `layout` (0 px de desborde a 390 px) |
| §8 Interfaz | Accesibilidad y teclado | Corregido (2026-11-18, segunda parte) | Teclado y contraste AA (E2E), y escaneo axe de WCAG 2.x A/AA en 44 pantallas y estados (`accessibility.spec.ts`, proyecto `pilot`): 0 violaciones después de corregir los nombres accesibles del menú lateral |
| §9 Seguridad | Aislamiento, roles, Zod, XSS, credenciales, errores, transacciones, sin datos sensibles en logs | Cumplido | pgTAP (951); sin `dangerouslySetInnerHTML` en `src/`; CSP `script-src 'self'`; S9-3/S9-4 (`SECURITY.md` §8) |
| §9 Seguridad | CORS restringido cuando aplique | Cumplido | Sin CORS: el Worker no responde a otros orígenes (`API.md` §2) |
| §9 Seguridad | Rate limiting donde sea viable | Parcial | Binding implementado y probado (`rate-limit.test.ts`), pero Cloudflare Free no lo aplica (`DEPLOYMENT.md` §4); Auth usa los límites de Supabase. Requiere dominio + WAF o Durable Objects |
| §9 Seguridad | Auditoría de acciones críticas | Cumplido | `audit_logs` y pantalla Bitácora (pgTAP `070`, `130`) |
| §9 Seguridad | Control de operaciones repetidas (doble clic, envíos repetidos) | Corregido hoy | `useSubmitOnce` + `request_id` (migración `20261118200000`); pgTAP `940`, integración `idempotent-creates.test.ts`, E2E `double-submit.spec.ts` (los 5 formularios) |
| §9 Seguridad | Migraciones reproducibles | Cumplido | `supabase db reset`; producción 21 de 21 coinciden; restauración probada (`RESPALDOS.md`) |
| §9 Seguridad | Fallos de red | Cumplido | Reintentos de consultas (`query-client.ts`), mensajes de red, Kanban optimista con reversión |
| §9 Seguridad | CSRF si hay cookies | Fuera del MVP | No hay cookies de sesión (token en `localStorage` + cabecera `Authorization`) |
| §9 Seguridad | Documento de riesgos | Cumplido | `SECURITY.md` §7 |
| §10 Planes | Catálogo de planes y límites configurable | Cumplido | Tabla `plans` con límites; solo `free` por decisión del usuario (2026-11-17) |
| §10 Planes | Interfaz desacoplada Stripe / Mercado Pago | Corregido hoy | `worker/integrations/payments.ts` (`PaymentProvider`, `confirmsActivation`); `tests/integration/worker/payments.test.ts` |
| §10 Planes | Sin pagos marcados como exitosos sin proveedor; sin activar planes desde el navegador | Cumplido | pgTAP `950_plan_activation` (15; mutación detectada) |
| §11 Integraciones | Documentar requisitos, permisos, webhooks, costos y riesgos (WhatsApp, Stripe, Mercado Pago, IA, correo) | Corregido hoy | `docs/INTEGRATIONS.md` (fuentes oficiales consultadas el 2026-11-18; lo no verificado está marcado) |
| §11 Integraciones | Interfaces de código para WhatsApp, IA y correo; implementación | Fuera del MVP | Fase 4 (`ROADMAP.md`); el MVP no requiere WhatsApp ni cobros (§16) |
| §12 Pruebas | Unitarias, integración, E2E de los 7 recorridos, prueba crítica A/B | Cumplido | Vitest 339, pgTAP 951, Playwright 80 (`onboarding`, `contacts`, `leads`, `tasks`, `organization-access`, `security-review`) |
| §13 Documentación | `README.md` | Corregido hoy | `README.md` (instalación, ejecución y comprobación) |
| §13 Documentación | `docs/API.md` al día | Corregido hoy | `docs/API.md` (21 migraciones, 16 RPC, idempotencia, purgas) |
| §13 Documentación | CLAUDE, ARCHITECTURE, DATABASE, SECURITY, DEPLOYMENT, ROADMAP, PROGRESS, `.env.example` | Cumplido | En `docs/`; DATABASE y SECURITY corregidos hoy donde no coincidían con el código |
| §14 Fase 3 | Roles y límites, organizaciones, cuentas, auditoría, recuperación, respaldos | Cumplido | Ver filas anteriores; `RESPALDOS.md` |
| §14 Fase 3 | Monitoreo | Parcial | Workers Logs activo y sin datos personales (`log.test.ts`); UptimeRobot autorizado, pendiente de que el usuario cree la cuenta (`MONITORING.md` §3.6) |
| §14 Fase 3 / LFPDPPP | Retención: papelera y `usage_events` | Corregido hoy | Purga a 30 días y 12 meses con `pg_cron` (pgTAP `960`); aviso en la interfaz y en `/privacidad` |
| §14 Fases 4 y 5 | Integraciones comerciales y automatización | Fuera del MVP | Documentadas en `ROADMAP.md` |
| §14 Fase 6 | Producción comercial | Parcial | Piloto cerrado desplegado; falta "Lanzamiento abierto" (`ROADMAP.md`) |
| §16 Aceptación | Los 13 criterios del MVP | Cumplido | Filas de §6, §7, §12 y §13; escritorio y móvil en E2E |
| ROADMAP sesión 9 (no es del prompt) | Listados < 50 ms con 10,000 filas | Parcial | `scripts/sql/measure-main-lists-10k.sql`: 52–174 ms; el plan gratuito limita a 500 contactos. Plan en `ROADMAP.md` |
