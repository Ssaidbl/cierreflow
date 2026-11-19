import {
  ACTIVITY_TYPES,
  isWhatsAppLinkActivity,
  WHATSAPP_LINK_TITLE,
  type ActivityType,
} from '@/features/activities/catalogs'
import { formatDate } from '@/lib/format'

const percent = new Intl.NumberFormat('es-MX', { style: 'percent', maximumFractionDigits: 0 })

/** "1 nov 2026 – 30 nov 2026": el fin del periodo es exclusivo, así que se muestra el día anterior. */
export function periodLabel(start: string, end: string): string {
  const lastDay = new Date(new Date(end).getTime() - 1)
  return `${formatDate(start)} – ${formatDate(lastDay)}`
}

/** "50 %" o "Sin cierres" cuando no hubo ganadas ni perdidas en el periodo. */
export function closeRateLabel(rate: number | null): string {
  return rate === null ? 'Sin cierres' : percent.format(rate)
}

/** Parte de cada etapa en el valor del embudo activo (0 a 1), para el ancho de su barra. */
export function shareOf(value: number, values: number[]): number {
  const max = Math.max(0, ...values)
  return max === 0 ? 0 : value / max
}

/** Qué pasó, en pocas palabras. */
export function activityTitle(type: string, metadata: Record<string, unknown>): string {
  if (type === 'stage_change') {
    const to = typeof metadata.to_stage_name === 'string' ? metadata.to_stage_name : 'otra etapa'
    if (metadata.to_stage_type === 'won') return `Ganó la venta (${to})`
    if (metadata.to_stage_type === 'lost') return `Marcó como perdida (${to})`
    return `Movió a ${to}`
  }
  if (isWhatsAppLinkActivity(type, metadata)) return WHATSAPP_LINK_TITLE
  return Object.hasOwn(ACTIVITY_TYPES, type) ? ACTIVITY_TYPES[type as ActivityType] : 'Actividad'
}

export type GettingStartedStep = { key: string; label: string; done: boolean }

/** Pasos para empezar en un negocio nuevo. */
export function gettingStartedSteps(summary: {
  totalContacts: number
  totalLeads: number
  hasWon: boolean
}): GettingStartedStep[] {
  return [
    { key: 'contact', label: 'Registra tu primer contacto', done: summary.totalContacts > 0 },
    { key: 'lead', label: 'Crea una oportunidad para ese contacto', done: summary.totalLeads > 0 },
    { key: 'won', label: 'Muévela por el embudo hasta "Ganado"', done: summary.hasWon },
  ]
}

/** Negocio recién creado: sin contactos ni oportunidades. Solo se muestran los pasos para empezar. */
export function isBrandNew(summary: { totalContacts: number; totalLeads: number }): boolean {
  return summary.totalContacts === 0 && summary.totalLeads === 0
}
