// Variables de las plantillas de mensaje. Se escriben entre llaves en el texto y se llenan con los datos del
// contacto y de la oportunidad al momento de escribirle a un cliente (src/features/whatsapp).

export const TEMPLATE_VARIABLES = [
  {
    key: 'nombre',
    label: 'Nombre del cliente',
    description: 'El nombre del contacto (sin apellidos).',
  },
  { key: 'negocio', label: 'Tu negocio', description: 'El nombre de tu negocio en CierreFlow.' },
  {
    key: 'servicio',
    label: 'Servicio',
    description: 'Lo que le interesa: el servicio de la oportunidad.',
  },
  { key: 'monto', label: 'Monto', description: 'El valor estimado de la oportunidad, en pesos.' },
  {
    key: 'responsable',
    label: 'Responsable',
    description:
      'Quien atiende la oportunidad o al cliente; si no hay nadie, quien envía el mensaje.',
  },
] as const

export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number]['key']

export const TEMPLATE_VARIABLE_KEYS: readonly TemplateVariable[] = TEMPLATE_VARIABLES.map(
  (v) => v.key,
)

const VARIABLE_PATTERN = /\{([^{}\s]{1,30})\}/g

/** Las variables escritas en el texto, en orden y sin repetir (también las que no existen). */
export function variablesIn(text: string): string[] {
  const found = new Set<string>()
  for (const match of text.matchAll(VARIABLE_PATTERN)) found.add(match[1] ?? '')
  return [...found].filter(Boolean)
}

/** Variables escritas que CierreFlow no conoce, por ejemplo {cliente}. */
export function unknownVariables(text: string): string[] {
  return variablesIn(text).filter(
    (name) => !(TEMPLATE_VARIABLE_KEYS as readonly string[]).includes(name),
  )
}
