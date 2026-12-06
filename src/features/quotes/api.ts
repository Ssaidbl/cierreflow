import { supabase } from '@/lib/supabase'

// Liga pública de la cotización. En la ficha (con sesión) se genera y se cancela con supabase-js y la RLS. La página
// pública (sin sesión) solo habla con el Worker: anon no tiene acceso a la base.

export type QuoteLink = {
  id: string
  deposit_amount: number
  expires_at: string
  created_at: string
}

/** La liga abierta (no cancelada) de la oportunidad. Puede estar vencida: la interfaz lo revisa. */
export async function getOpenQuoteLink(
  organizationId: string,
  leadId: string,
): Promise<QuoteLink | null> {
  const { data, error } = await supabase
    .from('quote_links')
    .select('id, deposit_amount, expires_at, created_at')
    .eq('organization_id', organizationId)
    .eq('lead_id', leadId)
    .is('revoked_at', null)
    .maybeSingle()
  if (error) throw error
  return data
}

/** Genera la liga (cancela la anterior) y devuelve su token. Es la única vez que el token existe fuera de aquí. */
export async function createQuoteLink(leadId: string, deposit: number): Promise<string> {
  const { data, error } = await supabase.rpc('create_quote_link', {
    p_lead_id: leadId,
    p_deposit_amount: deposit,
  })
  if (error) throw error
  return data
}

export async function cancelQuoteLink(organizationId: string, id: string): Promise<void> {
  const { error } = await supabase
    .from('quote_links')
    .update({ revoked_at: new Date().toISOString() })
    .eq('organization_id', organizationId)
    .eq('id', id)
    .is('revoked_at', null)
  if (error) throw error
}

// ── Página pública ───────────────────────────────────────────────────────────

export type PublicPaymentStatus = 'draft' | 'sending' | 'pending' | 'paid' | 'expired' | 'failed'

/** deposit: anticipo. balance: saldo (lo que falta del valor). */
export type ChargeKind = 'deposit' | 'balance'

export type PublicQuote = {
  business: string
  service: string
  /** Valor de la oportunidad, sin IVA. */
  total: number
  deposit: number
  expiresAt: string
  /** Etapa actual del trabajo (avance), o null si no se pudo leer. */
  stage: string | null
  /** Pagos confirmados por el banco (anticipo y saldo, también los cobrados desde la ficha). */
  paid: number
  /** Lo que falta: valor − pagado, nunca negativo. */
  balance: number
  /** Qué toca cobrar ahora, o null si ya no hay nada que cobrar. */
  due: ChargeKind | null
  /** Monto de lo que toca cobrar (lo calcula el servidor). */
  dueAmount: number
  /** Últimos 4 dígitos del celular registrado por el negocio, o null si no puede recibir la solicitud. */
  pushPhoneLast4: string | null
  canPay: boolean
  payment: {
    kind: ChargeKind
    status: PublicPaymentStatus
    method: 'push' | 'qr'
    expiresAt: string
    paidAt: string | null
    qrImage: string | null
  } | null
}

/** Error con el mensaje en español que devolvió el Worker. `notFound`: la liga no existe o ya no está disponible. */
export class PublicQuoteError extends Error {
  readonly notFound: boolean
  constructor(message: string, notFound: boolean) {
    super(message)
    this.name = 'PublicQuoteError'
    this.notFound = notFound
  }
}

// El token va en el cuerpo (POST), nunca en la URL de la petición: no queda en registros ni en cachés.
async function call(path: string, body: Record<string, string>): Promise<PublicQuote> {
  let response: Response
  try {
    response = await fetch(`/api/v1/public/quote${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  } catch {
    throw new PublicQuoteError('No pudimos conectar. Revisa tu internet e intenta de nuevo.', false)
  }
  const data = (await response.json().catch(() => null)) as
    (PublicQuote & { message?: string }) | null
  if (!response.ok || data === null) {
    throw new PublicQuoteError(
      data?.message ?? 'Algo salió mal. Intenta de nuevo en unos minutos.',
      response.status === 404,
    )
  }
  return data
}

export function getPublicQuote(token: string): Promise<PublicQuote> {
  return call('', { token })
}

/** `kind` dice qué vio el cliente; el monto lo pone el servidor. */
export function requestPublicCharge(
  token: string,
  method: 'push' | 'qr',
  kind: ChargeKind,
): Promise<PublicQuote> {
  return call('/charge', { token, method, kind })
}
