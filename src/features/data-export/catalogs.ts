import { formatCountOf } from '@/lib/format'

// Qué se puede exportar (Configuración → Exportar datos). Los valores coinciden con los que acepta
// public.start_data_export (p_entities) y con las funciones public.export_<entidad>.

export const EXPORT_ENTITIES = ['contacts', 'leads', 'tasks', 'activities'] as const

export type ExportEntity = (typeof EXPORT_ENTITIES)[number]

export type ExportFormat = 'xlsx' | 'csv'

/** Conteos por entidad, como los devuelve start_data_export y los guarda la bitácora. */
export type ExportCounts = Partial<Record<ExportEntity, number>>

export const EXPORT_ENTITY_LABELS: Record<
  ExportEntity,
  {
    /** Nombre de la hoja de Excel y del renglón de CSV. */
    title: string
    /** Parte del nombre del archivo CSV (minúsculas, sin acentos). */
    fileName: string
    singular: string
    plural: string
  }
> = {
  contacts: {
    title: 'Contactos',
    fileName: 'contactos',
    singular: 'contacto',
    plural: 'contactos',
  },
  leads: {
    title: 'Oportunidades',
    fileName: 'oportunidades',
    singular: 'oportunidad',
    plural: 'oportunidades',
  },
  tasks: { title: 'Tareas', fileName: 'tareas', singular: 'tarea', plural: 'tareas' },
  activities: {
    title: 'Actividades',
    fileName: 'actividades',
    singular: 'actividad',
    plural: 'actividades',
  },
}

export function isExportEntity(value: string): value is ExportEntity {
  return (EXPORT_ENTITIES as readonly string[]).includes(value)
}

/**
 * "120 contactos, 45 oportunidades, 30 tareas y 200 actividades": solo las entidades que trae `counts`, siempre
 * en el mismo orden, con singular o plural.
 */
export function describeExportCounts(counts: Readonly<Record<string, unknown>>): string {
  const parts = EXPORT_ENTITIES.flatMap((entity) => {
    const value = counts[entity]
    if (typeof value !== 'number') return []
    const { singular, plural } = EXPORT_ENTITY_LABELS[entity]
    return [formatCountOf(value, singular, plural)]
  })
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts.slice(0, -1).join(', ')} y ${parts.at(-1) ?? ''}`
}

/** Una descarga en curso: la del Excel completo o la del CSV de una entidad. */
export type ExportJobId = 'xlsx' | ExportEntity

export type ExportJob = {
  id: ExportJobId
  /** fetching: pidiendo los lotes (y al final el registro en la bitácora); building: armando el archivo. */
  phase: 'fetching' | 'building'
  done: number
}

/**
 * Texto del botón mientras se descarga: "Preparando…", luego "Preparando… 400 registros" y "Armando el archivo…".
 * Sin total: la bitácora se escribe al terminar de pedir los lotes (solo si todo llegó), y es ella la que cuenta.
 */
export function exportProgressText(job: Pick<ExportJob, 'phase' | 'done'>): string {
  if (job.phase === 'building') return 'Armando el archivo…'
  if (job.done === 0) return 'Preparando…'
  return `Preparando… ${formatCountOf(job.done, 'registro', 'registros')}`
}
