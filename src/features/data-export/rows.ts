import { ACTIVITY_TYPES } from '@/features/activities/catalogs'
import { CONTACT_SOURCES } from '@/features/contacts/catalogs'
import type {
  ActivityExportRow,
  ContactExportRow,
  ExportRows,
  LeadExportRow,
  TaskExportRow,
} from '@/features/data-export/api'
import { EXPORT_ENTITY_LABELS, type ExportEntity } from '@/features/data-export/catalogs'
import { LEAD_STATUSES } from '@/features/leads/catalogs'
import { TASK_PRIORITIES, TASK_STATUSES } from '@/features/tasks/catalogs'
import { businessTimeZone, toDateTimeInputValue } from '@/lib/datetime'
import { formatPhone } from '@/lib/phone'

// Filas de la base → tablas con títulos en español y valores legibles (etiquetas en lugar de códigos, fechas en
// la zona horaria del negocio, teléfonos con espacios). Funciones puras: el archivo se arma en files.ts.

/** Texto, un monto (número) o vacío. */
export type ExportCell = string | number | null

export type ExportColumn<Row> = {
  header: string
  /** Ancho de la columna en Excel (caracteres aproximados). */
  width: number
  /** Monto en pesos: número en Excel (formato #,##0.00) y 12500.00 en CSV. */
  money?: boolean
  value: (row: Row, timeZone: string) => ExportCell
}

export type ExportTable = {
  entity: ExportEntity
  /** Nombre de la hoja de Excel. */
  title: string
  columns: { header: string; width: number; money: boolean }[]
  rows: ExportCell[][]
}

const DATE_TIME_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2})$/

/**
 * "19/11/2026 10:30": día/mes/año y hora de 24 h en la zona del negocio. Texto (no una fecha de Excel) para que
 * se lea igual en cualquier programa y en cualquier zona horaria de la computadora. Vacío si no hay fecha.
 */
export function formatExportDateTime(
  value: string | null | undefined,
  timeZone = businessTimeZone(),
): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const match = DATE_TIME_INPUT.exec(toDateTimeInputValue(date, timeZone))
  if (!match) return ''
  const [, year, month, day, time] = match
  return `${day}/${month}/${year} ${time}`
}

/** Monto de numeric(14, 2) → número (PostgREST lo manda como número; por si acaso también acepta texto). */
export function exportMoney(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const amount = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(amount) ? amount : null
}

/** Código → etiqueta del catálogo. Un código que el catálogo no conoce se deja tal cual (nada se pierde). */
function label(catalog: Readonly<Record<string, string>>, code: string | null): string {
  if (!code) return ''
  return Object.hasOwn(catalog, code) ? (catalog[code] ?? code) : code
}

const text = (value: string | null | undefined): string => value ?? ''
const phone = (value: string | null): string => (value ? formatPhone(value) : '')

/** Tipos de actividad: los que registra una persona y el cambio de etapa que anota la base. */
export const EXPORT_ACTIVITY_TYPES: Readonly<Record<string, string>> = {
  ...ACTIVITY_TYPES,
  stage_change: 'Cambio de etapa',
  payment: 'Pago recibido',
}

export const CONTACT_COLUMNS: ExportColumn<ContactExportRow>[] = [
  { header: 'Nombre', width: 18, value: (row) => text(row.first_name) },
  { header: 'Apellidos', width: 22, value: (row) => text(row.last_name) },
  { header: 'Correo', width: 30, value: (row) => text(row.email) },
  { header: 'Teléfono', width: 18, value: (row) => phone(row.phone) },
  { header: 'Empresa', width: 24, value: (row) => text(row.company_name) },
  { header: 'Puesto', width: 20, value: (row) => text(row.job_title) },
  { header: 'Origen', width: 18, value: (row) => label(CONTACT_SOURCES, row.source) },
  { header: 'Responsable', width: 24, value: (row) => text(row.owner_name) },
  { header: 'Notas', width: 50, value: (row) => text(row.notes) },
  { header: 'Creado', width: 17, value: (row, tz) => formatExportDateTime(row.created_at, tz) },
  {
    header: 'Actualizado',
    width: 17,
    value: (row, tz) => formatExportDateTime(row.updated_at, tz),
  },
]

export const LEAD_COLUMNS: ExportColumn<LeadExportRow>[] = [
  { header: 'Oportunidad', width: 32, value: (row) => text(row.title) },
  { header: 'Cliente', width: 26, value: (row) => text(row.contact_name) },
  { header: 'Teléfono del cliente', width: 20, value: (row) => phone(row.contact_phone) },
  { header: 'Etapa', width: 20, value: (row) => text(row.stage_name) },
  { header: 'Estado', width: 12, value: (row) => label(LEAD_STATUSES, row.status) },
  { header: 'Valor (MXN)', width: 16, money: true, value: (row) => exportMoney(row.value) },
  {
    header: 'Próximo seguimiento',
    width: 20,
    value: (row, tz) => formatExportDateTime(row.next_follow_up_at, tz),
  },
  { header: 'Cerrada el', width: 17, value: (row, tz) => formatExportDateTime(row.closed_at, tz) },
  { header: 'Motivo de pérdida', width: 30, value: (row) => text(row.lost_reason) },
  { header: 'Responsable', width: 24, value: (row) => text(row.owner_name) },
  { header: 'Creada', width: 17, value: (row, tz) => formatExportDateTime(row.created_at, tz) },
  {
    header: 'Actualizada',
    width: 17,
    value: (row, tz) => formatExportDateTime(row.updated_at, tz),
  },
]

export const TASK_COLUMNS: ExportColumn<TaskExportRow>[] = [
  { header: 'Tarea', width: 36, value: (row) => text(row.title) },
  { header: 'Descripción', width: 40, value: (row) => text(row.description) },
  { header: 'Estado', width: 14, value: (row) => label(TASK_STATUSES, row.status) },
  { header: 'Prioridad', width: 12, value: (row) => label(TASK_PRIORITIES, row.priority) },
  { header: 'Vence', width: 17, value: (row, tz) => formatExportDateTime(row.due_at, tz) },
  {
    header: 'Completada el',
    width: 17,
    value: (row, tz) => formatExportDateTime(row.completed_at, tz),
  },
  { header: 'Cliente', width: 26, value: (row) => text(row.contact_name) },
  { header: 'Oportunidad', width: 32, value: (row) => text(row.lead_title) },
  { header: 'Responsables', width: 30, value: (row) => text(row.assignees) },
  { header: 'Creada por', width: 24, value: (row) => text(row.created_by_name) },
  { header: 'Creada', width: 17, value: (row, tz) => formatExportDateTime(row.created_at, tz) },
]

export const ACTIVITY_COLUMNS: ExportColumn<ActivityExportRow>[] = [
  { header: 'Tipo', width: 16, value: (row) => label(EXPORT_ACTIVITY_TYPES, row.type) },
  { header: 'Fecha', width: 17, value: (row, tz) => formatExportDateTime(row.occurred_at, tz) },
  { header: 'Descripción', width: 60, value: (row) => text(row.body) },
  { header: 'Cliente', width: 26, value: (row) => text(row.contact_name) },
  { header: 'Oportunidad', width: 32, value: (row) => text(row.lead_title) },
  { header: 'Registrada por', width: 24, value: (row) => text(row.author_name) },
  {
    header: 'Registrada el',
    width: 17,
    value: (row, tz) => formatExportDateTime(row.created_at, tz),
  },
]

export const EXPORT_COLUMNS: { [E in ExportEntity]: ExportColumn<ExportRows[E][number]>[] } = {
  contacts: CONTACT_COLUMNS,
  leads: LEAD_COLUMNS,
  tasks: TASK_COLUMNS,
  activities: ACTIVITY_COLUMNS,
}

function toTable<Row>(
  entity: ExportEntity,
  columns: readonly ExportColumn<Row>[],
  rows: readonly Row[],
  timeZone: string,
): ExportTable {
  return {
    entity,
    title: EXPORT_ENTITY_LABELS[entity].title,
    columns: columns.map((column) => ({
      header: column.header,
      width: column.width,
      money: column.money ?? false,
    })),
    rows: rows.map((row) => columns.map((column) => column.value(row, timeZone))),
  }
}

/** Filas de una entidad → tabla con títulos y valores legibles, en la zona horaria indicada. */
export function buildExportTable<E extends ExportEntity>(
  entity: E,
  rows: ExportRows[E],
  timeZone = businessTimeZone(),
): ExportTable {
  return toTable<ExportRows[E][number]>(entity, EXPORT_COLUMNS[entity], rows, timeZone)
}

/** Las tablas de lo que se exportó, en el orden de las hojas: Contactos, Oportunidades, Tareas, Actividades. */
export function buildExportTables(
  rows: Partial<ExportRows>,
  timeZone = businessTimeZone(),
): ExportTable[] {
  const tables: ExportTable[] = []
  if (rows.contacts) tables.push(buildExportTable('contacts', rows.contacts, timeZone))
  if (rows.leads) tables.push(buildExportTable('leads', rows.leads, timeZone))
  if (rows.tasks) tables.push(buildExportTable('tasks', rows.tasks, timeZone))
  if (rows.activities) tables.push(buildExportTable('activities', rows.activities, timeZone))
  return tables
}
