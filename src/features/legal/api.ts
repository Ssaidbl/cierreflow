import { supabase } from '@/lib/supabase'

// Aceptación de los Términos y condiciones (migración 20261119200000). Es de la persona, no de un negocio: la RLS
// solo deja ver y registrar la propia, y solo la versión vigente.

export type TermsStatus = {
  /** Versión vigente en la base (la más reciente de public.terms_versions). */
  currentVersion: string
  /** Qué cambió en la versión vigente. */
  summary: string
  /** Cuándo aceptó la versión vigente; null si todavía no. */
  acceptedAt: string | null
  /** Si aceptó alguna versión anterior (entonces se le pide aceptar la actualización). */
  previouslyAccepted: boolean
}

export async function getTermsStatus(): Promise<TermsStatus> {
  const { data, error } = await supabase.rpc('get_terms_status')
  if (error) throw error
  const row = data[0]
  if (!row) throw new Error('No hay una versión vigente de los Términos y condiciones.')
  return {
    currentVersion: row.current_version,
    summary: row.summary,
    // Los tipos generados no la marcan como opcional, pero llega null mientras no se acepte (TermsStatus sí).
    acceptedAt: row.accepted_at,
    previouslyAccepted: row.previously_accepted,
  }
}

/** Acepta `version` (la que la persona leyó). Si ya no es la vigente, la base la rechaza (22023). Repetir no duplica. */
export async function acceptTerms(version: string): Promise<string> {
  const { data, error } = await supabase.rpc('accept_terms', { p_version: version })
  if (error) throw error
  return data
}
