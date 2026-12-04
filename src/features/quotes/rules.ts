import { z } from 'zod'

import { formatCurrency, parseMoney } from '@/lib/format'

// Reglas de la liga pública de la cotización. La base (public.quote_links, create_quote_link) y el Worker
// (worker/routes/public-quote.ts) las vuelven a validar.

const TOKEN = /^[0-9a-f]{64}$/

/**
 * Dirección que se comparte: el token va en el fragmento (#), que el navegador nunca envía al servidor ni pone en
 * el "Referer". Así no queda en registros de acceso.
 */
export function quoteUrl(origin: string, token: string): string {
  return `${origin}/cotizacion#${token}`
}

/** Token de la dirección (`#<64 hex>`), o null si no hay uno válido. */
export function tokenFromHash(hash: string): string | null {
  const token = hash.replace(/^#/, '').trim().toLowerCase()
  return TOKEN.test(token) ? token : null
}

/** Mensaje para mandar la liga por WhatsApp (lo envía la persona desde su teléfono). */
export function quoteMessage({
  business,
  service,
  deposit,
  url,
}: {
  business: string
  service: string
  deposit: number
  url: string
}): string {
  return `Hola, te comparto la cotización de ${business} para ${service}. Para autorizar el trabajo, puedes pagar el anticipo de ${formatCurrency(deposit)} con CoDi desde la app de tu banco aquí:\n${url}`
}

export function isLinkExpired(link: { expires_at: string }, now: number): boolean {
  return new Date(link.expires_at).getTime() <= now
}

export function quoteLinkSchema({
  leadValue,
  maxAmount,
}: {
  leadValue: number
  maxAmount: number
}) {
  return z.object({
    deposit: z
      .string()
      .trim()
      .refine((value) => (parseMoney(value) ?? 0) > 0, {
        error: 'Escribe el anticipo, por ejemplo 1,500.00.',
      })
      .refine((value) => (parseMoney(value) ?? 0) <= leadValue, {
        error: `El anticipo no puede ser mayor que el valor de la oportunidad (${formatCurrency(leadValue)}).`,
      })
      .refine((value) => (parseMoney(value) ?? 0) <= maxAmount, {
        error: `Por ahora el anticipo máximo es de ${formatCurrency(maxAmount)}.`,
      }),
  })
}

export type QuoteLinkFormValues = z.infer<ReturnType<typeof quoteLinkSchema>>
