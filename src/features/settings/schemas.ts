import { z } from 'zod'

import { normalizePhone } from '@/lib/phone'

// Datos del negocio (Owner y Admin). Mismos límites que los checks de public.organizations. El sector y el
// estado se eligen de una lista, pero se aceptan valores anteriores que no estén en ella (≤ 100 caracteres).
export const businessSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, { error: 'Escribe el nombre de tu negocio (al menos 2 caracteres).' })
    .max(120, { error: 'El nombre puede tener hasta 120 caracteres.' }),
  industry: z.string().trim().max(100, { error: 'El sector puede tener hasta 100 caracteres.' }),
  city: z.string().trim().max(100, { error: 'La ciudad puede tener hasta 100 caracteres.' }),
  state: z.string().trim().max(100, { error: 'El estado puede tener hasta 100 caracteres.' }),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || normalizePhone(value) !== null, {
      error: 'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
    }),
})

export type BusinessValues = z.infer<typeof businessSchema>

export type BusinessUpdate = {
  name: string
  industry: string | null
  city: string | null
  state: string | null
  business_phone: string | null
}

export function toBusinessUpdate(values: BusinessValues): BusinessUpdate {
  return {
    name: values.name,
    industry: values.industry || null,
    city: values.city || null,
    state: values.state || null,
    business_phone: values.phone ? normalizePhone(values.phone) : null,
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
