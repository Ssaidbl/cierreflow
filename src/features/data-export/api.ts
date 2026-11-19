import {
  EXPORT_ENTITIES,
  type ExportCounts,
  type ExportEntity,
  type ExportFormat,
} from '@/features/data-export/catalogs'
import { errorCode, toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

// Exportar los datos del negocio (Owner y Admin). Todo se arma en el navegador: la base solo entrega las filas por
// lotes (public.export_*, security invoker: la RLS de quien llama sigue aplicando) y deja UNA entrada en la
// bitácora con los conteos (public.start_data_export). Migración 20261119200000, pgTAP 996.

/** Filas por llamada (la base acepta de 1 a 1,000). */
export const EXPORT_BATCH_SIZE = 500

export const EXPORT_FORBIDDEN_MESSAGE =
  'Solo el propietario o un administrador del negocio pueden exportar los datos.'

// Columnas de cada función. Los tipos generados (src/types/database.ts) no saben qué columnas pueden venir
// vacías; aquí se declaran como son.

export type ContactExportRow = {
  id: string
  first_name: string
  last_name: string | null
  email: string | null
  phone: string | null
  company_name: string | null
  job_title: string | null
  source: string | null
  owner_name: string | null
  notes: string | null
  created_at: string
  updated_at: string
}

export type LeadExportRow = {
  id: string
  title: string
  contact_name: string | null
  contact_phone: string | null
  stage_name: string | null
  status: string
  /** numeric(14, 2): PostgREST lo manda como número. */
  value: number | string | null
  next_follow_up_at: string | null
  closed_at: string | null
  lost_reason: string | null
  owner_name: string | null
  created_at: string
  updated_at: string
}

export type TaskExportRow = {
  id: string
  title: string
  description: string | null
  status: string
  priority: string
  due_at: string | null
  completed_at: string | null
  contact_name: string | null
  lead_title: string | null
  /** Nombres separados por coma, o null si nadie la tiene asignada. */
  assignees: string | null
  created_by_name: string | null
  created_at: string
}

export type ActivityExportRow = {
  id: string
  type: string
  occurred_at: string
  body: string | null
  contact_name: string | null
  lead_title: string | null
  author_name: string | null
  created_at: string
}

export type ExportRows = {
  contacts: ContactExportRow[]
  leads: LeadExportRow[]
  tasks: TaskExportRow[]
  activities: ActivityExportRow[]
}

/** Un lote: hasta `limit` filas con id mayor que `after` (null = desde el principio), ordenadas por id. */
export type BatchFetcher<Row> = (after: string | null, limit: number) => Promise<Row[]>

/**
 * Pide lotes hasta que uno llega con menos filas que el límite (incluso vacío) y los junta. Cada lote empieza
 * después del último id recibido. Si un lote falla, el error sube y no se devuelve nada (todo o nada).
 */
export async function fetchAllInBatches<Row extends { id: string }>(
  fetchBatch: BatchFetcher<Row>,
  {
    batchSize = EXPORT_BATCH_SIZE,
    onBatch,
  }: { batchSize?: number; onBatch?: (fetched: number) => void } = {},
): Promise<Row[]> {
  const rows: Row[] = []
  let after: string | null = null
  for (;;) {
    const batch = await fetchBatch(after, batchSize)
    rows.push(...batch)
    onBatch?.(rows.length)
    const last = batch.at(-1)
    if (batch.length < batchSize || !last) return rows
    after = last.id
  }
}

function batchArgs(organizationId: string, after: string | null, limit: number) {
  return { p_organization_id: organizationId, p_limit: limit, ...(after ? { p_after: after } : {}) }
}

/** Un lote de una entidad, con la sesión de quien exporta. */
export const exportBatchFetchers: {
  [E in ExportEntity]: (
    organizationId: string,
    after: string | null,
    limit: number,
  ) => Promise<ExportRows[E]>
} = {
  contacts: async (organizationId, after, limit) => {
    const { data, error } = await supabase.rpc(
      'export_contacts',
      batchArgs(organizationId, after, limit),
    )
    if (error) throw error
    return data
  },
  leads: async (organizationId, after, limit) => {
    const { data, error } = await supabase.rpc(
      'export_leads',
      batchArgs(organizationId, after, limit),
    )
    if (error) throw error
    return data
  },
  tasks: async (organizationId, after, limit) => {
    const { data, error } = await supabase.rpc(
      'export_tasks',
      batchArgs(organizationId, after, limit),
    )
    if (error) throw error
    return data
  },
  activities: async (organizationId, after, limit) => {
    const { data, error } = await supabase.rpc(
      'export_activities',
      batchArgs(organizationId, after, limit),
    )
    if (error) throw error
    return data
  },
}

/**
 * Registra la exportación en la bitácora (formato y conteos, nunca datos) y devuelve cuántos registros hay de
 * cada entidad pedida. Falla con 42501 si quien llama no es Owner ni Admin de ese negocio.
 */
export async function startDataExport(
  organizationId: string,
  format: ExportFormat,
  entities: readonly ExportEntity[],
): Promise<ExportCounts> {
  const { data, error } = await supabase.rpc('start_data_export', {
    p_organization_id: organizationId,
    p_format: format,
    p_entities: [...entities],
  })
  if (error) throw error
  const raw = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>
  const counts: ExportCounts = {}
  for (const entity of entities) {
    const value = raw[entity]
    counts[entity] = typeof value === 'number' ? value : Number(value ?? 0) || 0
  }
  return counts
}

export type ExportProgress = {
  /** Filas recibidas hasta ahora, de todas las entidades. */
  done: number
}

export type ExportResult<Prepared = undefined> = {
  /** Lo que registró la bitácora (después de pedir los lotes y de preparar el archivo). */
  counts: ExportCounts
  rows: Partial<ExportRows>
  /** Lo que devolvió `prepare` (el archivo ya armado). */
  prepared: Prepared
}

/**
 * Exportación completa: cada entidad por lotes, en el orden de EXPORT_ENTITIES; luego `prepare` (arma el archivo) y
 * al final start_data_export, que deja la entrada en la bitácora (conteos, nunca datos). Así la bitácora solo dice
 * "Exportó" cuando todas las filas llegaron y el archivo quedó listo para descargarse. Todo o nada: si un lote o la
 * preparación fallan, el error sube y no queda registro. Un negocio ajeno o un Member reciben 42501 en el primer
 * lote (las funciones export_* exigen Owner/Admin).
 */
export async function exportData<Prepared = undefined>({
  organizationId,
  format,
  entities,
  batchSize = EXPORT_BATCH_SIZE,
  onProgress,
  prepare,
}: {
  organizationId: string
  format: ExportFormat
  entities: readonly ExportEntity[]
  batchSize?: number
  onProgress?: (progress: ExportProgress) => void
  prepare?: (rows: Partial<ExportRows>) => Promise<Prepared> | Prepared
}): Promise<ExportResult<Prepared>> {
  const ordered = EXPORT_ENTITIES.filter((entity) => entities.includes(entity))
  onProgress?.({ done: 0 })

  // Una entidad a la vez: así el avance es claro y nunca hay más de un lote en vuelo.
  let previous = 0
  async function collect<Row extends { id: string }>(
    fetchEntity: (organizationId: string, after: string | null, limit: number) => Promise<Row[]>,
  ): Promise<Row[]> {
    const entityRows = await fetchAllInBatches<Row>(
      (after, limit) => fetchEntity(organizationId, after, limit),
      { batchSize, onBatch: (fetched) => onProgress?.({ done: previous + fetched }) },
    )
    previous += entityRows.length
    return entityRows
  }
  const rows: Partial<ExportRows> = {}
  if (ordered.includes('contacts')) rows.contacts = await collect(exportBatchFetchers.contacts)
  if (ordered.includes('leads')) rows.leads = await collect(exportBatchFetchers.leads)
  if (ordered.includes('tasks')) rows.tasks = await collect(exportBatchFetchers.tasks)
  if (ordered.includes('activities')) {
    rows.activities = await collect(exportBatchFetchers.activities)
  }
  const prepared = (prepare ? await prepare(rows) : undefined) as Prepared
  const counts = await startDataExport(organizationId, format, ordered)
  return { counts, rows, prepared }
}

/**
 * Aviso cuando la exportación falla: no se descargó nada (todo o nada), por qué y, si sirve, que lo intente de
 * nuevo. Sin permiso se usa el mensaje de la base (ya en español); lo demás pasa por toUserMessage.
 */
export function exportFailureMessage(error: unknown): string {
  if (errorCode(error) === '42501') return `No se descargó nada. ${EXPORT_FORBIDDEN_MESSAGE}`
  const reason = toUserMessage(error)
  return /de nuevo/i.test(reason)
    ? `No se descargó nada. ${reason}`
    : `No se descargó nada. ${reason} Intenta de nuevo.`
}
