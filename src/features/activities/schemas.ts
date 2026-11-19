import { z } from 'zod'

import {
  ACTIVITY_TYPE_VALUES,
  type ActivityType,
  type WhatsAppLinkMetadata,
} from '@/features/activities/catalogs'
import { fromDateTimeInputValue, toDateTimeInputValue } from '@/lib/datetime'

// Margen para relojes desfasados; la base acepta hasta 5 minutos (check_activity_occurred_at).
const FUTURE_TOLERANCE_MS = 60_000
const EARLIEST = Date.UTC(2000, 0, 1)

export const activityFormSchema = z
  .object({
    type: z.enum(ACTIVITY_TYPE_VALUES, { error: 'Elige qué tipo de registro es.' }),
    body: z.string().trim().max(5000, { error: 'El texto puede tener hasta 5000 caracteres.' }),
    /** Fecha y hora real (input datetime-local, hora del negocio). */
    occurredAt: z
      .string()
      .refine((value) => fromDateTimeInputValue(value) !== null, {
        error: 'Escribe la fecha y la hora.',
      })
      .refine(
        (value) => {
          const date = fromDateTimeInputValue(value)
          return date === null || date.getTime() <= Date.now() + FUTURE_TOLERANCE_MS
        },
        { error: 'La fecha no puede estar en el futuro.' },
      )
      .refine(
        (value) => {
          const date = fromDateTimeInputValue(value)
          return date === null || date.getTime() >= EARLIEST
        },
        { error: 'Revisa el año de la fecha.' },
      ),
  })
  .refine((value) => value.type !== 'note' || value.body.length > 0, {
    error: 'Escribe la nota.',
    path: ['body'],
  })

export type ActivityFormValues = z.infer<typeof activityFormSchema>

export function emptyActivityForm(now = new Date()): ActivityFormValues {
  return { type: 'note' satisfies ActivityType, body: '', occurredAt: toDateTimeInputValue(now) }
}

/** Columnas editables de public.activities. */
export type ActivityWrite = {
  type: ActivityType
  body: string | null
  /** ISO 8601. Si falta, la base usa la hora actual. */
  occurred_at?: string
  /** Solo al crear un "Mensaje de WhatsApp" (la base no deja cambiarla después). */
  metadata?: WhatsAppLinkMetadata
}

export function toActivityWrite(values: ActivityFormValues): ActivityWrite {
  const occurredAt = fromDateTimeInputValue(values.occurredAt)
  return {
    type: values.type,
    body: values.body || null,
    ...(occurredAt ? { occurred_at: occurredAt.toISOString() } : {}),
  }
}
