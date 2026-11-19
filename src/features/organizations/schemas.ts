import { z } from 'zod'

import { MEXICAN_STATES } from '@/features/organizations/catalogs'
import { sectorCodeSchema } from '@/features/sectors/schemas'
import { normalizePhone } from '@/lib/phone'

// Coincide con los checks de public.organizations y con la validación de create_organization.
export const createOrganizationSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, { error: 'Escribe el nombre de tu negocio (al menos 2 caracteres).' })
    .max(120, { error: 'El nombre puede tener hasta 120 caracteres.' }),
  // Giro (business_sectors): decide el embudo y los mensajes de WhatsApp que se precargan.
  sector: sectorCodeSchema,
  city: z.string().trim().max(100, { error: 'La ciudad puede tener hasta 100 caracteres.' }),
  state: z.union([z.enum(MEXICAN_STATES), z.literal('')], {
    error: 'Elige un estado de la lista.',
  }),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || normalizePhone(value) !== null, {
      error: 'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
    }),
})

export type CreateOrganizationValues = z.infer<typeof createOrganizationSchema>

/** Datos opcionales listos para guardar (null en lo que se dejó vacío; teléfono en E.164). */
export function toOrganizationDetails(values: CreateOrganizationValues) {
  return {
    city: values.city || null,
    state: values.state || null,
    business_phone: values.phone ? normalizePhone(values.phone) : null,
  }
}
