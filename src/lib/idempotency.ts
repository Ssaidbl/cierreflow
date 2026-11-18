// Envíos repetidos sin duplicados (migración 20261118200000_idempotent_creates.sql).

/** UUID para identificar una petición de creación; se genera una vez por formulario. */
export function newRequestId(): string {
  return crypto.randomUUID()
}

function isDatabaseError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string'
  )
}

/**
 * Inserta una vez. Si la base rechaza el insert (p. ej. 23505 porque ese `request_id` ya se guardó en un envío
 * anterior, o el límite del plan que ese mismo registro acaba de completar), busca el registro por su
 * request_id: si existe, la petición repetida ya había funcionado y se devuelve ese id. Si no existe, el error
 * es real y se lanza tal cual.
 */
export async function insertOnce(
  insert: () => Promise<string>,
  findByRequestId: () => Promise<string | null>,
): Promise<string> {
  try {
    return await insert()
  } catch (error) {
    if (!isDatabaseError(error)) throw error
    let existing: string | null = null
    try {
      existing = await findByRequestId()
    } catch {
      // Si la búsqueda también falla, el error que importa es el del insert.
    }
    if (existing) return existing
    throw error
  }
}
