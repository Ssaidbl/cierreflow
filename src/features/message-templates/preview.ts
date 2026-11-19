import { TEMPLATE_VARIABLE_KEYS } from '@/features/message-templates/variables'

export type TemplateBodyPart = { kind: 'text'; text: string } | { kind: 'variable'; key: string }

// El mismo patrón que variablesIn (variables.ts): una palabra sin espacios entre llaves.
const VARIABLE_PATTERN = /\{([^{}\s]{1,30})\}/g

/**
 * El texto de una plantilla en partes, para mostrar las variables que CierreFlow conoce como etiquetas. Una
 * variable desconocida (p. ej. {cliente}) se queda como texto: así se ve tal como saldría en el mensaje.
 */
export function splitTemplateBody(body: string): TemplateBodyPart[] {
  const parts: TemplateBodyPart[] = []
  let text = ''
  let last = 0
  for (const match of body.matchAll(VARIABLE_PATTERN)) {
    const key = match[1] ?? ''
    const start = match.index
    text += body.slice(last, start)
    last = start + match[0].length
    if ((TEMPLATE_VARIABLE_KEYS as readonly string[]).includes(key)) {
      if (text) parts.push({ kind: 'text', text })
      text = ''
      parts.push({ kind: 'variable', key })
    } else {
      text += match[0]
    }
  }
  text += body.slice(last)
  if (text) parts.push({ kind: 'text', text })
  return parts
}
