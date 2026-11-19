import {
  batchRequestId,
  importBatches,
  mergeReview,
  reviewBatches,
  type BatchedImport,
  type BatchOutcome,
  type BatchProgress,
  type ImportReview,
} from '@/features/contacts/import/batches'
import type { ImportRowPayload } from '@/features/contacts/import/normalize'
import { importResultSchema, type ImportResult } from '@/features/contacts/import/result'
import { errorCode, toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'
import type { Json } from '@/types/database'

// public.import_contacts (security definer; solo Owner y Admin): revisa (dry run) o importa las filas de una
// llamada en una sola transacción. Con el mismo request_id, una importación repetida (doble clic, reintento)
// devuelve el resultado guardado sin importar nada otra vez (docs/API.md, diseño §1.7). La pantalla manda el
// archivo por partes (batches.ts): una llamada por parte.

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

/**
 * Errores después de los cuales las siguientes partes también fallarían: el límite del plan (P0001), sin permiso
 * o sin sesión. Con ellos se deja de mandar y las partes que faltan quedan como no enviadas.
 */
export function stopsImport(error: unknown): boolean {
  return ['P0001', '42501', 'PGRST301', 'PGRST303'].includes(errorCode(error) ?? '')
}

/** Revisa todo el archivo, parte por parte, sin guardar nada. */
export async function reviewImport({
  organizationId,
  parts,
  onProgress,
}: {
  organizationId: string
  parts: BatchedImport
  onProgress?: (progress: BatchProgress) => void
}): Promise<ImportReview> {
  const results = await reviewBatches({
    parts,
    onProgress,
    send: (batch) => importContacts({ organizationId, rows: batch.rows, dryRun: true }),
  })
  return mergeReview(parts, results)
}

/**
 * Importa las partes que faltan (todas la primera vez; en un reintento, las que fallaron), cada una con el
 * request_id que sale de su contenido: si una parte ya se había importado, la base devuelve su resultado.
 */
export async function importInBatches({
  organizationId,
  parts,
  previous,
  onProgress,
}: {
  organizationId: string
  parts: BatchedImport
  previous?: readonly BatchOutcome[]
  onProgress?: (progress: BatchProgress) => void
}): Promise<BatchOutcome[]> {
  return importBatches({
    parts,
    previous,
    onProgress,
    describeError: importErrorMessage,
    stops: stopsImport,
    send: async (batch) =>
      importContacts({
        organizationId,
        rows: batch.rows,
        requestId: await batchRequestId(organizationId, batch.rows),
        dryRun: false,
      }),
  })
}
