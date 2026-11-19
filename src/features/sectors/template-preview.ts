// Vista previa de "Aplicar plantilla de mi giro" (Configuración → Embudo). Funciones puras que repiten EXACTAMENTE
// las reglas de public.apply_sector_template (migración 20261119100000_pilot_capture_whatsapp_sectors.sql), para
// mostrar qué va a pasar antes de confirmar. La base vuelve a calcularlo todo al aplicar.

import { MESSAGE_TEMPLATES_LIMIT } from '@/features/message-templates/schemas'

export type TemplateStage = {
  id: string
  name: string
  stage_type: string
  position: number
}

export type SectorTemplatePreview = {
  /** Etapas abiertas actuales que se conservan (con su nombre actual), en su orden actual. */
  kept: TemplateStage[]
  /** Etapas abiertas actuales que se quitan, en su orden actual. */
  removed: TemplateStage[]
  /** Etapas del giro que se agregan, en el orden del giro. */
  added: string[]
  /** Etapas abiertas después de aplicar, en orden (Ganado y Perdido siguen al final, sin cambios). */
  result: string[]
  /** Las etapas conservadas cambian de lugar para quedar en el orden del giro. */
  reordered: boolean
  /** Nada que agregar, quitar ni reordenar en las etapas. */
  unchanged: boolean
}

/** `lower(trim(name))` de Postgres: trim() sin argumentos solo quita espacios, no tabuladores ni saltos. */
export function stageKey(name: string): string {
  return name.replace(/^ +| +$/g, '').toLowerCase()
}

/**
 * Igual que apply_sector_template:
 * - Recorre las etapas abiertas por posición (y por id si empatan). Una se CONSERVA si su nombre, sin importar
 *   mayúsculas ni espacios a los lados, es el de una etapa del giro y ninguna anterior se conservó con ese
 *   nombre; las demás se QUITAN.
 * - Las etapas del giro que no quedaron cubiertas se AGREGAN (una sola vez cada nombre).
 * - Las abiertas quedan en el orden del giro; Ganado y Perdido no se tocan.
 */
export function previewSectorTemplate(
  stages: readonly TemplateStage[],
  sectorStages: readonly string[],
): SectorTemplatePreview {
  const targetKeys = new Set(sectorStages.map(stageKey))
  const open = stages
    .filter((stage) => stage.stage_type === 'open')
    .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

  const keptByKey = new Map<string, TemplateStage>()
  const kept: TemplateStage[] = []
  const removed: TemplateStage[] = []
  for (const stage of open) {
    const key = stageKey(stage.name)
    if (targetKeys.has(key) && !keptByKey.has(key)) {
      keptByKey.set(key, stage)
      kept.push(stage)
    } else {
      removed.push(stage)
    }
  }

  const added: string[] = []
  const result: string[] = []
  const resultKeptIds: string[] = []
  const seen = new Set<string>()
  for (const name of sectorStages) {
    const key = stageKey(name)
    if (seen.has(key)) continue
    seen.add(key)
    const existing = keptByKey.get(key)
    if (existing) {
      result.push(existing.name)
      resultKeptIds.push(existing.id)
    } else {
      added.push(name)
      result.push(name)
    }
  }

  const reordered = resultKeptIds.some((id, index) => kept[index]?.id !== id)
  return {
    kept,
    removed,
    added,
    result,
    reordered,
    unchanged: added.length === 0 && removed.length === 0 && !reordered,
  }
}

export type BlockedStage = { stage: TemplateStage; leads: number }

/**
 * Etapas que se quitarían pero tienen oportunidades (contando la papelera): mientras haya alguna, la base
 * rechaza la plantilla completa sin cambiar nada.
 */
export function blockedStages(
  removed: readonly TemplateStage[],
  leadCounts: Readonly<Record<string, number>>,
): BlockedStage[] {
  return removed
    .map((stage) => ({ stage, leads: leadCounts[stage.id] ?? 0 }))
    .filter((item) => item.leads > 0)
}

/**
 * Ganado y Perdido que se llaman como una etapa del giro (sin importar mayúsculas ni espacios a los lados): la
 * base no los toca y el nombre chocaría, así que rechaza la plantilla completa hasta que se les cambie el nombre.
 */
export function clashingClosedStages(
  stages: readonly TemplateStage[],
  sectorStages: readonly string[],
): TemplateStage[] {
  const targetKeys = new Set(sectorStages.map(stageKey))
  return stages
    .filter((stage) => stage.stage_type === 'won' || stage.stage_type === 'lost')
    .filter((stage) => targetKeys.has(stageKey(stage.name)))
    .sort((a, b) => a.position - b.position)
}

/** Lo que la base dice en ese caso (P0001), para mostrarlo igual antes de aplicar. */
export function closedStageClashMessage(
  clashes: readonly Pick<TemplateStage, 'name' | 'stage_type'>[],
) {
  const parts = clashes.map(
    (stage) =>
      `tu etapa de ventas ${stage.stage_type === 'won' ? 'ganadas' : 'perdidas'} se llama "${stage.name}"`,
  )
  const text = parts.join(' y ')
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}, igual que una etapa de tu giro.`
}

/** Un mensaje del giro (sector_message_templates). */
export type SectorMessageRef = { template_key: string; name: string; sort_order: number }
/** Un mensaje del negocio (message_templates): source_sector y template_key son null si se hizo a mano. */
export type OrgMessageRef = {
  name: string
  template_key: string | null
  source_sector: string | null
}

export type SectorMessagesPreview<T extends SectorMessageRef> = {
  /** Se agregan, en orden, con el nombre que tendrán. `renamed`: llevan el giro entre paréntesis. */
  added: { message: T; name: string; renamed: boolean }[]
  /** Faltan pero no se agregan porque ya hay uno con ese nombre (también con el giro entre paréntesis). */
  nameTaken: { message: T; name: string }[]
  /** Faltan pero no caben en el máximo de plantillas por negocio. */
  overLimit: T[]
  /** Los que faltan (agregados + omitidos): la base devuelve `templates_skipped` = missing − agregados. */
  missing: number
}

/** `left(texto, n)` de Postgres: cuenta caracteres, no unidades UTF-16. */
function leftChars(text: string, length: number): string {
  return Array.from(text).slice(0, length).join('')
}

/**
 * Mensajes del giro que agregaría apply_sector_template, con sus mismas reglas:
 * - Falta un mensaje del giro si el negocio no tiene uno de ese giro con su mismo tipo (source_sector +
 *   template_key). Los de otro giro o los hechos a mano no cuentan.
 * - Si ya hay uno con el mismo nombre (sin importar mayúsculas), el nuevo se llama "<nombre> (<giro>)", hasta 60
 *   caracteres; si ese nombre también existe, no se agrega.
 * - Por orden (sort_order), solo entran los que caben en el máximo (50 − los que ya tiene); `on conflict do
 *   nothing` descarta uno cuyo nombre repite el de otro del mismo lote.
 * Nunca se borra ni se cambia uno existente.
 */
export function previewSectorMessages<T extends SectorMessageRef>({
  sectorCode,
  sectorName,
  sectorMessages,
  current,
  limit = MESSAGE_TEMPLATES_LIMIT,
}: {
  sectorCode: string
  sectorName: string
  sectorMessages: readonly T[]
  current: readonly OrgMessageRef[]
  limit?: number
}): SectorMessagesPreview<T> {
  const present = new Set(
    current
      .filter((message) => message.source_sector === sectorCode)
      .map((message) => message.template_key),
  )
  const names = new Set(current.map((message) => message.name.toLowerCase()))
  const missing = [...sectorMessages]
    .sort((a, b) => a.sort_order - b.sort_order)
    .filter((message) => !present.has(message.template_key))

  const candidates: { message: T; name: string; renamed: boolean }[] = []
  const nameTaken: { message: T; name: string }[] = []
  for (const message of missing) {
    const renamed = names.has(message.name.toLowerCase())
    const name = renamed ? leftChars(`${message.name} (${sectorName})`, 60) : message.name
    if (renamed && names.has(name.toLowerCase())) nameTaken.push({ message, name })
    else candidates.push({ message, name, renamed })
  }

  const room = Math.max(limit - current.length, 0)
  const added: { message: T; name: string; renamed: boolean }[] = []
  const batch = new Set<string>()
  for (const candidate of candidates.slice(0, room)) {
    const key = candidate.name.toLowerCase()
    if (batch.has(key)) {
      nameTaken.push({ message: candidate.message, name: candidate.name })
      continue
    }
    batch.add(key)
    added.push(candidate)
  }

  return {
    added,
    nameTaken,
    overLimit: candidates.slice(room).map((candidate) => candidate.message),
    missing: missing.length,
  }
}

/** Lo que devuelve public.apply_sector_template. */
export type ApplySectorTemplateResult = {
  sector: string
  added: string[]
  removed: string[]
  kept: string[]
  templates_added: number
  /** Mensajes del giro que faltaban y no se agregaron (no cabían o ya había uno con ese nombre). */
  templates_skipped: number
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/**
 * "Aplicamos la plantilla de Barbería: 2 etapas nuevas, 3 quitadas, 5 mensajes nuevos." y, si faltaron mensajes
 * del giro que la base no agregó, cuántos y por qué puede pasar (la base no dice cuál de las dos razones fue).
 */
export function appliedTemplateMessage(
  sectorName: string,
  result: Pick<
    ApplySectorTemplateResult,
    'added' | 'removed' | 'templates_added' | 'templates_skipped'
  >,
): string {
  const parts: string[] = []
  if (result.added.length > 0) {
    parts.push(plural(result.added.length, 'etapa nueva', 'etapas nuevas'))
  }
  if (result.removed.length > 0) {
    parts.push(
      parts.length > 0
        ? plural(result.removed.length, 'quitada', 'quitadas')
        : plural(result.removed.length, 'etapa quitada', 'etapas quitadas'),
    )
  }
  if (result.templates_added > 0) {
    parts.push(plural(result.templates_added, 'mensaje nuevo', 'mensajes nuevos'))
  }
  const summary =
    parts.length === 0
      ? `Aplicamos la plantilla de ${sectorName}: tus etapas quedaron en el orden de tu giro.`
      : `Aplicamos la plantilla de ${sectorName}: ${parts.join(', ')}.`
  const skipped = result.templates_skipped
  if (skipped <= 0) return summary
  return skipped === 1
    ? `${summary} 1 mensaje de tu giro no se agregó: no cabe en el máximo de ${MESSAGE_TEMPLATES_LIMIT} plantillas o ya tienes uno con el mismo nombre.`
    : `${summary} ${skipped} mensajes de tu giro no se agregaron: no caben en el máximo de ${MESSAGE_TEMPLATES_LIMIT} plantillas o ya tienes otros con el mismo nombre.`
}

/** "Nuevo → Cita agendada → Cita confirmada → Ganado / Perdido" (las cerradas, con el nombre que tengan). */
export function stagesSummary(
  openStages: readonly string[],
  closedStages: readonly string[] = ['Ganado', 'Perdido'],
): string {
  const closed = closedStages.join(' / ')
  return [...openStages, ...(closed ? [closed] : [])].join(' → ')
}
