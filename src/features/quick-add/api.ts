import type { QuickAddArgs } from '@/features/quick-add/schemas'
import { supabase } from '@/lib/supabase'

export type QuickAddResult = { contactId: string; leadId: string; contactCreated: boolean }

/**
 * Crea el contacto (o usa uno existente) y su oportunidad en una sola transacción (public.quick_add_lead,
 * security invoker: la RLS de quien llama aplica a las dos inserciones). La oportunidad entra en la primera
 * etapa abierta del embudo, con quien la crea como responsable y el próximo seguimiento según las
 * preferencias del negocio. Con el mismo `p_request_id` (envío repetido) devuelve lo que ya se creó.
 */
export async function quickAddLead(args: QuickAddArgs): Promise<QuickAddResult> {
  const { data, error } = await supabase.rpc('quick_add_lead', args)
  if (error) throw error
  const row = data[0]
  if (!row) throw new Error('quick_add_lead no devolvió el registro creado.')
  return { contactId: row.contact_id, leadId: row.lead_id, contactCreated: row.contact_created }
}
