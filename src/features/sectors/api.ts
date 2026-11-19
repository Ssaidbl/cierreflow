import { supabase } from '@/lib/supabase'

// Catálogo de giros (public.business_sectors y public.sector_message_templates): solo lectura. Lo usan "Crea tu
// negocio", Configuración → Negocio y "Aplicar plantilla de mi giro". docs/PLANTILLAS-GIRO.md.

export type BusinessSector = {
  code: string
  name: string
  description: string
  /** Etapas abiertas en orden; Ganado y Perdido siempre van al final. */
  stages: string[]
}

export const DEFAULT_SECTOR = 'general'

export async function listBusinessSectors(): Promise<BusinessSector[]> {
  const { data, error } = await supabase
    .from('business_sectors')
    .select('code, name, description, stages')
    .order('sort_order', { ascending: true })
  if (error) throw error
  return data
}

export type SectorMessageTemplate = {
  sector_code: string
  template_key: string
  name: string
  body: string
  sort_order: number
}

export async function listSectorMessageTemplates(
  sectorCode: string,
): Promise<SectorMessageTemplate[]> {
  const { data, error } = await supabase
    .from('sector_message_templates')
    .select('sector_code, template_key, name, body, sort_order')
    .eq('sector_code', sectorCode)
    .order('sort_order', { ascending: true })
  if (error) throw error
  return data
}
