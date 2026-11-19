import type { MessageTemplateValues } from '@/features/message-templates/schemas'
import { NotAvailableError } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

// Plantillas de mensaje de WhatsApp del negocio (public.message_templates). Todos los miembros las leen (para
// escribir a un cliente); Owner y Admin las crean, editan y borran (RLS). Variables: VARIABLES en variables.ts.

export type MessageTemplate = {
  id: string
  name: string
  body: string
  template_key: string | null
  /** Giro del que vino (con template_key); null si se creó a mano. */
  source_sector: string | null
  sort_order: number
  updated_at: string
}

export const MESSAGE_TEMPLATE_COLUMNS =
  'id, name, body, template_key, source_sector, sort_order, updated_at'

/** Las plantillas del negocio, en el orden en que se muestran para elegir. */
export async function listMessageTemplates(organizationId: string): Promise<MessageTemplate[]> {
  const { data, error } = await supabase
    .from('message_templates')
    .select(MESSAGE_TEMPLATE_COLUMNS)
    .eq('organization_id', organizationId)
    .order('sort_order', { ascending: true })
    .order('name', { ascending: true })
  if (error) throw error
  return data
}

// Crear, editar y borrar: la RLS (message_templates_insert/update/delete) lo permite solo a Owner y Admin, y
// private.limit_message_templates corta en 50 por negocio (P0001 con el mensaje listo para la interfaz). Esta
// tabla no tiene request_id: el doble clic se bloquea en el formulario (useSubmitOnce) y un nombre repetido lo
// rechaza el índice único message_templates_org_name_key (23505). created_by lo pone la base (auth.uid()).

export async function createMessageTemplate(
  organizationId: string,
  values: MessageTemplateValues,
): Promise<MessageTemplate> {
  const { data, error } = await supabase
    .from('message_templates')
    .insert({ organization_id: organizationId, name: values.name, body: values.body })
    .select(MESSAGE_TEMPLATE_COLUMNS)
    .single()
  if (error) throw error
  return data
}

export async function updateMessageTemplate(
  organizationId: string,
  templateId: string,
  values: MessageTemplateValues,
) {
  const { data, error } = await supabase
    .from('message_templates')
    .update({ name: values.name, body: values.body })
    .eq('organization_id', organizationId)
    .eq('id', templateId)
    .select('id')
  if (error) throw error
  if (data.length === 0) {
    throw new NotAvailableError(
      'Esta plantilla ya no existe o no tienes permiso para cambiarla. Recarga la página.',
    )
  }
}

export async function deleteMessageTemplate(organizationId: string, templateId: string) {
  const { error, count } = await supabase
    .from('message_templates')
    .delete({ count: 'exact' })
    .eq('organization_id', organizationId)
    .eq('id', templateId)
  if (error) throw error
  if (!count) {
    throw new NotAvailableError(
      'Esta plantilla ya no existe o no tienes permiso para eliminarla. Recarga la página.',
    )
  }
}
