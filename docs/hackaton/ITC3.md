# ITC 3 — plan de trabajo para el Hackatón México 2026

Para: integrante ITC 3 (frontend y producto). Escrito el 2026-12-04. Lo coordina Said (ITC 1), que revisa y une
cada PR. Horas estimadas: **~24 de 40**; el resto es holgura para revisiones y pruebas.

Fechas duras (hora CDMX): **postulación 10-dic 23:59** (tienes que estar ligada/o al proyecto en el portal antes),
**congelamiento del código 11-dic a mediodía**, **entrega 12-dic 23:59**.

## 1. Qué ya existe (no lo rehagas)

- **Cobro del anticipo con CoDi** (PR Ssaidbl/cierreflow#1): tarjeta «Anticipo» en la ficha de la oportunidad, rutas
  del Worker, webhook firmado de pey, tablas `payment_requests`, `payments` y `payment_webhook_events`.
  `docs/INTEGRATIONS.md` §2.7.
- **Liga pública de la cotización** (PR #2): `/cotizacion#<token>`, el cliente ve el servicio y paga el anticipo.
  `docs/DATABASE.md` §3.24, `worker/routes/public-quote.ts`, `src/features/quotes/`.
- Las dos están desplegadas pero **apagadas** hasta que Said ponga las llaves de pey. En local funcionan con un doble
  de pey en las pruebas.

## 2. Tus tareas, en orden

### Tarea 1 — Liga del trabajo, segunda mitad: avance y saldo (~8 h, 5 a 7 de diciembre)

> **Hecha el 2026-12-05 por Said con Claude** (rama `hackaton/liga-saldo`): no la programes. Decisiones: sin IVA,
> solo completo y a Ganado al quedar todo pagado. Detalle en `docs/PROGRESS.md` y `docs/DATABASE.md` §3.25. Lo que
> sigue debajo queda como referencia.


**Objetivo:** que la misma liga acompañe al cliente hasta el final: ve en qué va su trabajo y paga el saldo.

- **Avance:** la liga pública muestra la etapa actual del trabajo (p. ej. «Autorizado», «En reparación»), tomada de
  la etapa de la oportunidad. Sin datos nuevos ni texto libre del negocio en esta versión.
- **Saldo:** saldo = valor de la oportunidad − pagos confirmados. Cuando ya se pagó el anticipo, la liga ofrece
  «Pagar saldo» con las mismas formas de pago (celular registrado o QR).
- El monto del saldo **lo calcula el servidor**; el navegador nunca lo envía. Mismos frenos que hoy: tope por cobro,
  interruptor y negocios habilitados (`worker/services/charges.ts`).

**Decisiones que debes pedirle a Said antes de programar** (no las tomes tú):
1. ¿El saldo se cobra sobre el valor **sin IVA** (como está hoy el valor) o con IVA?
2. Al pagarse el saldo completo, ¿la oportunidad pasa sola a «Ganado»? (Una venta registrada es una oportunidad en
   etapa `won`; hoy solo se mueve a «Autorizado».)
3. ¿Se permite pagar el saldo en partes o solo completo?

**Cómo (propuesta, ajústala con Said):**
- Migración nueva con pgTAP **escrito primero** (número `999_…`): un campo `kind` (`deposit` | `balance`) en
  `payment_requests` y el ajuste de `apply_pey_payment` para que un saldo no vuelva a mover la oportunidad a
  «Autorizado» (y, si Said lo decide, la mueva a «Ganado»).
- Worker: `POST /api/v1/public/quote/charge` recibe `kind`; la vista pública devuelve la etapa, lo pagado y el saldo.
- Interfaz: `src/features/quotes/routes/public-quote-page.tsx` y la tarjeta «Anticipo» de la ficha.
- Pruebas: pgTAP (nadie marca un saldo como pagado desde el navegador; el saldo de otro negocio no se ve), del Worker
  (el monto viene del servidor, no se cobra saldo antes del anticipo, no hay saldo negativo) y E2E (agregar al final
  de `tests/e2e/payments.spec.ts`, que ya levanta el doble de pey).

**Terminado cuando:** el cliente, desde la misma liga, paga el anticipo, ve el avance y paga el saldo; todo en local
con las comprobaciones de §5 en verde; PR abierto hacia `main`.

### Tarea 2 — Dinero real en el Inicio, interfaz (~6 h, 7 y 8 de diciembre)

> **Ya existe (2026-12-04 y 05):** en «Ventas registradas», la fila «Cobrado con CoDi» del periodo
> (`dashboard_summary.collected_*`), y el aviso «Cobros sin pagar» con botón de WhatsApp (`unpaid_charges`). **Falta:**
> cotizado contra cobrado, saldos por cobrar, tiempo de la cotización al anticipo y proyección del mes. Usa
> `payment_requests.kind` y `payments` para separar anticipo y saldo.


Con **Ciencia de Datos**, que escribe las consultas SQL (funciones `security invoker` con su pgTAP, como las de
`supabase/migrations/20261117240000_dashboard.sql`). Tú haces las tarjetas.

- Qué se ve: cotizado contra cobrado del periodo, saldos por cobrar, tiempo de la cotización al anticipo y la
  proyección del mes.
- Dónde: `src/features/dashboard/` (`dashboard-cards.tsx`, `api.ts`, `hooks.ts`). Sigue el patrón de las tarjetas
  que ya existen y el selector de periodo.
- **Nada falso:** si el negocio no ha cobrado nada, un estado vacío que explique qué hacer; nunca números de ejemplo.
  Montos con `formatCurrency` (es-MX, MXN).
- Pruebas: unitarias de cualquier cálculo en el navegador y E2E en `tests/e2e/dashboard.spec.ts`.

### Tarea 3 — Portada y textos para talleres que trabajan con anticipo (~2 h, 9 de diciembre)

Con **Marketing**, que da los textos. Archivo: `src/app/routes/home-page.tsx`.
- Solo se promete lo que la app hace hoy (regla 1 de `CLAUDE.md`). Si algo está apagado, no se anuncia como activo.
- Revisa `tests/e2e/home.spec.ts` y el escaneo de accesibilidad (`tests/e2e/accessibility.spec.ts`).

### Tarea 4 — Asistente, interfaz (~8 h, 9 y 10 de diciembre) — SOLO si pasa la compuerta del 8-dic

Si el cobro real de $0.01 no funciona el 8-dic, **esta tarea se cae** y usas esas horas en pruebas y pulido.
- **ITC 2** define la ruta `POST /api/v1/assistant/turn` y el contrato JSON de los 5 bloques (saldos por cobrar,
  cobros vencidos, resumen del mes, detalle de un trabajo, cobro preparado). Espera ese contrato antes de empezar.
- Tú: la caja de pregunta y el render de los 5 bloques con los componentes que ya existen.
- **El cobro preparado nunca se envía solo:** muestra el borrador y usa el mismo «Confirmar y enviar» de la tarjeta
  «Anticipo». La IA nunca envía ni escribe por su cuenta (`docs/INTEGRATIONS.md` §4.1).
- Los botones de «a quién cobrarle hoy» se muestran aunque el modelo no responda.

## 3. Accesos que necesitas (y solo esos)

| Acceso | Para qué | Quién te lo da |
| --- | --- | --- |
| **GitHub:** colaborador con permiso **Write** en `Ssaidbl/cierreflow` | Subir tus ramas y abrir PR | Said (Settings → Collaborators) |
| **Portal del hackatón** (pey.build): tu cuenta, ligada al proyecto | Contar como integrante; antes del 10-dic 23:59 | Tú te registras; Said te liga al proyecto |
| Canal del equipo | Decisiones y revisiones | Said |

**No necesitas y no debes pedir:** acceso a Supabase en la nube, Cloudflare, el portal de pey, llaves de API,
secretos de producción ni la llave de los respaldos. Todo tu trabajo corre en local con Supabase local y las cuentas
de prueba de la seed. Si una tarea parece necesitar alguno de esos accesos, detente y pregúntale a Said.

## 4. Preparar tu computadora (una vez, ~2 h)

Requisitos: Windows con WSL2 (Ubuntu) o macOS/Linux; **16 GB de RAM recomendados** (Docker + Supabase local); Git.

1. **Docker Desktop** (en Windows, con la integración WSL activada para Ubuntu).
2. **Node 26.13** (con nvm) y **pnpm 12.21**: `corepack enable`.
3. Clonar y preparar (en Windows, dentro de Ubuntu, no en `C:\`):
   ```bash
   git clone https://github.com/Ssaidbl/cierreflow.git && cd cierreflow
   pnpm install
   pnpm db:start                          # Supabase local con migraciones y seed
   pnpm env:local                         # .env.local con la llave PUBLICABLE local
   pnpm exec playwright install chromium  # para las E2E
   pnpm dev                               # http://localhost:5173
   ```
4. Entra con `owner.a@example.com` / `CierreFlow-Demo-2026` («Taller Demo A»; solo existe en local).
5. Lee, en este orden: `CLAUDE.md` (reglas no negociables), `README.md`, `docs/INTEGRATIONS.md` §2.7,
   `docs/DATABASE.md` §3.23 y §3.24, `docs/SECURITY.md` §4 y §5, `docs/DESIGN.md`.

## 5. Cómo trabajar

- **Ramas:** mientras los PR #1 y #2 no estén en `main`, parte de `hackaton/liga-cotizacion`; después, de `main`.
  Nombre: `hackaton/<tema>` (p. ej. `hackaton/liga-saldo`). **Un PR por tarea**, hacia `main`.
- **Nunca:** push a `main`, `git push --force`, desplegar, aplicar migraciones en la nube, crear cuentas o recursos,
  llamar al API real de pey, ni subir secretos. El despliegue lo hace Said.
- **Base de datos:** cada cambio es una migración **nueva** en `supabase/migrations/`; nunca edites una ya aplicada.
  pgTAP primero. RLS en todo, políticas separadas por operación, `(select auth.uid())`.
- **Interfaz:** español de México, sin jerga; estados vacíos que expliquen qué hacer, skeletons al cargar, toasts,
  validación en línea, responsive y navegable con teclado. Código y commits en inglés.
- **Antes de abrir el PR, en este orden y todo en verde:**
  ```bash
  pnpm typecheck && pnpm lint && pnpm test
  pnpm exec supabase test db    # si tocaste SQL
  pnpm build && pnpm test:e2e
  pnpm check:repo-secrets       # antes de cada push
  ```
  En la descripción del PR pega la salida real de cada comando (no «todo pasa») y anota lo que no pudiste probar.
- Actualiza `docs/PROGRESS.md` y el documento que corresponda en el mismo PR.
- **Si usas Claude Code:** `CLAUDE.md` aplica igual; revisa cada cambio antes de subirlo.

## 6. Calendario sugerido

| Día | Qué |
| --- | --- |
| 5-dic | Preparar la computadora, leer la documentación, decisiones de saldo con Said |
| 6-dic | Avance y saldo: pgTAP, migración, Worker |
| 7-dic | Avance y saldo: interfaz y E2E → PR. Empezar el Inicio con Ciencia de Datos |
| 8-dic | Inicio → PR. **Compuerta:** Said dice si sigue el asistente |
| 9-dic | Portada y textos → PR. Asistente (si sigue) |
| 10-dic | Asistente → PR. **Estar ligada/o en el portal antes de las 23:59** |
| 11-dic | Mediodía: código congelado. Tarde: solo correcciones aprobadas por Said |
| 12-dic | Apoyo al video y la entrega |

## 7. A quién preguntar

- Reglas de negocio, decisiones, accesos y revisiones: **Said**.
- Consultas SQL del Inicio: **Ciencia de Datos**. Textos: **Marketing**. Contrato del asistente: **ITC 2**.
