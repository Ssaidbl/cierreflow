import type { ImportRowPayload } from '@/features/contacts/import/normalize'
import { importResultSchema, type ImportResult } from '@/features/contacts/import/result'
import { errorCode, toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'
import type { Json } from '@/types/database'

// public.import_contacts (security definer; solo Owner y Admin): revisa (dry run) o importa las filas en una sola
// transacción. Con el mismo request_id, una importación repetida (doble clic, reintento) devuelve el resultado
// guardado sin importar nada otra vez (docs/API.md, diseño §1.7).

export async function importContacts({
  organizationId,
  rows,
  requestId,
  dryRun,
}: {
  organizationId: string
  rows: ImportRowPayload[]
  requestId?: string
  dryRun: boolean
}): Promise<ImportResult> {
  const { data, error } = await supabase.rpc('import_contacts', {
    p_organization_id: organizationId,
    p_rows: rows as unknown as Json,
    p_request_id: requestId,
    p_dry_run: dryRun,
  })
  if (error) throw error
  const parsed = importResultSchema.safeParse(data)
  if (!parsed.success) throw new Error('Respuesta inesperada de import_contacts')
  return parsed.data
}

/** Mensaje claro para un error al revisar o importar. */
export function importErrorMessage(error: unknown): string {
  // 42501: sin sesión, o no es Owner ni Admin de ese negocio (la base no distingue si el negocio existe).
  if (errorCode(error) === '42501') {
    const message = (error as { message?: unknown }).message
    return typeof message === 'string' && message.includes('iniciar sesión')
      ? 'Tu sesión terminó. Inicia sesión de nuevo.'
      : 'Solo el propietario o un administrador puede importar contactos.'
  }
  return toUserMessage(error)
}
