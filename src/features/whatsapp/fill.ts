import {
  TEMPLATE_VARIABLE_KEYS,
  type TemplateVariable,
} from '@/features/message-templates/variables'
import type { TeamMember } from '@/features/organizations/team'
import { formatCurrency } from '@/lib/format'

// Llenado de una plantilla de mensaje con los datos del contacto y de la oportunidad. Una variable sin dato se
// deja escrita ({servicio}) para que la persona la vea, la escriba o la borre: nunca se inventa un valor.

export type TemplateValues = Partial<Record<TemplateVariable, string>>

const VARIABLE_PATTERN = /\{([^{}\s]{1,30})\}/g

const isKnown = (name: string): name is TemplateVariable =>
  (TEMPLATE_VARIABLE_KEYS as readonly string[]).includes(name)

/**
 * Reemplaza las variables conocidas que tienen dato. Las que no tienen dato se quedan escritas y se reportan en
 * `missing` (en orden, sin repetir). Las variables desconocidas ({cliente}) se dejan como están.
 */
export function fillTemplate(
  body: string,
  values: TemplateValues,
): { text: string; missing: TemplateVariable[] } {
  const missing: TemplateVariable[] = []
  const text = body.replace(VARIABLE_PATTERN, (match, name: string) => {
    if (!isKnown(name)) return match
    const value = values[name]?.trim()
    if (value) return value
    if (!missing.includes(name)) missing.push(name)
    return match
  })
  return { text, missing }
}

/** Variables conocidas que siguen escritas en el texto (sin llenar), en orden y sin repetir. */
export function unfilledVariables(text: string): TemplateVariable[] {
  const found: TemplateVariable[] = []
  for (const match of text.matchAll(VARIABLE_PATTERN)) {
    const name = match[1] ?? ''
    if (isKnown(name) && !found.includes(name)) found.push(name)
  }
  return found
}

/** Nombre de alguien del equipo para un mensaje a un cliente (solo su nombre: nunca su correo). */
export function memberName(team: TeamMember[] | undefined, userId: string | null): string | null {
  if (!userId) return null
  const name = team?.find((member) => member.userId === userId)?.fullName?.trim()
  return name ? name : null
}

export type TemplateContext = {
  contactFirstName: string | null
  organizationName: string
  lead: { title: string; value: number } | null
  /** Responsable de la oportunidad, del contacto y quien envía (nombres, ya resueltos). */
  leadOwnerName: string | null
  contactOwnerName: string | null
  senderName: string | null
}

/**
 * Datos para las variables:
 * - {nombre}: nombre del contacto (sin apellidos);
 * - {negocio}: nombre del negocio;
 * - {servicio}: servicio de la oportunidad;
 * - {monto}: valor de la oportunidad en pesos, solo si es mayor que 0;
 * - {responsable}: responsable de la oportunidad → del contacto → quien envía el mensaje.
 */
export function templateValues(context: TemplateContext): TemplateValues {
  const values: TemplateValues = {}
  const set = (key: TemplateVariable, value: string | null | undefined) => {
    const trimmed = value?.trim()
    if (trimmed) values[key] = trimmed
  }
  set('nombre', context.contactFirstName)
  set('negocio', context.organizationName)
  set('servicio', context.lead?.title)
  if (context.lead && context.lead.value > 0) set('monto', formatCurrency(context.lead.value))
  set('responsable', context.leadOwnerName ?? context.contactOwnerName ?? context.senderName)
  return values
}

/** "{servicio}" · "{servicio} y {monto}" · "{nombre}, {servicio} y {monto}". */
export function listVariables(names: readonly string[]): string {
  const written = names.map((name) => `{${name}}`)
  if (written.length <= 1) return written.join('')
  return `${written.slice(0, -1).join(', ')} y ${written.at(-1)}`
}
