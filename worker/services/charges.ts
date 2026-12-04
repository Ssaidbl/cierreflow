import type { SupabaseClient } from '@supabase/supabase-js'

import type { Database } from '../../src/types/database'
import { createPeyClient, peyBaseUrl, PeyError, peyConcept } from '../integrations/pey'
import { logEvent } from './log'
import type { AppEnv } from '../types'

// Reglas y envío de un cobro con CoDi, compartidos por la ficha de la oportunidad (worker/routes/payments.ts) y la
// liga pública de la cotización (worker/routes/public-quote.ts). docs/INTEGRATIONS.md §2.7.

type Env = AppEnv['Bindings']

/** Vigencia que se le pide a pey para el cobro, en segundos (su mínimo es 360). */
export const EXPIRATION_SECONDS = 600
const DEFAULT_MAX_AMOUNT = 0.01

export type Unavailable = 'not_configured' | 'paused' | 'not_enabled'

export function maxAmount(env: Env): number {
  const value = Number(env.PEY_MAX_AMOUNT_MXN)
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_MAX_AMOUNT
}

/**
 * Por qué no se puede cobrar, o null si sí. `not_enabled`: mientras no exista la cuenta bancaria por negocio,
 * pey deposita en la cuenta ligada a la API key, así que solo cobran los negocios listados a mano
 * (PEY_ALLOWED_ORG_IDS). Sin lista, ninguno: nadie cobra por accidente a la cuenta de otro.
 */
export function unavailable(env: Env, organizationId: string): Unavailable | null {
  if (!env.PEY_API_KEY || !env.PEY_WEBHOOK_SECRET || !env.SUPABASE_SECRET_KEY)
    return 'not_configured'
  if (env.PEY_CHARGES_ENABLED !== 'true') return 'paused'
  const allowed = (env.PEY_ALLOWED_ORG_IDS ?? '').split(',').map((id) => id.trim().toLowerCase())
  // "*" (todos) solo vale con el doble local de pey de las pruebas: con el API real nunca hay comodín.
  const everyone =
    allowed.includes('*') && peyBaseUrl(env.PEY_API_BASE_URL) !== peyBaseUrl(undefined)
  return everyone || allowed.includes(organizationId.toLowerCase()) ? null : 'not_enabled'
}

type LogContext = { req: { method: string; url: string } }

export type SendOutcome =
  /** Enviado a pey; espera el pago. */
  | { kind: 'pending' }
  /** pey no lo aceptó; la solicitud queda `failed`. */
  | { kind: 'failed' }
  /** Otra petición ya lo había tomado, o el borrador venció: no se llamó a pey. */
  | { kind: 'not_claimed'; status: string }

/**
 * Envía a pey una solicitud que está en borrador. Primero la reclama con un update atómico (draft → sending): si dos
 * peticiones llegan a la vez, solo una llama a pey. `phoneNumber` (10 dígitos) es obligatorio para `push`.
 */
export async function sendCharge(
  c: LogContext,
  env: Env & { PEY_API_KEY: string },
  service: SupabaseClient<Database>,
  request: { id: string; organizationId: string; method: string; amount: number },
  { title, phoneNumber }: { title: string; phoneNumber: string | null },
): Promise<SendOutcome> {
  const claimed = await service
    .from('payment_requests')
    .update({ status: 'sending' })
    .eq('id', request.id)
    .eq('organization_id', request.organizationId)
    .eq('status', 'draft')
    .gt('expires_at', new Date().toISOString())
    .select('id')
  if (claimed.error) throw new Error(`claim: ${claimed.error.code}`)
  if (claimed.data.length === 0) {
    const current = await service
      .from('payment_requests')
      .select('status')
      .eq('id', request.id)
      .maybeSingle()
    return { kind: 'not_claimed', status: current.data?.status ?? 'expired' }
  }

  const pey = createPeyClient(env.PEY_API_KEY, env.PEY_API_BASE_URL)
  const charge = {
    amount: request.amount,
    concept: peyConcept(title),
    expiration: EXPIRATION_SECONDS,
    metadata: { payment_request_id: request.id, organization_id: request.organizationId },
  }
  const sentAt = new Date()
  let update: Database['public']['Tables']['payment_requests']['Update']
  try {
    const reference =
      request.method === 'push' && phoneNumber
        ? { provider_reference: (await pey.createPush({ ...charge, phoneNumber })).transactionId }
        : await pey
            .createQr(charge)
            .then((qr) => ({ provider_reference: qr.id, qr_image: qr.qrImage }))
    update = {
      status: 'pending',
      sent_at: sentAt.toISOString(),
      expires_at: new Date(sentAt.getTime() + EXPIRATION_SECONDS * 1000).toISOString(),
      ...reference,
    }
  } catch (error) {
    if (!(error instanceof PeyError)) throw error
    // Si pey sí alcanzó a crear el cobro (p. ej. se cortó la respuesta) y el cliente paga, el aviso firmado lo
    // registra de todos modos: apply_pey_payment acepta pagos de una solicitud fallida.
    logEvent(c, 'pey_charge_failed', error.type)
    update = { status: 'failed', failure_code: error.type }
  }

  const saved = await service
    .from('payment_requests')
    .update(update)
    .eq('id', request.id)
    .eq('status', 'sending')
  if (saved.error) throw new Error(`save: ${saved.error.code}`)
  return update.status === 'failed' ? { kind: 'failed' } : { kind: 'pending' }
}

export const PROVIDER_ERROR_MESSAGE =
  'El banco no aceptó la solicitud de cobro. No se cobró nada; intenta de nuevo en unos minutos.'
