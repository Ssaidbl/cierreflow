import { z } from 'zod'

import { MAX_LEAD_VALUE } from '@/features/leads/catalogs'
import { fromDateTimeInputValue, toDateTimeInputValue } from '@/lib/datetime'
import { parseMoney } from '@/lib/format'

// Las mismas reglas que los checks de public.leads: la base de datos las vuelve a validar.
export const leadFormSchema = z.object({
  contactId: z.string().refine((value) => z.uuid().safeParse(value).success, {
    error: 'Elige el contacto de esta oportunidad.',
  }),
  title: z
    .string()
    .trim()
    .min(1, { error: 'Escribe el servicio que le interesa.' })
    .max(150, { error: 'El servicio puede tener hasta 150 caracteres.' }),
  value: z
    .string()
    .trim()
    .refine((value) => value === '' || parseMoney(value) !== null, {
      error: 'Escribe un monto válido, por ejemplo 12,500.00.',
    })
    .refine((value) => (parseMoney(value) ?? 0) <= MAX_LEAD_VALUE, {
      error: 'El monto es demasiado grande.',
    }),
  stageId: z.string().refine((value) => z.uuid().safeParse(value).success, {
    error: 'Elige una etapa.',
  }),
  lostReason: z.string().trim().max(500, { error: 'El motivo puede tener hasta 500 caracteres.' }),
  ownerId: z.union([z.uuid(), z.literal('')], { error: 'Elige a alguien de tu equipo.' }),
  nextFollowUp: z
    .string()
    .refine((value) => value === '' || fromDateTimeInputValue(value) !== null, {
      error: 'Escribe una fecha y hora válidas.',
    }),
})

export type LeadFormValues = z.infer<typeof leadFormSchema>

export const emptyLeadForm: LeadFormValues = {
  contactId: '',
  title: '',
  value: '',
  stageId: '',
  lostReason: '',
  ownerId: '',
  nextFollowUp: '',
}

/** Columnas editables de public.leads, con null en lo vacío y el valor como número. */
export type LeadWrite = {
  contact_id: string
  stage_id: string
  title: string
  value: number
  next_follow_up_at: string | null
  owner_id: string | null
  lost_reason: string | null
}

export function toLeadWrite(values: LeadFormValues, isLostStage: boolean): LeadWrite {
  return {
    contact_id: values.contactId,
    stage_id: values.stageId,
    title: values.title,
    value: parseMoney(values.value) ?? 0,
    next_follow_up_at: fromDateTimeInputValue(values.nextFollowUp)?.toISOString() ?? null,
    owner_id: values.ownerId || null,
    lost_reason: isLostStage ? values.lostReason || null : null,
  }
}

/** Datos de una oportunidad guardada, listos para el formulario de edición. */
export function toLeadFormValues(lead: {
  contact_id: string
  stage_id: string
  title: string
  value: number
  next_follow_up_at: string | null
  owner_id: string | null
  lost_reason: string | null
}): LeadFormValues {
  return {
    contactId: lead.contact_id,
    title: lead.title,
    value: lead.value ? lead.value.toFixed(2) : '',
    stageId: lead.stage_id,
    lostReason: lead.lost_reason ?? '',
    ownerId: lead.owner_id ?? '',
    nextFollowUp: lead.next_follow_up_at
      ? toDateTimeInputValue(new Date(lead.next_follow_up_at))
      : '',
  }
}
