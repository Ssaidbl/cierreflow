import { z } from 'zod'

import { TEMPLATE_VARIABLE_KEYS, unknownVariables } from '@/features/message-templates/variables'

// Mismos límites que los checks de public.message_templates y que private.limit_message_templates: la base
// los vuelve a validar.
export const TEMPLATE_NAME_MAX = 60
export const TEMPLATE_BODY_MAX = 1000
export const MESSAGE_TEMPLATES_LIMIT = 50

export const DUPLICATE_TEMPLATE_NAME = 'Ya hay una plantilla con ese nombre.'

export const UNKNOWN_VARIABLES_MESSAGE = `Usa solo estas variables: ${TEMPLATE_VARIABLE_KEYS.map(
  (key) => `{${key}}`,
).join(', ')}.`

export const messageTemplateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Escribe el nombre de la plantilla.' })
    .max(TEMPLATE_NAME_MAX, { error: 'El nombre puede tener hasta 60 caracteres.' }),
  body: z
    .string()
    .trim()
    .min(1, { error: 'Escribe el mensaje.' })
    .max(TEMPLATE_BODY_MAX, { error: 'El mensaje puede tener hasta 1000 caracteres.' })
    .refine((value) => unknownVariables(value).length === 0, { error: UNKNOWN_VARIABLES_MESSAGE }),
})

export type MessageTemplateValues = z.infer<typeof messageTemplateSchema>

/** Igual que el índice único message_templates_org_name_key: lower(name) dentro del negocio. */
export function isDuplicateTemplateName(
  name: string,
  templates: readonly { id: string; name: string }[],
  exceptId?: string,
): boolean {
  const key = name.trim().toLowerCase()
  return templates.some(
    (template) => template.id !== exceptId && template.name.toLowerCase() === key,
  )
}
