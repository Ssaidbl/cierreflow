import { supabase } from '@/lib/supabase'

// Plantillas de mensaje de WhatsApp del negocio (public.message_templates). Todos los miembros las leen (para
// escribir a un cliente); Owner y Admin las crean, editan y borran (RLS). Variables: VARIABLES en variables.ts.

export type MessageTemplate = {
  id: string
  name: string
  body: string
  template_key: string | null
  sort_order: number
  updated_at: string
}

export const MESSAGE_TEMPLATE_COLUMNS = 'id, name, body, template_key, sort_order, updated_at'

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
