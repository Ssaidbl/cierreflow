// Vista previa de "Aplicar plantilla de mi giro" (Configuración → Embudo). Funciones puras que repiten EXACTAMENTE
// las reglas de public.apply_sector_template (migración 20261119100000_pilot_capture_whatsapp_sectors.sql), para
// mostrar qué va a pasar antes de confirmar. La base vuelve a calcularlo todo al aplicar.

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

type MessageRef = { name: string; template_key: string | null }

/**
 * Mensajes del giro que la plantilla agregaría: los que no chocan con uno del negocio por tipo (template_key) ni
 * por nombre sin importar mayúsculas (mismas reglas que los índices únicos de message_templates y el
 * `on conflict do nothing` de apply_sector_template). Nunca se borra ni se cambia uno existente.
 */
export function missingSectorMessages<T extends MessageRef>(
  sectorMessages: readonly T[],
  current: readonly MessageRef[],
): T[] {
  const keys = new Set(current.map((message) => message.template_key).filter(Boolean))
  const names = new Set(current.map((message) => message.name.toLowerCase()))
  const missing: T[] = []
  for (const message of sectorMessages) {
    const name = message.name.toLowerCase()
    if (keys.has(message.template_key) || names.has(name)) continue
    keys.add(message.template_key)
    names.add(name)
    missing.push(message)
  }
  return missing
}

/** Lo que devuelve public.apply_sector_template. */
export type ApplySectorTemplateResult = {
  sector: string
  added: string[]
  removed: string[]
  kept: string[]
  templates_added: number
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** "Aplicamos la plantilla de Barbería: 2 etapas nuevas, 3 quitadas, 5 mensajes nuevos." */
export function appliedTemplateMessage(
  sectorName: string,
  result: Pick<ApplySectorTemplateResult, 'added' | 'removed' | 'templates_added'>,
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
  if (parts.length === 0) {
    return `Aplicamos la plantilla de ${sectorName}: tus etapas quedaron en el orden de tu giro.`
  }
  return `Aplicamos la plantilla de ${sectorName}: ${parts.join(', ')}.`
}

/** "Nuevo → Cita agendada → Cita confirmada → Ganado / Perdido" (las cerradas, con el nombre que tengan). */
export function stagesSummary(
  openStages: readonly string[],
  closedStages: readonly string[] = ['Ganado', 'Perdido'],
): string {
  const closed = closedStages.join(' / ')
  return [...openStages, ...(closed ? [closed] : [])].join(' → ')
}
