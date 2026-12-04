# Integraciones futuras

> Estado: **documentación de diseño, salvo §2.7.** El cobro del anticipo con CoDi por el API de pey (§2.7) está implementado y probado en local desde el 2026-12-04, **sin conectar todavía a la cuenta real** (faltan los secretos). Las demás integraciones no están implementadas ni conectadas. En la app, la página "Integraciones" las muestra como "Próximamente", sin botones (`src/features/settings/routes/integrations-page.tsx`).
>
> Fuentes oficiales consultadas el **2026-11-18** (lista completa en §7). **Los precios y límites cambian:** antes de activar cualquier integración se vuelven a consultar y se actualiza este documento. Las cifras que no pude confirmar en una fuente oficial están marcadas como **"sin verificar"**.
>
> Ninguna de estas integraciones se activa sin autorización del usuario: todas requieren crear cuentas externas y algunas generan cargos (reglas 4 y 6 de `CLAUDE.md`).

## 0. Resumen

| Integración | Para qué en CierreFlow | Quién paga el consumo | Credencial y dónde vive | Webhook propuesto |
| --- | --- | --- | --- | --- |
| WhatsApp Cloud API (Meta) | Enviar y recibir mensajes desde la ficha del contacto | Cada negocio, en su propia cuenta de Meta (§3.5) | App Secret de CierreFlow: secret del Worker. Token de cada negocio: **cifrado en la base, por organización** | `POST /api/v1/webhooks/whatsapp` (+ `GET` de verificación) |
| Stripe | Cobrar los planes de CierreFlow | CierreFlow (comisiones) | Llave secreta y secreto del webhook: secrets del Worker | `POST /api/v1/webhooks/stripe` |
| Mercado Pago | Cobrar los planes de CierreFlow | CierreFlow (comisiones) | Access Token y secreto del webhook: secrets del Worker | `POST /api/v1/webhooks/mercadopago` |
| Proveedor de IA (p. ej. Claude API de Anthropic) | Resúmenes, borradores y sugerencias que el usuario revisa | CierreFlow (por token) | Llave de API: secret del Worker | No necesita |
| Correo transaccional (Resend) | Correos de Auth y avisos de la app | CierreFlow | Llave de API: secret del Worker y, para Auth, en la configuración SMTP de Supabase | `POST /api/v1/webhooks/resend` |

Para los pagos se elegirá **un** proveedor al principio (Stripe **o** Mercado Pago). Los dos quedan documentados porque el prompt maestro pide una interfaz que permita cualquiera de ellos (§2).

## 1. Reglas comunes a todas las integraciones

### 1.1 Credenciales

- **Ninguna llave privada en el frontend ni en Git** (regla 5). Las de CierreFlow se guardan como secrets del Worker (`pnpm exec wrangler secret put NOMBRE`, pegando el valor en la terminal del usuario) y, en local, en `.dev.vars`. Nunca en `VITE_*`, en `wrangler.jsonc` ni en el chat.
- **Credenciales de cada negocio** (hoy solo WhatsApp): se guardan **cifradas** en la base, una fila por organización. Propuesta:
  - tabla `organization_integrations` (`organization_id`, `provider`, `enabled`, `status`, identificadores externos no secretos, `encrypted_credentials`, `key_version`, `created_by`, fechas);
  - cifrado en el Worker con WebCrypto (AES-256-GCM, IV aleatorio por registro) y una llave maestra `INTEGRATIONS_ENCRYPTION_KEY` que solo existe como secret del Worker;
  - `organization_id` y `provider` como datos asociados (AAD) del cifrado: un texto cifrado copiado a otra organización no se puede descifrar;
  - **ningún rol de la API puede leer la columna cifrada** (privilegios por columna, como el resto del esquema). Owner y Admin ven solo el estado ("Conectado", "Desactivado", "Error"); solo el Worker, con la llave secreta de Supabase y después de verificar el rol, lee y descifra;
  - `key_version` permite rotar la llave maestra.

  Alternativa a evaluar al implementar: Supabase Vault. La decisión se documenta en `SECURITY.md`.
- Cada llave con el **mínimo permiso** que ofrezca el proveedor (llaves restringidas, permisos de solo envío, etc.).

### 1.2 Webhooks

Todos entran por el Worker, en `POST /api/v1/webhooks/<proveedor>`, y siguen el mismo camino:

1. **Leer el cuerpo crudo** (`await c.req.text()`) antes de interpretarlo. Las firmas se calculan sobre los bytes exactos: si se convierte a JSON y de vuelta a texto, la verificación falla (lo advierten Stripe y Resend).
2. **Rechazar cuerpos grandes** (p. ej. más de 256 KB) antes de calcular nada.
3. **Verificar la firma** con el secreto del proveedor y una comparación de tiempo constante. Si no es válida, responder `401` sin procesar ni registrar el contenido. El método de cada proveedor está en su sección.
4. **Rechazar firmas viejas** cuando el proveedor firma una marca de tiempo (Stripe, Resend): evita que se reenvíe un mensaje capturado.
5. **Deduplicar** con el identificador del evento que da el proveedor (ver la tabla siguiente).
6. **Procesar de forma idempotente**: el estado final se copia del objeto del proveedor ("la suscripción está activa hasta X"); nunca se suma ni se alterna. Así, aunque un evento llegue dos veces o en desorden, el resultado es el mismo.
7. Responder `2xx` rápido. Si el procesamiento falla, responder `5xx` para que el proveedor reintente, y dejar el evento marcado como `failed` para que el reintento lo vuelva a intentar.

Estas rutas **no** llevan el middleware de JWT (el proveedor no tiene sesión de usuario): su única autenticación es la firma.

**Tabla de deduplicación (propuesta, se crea con su migración y sus pruebas pgTAP cuando exista el primer webhook):**

```sql
create table public.webhook_events (
  id           bigint generated always as identity primary key,
  provider     text not null check (provider in ('stripe','mercadopago','whatsapp','resend')),
  event_id     text not null check (char_length(event_id) <= 200),
  event_type   text not null check (char_length(event_type) <= 100),
  organization_id uuid null references public.organizations (id) on delete set null,
  status       text not null default 'received' check (status in ('received','processed','failed','ignored')),
  attempts     integer not null default 1,
  received_at  timestamptz not null default now(),
  processed_at timestamptz null,
  unique (provider, event_id)
);
-- RLS activada, sin políticas para anon ni authenticated y sin GRANT: solo el Worker (llave secreta) la usa.
```

- El Worker inserta con `on conflict (provider, event_id) do nothing`. Si no insertó nada y el evento ya estaba `processed`, responde `200` sin volver a procesarlo.
- **No se guarda el cuerpo completo** (lleva datos personales): solo el identificador, el tipo y el estado. Purga programada (p. ej. 90 días) con `pg_cron`, como la bitácora.
- `organization_id` es nulo mientras no se sabe a qué negocio pertenece el evento. Es una excepción a la regla "`organization_id not null`" de `CLAUDE.md`, así que **se documenta y se pregunta al usuario antes de crearla**.

| Proveedor | Identificador para deduplicar | Reintentos del proveedor (según su documentación) |
| --- | --- | --- |
| WhatsApp (Meta) | `id` de cada mensaje (`wamid…`) en `messages[]`, y `id` + `status` en `statuses[]`. Un webhook puede traer varios: se deduplica cada elemento | Reintenta con frecuencia decreciente **hasta 7 días** si la respuesta no es `200`; puede generar notificaciones duplicadas |
| Stripe | `event.id` (`evt_…`). Stripe avisa que a veces crea **dos eventos distintos** para lo mismo: se protege con el paso 6 (idempotencia por `data.object.id`) | Hasta **3 días** con retroceso exponencial (modo activo). El orden de los eventos no está garantizado |
| Mercado Pago | `id` de la notificación (cuerpo) junto con `action`; además, el pago se aplica de forma idempotente por su `data.id`. **Confirmar con una notificación real de prueba** | Espera **22 s** la respuesta `200`/`201`; reintenta **cada 15 min** y, después del tercer intento, con intervalos más largos |
| Resend (Svix) | Cabecera `svix-id` | **Sin verificar**: la página de Resend no da el calendario de reintentos |

### 1.3 Encender y apagar cada integración

Tres interruptores independientes, del más general al más particular:

1. **Global, por proveedor**: una variable del Worker (`INTEGRATION_WHATSAPP_ENABLED`, `INTEGRATION_PAYMENTS_ENABLED`, etc.) en `wrangler.jsonc`. En `false`, la ruta del webhook responde `200` sin procesar (para que el proveedor no reintente durante días) y las rutas de envío responden `503` con un mensaje en español. Sirve para cortar una integración en minutos si algo sale mal.
2. **Por organización**: `organization_integrations.enabled`. Owner o Admin la desactiva desde Configuración → Integraciones (propuesta: solo el Owner conecta y desconecta WhatsApp, porque genera cargos en su cuenta de Meta; decisión pendiente del usuario).
3. **Por plan**: el catálogo `plans` dice qué integraciones incluye cada plan (WhatsApp desde "Crecimiento", según `PROMPT-ORIGINAL.md` §10). Se verifica en el servidor, nunca solo en la interfaz.

### 1.4 Consumo y costos

- Cada acción con costo (mensaje de WhatsApp enviado, llamada a la IA, correo) se registra en `usage_events` con un tipo nuevo (requiere migración: hoy el `check` solo admite 5 tipos).
- **Tope mensual por organización**, según su plan. El Worker lo revisa **antes** de llamar al proveedor; al alcanzarlo, no envía y la interfaz explica por qué.
- Tope global de seguridad por proveedor (por día) en el Worker, para cortar un bucle o un abuso aunque los topes por organización fallen.
- Alertas de gasto en el panel de cada proveedor, cuando las ofrezca.

### 1.5 Datos personales (LFPDPPP)

- Cada proveedor que recibe datos de contactos (Meta, el proveedor de IA, el de correo) actúa como encargado del tratamiento. **El aviso de privacidad debe mencionarlo antes de activar la integración**, y la revisión legal ya pendiente (`ROADMAP.md`) debe cubrirlo.
- Se envía solo lo necesario para la tarea. Nada de datos personales en los logs (mismo criterio que la corrección S9-4 de `SECURITY.md`).
- Los derechos ARCO (`OPERACION-PILOTO.md` §7) incluyen lo que se haya guardado de cada integración (mensajes, por ejemplo).

### 1.6 Requisitos del Worker antes del primer webhook

- **Rate limiting real** (resuelto en el código el 2026-12-04): Durable Object en todo `/api/*`; los webhooks tienen su propio conteo de 600 por minuto por IP para no bloquear las ráfagas de los proveedores (`ARCHITECTURE.md` §5.3).
- **Llave secreta de Supabase en el Worker** (`SUPABASE_SECRET_KEY`), solo cuando la primera ruta la necesite (`DEPLOYMENT.md` §6).
- **10 ms de CPU por petición** en Workers Free (`ARCHITECTURE.md` §5.1): verificar un HMAC con WebCrypto cabe; procesar lotes grandes no. Si un webhook necesita más, se pasa a Workers Paid (desde 5 USD/mes) con autorización.
- Pruebas de integración (Vitest + workerd) para cada webhook: firma válida, firma inválida, firma vieja, evento duplicado y evento desconocido.

## 2. Pagos y planes (Stripe o Mercado Pago)

### 2.1 Reglas del prompt maestro

- **"No marcar pagos como exitosos sin confirmación de un proveedor real."** La página a la que vuelve el navegador después de pagar (`success_url`) **no activa nada**: solo muestra "Estamos confirmando tu pago". El plan cambia únicamente cuando llega un **webhook con firma válida** y el Worker comprueba con la API del proveedor que el pago o la suscripción existe, está aprobado y coincide en monto, moneda y organización.
- **"No activar planes mediante parámetros editables desde el navegador."**
  - El navegador solo envía el **código** del plan que quiere (`crecimiento`). El precio lo toma el Worker de la tabla `plans`. Nunca se acepta un monto, un estado ni un `organization_id` sin verificar.
  - `organization_subscriptions` ya está protegida en la base: **nadie** puede escribir en ella por la API (`SECURITY.md` §4, prueba pgTAP 29). Solo la llave secreta, que únicamente tiene el Worker, puede cambiarla.
  - Solo el **Owner** puede iniciar un cambio de plan (tabla de roles de `CLAUDE.md`). El Worker lo verifica consultando `organization_members` con el JWT del usuario antes de crear el cobro.
- **Nunca tocamos datos de tarjetas.** Se usa la página de pago alojada por el proveedor (Stripe Checkout o Mercado Pago Checkout Pro): el cliente paga en el sitio del proveedor y la tarjeta nunca pasa por CierreFlow. Así el alcance de PCI DSS queda en el mínimo. Tampoco se cargan scripts de pago en la app: la CSP (`script-src 'self'`) no cambia.

### 2.2 Flujo propuesto

```mermaid
sequenceDiagram
  participant N as Navegador (Owner)
  participant W as Worker /api/v1
  participant P as Proveedor de pagos
  participant DB as Supabase
  N->>W: POST /api/v1/billing/checkout {plan: "crecimiento"} + JWT
  W->>DB: ¿es Owner de esta organización? (JWT, RLS)
  W->>DB: precio del plan (tabla plans)
  W->>P: crear checkout alojado (monto del servidor, metadata organization_id)
  P-->>W: URL de pago
  W-->>N: redirigir a la URL del proveedor
  N->>P: paga en el sitio del proveedor
  P-->>N: vuelve a /app/:orgId/configuracion/plan?estado=pendiente (no activa nada)
  P->>W: POST /api/v1/webhooks/<proveedor> (firmado)
  W->>W: verificar firma + deduplicar
  W->>P: consultar el pago o la suscripción (fuente de verdad)
  W->>DB: actualizar organization_subscriptions (llave secreta)
```

- Pagos rechazados, reembolsos y contracargos llegan por el mismo webhook y pasan la suscripción a `past_due` o `canceled`.
- `organization_subscriptions.provider` hoy solo admite `'manual'`: se amplía con una migración nueva (`'stripe'` o `'mercadopago'`).
- Pendiente del usuario (`ROADMAP.md`): si los precios incluyen IVA, facturación (CFDI) y política de cancelación.

### 2.3 Contrato desacoplado: `PaymentProvider`

La interfaz TypeScript `PaymentProvider` vive en `worker/integrations/payments.ts`. **Hoy no tiene ninguna implementación**: es el contrato que deberán cumplir Stripe o Mercado Pago, para que el resto del Worker no dependa de un proveedor concreto.

- `createCheckout(request)`: recibe la organización, el código del plan, el precio **leído por el servidor** de `plans.price_monthly` (en centavos MXN), las URL de regreso y una llave de idempotencia; devuelve la URL de la página de pago alojada y la referencia del proveedor. No activa nada.
- `verifyWebhook(request)`: recibe la petición cruda, verifica la firma (tiempo constante, tolerancia de la marca de tiempo) y devuelve un `NormalizedPaymentEvent` (proveedor, `eventId`, tipo —`payment_succeeded`, `subscription_renewed`, `payment_failed`, `subscription_canceled`, `refunded`, `dispute_opened`—, referencia, organización, plan, monto, fecha). Si la firma no es válida lanza `WebhookVerificationError`. El resto del código solo conoce el evento normalizado.
- `lookupPayment(providerReference)`: consulta el pago o la suscripción directamente en el proveedor, con la llave secreta.
- `cancelSubscription(providerReference)`: para cuando exista "Cambiar plan".
- `confirmsActivation(event, lookup, expected)` (función pura, ya probada en `tests/integration/worker/payments.test.ts`): devuelve `true` **solo** si el evento verificado y la consulta al proveedor dicen "pagado" y coinciden entre sí y con lo que el servidor espera cobrar (negocio, plan, monto, moneda, referencia y proveedor). Es la regla "no marcar pagos como exitosos sin confirmación de un proveedor real".

Que hoy ningún plan se puede activar desde el navegador lo comprueba `supabase/tests/database/950_plan_activation.test.sql`: `organization_subscriptions` y `plans` no tienen privilegios de escritura para `anon` ni `authenticated`, y de las funciones que la API puede ejecutar solo `create_organization` escribe la suscripción (siempre con el plan gratuito).

Las implementaciones irán en `worker/integrations/stripe.ts` o `worker/integrations/mercadopago.ts`, y las rutas en `worker/routes/`.

### 2.4 Stripe

**Qué haría:** cobrar la suscripción mensual de cada negocio con Stripe Checkout y Stripe Billing, y avisar de renovaciones, fallos y cancelaciones.

**Requisitos** (página oficial de Stripe para cuentas de México):
- Cuenta de Stripe de CierreFlow (persona física con actividad empresarial o persona moral).
- **RFC**: el nombre legal debe coincidir exactamente con el del RFC; el RFC personal del representante es obligatorio.
- **Cuenta bancaria en México en MXN, identificada con su CLABE.**
- Domicilio en México, teléfono de soporte, descripción del negocio y un sitio web (sirve un perfil de redes sociales si no hay sitio).
- Datos de quien tenga más del 25 % o control significativo.
- HTTPS en el webhook (obligatorio en modo activo). `*.workers.dev` ya lo tiene.

**Credenciales:** llave secreta (de preferencia una llave restringida solo con los permisos de Checkout, suscripciones y eventos) como `STRIPE_SECRET_KEY`, y el secreto del webhook (`whsec_…`) como `STRIPE_WEBHOOK_SECRET`. Ambos solo como secrets del Worker. En pruebas se usan las llaves del modo de prueba, nunca las reales.

**Webhook:** `POST /api/v1/webhooks/stripe`.
- Cabecera `Stripe-Signature`, con la forma `t=<marca de tiempo>,v1=<firma>[,v1=…]`.
- Firma: HMAC-SHA256, con el secreto del webhook, de `"<t>.<cuerpo crudo>"`. Se compara en tiempo constante con **cada** `v1` (puede haber varias mientras se rota el secreto, hasta 7 días). Se ignoran los demás esquemas (`v0` y las entradas de depuración `secret`, `destination`, `payload`, que no están firmadas).
- **Tolerancia de la marca de tiempo:** las librerías de Stripe usan **5 minutos** por defecto. Nunca 0, que desactiva la comprobación.
- Cada reintento trae una firma y una marca de tiempo nuevas.
- Eventos mínimos: `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.dispute.created`.

**Costos** (página oficial de precios de Stripe México, 2026-11-18; las comisiones **no incluyen IVA**):

| Concepto | Tarifa publicada |
| --- | --- |
| Tarjetas nacionales | 3.6 % + MXN 3.00 por cobro exitoso |
| Tarjetas internacionales | + 0.5 % adicional |
| Conversión de moneda | + 2 % cuando aplica |
| Métodos bancarios y otros | 4 % + MXN 3.00 |
| Stripe Billing (suscripciones) | 0.7 % del volumen de Billing |
| Disputas | MXN 150.00 por disputa recibida |
| OXXO y SPEI por separado | La página no los desglosa (**sin verificar**) |

**Riesgos:** suspensión o retención de fondos si Stripe considera alto el riesgo de la cuenta; contracargos; dependencia de Stripe (el contrato `PaymentProvider` permite cambiar); si se usara Stripe.js incrustado habría que ampliar la CSP y el alcance de PCI, por eso se usa la página alojada.

### 2.5 Mercado Pago (México)

**Qué haría:** lo mismo que Stripe, con Checkout Pro (página de pago alojada por Mercado Pago). Ventaja local: efectivo y SPEI, y una marca conocida por pymes mexicanas.

**Requisitos:**
- Cuenta de Mercado Pago de CierreFlow y una aplicación en "Tus integraciones" del panel de desarrolladores.
- Credenciales de producción. Los datos fiscales que pide Mercado Pago para activarlas **no se verificaron** en esta revisión: confirmarlos al crear la cuenta.
- Cobro recurrente: Mercado Pago ofrece suscripciones, pero **sus condiciones y comisiones no se verificaron** en esta revisión. Alternativa: cobro mensual con Checkout Pro y renovación manual.

**Credenciales:** Access Token de producción como `MERCADOPAGO_ACCESS_TOKEN` y la clave secreta de la notificación como `MERCADOPAGO_WEBHOOK_SECRET` (se genera en Tus integraciones → la aplicación → Webhooks → Configurar notificación; "Restablecer" crea una nueva). La llave pública solo haría falta con un formulario incrustado, que no usaremos.

**Webhook:** `POST /api/v1/webhooks/mercadopago`.
- Cabecera `x-signature` con la forma `ts=<marca de tiempo>,v1=<firma en hex>`; cabecera `x-request-id`; el id del recurso llega en el parámetro de la URL `data.id`.
- Firma: HMAC-SHA256 en hexadecimal, con la clave secreta, del manifiesto `id:<data.id>;request-id:<x-request-id>;ts:<ts>;` (si falta un valor, ese par se omite). Se compara en tiempo constante con `v1`. **La página oficial consultada solo muestra las llamadas al validador de los SDK oficiales; la plantilla del manifiesto se tomó de la documentación de Mercado Pago citada en resultados de búsqueda y debe confirmarse con una notificación de prueba antes de implementarla.** La documentación no indica una tolerancia para `ts`: se fijará una propia, comprobando que los reintentos no la rompan.
- **La notificación no trae el detalle del pago**: solo `id`, `type`, `action`, `date_created` y `data.id`. El Worker siempre consulta `GET /v1/payments/{id}` (o el recurso que corresponda) con el Access Token y decide con esa respuesta. Esto cumple de forma natural la regla de "confirmación de un proveedor real".
- Responder `200` o `201` en menos de 22 s.

**Costos** (página oficial de Checkout de Mercado Pago México, 2026-11-18; **más IVA**):

| Cuándo recibes el dinero | Comisión |
| --- | --- |
| Al instante | 3.49 % + IVA |
| En 14 días | 3.19 % + IVA |
| En 30 días | 2.95 % + IVA |
| Pagos en efectivo | 3.79 % + IVA |
| Transferencia SPEI | 3.49 % + IVA |
| Cargo fijo | "A las comisiones se suma $ 4.00 por venta" (la página de Link de pago dice "$ 4.00 + IVA") |
| Costo mensual de Checkout Pro | "Sin costo mensual" |

La página no separa Checkout Pro de Checkout API ni publica la comisión de meses sin intereses.

**Riesgos:** retención de fondos en cuentas nuevas; contracargos; la firma depende de un manifiesto poco documentado (por eso, pruebas con notificaciones reales de prueba); dependencia del proveedor.

### 2.6 Comparación de costo por cobro (estimación)

Cálculo propio con las tarifas anteriores, **asumiendo IVA de 16 % sobre las comisiones**, tarjeta nacional y sin promociones. Es una estimación, no una cotización.

| Plan (MXN/mes) | Stripe (3.6 % + $3 + Billing 0.7 %) + IVA | Mercado Pago a 30 días (2.95 % + $4) + IVA | Mercado Pago al instante (3.49 % + $4) + IVA |
| --- | --- | --- | --- |
| Inicial, $799 | ≈ $43.33 (5.4 %) | ≈ $31.98 (4.0 %) | ≈ $36.99 (4.6 %) |
| Crecimiento, $1,499 | ≈ $78.25 (5.2 %) | ≈ $55.94 (3.7 %) | ≈ $65.33 (4.4 %) |
| Profesional, $2,999 | ≈ $153.07 (5.1 %) | ≈ $107.27 (3.6 %) | ≈ $126.05 (4.2 %) |

Si el cobro recurrente de Mercado Pago tiene otra comisión, esta tabla cambia (sin verificar).

### 2.7 Cobro del anticipo con CoDi (pey) — implementado, sin conectar (2026-12-04)

No es el cobro de la suscripción de CierreFlow (§2.1–2.6) ni usa `PaymentProvider`: aquí **el negocio le cobra a su cliente** el anticipo de una oportunidad, y el dinero va directo a la cuenta del negocio. CierreFlow nunca lo toca; solo pide el cobro y registra lo que confirma el banco. Hecho para el Hackatón México 2026 (regla 6.2: generar un cobro CoDi por el API de pey y reaccionar a su resultado).

**Fuente:** https://docs.pey.mx (OpenAPI `2026-10-20`), leída el 2026-12-04. Volver a leerla antes de cambiar algo.

| Tema | Lo que dice pey | Qué hace CierreFlow |
| --- | --- | --- |
| Ambiente | Solo producción (`https://api.pey.mx`), sin ambiente de pruebas; recomienda probar con $0.01 | Tope por cobro configurable, $0.01 por omisión. Las pruebas usan un doble local, nunca el API real |
| Autenticación | `Authorization: Bearer <API key>` | `PEY_API_KEY`, secret del Worker |
| Push | `POST /codi/pn`: `amount` (> 0, ≤ 1,000,000), `phoneNumber` (10 dígitos), `concept`, `expiration` (≥ 360 s), `metadata`. Responde `transactionId`, `codiId` | Monto de la base, celular del contacto (+52), vigencia de 600 s |
| QR | `POST /codi/qr` (responde `201`): `amount`, `concept` (≤ 40), `expiration`, `generateImage`, `metadata`. Responde `id`, `qrString`, `qrImage` | Pide la imagen (`generateImage: true`) y la muestra. Un QR se puede pagar más de una vez: cada pago se registra, la oportunidad solo se mueve con el primero |
| Avisos | Standard Webhooks; un webhook por API key; `webhook-id` es la llave de idempotencia. Eventos `codi.pn.payment_received` y `codi.qr.payment_received` | `POST /api/v1/webhooks/pey` (§1.2 completo). `PEY_WEBHOOK_SECRET`, secret del Worker |
| Lo que **no** documenta | Tolerancia de la marca de tiempo, calendario de reintentos, códigos que espera, eventos de rechazo o vencimiento, llaves de idempotencia del API, y si el `transactionId` del push es el mismo del aviso | 5 minutos de tolerancia (recomendación del estándar); vencimiento por tiempo propio (`pg_cron`); el aviso se liga por `metadata`, no por `transactionId` |

**Flujo:**

```mermaid
sequenceDiagram
  participant N as Navegador (miembro)
  participant DB as Supabase
  participant W as Worker /api/v1
  participant P as pey
  N->>DB: insert payment_requests (borrador: método y monto) — RLS
  N->>W: POST …/payment-requests/:id/send + JWT
  W->>DB: ¿miembro? leer borrador, oportunidad y celular (JWT, RLS)
  W->>DB: reclamar borrador → sending (llave secreta)
  W->>P: POST /codi/pn o /codi/qr (monto de la base, metadata con ids)
  W->>DB: pending + referencia (o failed)
  N->>DB: sondeo del estado cada 3 s
  P->>W: POST /api/v1/webhooks/pey (firmado)
  W->>W: cuerpo crudo, firma, marca de tiempo
  W->>DB: apply_pey_payment (una vez): pago, actividad, etapa
```

**Liga pública de la cotización (2026-12-04).** El negocio genera en la ficha una liga con el anticipo (`quote_links`); el cliente la abre sin cuenta (`/cotizacion#<token>`) y paga con una solicitud a su celular registrado o con QR. El cobro sigue el mismo camino (`worker/services/charges.ts`, mismos frenos y tope) y queda ligado a la liga (`payment_requests.quote_link_id`). Detalle: `DATABASE.md` §3.24 y `SECURITY.md` §4.

**Reglas comunes de §1 y cómo se cumplen:** cuerpo crudo, límite de 256 KB, firma en tiempo constante, tolerancia de marca de tiempo, deduplicación por `webhook-id` y por transacción, proceso idempotente, `5xx` si la base falla (nada queda a medias: una sola transacción). Interruptor global `PEY_CHARGES_ENABLED`: a diferencia de §1.3, **pausa solo los cobros nuevos**; los avisos se siguen procesando, porque un pago ya en camino es dinero real del negocio.

**Cada negocio cobra en su propia cuenta (regla 7 del hackatón).** pey permite registrar la cuenta de cada negocio (`POST /bank-account`, hasta 5 días hábiles para quedar `ACTIVE`) y mandar su `bankAccountId` en cada cobro. **Eso todavía no está implementado.** Mientras tanto pey deposita en la cuenta ligada a la API key, así que solo pueden cobrar los negocios listados en `PEY_ALLOWED_ORG_IDS` (vacío por omisión): ahí solo debe ir el negocio dueño de esa cuenta.

**Datos personales (§1.5):** al cobrar por push se envía a pey el celular del pagador (10 dígitos), el monto y un concepto con el nombre del servicio; pey lo pasa a Banxico/CoDi. **Antes de activar en producción el aviso de privacidad debe nombrar a pey como encargado** (pendiente del usuario; el texto legal no se tocó). CierreFlow no guarda ese teléfono en las tablas de pagos ni la CLABE del pagador que viene en el aviso.

**Para el primer cobro real:** secrets `PEY_API_KEY`, `PEY_WEBHOOK_SECRET` y `SUPABASE_SECRET_KEY`; en el portal de pey, el webhook `https://<dominio de producción>/api/v1/webhooks/pey`; migración `20261204100000` aplicada; y en `wrangler.jsonc`, `PEY_CHARGES_ENABLED: "true"` y el id del negocio en `PEY_ALLOWED_ORG_IDS`. Pasos en `DEPLOYMENT.md` §6.

**Riesgos:** el límite de peticiones del Worker (Durable Object, §1.6) ya se comprobó en producción, pero el webhook todavía no recibe avisos reales; sin evento de rechazo, un cobro rechazado por el cliente solo se ve como vencido; el tope de CoDi por operación no está confirmado; pey es un proveedor único.

## 3. WhatsApp Cloud API (Meta)

> **Lo que ya existe sin esta integración (2026-11-18):** desde un contacto, una oportunidad, el tablero o Seguimientos, CierreFlow abre WhatsApp con un enlace oficial `https://wa.me/<número>?text=<mensaje>` ("click to chat"), con el mensaje armado a partir de una plantilla del negocio. La persona lo envía desde su propio WhatsApp; CierreFlow no envía nada ni puede confirmar el envío, así que pregunta "¿Enviaste el mensaje?" y solo si dice que sí guarda una actividad marcada como registrada por ella (`SECURITY.md` §4). No hay API, ni webhook, ni costo. Esta sección describe la integración con la API oficial, que sigue **sin implementarse**.

> **La API no se implementa en el MVP** (regla 6 de `CLAUDE.md`: en el MVP solo enlaces `wa.me`; la API oficial es Fase 4). Solo la API oficial de Meta. Nada de librerías que automatizan WhatsApp Web ni de servicios no oficiales, ni envíos automáticos sin consentimiento.

### 3.1 Qué haría

- Desde la ficha de un contacto u oportunidad: enviar un mensaje (plantilla aprobada o, dentro de la ventana de 24 h, texto libre) y ver las respuestas en el historial.
- Recordatorios de seguimiento enviados por WhatsApp **solo si el usuario los programa** y el contacto dio su consentimiento. Nada de envíos automáticos masivos (el prompt maestro prohíbe enviar WhatsApp automáticamente en esta fase).
- Un canal nuevo en `src/features/follow-ups/channels.ts` (hoy solo existe `in_app`), cuando exista de verdad.

### 3.2 Modelo: cada negocio conecta su propio número

CierreFlow funcionaría como **Tech Provider** de Meta, con **Embedded Signup**:

1. El Owner abre "Conectar WhatsApp" en CierreFlow.
2. Inicia sesión con Facebook o con su cuenta empresarial de Meta y acepta los términos.
3. Elige o crea su portafolio comercial y su cuenta de WhatsApp.
4. Registra y verifica el número del negocio y escribe su nombre visible (*display name*).
5. Le da acceso a la app de CierreFlow.
6. Meta devuelve al navegador `waba_id`, `phone_number_id` y un **código canjeable**. El navegador se lo pasa al Worker, que lo cambia **de servidor a servidor** por el token de negocio (*business token*) de ese cliente y lo guarda cifrado (§1.1).

Así, cada negocio tiene su número, su cuenta y sus credenciales, aislados de los demás, y Meta le cobra a él (§3.5).

### 3.3 Requisitos

**De CierreFlow (una sola vez):**
- Cuenta de desarrollador de Meta, portafolio comercial de CierreFlow y una app de Meta.
- Aceptar los términos de Tech Provider.
- **App Review con acceso avanzado** a los permisos `whatsapp_business_management` (cuenta y plantillas) y `whatsapp_business_messaging` (número, envío y recepción). Sin ese acceso no se puede dar de alta a ningún cliente.
- **Verificación del negocio** de CierreFlow ante Meta: según la documentación de Embedded Signup, sube el límite de altas de **10 a 200 cuentas de WhatsApp nuevas por cada 7 días**.
- Probablemente una URL de aviso de privacidad pública y un dominio propio para la revisión de la app (**sin verificar**; la app ya tiene `/privacidad`).

**De cada negocio cliente:**
- Cuenta de Facebook o cuenta empresarial de Meta y un portafolio comercial.
- Un número de teléfono que pueda verificar.
- Un nombre visible que Meta acepte.
- **Un método de pago en su cuenta de mensajería de WhatsApp** (la documentación lo exige a los clientes de un Tech Provider antes de enviar mensajes).

### 3.4 Webhook

`/api/v1/webhooks/whatsapp`, uno solo para todos los negocios (la app de CierreFlow es una):

- **Verificación de la suscripción:** Meta hace un `GET` con `hub.mode=subscribe`, `hub.verify_token` y `hub.challenge`. Si `hub.verify_token` coincide con `WHATSAPP_VERIFY_TOKEN` (secret del Worker), se responde con el valor de `hub.challenge`.
- **Autenticidad:** cada notificación trae `X-Hub-Signature-256: sha256=<firma>`. Se calcula el HMAC-SHA256 del **cuerpo crudo** con el **App Secret** de la app (`WHATSAPP_APP_SECRET`, secret del Worker) y se compara en tiempo constante. La página de Meta lo describe como "una firma SHA256 generada con el App Secret": confirmar el cálculo con una notificación de prueba. Opcional: mTLS, que Meta ofrece como alternativa a mantener una lista de IP.
- **A qué negocio pertenece:** por el `phone_number_id` o el `waba_id` del cuerpo, buscado en `organization_integrations`. Si no corresponde a ningún negocio conectado y activo, se registra como `ignored` y se responde `200`.
- **Duplicados:** Meta reintenta hasta 7 días y avisa que puede haber duplicados. Se deduplica cada mensaje y cada estado (§1.2).
- Un mensaje entrante se guarda en el historial del contacto que tenga ese teléfono en E.164 dentro de **esa** organización. Si no existe, queda como "número desconocido" y nunca se busca en otras organizaciones.

### 3.5 Costos

Según la página oficial de precios de WhatsApp Business Platform (que dice reflejar los cambios vigentes desde el 1 de octubre de 2026):

- **Cobro por mensaje entregado** desde el 1 de julio de 2025 (antes era por conversación). Los mensajes no entregados no se cobran, y **lo que el usuario le escribe al negocio es gratis**.
- Categorías: plantillas de **marketing, utilidad y autenticación** (se pueden enviar en cualquier momento) y mensajes **de servicio** (sin plantilla, solo dentro de la ventana de atención).
- **Mensajes de servicio:** los primeros **1,000 entregados por número al mes son gratis** (no se acumulan). Desde el **1 de octubre de 2026** se cobran los que pasan de ese límite, y también los de **utilidad dentro de la ventana de atención** (antes eran gratis).
- Ventana de entrada gratuita: si el cliente escribe desde un anuncio "Click to WhatsApp", la ventana puede durar hasta 7 días y los mensajes dentro de ella son gratis.
- **México tiene tarifa propia** y se puede pagar en **MXN** (disponible desde el 1 de enero de 2026) o en USD. La moneda se elige al crear la cuenta de mensajería. Meta subió la tarifa de **marketing** para México el 1 de octubre de 2026.
- **Tarifas exactas por mensaje para México: sin verificar.** La página oficial solo las publica en archivos CSV/PDF y en una calculadora interactiva que no pude leer. Antes de activar, descargar la tarifa vigente desde https://developers.facebook.com/docs/whatsapp/pricing (sección de tarifas) y anotarla aquí.
- Las plantillas de utilidad y autenticación tienen descuentos por volumen (por mercado y categoría, se reinician cada mes).
- **Quién paga:** con el modelo de Tech Provider, Meta le cobra a cada negocio en su propia cuenta. CierreFlow no adelanta el costo de los mensajes, pero igual aplica topes (§1.4) para que un error no le genere cargos al cliente.

### 3.6 Consentimiento y reglas de mensajería

- **Consentimiento previo (opt-in):** antes de escribirle a alguien por WhatsApp hay que tener su consentimiento, decirle con claridad que acepta recibir mensajes **de ese negocio** (por su nombre) y que haya dado su número. Puede obtenerse por SMS, sitio web, llamada (IVR), en persona o en papel. Propuesta: en el contacto, `whatsapp_opt_in_at`, `whatsapp_opt_in_source` y `whatsapp_opt_out_at`; el Worker **no envía** si no hay consentimiento vigente.
- **Baja (opt-out):** instrucciones claras para darse de baja y respetarlas. Una respuesta como "BAJA" o "ALTO" marca `whatsapp_opt_out_at` (lista de palabras a definir).
- **Ventana de atención de 24 h:** se abre cuando el cliente escribe o llama al negocio y se reinicia con cada mensaje suyo. Dentro de ella se puede escribir texto libre; fuera, **solo plantillas aprobadas**. El Worker guarda el último mensaje entrante por contacto y bloquea el texto libre fuera de la ventana.
- **Plantillas:** se crean y se aprueban en la cuenta de cada negocio (permiso `whatsapp_business_management`). Su categoría (marketing, utilidad o autenticación) define el precio.
- **Calidad:** si un número tiene baja calidad por un tiempo, Meta limita sus envíos; los usuarios pueden bloquear o reportar al negocio, y Meta puede aplicar sanciones por incumplir sus políticas.

### 3.7 Requisitos del prompt maestro y cómo se cumplen

| Requisito (`PROMPT-ORIGINAL.md` §11) | Cómo |
| --- | --- |
| Usar APIs oficiales | Solo WhatsApp Cloud API de Meta, con Embedded Signup (§3.2). |
| Respetar consentimiento y reglas de mensajería | Consentimiento y baja guardados por contacto; ventana de 24 h y plantillas aprobadas verificadas en el Worker antes de enviar (§3.6). |
| Aislar credenciales por organización | Un token por negocio, cifrado con AES-GCM y la organización como AAD; ningún rol de la API puede leerlo (§1.1). |
| Verificar autenticidad de webhooks | `X-Hub-Signature-256` con el App Secret y verificación `hub.verify_token` (§3.4). |
| Evitar procesamiento duplicado | `webhook_events` con `unique (provider, event_id)` por mensaje y por estado (§1.2). |
| Controlar consumo y costos | `usage_events`, topes mensuales por plan y global, revisados antes de enviar; Meta factura a cada negocio (§1.4, §3.5). |
| Permitir desactivar integraciones individualmente | Interruptor global del Worker, `enabled` por organización y por plan (§1.3). |

### 3.8 Riesgos

- **Bloqueo de la app de CierreFlow o del número de un cliente** por spam o mala calidad. Afectaría a todos los clientes si se bloquea la app. Mitigación: sin envíos masivos, consentimiento obligatorio y límites por organización.
- Datos personales y contenido de conversaciones (LFPDPPP): retención definida, borrado con los derechos ARCO y aviso de privacidad actualizado.
- Cambios frecuentes de precios y políticas de Meta (hubo cambios en 2025 y 2026).
- App Review y verificación del negocio pueden tardar o ser rechazados: es la ruta crítica.
- Dependencia de Meta: no hay alternativa oficial equivalente.

### 3.9 Cómo se conecta al código

- Interfaz propuesta (se crea con la primera implementación, no antes): `MessagingChannel` en `worker/integrations/whatsapp.ts`, con `sendTemplate`, `sendText` (solo dentro de la ventana), `verifyWebhook` → eventos normalizados (mensaje entrante, estado de entrega).
- Rutas `worker/routes/webhooks/whatsapp.ts` y `worker/routes/whatsapp.ts` (envío, siempre con JWT, verificación de rol y de plan).
- Frontend: canal `whatsapp` en `FollowUpChannel` y la tarjeta de la página de Integraciones, que dejaría de decir "Próximamente" solo cuando todo esto funcione.

## 4. Proveedor de inteligencia artificial

### 4.1 Qué haría

Siempre como **sugerencia que el usuario revisa y decide**; la IA nunca envía mensajes, cambia etapas ni borra datos por su cuenta:

- resumir el historial de un contacto o una oportunidad;
- sugerir el siguiente paso y redactar un borrador de mensaje o de nota;
- ordenar o etiquetar notas largas;
- extraer datos de un texto pegado (por ejemplo, una firma de correo) para prellenar un contacto, que el usuario confirma.

El MVP no requiere IA (`PROMPT-ORIGINAL.md` §16).

### 4.2 Requisitos y credenciales

- Cuenta de empresa en el proveedor y método de pago (genera cargos: requiere autorización). Ejemplo: Claude API de Anthropic.
- **Una sola llave de API de CierreFlow** (`ANTHROPIC_API_KEY` o la que corresponda), solo como secret del Worker. Los negocios no traen su propia llave.
- El navegador nunca llama al proveedor: llama a `POST /api/v1/ai/<tarea>` con su JWT. El Worker verifica la membresía, lee de la base solo los datos necesarios (con el JWT del usuario, sujeto a RLS) y llama al proveedor.
- No necesita webhooks: la llamada es directa. Para tareas nocturnas en lote, la API de Anthropic tiene procesamiento por lotes (Batch API) con 50 % de descuento, que se consulta por sondeo.
- **El modelo se decide después**, con pruebas de calidad y costo sobre casos reales de CierreFlow. El nombre del modelo va en configuración, no en el código.

### 4.3 Costos

Precios por millón de tokens (MTok) de la Claude API, página oficial de precios, 2026-11-18, en USD. Solo los modelos actuales de cada familia; la página lista más:

| Modelo | Entrada | Salida | Lectura de caché |
| --- | --- | --- | --- |
| Claude Haiku 5.5 (prompts de hasta 100,000 tokens) | $0.10 | $0.50 | $0.01 |
| Claude Haiku 5.5 (prompts de más de 100,000 tokens) | $0.50 | $2.50 | $0.05 |
| Claude Sonnet 5.5 | $2 | $10 | $0.10 |
| Claude Opus 5.5 | $4 | $20 | $0.20 |

- Batch API: 50 % de descuento en entrada y salida.
- La página indica que los modelos desde Claude 4.7 usan un tokenizador que produce alrededor de 30 % más tokens por el mismo texto.
- **Ejemplo ilustrativo** (cálculo propio): resumir un historial de 3,000 tokens de entrada con una respuesta de 400 tokens cuesta ≈ $0.0005 USD con Haiku 5.5, ≈ $0.01 con Sonnet 5.5 y ≈ $0.02 con Opus 5.5; es decir, ≈ $0.50, $10 y $20 USD por cada 1,000 resúmenes.

### 4.4 Riesgos

- **Respuestas incorrectas:** todo se muestra como sugerencia editable, con un aviso claro.
- **Inyección de instrucciones:** las notas y los mensajes entrantes los escriben terceros. La IA no tiene herramientas que escriban en la base, y su respuesta se muestra como texto plano (sin HTML).
- **Costo descontrolado:** topes mensuales por organización y por plan (§1.4), `max_tokens` fijo por tarea, sin reintentos automáticos en bucle y registro en `usage_events`.
- **Datos personales (LFPDPPP):** se envía solo lo necesario, sin datos de otras organizaciones, y se menciona al proveedor en el aviso de privacidad. Interruptor por organización para quien no quiera usar IA. Según la página de retención de datos de Anthropic, los datos retenidos nunca se usan para entrenar modelos sin permiso expreso, y los "Covered Models" (familias Fable y Mythos) requieren retención de 30 días; la política de retención comercial se revisa antes de activar.
- **Rechazos y fallos:** manejar la respuesta `refusal` y los errores de la API con mensajes en español.
- **Límites del Worker:** la llamada tarda segundos; confirmar en la documentación de límites de Workers cómo cuenta esa espera antes de implementarla (el límite de 10 ms es de CPU).
- **Dependencia de un proveedor:** interfaz estrecha por tarea (resumir, redactar), no un "chat genérico", para poder cambiar de proveedor.

### 4.5 Cómo se conecta al código

Interfaz propuesta (se crea con la primera implementación): `AiProvider` en `worker/integrations/ai.ts`, con métodos por tarea (`summarizeHistory`, `draftFollowUp`…) que devuelven texto y el consumo de tokens. Las rutas en `worker/routes/ai.ts`.

## 5. Correo transaccional

### 5.1 Qué haría

1. **Correos de Supabase Auth** (confirmación, recuperación de contraseña, aviso de contraseña cambiada) en español, a cualquier dirección. Hoy el correo incluido de Supabase solo entrega al equipo y 2 por hora (`DEPLOYMENT.md` §5). Es el paso 3 de la fase "Lanzamiento abierto" de `ROADMAP.md`.
2. **Correos de la app**, enviados por el Worker: invitaciones por correo (hoy se copia un enlace), resumen diario de tareas vencidas y, cuando haya cobro, avisos de pago.

### 5.2 Proveedor previsto: Resend

**Requisitos:**
- Cuenta de Resend (requiere autorización).
- **Dominio propio verificado** con registros SPF, DKIM y DMARC en Cloudflare. No se puede enviar como `@gmail.com`, así que **depende de comprar el dominio** (paso 1 de "Lanzamiento abierto").

**Credenciales:**
- Para Auth: la llave va en la configuración SMTP de Supabase (`[auth.smtp]` del `config.toml` de producción, leída de una variable de entorno; nunca en Git).
- Para la app: **otra llave**, solo de envío y limitada al dominio, como secret del Worker (`RESEND_API_KEY`). Con dos llaves, se puede revocar una sin afectar la otra.

**Webhook:** `POST /api/v1/webhooks/resend`, para rebotes y quejas (no reenviar a direcciones que rebotan y avisar en la ficha del contacto).
- Resend usa Svix: cabeceras `svix-id`, `svix-timestamp` y `svix-signature`.
- Firma: HMAC-SHA256 de `"<svix-id>.<svix-timestamp>.<cuerpo crudo>"` con el secreto decodificado de base64 (la parte que sigue a `whsec_`), codificado en base64. Se compara en tiempo constante con cada firma de la cabecera (lista separada por espacios, cada una con el prefijo de versión `v1,`). Se rechaza la marca de tiempo fuera de la tolerancia que fijemos.
- También existe `resend.webhooks.verify(...)` en el SDK de Resend o la clase `Webhook` del paquete `svix`.
- Deduplicación por `svix-id`. El calendario de reintentos **no se verificó**.

**Costos** (página oficial de precios de Resend, 2026-11-18, en USD):

| Plan | Correos | Otros límites |
| --- | --- | --- |
| Free | 3,000 al mes, **100 al día** | 3 dominios propios, retención de datos de 30 días |
| Pro, $20/mes | 50,000 al mes, sin límite diario; excedente $0.90 por cada 1,000 | 10 dominios, 5 webhooks |

El límite de 100 diarios lo comparten los correos de Auth y los de la app si usan la misma cuenta. La página no dice cuántos webhooks incluye Free (**sin verificar**).

### 5.3 Alternativas (precios no consultados en esta revisión)

Amazon SES, Postmark, Brevo, MailerSend y SendGrid ofrecen SMTP y API. Cualquiera sirve para Auth si da SMTP. Se compararían por precio en México, entregabilidad y plan gratuito si Resend dejara de convenir.

### 5.4 Riesgos

- Reputación del dominio: rebotes o quejas pueden suspender la cuenta. Mitigación: atender rebotes, no enviar promociones desde este dominio.
- Datos personales en los correos (LFPDPPP): sin datos de contactos en los asuntos y el proveedor en el aviso de privacidad.
- Con el límite de 100 al día, un pico de registros puede agotar el cupo: vigilar el consumo y pasar a Pro con autorización.

### 5.5 Cómo se conecta al código

Interfaz propuesta (se crea con la primera implementación): `EmailSender` en `worker/integrations/email.ts`, con `send({ to, template, data })`. Las plantillas, en español, viven en el repo. Si el proveedor admite una llave de idempotencia por envío, se usa para no mandar dos veces el mismo correo cuando hay reintentos.

## 6. Orden sugerido y lo que necesita el usuario

1. **Correo (Resend):** desbloquea el lanzamiento abierto. Necesita: dominio comprado, cuenta de Resend y autorización.
2. **Pagos:** cuando haya el primer cliente que pague. Necesita: elegir Stripe o Mercado Pago, cuenta con RFC y CLABE, decisión sobre IVA y facturación, y autorización.
3. **WhatsApp:** después de los pagos (es parte de "Crecimiento"). Necesita: cuenta de desarrollador de Meta, verificación del negocio, App Review y autorización. Es la integración más larga de preparar.
4. **IA:** cuando haya casos de uso validados con clientes. Necesita: elegir proveedor y modelo, cuenta con método de pago y autorización.

Antes de cualquiera: rate limiting real del Worker (§1.6) y aviso de privacidad actualizado (§1.5).

## 7. Fuentes consultadas (2026-11-18)

**WhatsApp (Meta)**
- Precios: https://developers.facebook.com/docs/whatsapp/pricing
- Calculadora de tarifas: https://whatsappbusiness.com/es-la/products/platform-pricing/ (no se pudo leer la tarifa de México)
- Consentimiento: https://developers.facebook.com/docs/whatsapp/overview/getting-opt-in
- Embedded Signup: https://developers.facebook.com/docs/whatsapp/embedded-signup
- Webhooks de WhatsApp (reintentos de 7 días, mTLS): https://developers.facebook.com/docs/whatsapp/cloud-api/guides/set-up-webhooks
- Firma `X-Hub-Signature-256` y verificación `hub.*`: https://developers.facebook.com/docs/graph-api/webhooks/getting-started

**Stripe**
- Precios en México: https://stripe.com/mx/pricing
- Webhooks y firma: https://docs.stripe.com/webhooks
- Requisitos de la cuenta en México: https://support.stripe.com/questions/required-information-to-open-your-stripe-account-in-mexico

**Mercado Pago**
- Comisiones de Checkout: https://www.mercadopago.com.mx/herramientas-para-vender/check-out
- Cargo fijo con IVA (Link de pago): https://www.mercadopago.com.mx/herramientas-para-vender/link-de-pago
- Webhooks: https://www.mercadopago.com.mx/developers/es/docs/your-integrations/notifications/webhooks y https://www.mercadopago.com.mx/developers/en/docs/your-integrations/notifications/webhooks

**IA (Anthropic)**
- Precios: https://platform.claude.com/docs/en/about-claude/pricing
- Retención de datos: https://platform.claude.com/docs/en/build-with-claude/api-and-data-retention

**Correo (Resend / Svix)**
- Precios: https://resend.com/pricing
- Verificación de webhooks: https://resend.com/docs/dashboard/webhooks/verify-webhooks-requests
- Verificación manual de Svix: https://docs.svix.com/receiving/verifying-payloads/how-manual
