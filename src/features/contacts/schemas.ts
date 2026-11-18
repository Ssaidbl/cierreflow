import { z } from 'zod'

import {
  ACTIVITY_TYPE_VALUES,
  CONTACT_SOURCE_VALUES,
  type ActivityType,
  type ContactSource,
} from '@/features/contacts/catalogs'
import { normalizePhone } from '@/lib/phone'

// Las mismas reglas que los checks de public.contacts: la base de datos las vuelve a validar.
const optionalText = (max: number, error: string) => z.string().trim().max(max, { error })

export const contactFormSchema = z.object({
  firstName: z
    .string()
    .trim()
    .min(1, { error: 'Escribe el nombre.' })
    .max(100, { error: 'El nombre puede tener hasta 100 caracteres.' }),
  lastName: optionalText(100, 'Los apellidos pueden tener hasta 100 caracteres.'),
  email: z
    .string()
    .trim()
    .max(254, { error: 'El correo puede tener hasta 254 caracteres.' })
    .refine((value) => value === '' || z.email().safeParse(value).success, {
      error: 'Escribe un correo válido, por ejemplo nombre@empresa.com.',
    }),
  phone: z
    .string()
    .trim()
    .refine((value) => value === '' || normalizePhone(value) !== null, {
      error: 'Escribe un teléfono válido, por ejemplo 55 1234 5678.',
    }),
  companyName: optionalText(150, 'El nombre de la empresa puede tener hasta 150 caracteres.'),
  jobTitle: optionalText(100, 'El puesto puede tener hasta 100 caracteres.'),
  source: z.union([z.enum(CONTACT_SOURCE_VALUES), z.literal('')], {
    error: 'Elige una opción de la lista.',
  }),
  ownerId: z.union([z.uuid(), z.literal('')], { error: 'Elige a alguien de tu equipo.' }),
  notes: optionalText(5000, 'Las notas pueden tener hasta 5000 caracteres.'),
})

export type ContactFormValues = z.infer<typeof contactFormSchema>

export const emptyContactForm: ContactFormValues = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  companyName: '',
  jobTitle: '',
  source: '',
  ownerId: '',
  notes: '',
}

/** Columnas editables de public.contacts, con null en lo vacío, correo en minúsculas y teléfono en E.164. */
export type ContactWrite = {
  first_name: string
  last_name: string | null
  email: string | null
  phone: string | null
  company_name: string | null
  job_title: string | null
  source: ContactSource | null
  owner_id: string | null
  notes: string | null
}

export function toContactWrite(values: ContactFormValues): ContactWrite {
  return {
    first_name: values.firstName,
    last_name: values.lastName || null,
    email: values.email ? values.email.toLowerCase() : null,
    phone: values.phone ? normalizePhone(values.phone) : null,
    company_name: values.companyName || null,
    job_title: values.jobTitle || null,
    source: values.source || null,
    owner_id: values.ownerId || null,
    notes: values.notes || null,
  }
}

/** Valor normalizado para comparar duplicados (null si está vacío o no es válido). */
export function duplicateKeys(values: Pick<ContactFormValues, 'email' | 'phone'>) {
  const email = values.email.trim().toLowerCase()
  return {
    email: email && z.email().safeParse(email).success ? email : null,
    phone: values.phone.trim() ? normalizePhone(values.phone) : null,
  }
}

export const activityFormSchema = z
  .object({
    type: z.enum(ACTIVITY_TYPE_VALUES, { error: 'Elige qué tipo de registro es.' }),
    body: z.string().trim().max(5000, { error: 'El texto puede tener hasta 5000 caracteres.' }),
  })
  .refine((value) => value.type !== 'note' || value.body.length > 0, {
    error: 'Escribe la nota.',
    path: ['body'],
  })

export type ActivityFormValues = z.infer<typeof activityFormSchema>
export const emptyActivityForm: ActivityFormValues = {
  type: 'note' satisfies ActivityType,
  body: '',
}
