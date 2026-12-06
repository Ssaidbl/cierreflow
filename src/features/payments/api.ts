import type {
  PaymentMethod,
  PaymentRequestStatus,
  PaymentsUnavailableReason,
} from '@/features/payments/rules'
import { supabase } from '@/lib/supabase'

// Cobro del anticipo con CoDi. Preparar y cancelar un cobro es CRUD con la sesión de la persona (RLS). Enviarlo al
// banco lo hace el Worker (/api/v1/organizations/:orgId/…), que es quien tiene la llave de pey; marcarlo como
// pagado solo ocurre cuando el banco le avisa al Worker. El navegador nunca escribe el estado.

export type PaymentRequest = {
  id: string
  /** deposit: anticipo. balance: saldo, que el cliente paga desde la liga. */
  kind: 'deposit' | 'balance'
  status: PaymentRequestStatus
  method: PaymentMethod
  amount: number
  expires_at: string
  paid_at: string | null
  qr_image: string | null
  created_at: string
}

export type PaymentsConfig = {
  available: boolean
  reason: PaymentsUnavailableReason | null
  maxAmount: number
}

const COLUMNS = 'id, kind, status, method, amount, expires_at, paid_at, qr_image, created_at'

/** Cobros de la oportunidad, del más reciente al más antiguo. */
export async function listPaymentRequests(
  organizationId: string,
  leadId: string,
): Promise<PaymentRequest[]> {
  const { data, error } = await supabase
    .from('payment_requests')
    .select(COLUMNS)
    .eq('organization_id', organizationId)
    .eq('lead_id', leadId)
    .order('created_at', { ascending: false })
    .limit(20)
  if (error) throw error
  return data as PaymentRequest[]
}

/** Prepara el cobro (borrador). Todavía no sale nada hacia el banco. */
export async function createPaymentDraft(
  organizationId: string,
  leadId: string,
  method: PaymentMethod,
  amount: number,
): Promise<void> {
  const { error } = await supabase
    .from('payment_requests')
    .insert({ organization_id: organizationId, lead_id: leadId, method, amount })
  if (error) throw error
}

/** Cancela un cobro preparado que todavía no se envía. */
export async function cancelPaymentDraft(organizationId: string, id: string): Promise<void> {
  const { error } = await supabase
    .from('payment_requests')
    .delete()
    .eq('organization_id', organizationId)
    .eq('id', id)
    .eq('status', 'draft')
  if (error) throw error
}

/** Error con el mensaje en español que devolvió el Worker (`{ error, message }`, docs/API.md §2.2). */
export class PaymentsApiError extends Error {}

async function worker<T>(path: string, method: 'GET' | 'POST'): Promise<T> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) throw new PaymentsApiError('Tu sesión venció. Vuelve a iniciar sesión.')
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}` },
  })
  const body = (await response.json().catch(() => null)) as (T & { message?: string }) | null
  if (!response.ok || body === null) {
    throw new PaymentsApiError(
      body?.message ?? 'No pudimos conectar con el servicio de cobros. Intenta de nuevo.',
    )
  }
  return body
}

export function getPaymentsConfig(organizationId: string): Promise<PaymentsConfig> {
  return worker<PaymentsConfig>(`/organizations/${organizationId}/payments/config`, 'GET')
}

/** Envía al banco un cobro preparado. Repetir la llamada no cobra dos veces. */
export async function sendPaymentRequest(organizationId: string, id: string): Promise<void> {
  await worker(`/organizations/${organizationId}/payment-requests/${id}/send`, 'POST')
}
