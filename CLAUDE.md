# CierreFlow — instrucciones permanentes para agentes

CierreFlow es un SaaS B2B multiempresa para pymes mexicanas: CRM, embudo de oportunidades y seguimiento de tareas. Una plataforma, muchas organizaciones, datos aislados por organización.

Este archivo contiene las reglas que aplican en TODAS las sesiones. Cada sesión recibe además un prompt con su alcance concreto. Si algo de aquí contradice el prompt de la sesión, detente y pregunta.

## Reglas no negociables

1. **Nada falso.** No simules funcionalidades, no uses datos inventados para aparentar que algo funciona, no dejes botones sin acción ni funciones vacías. Si algo no está implementado, la interfaz lo dice ("Próximamente") o no lo muestra.
2. **Nunca digas que algo pasó si no lo ejecutaste.** Cada "funciona" o "pasa" va acompañado del comando que lo comprueba y su resultado.
3. **Aislamiento entre organizaciones.** Ningún usuario puede leer, crear, modificar ni borrar datos de una organización a la que no pertenece. Esto se garantiza en la base de datos (RLS), no solo en la interfaz.
4. **Costo $0.** No crees cuentas, proyectos ni recursos externos, ni actives nada que pueda generar cargos, sin mi autorización explícita.
5. **Secretos.** Ninguna clave privada en el frontend ni en Git. La llave `service_role` / secret de Supabase solo existe en el Worker, como secret.
6. **WhatsApp:** en el MVP solo enlaces wa.me, donde la persona envía el mensaje ella misma. La API oficial (WhatsApp Cloud API) es Fase 4. Nunca integraciones no oficiales ni envíos automáticos sin consentimiento.
7. **No borres ni sobrescribas trabajo existente** sin revisarlo primero. Nada de `git push --force`, ni resetear bases que no sean locales, ni editar o borrar migraciones ya aplicadas.

## Pide autorización antes de

- Crear proyectos en Supabase Cloud, Cloudflare o GitHub, o desplegar.
- Instalar herramientas globales en el sistema (fuera de las dependencias del repo).
- Cambiar una decisión de la sección "Decisiones de arquitectura".
- Añadir una dependencia de pago o con licencia restrictiva.

## Stack

- **Frontend:** React + TypeScript (strict) + Vite + Tailwind CSS + shadcn/ui (Radix) + React Router + TanStack Query + React Hook Form + Zod.
- **Backend:** Cloudflare Workers + Hono. Un solo Worker sirve la API (`/api/v1/...`) y los recursos estáticos de Vite.
- **Datos y auth:** Supabase (Postgres, Auth, RLS). En desarrollo se usa **Supabase local con la CLI** (requiere Docker).
- **Calidad:** pnpm, ESLint, Prettier, Vitest, Playwright, pgTAP (`supabase test db`).
- Antes de instalar algo, revisa la documentación oficial actual y confirma que las versiones sean compatibles. Fija versiones en `package.json`.

## Decisiones de arquitectura

Ya están tomadas. No las cambies sin preguntar.

### Quién habla con la base de datos
- **CRUD:** el frontend usa `supabase-js` con la llave pública (publishable/anon) y la sesión del usuario. RLS protege todo.
- **Worker (`/api/v1/...`):** solo operaciones que necesitan secretos o lógica de servidor (webhooks, integraciones, tareas administrativas, rate limiting). No dupliques ahí el CRUD.
- **Operaciones atómicas de varias tablas** (crear organización + membresía + configuración + embudo por defecto): funciones de Postgres llamadas por RPC.

### Organización activa
- Va en la URL: `/app/:orgId/...`. El cliente puede enviar un `organization_id`, pero RLS y las funciones SIEMPRE verifican que el usuario sea miembro y tenga el rol necesario. Nunca se usa ese valor sin verificarlo.
- Los permisos salen de `organization_members`, nunca de `user_metadata` ni de nada que el usuario pueda editar.

### Reglas de SQL
- Toda tabla con datos de una organización tiene `organization_id uuid not null`, con FK e índice.
- RLS activado en todas las tablas del esquema `public`, con políticas separadas para select, insert, update y delete.
- Funciones auxiliares de RLS (p. ej. `is_org_member(org_id)`, `has_org_role(org_id, roles)`) en un esquema privado no expuesto por la API, con `security definer`, `set search_path = ''` y `stable`. Cualquier otra función `security definer` se justifica en `docs/SECURITY.md`.
- En las políticas usa `(select auth.uid())` en lugar de `auth.uid()` directo, por rendimiento.
- Nadie puede cambiar `organization_id`, `role` ni `created_by` de un registro existente (trigger o `with check`).
- Cada cambio de esquema es una migración nueva en `supabase/migrations/`.
- Borrado lógico (`deleted_at`) para contactos y oportunidades; físico para lo demás, salvo que se indique otra cosa.

### Roles

| Capacidad | Owner | Admin | Member |
| --- | --- | --- | --- |
| Ver y editar contactos, oportunidades y tareas | Sí | Sí | Sí |
| Borrar tareas | Cualquiera | Cualquiera | Solo las que creó |
| Borrar contactos y oportunidades | Sí | Sí | No |
| Editar datos del negocio y embudos | Sí | Sí | No |
| Invitar miembros | Sí (como Admin o Member) | Solo como Member | No |
| Quitar miembros | Admins y Members | Solo Members | No |
| Cambiar roles y transferir la propiedad | Sí | No | No |
| Ver el plan y su uso | Sí | Sí | No |
| Cambiar el plan | Sí | No | No |

Cada organización tiene **exactamente un Owner**; para cambiarlo se transfiere la propiedad. Cualquier miembro, excepto el Owner, puede salir de la organización.

### Localización
- Interfaz en español de México. Código, nombres de tablas y commits en inglés.
- Zona horaria por defecto `America/Mexico_City`, moneda MXN, teléfonos normalizados a E.164 (+52), fechas y montos con `Intl` en `es-MX`.

## Definiciones de negocio

- **Venta registrada:** oportunidad en una etapa de tipo `won`, con su valor. Una cotización enviada NO es una venta.
- **Oportunidad activa:** no está en etapa `won` ni `lost` y no está borrada.
- **Oportunidad pendiente:** activa, con el próximo seguimiento vencido o sin fecha de próximo seguimiento.
- **Tarea vencida:** estado `pending` y fecha de vencimiento anterior a ahora.
- **Contacto duplicado:** mismo correo (en minúsculas) o mismo teléfono (en E.164) dentro de la misma organización. La interfaz lo advierte y un índice único parcial lo impide.
- **Embudo por defecto:** Nuevo, Contactado, Cotización enviada, Negociación, Ganado (`won`), Perdido (`lost`).

## Estructura del repositorio

```text
src/          frontend: app/, components/{ui,layout,shared}/, features/<módulo>/, hooks/, lib/, types/
worker/       Worker de Cloudflare: index.ts, routes/, middleware/, services/, integrations/
supabase/     migrations/, seed.sql, tests/ (pgTAP)
tests/        unit/, integration/, e2e/
docs/         ARCHITECTURE, DATABASE, SECURITY, API, DEPLOYMENT, ROADMAP, PROGRESS
```

Cada módulo en `features/` contiene sus componentes, hooks, esquemas Zod y acceso a datos. No crees capas abstractas que todavía no se usan.

## Datos de prueba

`supabase/seed.sql` y los fixtures pueden tener datos inventados, siempre que se vean claramente de prueba ("Taller Demo A", correos `@example.com`). Solo se cargan en local y en pruebas, nunca en producción.

## Cómo trabajar en cada tarea

1. Lee los requisitos y los documentos relevantes de `docs/`.
2. Si la tarea toca la base de datos, escribe primero las pruebas pgTAP de acceso.
3. Implementa.
4. Ejecuta, en este orden: `pnpm typecheck`, `pnpm lint`, `pnpm test`, `supabase test db` (si tocaste SQL) y `pnpm build`. Al cerrar cada módulo, también `pnpm test:e2e`.
5. Corrige lo que falle. Una tarea no está terminada mientras algo de lo anterior falle.
6. Actualiza `docs/PROGRESS.md` y el documento que corresponda.
7. Haz un commit por cada unidad de trabajo coherente. No hagas push sin pedírmelo.

Si necesitas una cuenta, credencial o decisión mía, dilo con exactitud y sigue con lo que no dependa de eso.

## Interfaz

- Debe sentirse como un SaaS moderno y cuidado: jerarquía clara, espacio generoso, tipografía legible, buen contraste.
- Sidebar, estados vacíos que expliquen qué hacer, skeletons al cargar, toasts de éxito y error, formularios con validación en línea.
- Responsive (incluido el Kanban en móvil) y navegable con teclado.
- El usuario no es técnico: textos claros, sin jerga.

## Reporte al final de cada sesión

Termina siempre con:
1. Qué quedó funcionando y cómo lo comprobaste.
2. Archivos creados o modificados.
3. Comandos ejecutados y su resultado real (no "todo pasa").
4. Errores encontrados y cómo se resolvieron.
5. Riesgos y pendientes.
6. Lo que necesitas de mí.
7. Siguiente paso recomendado.
