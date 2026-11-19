import { z } from 'zod'

import { MAX_LEAD_VALUE } from '@/features/leads/catalogs'
import { parseMoney } from '@/lib/format'
import { normalizePhone } from '@/lib/phone'
import type { Database } from '@/types/database'

// "Agregar rápido": contacto y oportunidad en un solo paso, pensado para el celular. Las mismas reglas que
// public.quick_add_lead (migración 20261119100000), que las vuelve a validar.

export const PHONE_ERROR = 'Escribe un teléfono válido, por ejemplo 55 1234 5678.'

export const quickAddSchema = z.object({
  // Nombre y apellidos en un solo campo: en el celular es un campo menos que tocar y la gente escribe
  // "Ana López" de corrido. Se guarda partido (splitFullName); el nombre visible queda igual.
  name: z
    .string()
    .trim()
    .min(1, { error: 'Escribe el nombre.' })
    .max(100, { error: 'El nombre puede tener hasta 100 caracteres.' }),
  phone: z
    .string()
    .trim()
    .refine((value) => normalizePhone(value) !== null, { error: PHONE_ERROR }),
  title: z
    .string()
    .trim()
    .min(1, { error: 'Escribe qué le interesa.' })
    .max(150, { error: 'Lo que le interesa puede tener hasta 150 caracteres.' }),
  value: z
    .string()
    .trim()
    .refine((value) => value === '' || parseMoney(value) !== null, {
      error: 'Escribe un monto válido, por ejemplo 12,500.00.',
    })
    .refine((value) => (parseMoney(value) ?? 0) <= MAX_LEAD_VALUE, {
      error: 'El monto es demasiado grande.',
    }),
})

export type QuickAddValues = z.infer<typeof quickAddSchema>

export const emptyQuickAdd: QuickAddValues = { name: '', phone: '', title: '', value: '' }

/**
 * "Ana María López Ruiz" → nombre "Ana", apellidos "María López Ruiz". La primera palabra es el nombre y el
 * resto, los apellidos. Con un nombre compuesto el nombre visible (nombre + apellidos) queda igual.
 */
export function splitFullName(fullName: string): { firstName: string; lastName: string | null } {
  const [firstName = '', ...rest] = fullName.trim().split(/\s+/)
  return { firstName, lastName: rest.length > 0 ? rest.join(' ') : null }
}

/** Nombre como lo muestra la app (igual que contacts.display_name), sin espacios repetidos. */
export function quickAddDisplayName(fullName: string): string {
  const { firstName, lastName } = splitFullName(fullName)
  return lastName ? `${firstName} ${lastName}` : firstName
}

export type QuickAddArgs = Database['public']['Functions']['quick_add_lead']['Args']

/**
 * Argumentos de public.quick_add_lead. Con `existingContactId` la oportunidad se agrega a ese contacto; la
 * función no usa entonces el nombre ni el teléfono, así que no se envían.
 */
export function toQuickAddArgs(
  organizationId: string,
  values: QuickAddValues,
  requestId: string,
  existingContactId?: string,
): QuickAddArgs {
  const common = {
    p_organization_id: organizationId,
    p_title: values.title.trim(),
    p_value: parseMoney(values.value.trim()) ?? 0,
    p_request_id: requestId,
  }
  if (existingContactId) {
    return { ...common, p_first_name: '', p_phone: '', p_existing_contact_id: existingContactId }
  }
  const { firstName, lastName } = splitFullName(values.name)
  return {
    ...common,
    p_first_name: firstName,
    ...(lastName ? { p_last_name: lastName } : {}),
    p_phone: normalizePhone(values.phone) ?? values.phone.trim(),
  }
}
