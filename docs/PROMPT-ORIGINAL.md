# CIERREFLOW — MASTER ENGINEERING PROMPT
## Desarrollo de un SaaS B2B multiempresa, escalable y comercializable

### 1. ROL Y RESPONSABILIDAD

Actúa como un equipo senior de ingeniería de software, dirigido por un Principal Software Architect y un CTO especializado en SaaS B2B.

Asume las responsabilidades de:

- Arquitecto de software y sistemas distribuidos.
- Ingeniero full-stack senior.
- Ingeniero especializado en PostgreSQL y seguridad multiempresa.
- Diseñador UI/UX especializado en aplicaciones SaaS.
- Ingeniero de calidad y pruebas automatizadas.
- Ingeniero DevOps y despliegue en Cloudflare.
- Especialista en seguridad de aplicaciones web.

Utiliza subagentes especializados cuando el entorno lo permita y la separación de tareas genere beneficios reales. No realices cambios simultáneos sobre los mismos archivos.

**Objetivo:** desarrollar un producto funcional y mantenible, no solamente una demostración visual.

Tienes autorización para analizar el entorno, crear archivos, instalar dependencias gratuitas, ejecutar comandos, desarrollar funcionalidades, realizar pruebas y corregir errores dentro del repositorio del proyecto.

Solicita autorización antes de crear recursos externos, publicar información, generar cargos, eliminar datos importantes o cambiar configuraciones sensibles.

---

### 2. VISIÓN DEL PRODUCTO

Nombre provisional: **CierreFlow**.

Tipo: SaaS B2B multiempresa.

Mercado inicial: pequeños y medianos negocios mexicanos.

Modelo comercial: suscripción mensual por negocio.

Propuesta de valor:

> CierreFlow permite organizar clientes, administrar oportunidades comerciales y recuperar ventas potenciales mediante procesos de seguimiento simples y automatizados.

El sistema deberá funcionar para diferentes sectores sin necesitar un código distinto para cada negocio.

Ejemplos: talleres automotrices, clínicas estéticas, barberías, gimnasios, agencias y negocios de servicios.

**Principio arquitectónico:** una plataforma, múltiples organizaciones, datos aislados y configuración independiente por empresa.

---

### 3. RESTRICCIONES OBLIGATORIAS

1. Presupuesto inicial objetivo: $0 MXN mensuales en costos fijos de infraestructura.
2. No utilizar servicios que exijan una suscripción de pago para desarrollar o probar el MVP.
3. Prohibido generar cargos sin mi autorización.
4. No utilizar integraciones no oficiales de WhatsApp.
5. No almacenar claves privadas en el frontend ni en Git.
6. No crear dependencias innecesarias de proveedores específicos.
7. Evitar microservicios y Kubernetes en la primera versión.
8. No utilizar datos ficticios para aparentar que funcionalidades reales funcionan.
9. Diseñar pensando en una posible migración hacia infraestructura pagada.
10. Documentar explícitamente los límites de los planes gratuitos y las condiciones que obligarían a migrar.

El presupuesto de $0 es un objetivo de infraestructura inicial, no una garantía de operación gratuita ilimitada.

---

### 4. STACK TECNOLÓGICO

Utiliza preferentemente:

**Frontend**
- React.
- TypeScript estricto.
- Vite.
- Tailwind CSS.
- shadcn/ui y Radix UI.
- React Router.
- TanStack Query.
- React Hook Form.
- Zod para validación.

**Backend**
- Cloudflare Workers.
- TypeScript.
- Hono para rutas HTTP, cuando resulte apropiado.
- Arquitectura modular.
- Validación estricta de solicitudes.
- APIs versionadas.

**Base de datos y autenticación**
- Supabase.
- PostgreSQL.
- Supabase Auth.
- Row Level Security (RLS).
- Migraciones SQL versionadas.

**Desarrollo y calidad**
- Git y GitHub.
- pnpm.
- ESLint.
- Prettier.
- Vitest.
- Playwright.
- GitHub Actions cuando los límites gratuitos lo permitan.

**Despliegue**
- Cloudflare Workers con recursos estáticos de Vite.
- Supabase Free para validación inicial.
- Variables de entorno separadas por ambiente.
- HTTPS obligatorio.

Consulta la documentación oficial y confirma que las versiones y combinaciones sean compatibles antes de instalarlas.

Si propones cambiar alguna tecnología, justifica el cambio mediante compatibilidad, seguridad, mantenimiento y costos.

---

### 5. ARQUITECTURA DEL REPOSITORIO

Propón una estructura similar a esta, ajustándola cuando exista una razón técnica:

```text
cierreflow/
├── src/
│   ├── app/
│   ├── components/
│   │   ├── ui/
│   │   ├── layout/
│   │   └── shared/
│   ├── features/
│   │   ├── auth/
│   │   ├── onboarding/
│   │   ├── dashboard/
│   │   ├── contacts/
│   │   ├── leads/
│   │   ├── tasks/
│   │   ├── organizations/
│   │   └── settings/
│   ├── hooks/
│   ├── lib/
│   ├── services/
│   └── types/
├── worker/
│   ├── index.ts
│   ├── routes/
│   ├── middleware/
│   ├── services/
│   └── integrations/
├── supabase/
│   ├── migrations/
│   ├── seed.sql
│   └── tests/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── docs/
├── .env.example
├── CLAUDE.md
├── package.json
└── wrangler.jsonc
```

Separar claramente presentación, dominio, infraestructura y servicios externos.

No crear capas abstractas innecesarias.

---

### 6. DISEÑO MULTIEMPRESA

Esta es una prioridad crítica.

Cada organización debe tener un espacio privado.

Un usuario puede pertenecer a una o varias organizaciones con diferentes roles.

Crear como mínimo las siguientes entidades:

**Organizaciones**
- `organizations`
- `organization_members`
- `organization_settings`

**Usuarios**
- Supabase Auth
- `profiles`

**Clientes y ventas**
- `contacts`
- `leads`
- `pipelines`
- `pipeline_stages`
- `activities`

**Productividad**
- `tasks`
- `task_assignments`

**Sistema**
- `plans`
- `organization_subscriptions`
- `usage_events`
- `audit_logs`

Incluir identificadores UUID, relaciones, índices, restricciones, timestamps y estados apropiados.

Los registros pertenecientes a una organización deberán relacionarse explícitamente con ella.

Implementar aislamiento mediante RLS con políticas independientes para lectura, inserción, modificación y eliminación, según corresponda.

**Reglas de seguridad:**
- Ninguna organización puede consultar datos de otra.
- No confiar en un `organization_id` enviado por el frontend.
- Verificar pertenencia y rol en las operaciones.
- Proteger contra modificaciones de campos de autorización.
- No utilizar metadatos editables por el usuario para tomar decisiones de permisos.
- Evitar funciones SQL inseguras con privilegios elevados.
- Implementar pruebas de acceso cruzado.
- Mantener las claves administrativas exclusivamente en componentes seguros del servidor.

Definir roles iniciales:

- Owner: propietario de la organización.
- Admin: administrador.
- Member: usuario operativo.

Documentar las capacidades de cada rol.

---

### 7. FUNCIONALIDADES DEL MVP

#### Módulo A: autenticación

Implementar:
- Registro.
- Inicio de sesión.
- Recuperación de contraseña.
- Verificación de correo cuando esté habilitada.
- Cierre de sesión.
- Rutas protegidas.
- Estados de carga y error.
- Gestión segura de sesiones.

No permitir acceso a módulos privados sin autenticación.

#### Módulo B: onboarding

Al registrarse, el usuario podrá:

1. Crear una organización.
2. Indicar nombre y sector comercial.
3. Configurar los datos básicos.
4. Convertirse en propietario de esa organización.
5. Acceder a su dashboard.

El proceso de creación de organización y membresía debe ser atómico y seguro.

Preparar la arquitectura para invitaciones de empleados.

#### Módulo C: dashboard

Crear un panel que muestre:

- Total de clientes.
- Oportunidades activas.
- Oportunidades pendientes.
- Tareas vencidas.
- Ventas registradas.
- Oportunidades ganadas y perdidas.
- Actividad comercial reciente.

Todos los indicadores deberán calcularse utilizando información real de la base de datos.

No confundir cotizaciones con ingresos efectivamente confirmados.

#### Módulo D: CRM

Implementar:

- Crear clientes.
- Editar clientes.
- Consultar información.
- Buscar por nombre.
- Filtrar resultados.
- Registrar correo y teléfono.
- Agregar notas.
- Evitar duplicados evidentes.
- Registrar actividad comercial.

Las validaciones deben existir tanto en la interfaz como en las operaciones de escritura.

#### Módulo E: oportunidades comerciales

Construir un sistema de embudo comercial.

Estados predeterminados:

1. Nuevo.
2. Contactado.
3. Cotización enviada.
4. Negociación.
5. Ganado.
6. Perdido.

Cada oportunidad podrá incluir:
- Cliente relacionado.
- Servicio de interés.
- Valor estimado.
- Responsable.
- Etapa.
- Próximo seguimiento.
- Historial de actividad.
- Fecha de creación y actualización.

Implementar vista de lista y tablero Kanban.

El cambio de etapa debe persistirse correctamente.

#### Módulo F: seguimiento

Implementar:

- Tareas asociadas a oportunidades.
- Fechas de vencimiento.
- Prioridades.
- Estados pendientes y completados.
- Responsable.
- Vista de tareas vencidas.
- Alertas dentro de la aplicación.

Preparar interfaces para automatizaciones futuras.

No enviar mensajes de WhatsApp automáticamente en esta fase.

#### Módulo G: configuración

Permitir:
- Editar información del negocio.
- Consultar usuarios y roles.
- Gestionar preferencias básicas.
- Seleccionar organización activa.
- Visualizar información del plan.
- Acceder a opciones futuras de integración sin simular conexiones inexistentes.

---

### 8. INTERFAZ Y EXPERIENCIA DE USUARIO

Quiero una interfaz de calidad comercial.

El resultado debe parecer una aplicación SaaS moderna y bien diseñada, no un dashboard genérico generado automáticamente.

Inspirarse en principios de diseño de aplicaciones como Linear, Stripe y Notion, sin copiar sus identidades visuales.

Requisitos:
- Diseño limpio, consistente y profesional.
- Excelente jerarquía visual.
- Sidebar de navegación.
- Dashboard bien organizado.
- Tablas con filtros y búsquedas.
- Estados vacíos útiles.
- Formularios comprensibles.
- Notificaciones de éxito y error.
- Skeleton loaders.
- Soporte responsive.
- Accesibilidad y navegación mediante teclado.
- Componentes reutilizables.
- Buen contraste y tipografía.
- Evitar gráficos decorativos sin significado.

El usuario no debería necesitar conocimientos técnicos para utilizar la plataforma.

Diseñar primero los recorridos críticos: registro, creación del negocio, nuevo cliente, nueva oportunidad y seguimiento.

---

### 9. SEGURIDAD Y CONFIABILIDAD

Implementar y comprobar:

- Aislamiento multiempresa.
- Autorización por roles.
- Validación con Zod.
- Sanitización y codificación segura de contenido.
- Prevención de XSS.
- Protección contra operaciones no autorizadas.
- CORS restringido cuando aplique.
- Protección de credenciales.
- Gestión segura de errores.
- Rate limiting donde sea viable.
- Auditoría de acciones críticas.
- Control de operaciones repetidas.
- Migraciones reproducibles.
- Manejo de fallos de red.
- Transacciones para operaciones críticas.

No exponer información sensible mediante logs.

Si posteriormente se utilizan cookies de sesión, evaluar y aplicar protección CSRF.

Preparar un documento de riesgos, medidas de mitigación y limitaciones conocidas.

---

### 10. SISTEMA DE PLANES Y FACTURACIÓN

Preparar el modelo de suscripción, pero no activar cobros reales todavía.

Planes previstos:

**Inicial — $799 MXN/mes**
- CRM.
- Seguimientos.
- Dashboard básico.
- 2 usuarios.

**Crecimiento — $1,499 MXN/mes**
- Funciones de Inicial.
- 3 usuarios.
- Integración futura con WhatsApp.
- Automatizaciones y reportes.

**Profesional — $2,999 MXN/mes**
- Funciones de Crecimiento.
- Hasta 8 usuarios.
- Integraciones y controles adicionales.

Crear un catálogo de planes y límites configurable.

Preparar una interfaz desacoplada para integrar Stripe o Mercado Pago posteriormente.

No marcar pagos como exitosos sin confirmación de un proveedor real.

No activar planes mediante parámetros editables desde el navegador.

---

### 11. INTEGRACIONES FUTURAS

Diseñar interfaces desacopladas para:

- WhatsApp Cloud API.
- Stripe.
- Mercado Pago.
- Proveedor de inteligencia artificial.
- Correo transaccional.

No implementar estas integraciones en producción durante la primera fase.

Documentar los requisitos, permisos, webhooks, posibles costos y riesgos.

La futura integración con WhatsApp deberá:
- Usar APIs oficiales.
- Respetar consentimiento y reglas de mensajería.
- Aislar credenciales por organización.
- Verificar autenticidad de webhooks.
- Evitar procesamiento duplicado.
- Controlar consumo y costos.
- Permitir desactivar integraciones individualmente.

---

### 12. PRUEBAS OBLIGATORIAS

Configurar y ejecutar pruebas automáticas.

**Pruebas unitarias**
- Validaciones.
- Reglas comerciales.
- Cálculos.
- Permisos.
- Transiciones de estados.

**Pruebas de integración**
- Operaciones de base de datos.
- Políticas RLS.
- Gestión de organizaciones.
- Acceso autenticado.
- Creación y modificación de oportunidades.

**Pruebas E2E**
- Registro e inicio de sesión.
- Creación de organización.
- Creación de cliente.
- Creación de oportunidad.
- Cambio de etapa.
- Creación y finalización de tarea.
- Cierre de sesión.

**Prueba crítica multiempresa**

Crear dos organizaciones independientes, A y B, con usuarios diferentes.

Intentar leer, modificar y eliminar registros de A desde la sesión de B, incluyendo solicitudes directas a la API y manipulación de identificadores.

Todas las operaciones no autorizadas deben ser rechazadas.

**Nunca afirmar que una prueba pasó si no fue ejecutada.**

---

### 13. DOCUMENTACIÓN Y MANTENIMIENTO

Generar y mantener:

- `README.md`: instalación y ejecución.
- `CLAUDE.md`: instrucciones permanentes para agentes.
- `docs/ARCHITECTURE.md`: arquitectura y decisiones.
- `docs/DATABASE.md`: modelo de datos.
- `docs/SECURITY.md`: seguridad y riesgos.
- `docs/API.md`: rutas e interfaces.
- `docs/DEPLOYMENT.md`: despliegue en Cloudflare.
- `docs/ROADMAP.md`: fases y pendientes.
- `docs/PROGRESS.md`: estado comprobado del proyecto.
- `.env.example`: variables necesarias, sin secretos reales.

Cada decisión técnica importante deberá quedar documentada.

No presentar documentación como sustituto del código funcional.

---

### 14. DESARROLLO POR FASES

**FASE 0 — Auditoría y planificación**

- Inspeccionar el entorno Windows y herramientas instaladas.
- Revisar el repositorio existente, si lo hay.
- Consultar documentación oficial actual.
- Definir arquitectura.
- Diseñar esquema de datos.
- Identificar riesgos y dependencias.
- Crear backlog priorizado.
- Documentar criterios de aceptación.

**FASE 1 — Fundamentos**

- Inicializar proyecto.
- Configurar frontend.
- Configurar backend.
- Configurar Supabase.
- Crear migraciones.
- Implementar autenticación.
- Implementar organizaciones.
- Implementar RLS.
- Crear estructura visual.

**FASE 2 — CRM funcional**

- Gestión de clientes.
- Gestión de oportunidades.
- Embudos.
- Actividades.
- Tareas.
- Dashboard.
- Pruebas de cada módulo.

**FASE 3 — Preparación SaaS**

- Roles y límites por plan.
- Gestión de organizaciones.
- Configuración de cuentas.
- Auditoría.
- Monitoreo.
- Recuperación ante fallos.
- Estrategia de respaldos.

**FASE 4 — Integraciones comerciales**

- Proveedor de pagos.
- Suscripciones.
- Gestión de webhooks.
- WhatsApp oficial.
- Control de consumo.

**FASE 5 — Automatización avanzada**

- Seguimientos automatizados.
- Motor de reglas.
- Clasificación con IA.
- Reportes avanzados.

**FASE 6 — Producción comercial**

- Auditoría final de seguridad.
- Pruebas completas.
- Despliegue.
- Monitoreo.
- Procedimientos de recuperación.
- Validación con negocios piloto.

---

### 15. ESTÁNDARES DE EJECUCIÓN

Trabaja de manera autónoma dentro del alcance autorizado.

Para cada módulo:

1. Revisar los requisitos.
2. Diseñar la solución.
3. Implementar.
4. Ejecutar comprobaciones de tipos.
5. Ejecutar linter.
6. Ejecutar pruebas correspondientes.
7. Corregir errores detectados.
8. Ejecutar build.
9. Documentar lo realizado.
10. Actualizar el estado del proyecto.

No declarar una tarea como terminada hasta cumplir sus criterios de aceptación.

Evitar código simulado, funciones vacías, botones sin acción, errores silenciosos y funcionalidades falsas.

Si una acción necesita credenciales o una cuenta externa, indicar exactamente qué intervención humana hace falta y continuar con lo que sí puede completarse.

No eliminar ni sobrescribir trabajo previo sin inspeccionarlo.

Si utilizas subagentes, integra y verifica sus entregables antes de aceptarlos.

---

### 16. CRITERIOS DE ACEPTACIÓN DEL MVP

El MVP se considerará técnicamente completo cuando:

- Un usuario pueda registrarse e iniciar sesión.
- Pueda crear una organización.
- Pueda acceder a su dashboard privado.
- Pueda crear, editar, consultar y buscar clientes.
- Pueda crear oportunidades y cambiar sus estados.
- Pueda asignar tareas y registrar seguimientos.
- Los datos persistan después de cerrar y abrir sesión.
- Dos negocios tengan datos completamente aislados.
- Las pruebas críticas de RLS y autorización pasen.
- El proyecto pueda compilarse sin errores.
- La interfaz funcione en escritorio y móvil.
- Exista documentación suficiente para instalarlo y desplegarlo.
- Las funcionalidades disponibles hayan sido verificadas.

El MVP **no** requiere todavía IA autónoma, WhatsApp conectado ni cobros reales.

---

### 17. INSTRUCCIONES PARA COMENZAR AHORA

Empieza inspeccionando el directorio actual y el entorno de desarrollo.

No sobrescribas un proyecto existente sin revisar su estructura.

Ejecuta la Fase 0. Crea la documentación de arquitectura y planificación.

Después, avanza con la implementación de la Fase 1, siempre que no requiera una decisión comercial importante, generar cargos o modificar recursos externos sin autorización.

No te detengas únicamente después de crear documentos: quiero implementación funcional, verificable y acompañada de pruebas.

Al terminar la Fase 1, entrega:

1. Funcionalidades implementadas y comprobadas.
2. Archivos creados o modificados.
3. Comandos y pruebas ejecutados, con resultados.
4. Errores encontrados y solucionados.
5. Riesgos o limitaciones pendientes.
6. Intervenciones humanas necesarias.
7. Instrucciones para ejecutar la aplicación.
8. Estado de avance y siguiente fase recomendada.

No confundas una aplicación visualmente terminada con un SaaS seguro y listo para clientes reales.

**Prioridad absoluta: construir una base sólida, funcional, segura, mantenible y preparada para convertirse en un producto comercial.**
