import { z } from 'zod'

import { formatCurrency, parseMoney } from '@/lib/format'

// Reglas del cobro del anticipo con CoDi. Las mismas que la base (public.payment_requests) y el Worker
// (worker/routes/payments.ts), que las vuelven a validar: aquí solo sirven para avisar antes.

export const PAYMENT_METHODS = {
  push: 'Solicitud al celular',
  qr: 'Código QR',
} as const

export type PaymentMethod = keyof typeof PAYMENT_METHODS
export type PaymentRequestStatus = 'draft' | 'sending' | 'pending' | 'paid' | 'expired' | 'failed'

/** Motivo por el que el Worker no puede cobrar (GET …/payments/config). */
export type PaymentsUnavailableReason = 'not_configured' | 'paused' | 'not_enabled'

export const UNAVAILABLE_TEXT: Record<PaymentsUnavailableReason, string> = {
  not_configured:
    'El cobro con CoDi todavía no está conectado en CierreFlow. Cuando se active, aquí podrás cobrar el anticipo.',
  paused: 'Los cobros con CoDi están en pausa por el momento. Intenta más tarde.',
  not_enabled:
    'El cobro con CoDi todavía no está activo para tu negocio: falta registrar la cuenta bancaria donde recibirás el dinero.',
}

/** pey solo manda la solicitud a celulares de México: +52 y 10 dígitos. */
export function canReceivePush(phone: string | null): boolean {
  return /^\+52\d{10}$/.test(phone ?? '')
}

/**
 * Estado para mostrar: una solicitud sin pagar cuya vigencia ya pasó se muestra vencida aunque la base todavía
 * no la haya marcado (lo hace una tarea cada minuto).
 */
export function effectiveStatus(
  request: { status: PaymentRequestStatus; expires_at: string },
  now: number,
): PaymentRequestStatus {
  const open =
    request.status === 'draft' || request.status === 'sending' || request.status === 'pending'
  return open && new Date(request.expires_at).getTime() <= now ? 'expired' : request.status
}

export function depositFormSchema({
  leadValue,
  maxAmount,
}: {
  leadValue: number
  maxAmount: number
}) {
  return z.object({
    amount: z
      .string()
      .trim()
      .refine((value) => (parseMoney(value) ?? 0) > 0, {
        error: 'Escribe el monto del anticipo, por ejemplo 1,500.00.',
      })
      .refine((value) => (parseMoney(value) ?? 0) <= leadValue, {
        error: `El anticipo no puede ser mayor que el valor de la oportunidad (${formatCurrency(leadValue)}).`,
      })
      .refine((value) => (parseMoney(value) ?? 0) <= maxAmount, {
        error: `Por ahora el monto máximo por cobro es de ${formatCurrency(maxAmount)}.`,
      }),
    method: z.enum(['push', 'qr'], { error: 'Elige cómo quieres cobrar.' }),
  })
}

export type DepositFormValues = z.infer<ReturnType<typeof depositFormSchema>>
