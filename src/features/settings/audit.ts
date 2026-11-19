import { describeExportCounts } from '@/features/data-export/catalogs'
import { ROLE_LABELS, type OrganizationRole } from '@/features/organizations/catalogs'
import { formatCalendarDate, formatCountOf } from '@/lib/format'

// Bitácora (audit_logs) en palabras para personas. Los registros los escribe la base con triggers
// (private.audit_row_change); aquí solo se describen. La pantalla muestra equipo, invitaciones, embudo y
// datos del negocio; contactos y oportunidades también se registran, pero se consultarán en sus módulos.

export const AUDIT_PAGE_SIZE = 25

export const AUDIT_CATEGORIES = {
  todo: 'Todo',
  equipo: 'Equipo e invitaciones',
  embudo: 'Embudo',
  negocio: 'Datos del negocio y plan',
} as const

export type AuditCategory = keyof typeof AUDIT_CATEGORIES

export const AUDIT_CATEGORY_TABLES: Record<AuditCategory, string[]> = {
  equipo: ['organization_members', 'organization_invitations'],
  embudo: ['pipelines', 'pipeline_stages'],
  negocio: [
    'organizations',
    'organization_settings',
    'organization_subscriptions',
    'message_templates',
  ],
  todo: [
    'organization_members',
    'organization_invitations',
    'pipelines',
    'pipeline_stages',
    'organizations',
    'organization_settings',
    'organization_subscriptions',
    'message_templates',
  ],
}

/**
 * Acciones que se muestran aunque su tabla no esté en la categoría. Importar contactos deja UN registro resumido
 * (table_name 'contacts', action 'contacts_import', solo conteos); los cambios a cada contacto no se listan aquí.
 */
export const AUDIT_CATEGORY_ACTIONS: Record<AuditCategory, string[]> = {
  todo: ['contacts_import'],
  negocio: ['contacts_import'],
  equipo: [],
  embudo: [],
}

export function isAuditCategory(value: string | null): value is AuditCategory {
  return value !== null && Object.hasOwn(AUDIT_CATEGORIES, value)
}

export type AuditEntry = {
  id: number
  action: string
  table_name: string
  record_id: string
  actor_id: string | null
  actor_label: string | null
  subject_label: string | null
  changes: Record<string, AuditChange>
  created_at: string
}

/**
 * `[anterior, nuevo]`, o `true` cuando la tabla tiene datos personales: entonces la base guarda solo QUÉ campo
 * cambió, sin valores (contactos, oportunidades, datos del negocio y el correo de una invitación; S9-3).
 */
export type AuditChange = [unknown, unknown] | true

/** Valores anterior y nuevo de un campo, si la bitácora los guarda. */
function change(changes: AuditEntry['changes'], key: string): [unknown, unknown] | undefined {
  const value = changes[key]
  return Array.isArray(value) ? value : undefined
}

const FIELD_LABELS: Record<string, string> = {
  name: 'nombre',
  industry: 'sector',
  sector: 'giro',
  city: 'ciudad',
  state: 'estado',
  business_phone: 'teléfono',
  business_email: 'correo',
  legal_name: 'razón social',
  tax_id: 'RFC',
  address_line: 'dirección',
  postal_code: 'código postal',
  timezone: 'zona horaria',
  follow_up_default_days: 'días para el próximo seguimiento',
  plan_id: 'plan',
  paid_until: 'pagado hasta',
  status: 'estado',
  color: 'color',
  position: 'orden',
}

function roleLabel(value: unknown): string {
  return typeof value === 'string' && Object.hasOwn(ROLE_LABELS, value)
    ? ROLE_LABELS[value as OrganizationRole]
    : 'otro rol'
}

const quote = (value: unknown) => `"${typeof value === 'string' ? value : ''}"`

function fieldList(changes: AuditEntry['changes']): string {
  const labels = Object.keys(changes)
    .map((key) => FIELD_LABELS[key])
    .filter((label): label is string => Boolean(label))
  if (labels.length === 0) return 'sus datos'
  if (labels.length === 1) return labels[0] ?? ''
  return `${labels.slice(0, -1).join(', ')} y ${labels.at(-1) ?? ''}`
}

/** Quién hizo el cambio: el nombre guardado en el momento, o "El sistema" si no hubo usuario. */
export function actorText(entry: Pick<AuditEntry, 'actor_id' | 'actor_label'>): string {
  if (entry.actor_label) return entry.actor_label
  return entry.actor_id ? 'Alguien que ya no tiene cuenta' : 'El sistema'
}

/** Importación de contactos: la base guarda solo conteos (sin datos personales). */
function importSummary(changes: AuditEntry['changes']): string {
  const count = (key: string) => {
    const value: unknown = (changes as Record<string, unknown>)[key]
    return typeof value === 'number' ? value : 0
  }
  const skipped = [
    count('duplicates') > 0 &&
      formatCountOf(count('duplicates'), 'omitido por duplicado', 'omitidos por duplicado'),
    count('invalid') > 0 && formatCountOf(count('invalid'), 'con error', 'con errores'),
  ].filter(Boolean)
  const imported = `Importó ${formatCountOf(count('imported'), 'contacto', 'contactos')}`
  return skipped.length > 0 ? `${imported} (${skipped.join(', ')})` : imported
}

/**
 * Exportar datos (table_name 'organizations', action 'data_export'): la base guarda solo el formato y cuántos
 * registros de cada tipo (start_data_export), nunca los datos.
 */
function exportSummary(changes: AuditEntry['changes']): string {
  const values = changes as Record<string, unknown>
  const counts = describeExportCounts(values)
  const prefix =
    values.format === 'xlsx'
      ? 'Exportó datos a Excel'
      : values.format === 'csv'
        ? 'Exportó a CSV'
        : 'Exportó datos'
  return counts ? `${prefix}: ${counts}` : prefix
}

/** "19 de diciembre de 2026": el "pagado hasta" nuevo de un cambio de plan (`changes.paid_until[1]`), o null. */
function newPaidUntil(changes: AuditEntry['changes']): string | null {
  const value = change(changes, 'paid_until')?.[1]
  return typeof value === 'string' && value !== '' ? formatCalendarDate(value) : null
}

/** Frase que describe el registro, sin el autor (se muestra aparte). */
export function describeAuditEntry(entry: AuditEntry): string {
  const subject = entry.subject_label ?? 'alguien'
  const changes = entry.changes
  const renamed = change(changes, 'name')
  switch (entry.action) {
    case 'member_join':
      return `${subject} entró al equipo como ${roleLabel(change(changes, 'role')?.[1])}`
    case 'member_leave':
      return `${subject} salió del negocio`
    case 'member_remove':
      return `Quitó a ${subject} del equipo`
    case 'role_change':
      return `Cambió el rol de ${subject} de ${roleLabel(change(changes, 'role')?.[0])} a ${roleLabel(change(changes, 'role')?.[1])}`
    case 'ownership_transfer':
      return `Transfirió la propiedad del negocio a ${subject}`
    case 'invitation_create':
      return `Invitó a ${subject} como ${roleLabel(change(changes, 'role')?.[1])}`
    case 'invitation_revoke':
      return `Canceló la invitación de ${subject}`
    case 'invitation_accept':
      return `${subject} aceptó su invitación`
    case 'contacts_import':
      return importSummary(changes)
    case 'data_export':
      return exportSummary(changes)
    // Plan: lo cambia solo el administrador de CierreFlow (private.admin_*), con autor "CierreFlow".
    case 'plan_assign': {
      const paidUntil = newPaidUntil(changes)
      return paidUntil
        ? `Asignó el plan ${subject} (pagado hasta el ${paidUntil})`
        : `Asignó el plan ${subject}`
    }
    case 'plan_renew':
      return `Registró un pago: el plan ${subject} queda pagado hasta el ${newPaidUntil(changes) ?? '—'}`
    case 'plan_cancel': {
      // service_ends_on: el último día de servicio (puede ser hoy si el pago ya había vencido). Los registros sin
      // ese dato (no los hay en producción) usan "pagado hasta".
      const endsOn = change(changes, 'service_ends_on')?.[1]
      const ends =
        typeof endsOn === 'string' && endsOn !== ''
          ? formatCalendarDate(endsOn)
          : newPaidUntil(changes)
      return `Canceló el plan ${subject}; el servicio termina el ${ends ?? '—'}`
    }
    default:
      break
  }

  switch (entry.table_name) {
    case 'organization_invitations':
      return `Borró la invitación de ${subject}`
    case 'pipeline_stages':
      if (entry.action === 'insert') return `Agregó la etapa ${quote(entry.subject_label)}`
      if (entry.action === 'delete') return `Eliminó la etapa ${quote(entry.subject_label)}`
      if (renamed) return `Renombró la etapa ${quote(renamed[0])} a ${quote(renamed[1])}`
      if (isReorderOnly(entry)) return 'Cambió el orden de las etapas del embudo'
      return `Cambió ${fieldList(changes)} de la etapa ${quote(entry.subject_label)}`
    case 'pipelines':
      if (entry.action === 'insert') return `Creó el embudo ${quote(entry.subject_label)}`
      if (entry.action === 'delete') return `Eliminó el embudo ${quote(entry.subject_label)}`
      if (renamed) return `Renombró el embudo ${quote(renamed[0])} a ${quote(renamed[1])}`
      return `Cambió ${fieldList(changes)} del embudo`
    case 'organizations':
      if (entry.action === 'insert') return `Creó el negocio ${quote(entry.subject_label)}`
      return `Actualizó los datos del negocio: ${fieldList(changes)}`
    case 'organization_settings':
      if (entry.action === 'insert') return 'Se preparó la configuración del negocio'
      return `Cambió la configuración: ${fieldList(changes)}`
    case 'organization_subscriptions': {
      if (entry.action === 'insert') return 'Se activó el plan del negocio'
      // Un cambio de la fecha de pago fuera de admin:set-plan (p. ej. en el Editor de SQL) se lee completo:
      // "Cambió la fecha de pago: pagado hasta el 16 de noviembre de 2026".
      if ('paid_until' in changes) {
        const paidUntil = newPaidUntil(changes)
        const date = paidUntil
          ? `Cambió la fecha de pago: pagado hasta el ${paidUntil}`
          : 'Quitó la fecha de pago (sin "pagado hasta")'
        const others = Object.fromEntries(
          Object.entries(changes).filter(([key]) => key !== 'paid_until'),
        ) as AuditEntry['changes']
        return Object.keys(others).length > 0
          ? `${date}; también cambió: ${fieldList(others)}`
          : date
      }
      return `Cambió el plan: ${fieldList(changes)}`
    }
    // Plantillas de mensaje: el texto no se guarda en la bitácora (redact_audit_changes), solo el nombre.
    case 'message_templates':
      if (entry.action === 'insert') {
        return `Creó la plantilla de mensaje ${quote(entry.subject_label)}`
      }
      if (entry.action === 'delete') return `Eliminó la plantilla ${quote(entry.subject_label)}`
      if (renamed) {
        return `Cambió el nombre de la plantilla ${quote(renamed[0])} a ${quote(renamed[1])}`
      }
      return `Editó la plantilla ${quote(entry.subject_label)}`
    default:
      return 'Hizo un cambio'
  }
}

/** Una etapa que solo cambió de lugar. */
export function isReorderOnly(entry: AuditEntry): boolean {
  return (
    entry.table_name === 'pipeline_stages' &&
    entry.action === 'update' &&
    Object.keys(entry.changes).length === 1 &&
    'position' in entry.changes
  )
}

export type AuditItem = { key: string; entry: AuditEntry; text: string }

/**
 * Agrupa lo que pasó en una misma operación: reordenar mueve varias etapas a la vez (mismo instante y autor)
 * y se muestra como un solo renglón; al agregar o eliminar una etapa, la base vuelve a numerar las demás y
 * esos movimientos no se muestran aparte.
 */
export function toAuditItems(entries: AuditEntry[]): AuditItem[] {
  const structuralChanges = new Set(
    entries
      .filter(
        (entry) =>
          entry.table_name === 'pipeline_stages' &&
          (entry.action === 'insert' || entry.action === 'delete'),
      )
      .map((entry) => `${entry.created_at}|${entry.actor_id ?? ''}`),
  )
  const items: AuditItem[] = []
  const seenReorders = new Set<string>()
  for (const entry of entries) {
    if (isReorderOnly(entry)) {
      const operation = `${entry.created_at}|${entry.actor_id ?? ''}`
      if (structuralChanges.has(operation) || seenReorders.has(operation)) continue
      seenReorders.add(operation)
    }
    items.push({ key: String(entry.id), entry, text: describeAuditEntry(entry) })
  }
  return items
}
