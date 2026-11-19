import { z } from 'zod'

import { sectorCodeSchema } from '@/features/sectors/schemas'
import { normalizePhone } from '@/lib/phone'

/** Igual que el check de public.organizations.tax_id (persona moral: 3 letras; física: 4). */
export const RFC_PATTERN = /^[A-ZÑ&]{3,4}[0-9]{6}[A-Z0-9]{3}$/

/** "abc-010203 xy9" → "ABC010203XY9". */
export function normalizeTaxId(value: string): string {
  return value.replace(/[\s-]/g, '').toUpperCase()
}

// Datos del negocio (Owner y Admin). Mismos límites que los checks de public.organizations. El giro se elige del
// catálogo (business_sectors). El estado se elige de una lista, pero se acepta un valor anterior que no esté en
// ella (≤ 100 caracteres).
export const businessSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, { error: 'Escribe el nombre de tu negocio (al menos 2 caracteres).' })
    .max(120, { error: 'El nombre puede tener hasta 120 caracteres.' }),
  sector: sectorCodeSchema,
  city: z.string().trim().max(100, { error: 'La ciudad puede tener hasta 100 caracteres.' }),
  state: z.string().trim().max(100, { error: 'El estado puede tener hasta 100 caracteres.' }),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || normalizePhone(value) !== null, {
      error: 'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
    }),
  // RFC: mismo patrón que el check organizations.tax_id. Se aceptan espacios y guiones al escribir.
  taxId: z
    .string()
    .transform(normalizeTaxId)
    .refine((value) => value === '' || RFC_PATTERN.test(value), {
      error:
        'Escribe un RFC válido: 3 letras (empresa) o 4 (persona física), 6 números de la fecha y 3 caracteres de homoclave. Por ejemplo, ABC010203XY9.',
    }),
  addressLine: z
    .string()
    .trim()
    .max(300, { error: 'La dirección puede tener hasta 300 caracteres.' }),
  postalCode: z
    .string()
    .trim()
    .refine((value) => value === '' || /^[0-9]{5}$/.test(value), {
      error: 'El código postal tiene 5 números.',
    }),
})

export type BusinessValues = z.infer<typeof businessSchema>

export type BusinessUpdate = {
  name: string
  sector: string
  city: string | null
  state: string | null
  business_phone: string | null
  tax_id: string | null
  address_line: string | null
  postal_code: string | null
}

export function toBusinessUpdate(values: BusinessValues): BusinessUpdate {
  return {
    name: values.name,
    sector: values.sector,
    city: values.city || null,
    state: values.state || null,
    business_phone: values.phone ? normalizePhone(values.phone) : null,
    tax_id: values.taxId || null,
    address_line: values.addressLine || null,
    postal_code: values.postalCode || null,
  }
}

// Mismo límite que pipeline_stages.name y pipelines.name (1–60 / 1–80, sin espacios a los lados).
export const stageNameSchema = z
  .string()
  .trim()
  .min(1, { error: 'Escribe el nombre de la etapa.' })
  .max(60, { error: 'El nombre puede tener hasta 60 caracteres.' })

export const pipelineNameSchema = z
  .string()
  .trim()
  .min(1, { error: 'Escribe el nombre del embudo.' })
  .max(80, { error: 'El nombre puede tener hasta 80 caracteres.' })

/** Nombre repetido entre las etapas del embudo (sin importar mayúsculas), excepto la que se edita. */
export function isDuplicateStageName(
  name: string,
  stages: { id: string; name: string }[],
  exceptId?: string,
): boolean {
  const target = name.trim().toLocaleLowerCase('es-MX')
  return stages.some(
    (stage) => stage.id !== exceptId && stage.name.toLocaleLowerCase('es-MX') === target,
  )
}

// ── Preferencias ────────────────────────────────────────────────────────────
// Mismos límites que la base: follow_up_default_days entre 0 y 365 (check); la zona, de la lista de México
// (la base además rechaza una zona que no existe).
export const preferencesSchema = z.object({
  timezone: z.string().min(1, { error: 'Elige la zona horaria del negocio.' }),
  followUpDays: z
    .string()
    .trim()
    .regex(/^\d{1,3}$/, { error: 'Escribe un número de días, de 0 a 365.' })
    .refine((value) => Number(value) <= 365, { error: 'El máximo es 365 días.' }),
})

export type PreferencesValues = z.infer<typeof preferencesSchema>

export function toPreferencesUpdate(values: PreferencesValues) {
  return { timezone: values.timezone, follow_up_default_days: Number(values.followUpDays) }
}
