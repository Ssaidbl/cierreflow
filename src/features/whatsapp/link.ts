import { normalizePhone } from '@/lib/phone'

// Enlaces oficiales "click to chat" de WhatsApp (https://wa.me/<número>?text=<mensaje>). CierreFlow no envía
// nada: abre WhatsApp con el mensaje listo y la persona lo envía desde su teléfono o su computadora.

// Celular de México con el "1" que se usaba antes de 2020 (+52 1 55…): WhatsApp lo espera sin ese "1".
const LEGACY_MX_MOBILE = /^521(\d{10})$/

/**
 * Dígitos del número para wa.me (sin "+"), o null si no es un número internacional (E.164: "+" y de 8 a 15
 * dígitos). Sin "+" no se adivina el país: un número local abriría el chat de otra persona.
 */
export function whatsappDigits(phoneE164: string | null | undefined): string | null {
  if (!phoneE164) return null
  const compact = phoneE164.trim().replace(/[\s().-]/g, '')
  if (!/^\+[1-9]\d*$/.test(compact)) return null
  const digits = compact.slice(1)
  const legacy = LEGACY_MX_MOBILE.exec(digits)
  const result = legacy ? `52${legacy[1]}` : digits
  return result.length >= 8 && result.length <= 15 ? result : null
}

/** Saltos de línea de Windows (\r\n) o viejos (\r) → \n, como los escribe WhatsApp. */
export function normalizeLineBreaks(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

/**
 * https://wa.me/<dígitos>?text=<mensaje codificado>. Sin mensaje, solo abre el chat. null si el teléfono no
 * sirve para WhatsApp.
 */
export function buildWhatsAppLink(
  phoneE164: string | null | undefined,
  text: string = '',
): string | null {
  const digits = whatsappDigits(phoneE164)
  if (!digits) return null
  const message = normalizeLineBreaks(text)
  if (message.trim() === '') return `https://wa.me/${digits}`
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
}

/** ¿El teléfono guardado es un número válido al que se le puede escribir por WhatsApp? */
export function isWhatsAppReady(phone: string | null | undefined): phone is string {
  if (!phone) return false
  return normalizePhone(phone) !== null && whatsappDigits(phone) !== null
}
