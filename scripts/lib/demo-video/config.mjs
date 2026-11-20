// Configuración de un video de demostración (demo/<taller>.json): se valida antes de tocar la base o grabar.
// Todo lo que sale en el video viene de aquí; los clientes y teléfonos son inventados y se ven de prueba.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

export class DemoConfigError extends Error {}

/** Variables que entiende "Enviar WhatsApp" (src/features/message-templates/variables.ts). */
export const TEMPLATE_VARIABLES = ['nombre', 'negocio', 'servicio', 'monto', 'responsable']
export const FOLLOW_UPS = ['vencido', 'programado', 'sin']
/** Etapas cerradas del embudo por defecto: no llevan próximo seguimiento. */
export const CLOSED_STAGES = ['Ganado', 'Perdido']

/** Subtítulos por escena (pedido del usuario); el JSON puede cambiarlos con "subtitulos". */
export const DEFAULT_SUBTITLES = {
  inicio: 'Todas sus cotizaciones en un solo lugar',
  tablero: 'Cada trabajo, en su etapa',
  agregar: 'Registran a un cliente en 10 segundos',
  seguimientos: 'Ven a quién falta darle seguimiento',
  whatsapp: 'Y le escriben por WhatsApp en un toque',
  ventas: 'Y saben cuánto vendieron en el mes',
}
export const MAX_WORDS_PER_LINE = 8

/** Contactos de relleno (sin oportunidades), claramente de prueba. */
export const EXTRA_CONTACT_NAMES = [
  'Andrea Demo',
  'Luis Demo',
  'Paola Demo',
  'Héctor Demo',
  'Sofía Demo',
  'Raúl Demo',
]

/**
 * Teléfonos ficticios: +1 202 555 0100–0199 es el rango que Norteamérica reserva para ficción (el mismo que usa
 * docs/ejemplos/clientes-demo-taller.csv). Nunca es el número de alguien.
 */
export function fictionalPhone(index) {
  if (!Number.isInteger(index) || index < 1 || index > 99) {
    throw new DemoConfigError(`No hay teléfono ficticio número ${index}.`)
  }
  return `+1202555${String(100 + index).padStart(4, '0')}`
}

/** "+1 202 555 0111" → "+12025550111" (solo para comparar con los teléfonos ficticios). */
export function digitsOnlyPhone(value) {
  return `+${String(value).replace(/\D/g, '')}`
}

export function isFictionalPhone(value) {
  return /^\+120255501\d\d$/.test(digitsOnlyPhone(value))
}

/** Palabras por línea: los subtítulos se parten en líneas de máximo 8 palabras. */
export function splitSubtitle(text, maxWords = MAX_WORDS_PER_LINE) {
  const words = text.trim().split(/\s+/)
  const lines = []
  for (let i = 0; i < words.length; i += maxWords)
    lines.push(words.slice(i, i + maxWords).join(' '))
  return lines
}

export function slugFromPath(path) {
  return basename(path).replace(/\.json$/i, '')
}

const isText = (value, max) =>
  typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max

/**
 * Valida y normaliza la configuración. Lanza DemoConfigError con todos los problemas juntos para corregirlos de
 * una vez. `slug` sale del nombre del archivo (demo/gt-body-shop.json → gt-body-shop).
 */
export function parseDemoConfig(raw, slug) {
  const problems = []
  const need = (ok, message) => {
    if (!ok) problems.push(message)
  }
  const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  need(raw === data, 'El archivo debe ser un objeto JSON.')
  need(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug ?? ''), `Nombre de archivo no válido: "${slug}".`)

  need(isText(data.taller, 60), '"taller": el nombre del taller (máximo 60 caracteres).')
  need(isText(data.giro, 60), '"giro": por ejemplo "Taller automotriz".')
  const sector = data.sector ?? 'general'
  need(/^[a-z_]+$/.test(sector), '"sector": código del giro en CierreFlow, por ejemplo "general".')
  const usuario = data.usuario ?? 'Equipo'
  need(isText(usuario, 40), '"usuario": nombre del saludo de Inicio (máximo 40 caracteres).')

  const leads = Array.isArray(data.oportunidades) ? data.oportunidades : []
  need(leads.length === 4, '"oportunidades": deben ser exactamente 4.')
  const oportunidades = leads.map((lead, index) => {
    const n = index + 1
    const where = `"oportunidades"[${n}]`
    need(isText(lead?.cliente, 60), `${where}.cliente: nombre inventado del cliente.`)
    need(isText(lead?.servicio, 80), `${where}.servicio: qué trabajo es.`)
    need(isText(lead?.vehiculo, 40), `${where}.vehiculo: por ejemplo "Audi Q3".`)
    need(
      typeof lead?.valor === 'number' && lead.valor > 0 && lead.valor < 10_000_000,
      `${where}.valor: monto en pesos sin IVA, mayor que 0.`,
    )
    need(isText(lead?.etapa, 40), `${where}.etapa: nombre de la etapa del embudo.`)
    need(
      FOLLOW_UPS.includes(lead?.seguimiento),
      `${where}.seguimiento: "vencido", "programado" o "sin".`,
    )
    if (CLOSED_STAGES.includes(lead?.etapa)) {
      need(lead?.seguimiento === 'sin', `${where}: una etapa cerrada no lleva seguimiento.`)
    }
    need(
      lead?.telefono === undefined || isFictionalPhone(lead.telefono),
      `${where}.telefono: solo teléfonos ficticios +1 202 555 0101–0199.`,
    )
    return {
      cliente: String(lead?.cliente ?? '').trim(),
      servicio: String(lead?.servicio ?? '').trim(),
      vehiculo: String(lead?.vehiculo ?? '').trim(),
      titulo: `${String(lead?.servicio ?? '').trim()} — ${String(lead?.vehiculo ?? '').trim()}`,
      valor: Number(lead?.valor),
      etapa: String(lead?.etapa ?? '').trim(),
      seguimiento: lead?.seguimiento,
      telefono: lead?.telefono ? digitsOnlyPhone(lead.telefono) : fictionalPhone(n),
    }
  })
  need(
    oportunidades.filter((lead) => lead.seguimiento === 'vencido').length === 1,
    'Exactamente una oportunidad lleva "seguimiento": "vencido" (la que se abre en Seguimientos).',
  )
  need(
    oportunidades.some((lead) => lead.etapa === 'Ganado'),
    'Al menos una oportunidad en "Ganado", para que Inicio muestre ventas del mes.',
  )
  need(
    new Set(oportunidades.map((lead) => lead.titulo)).size === oportunidades.length,
    'Cada oportunidad necesita un servicio y vehículo distintos.',
  )

  const nuevo = data.nuevoCliente ?? {}
  need(
    isText(nuevo.nombre, 60),
    '"nuevoCliente.nombre": el cliente que se escribe en "Agregar rápido".',
  )
  need(
    isFictionalPhone(nuevo.telefono ?? ''),
    '"nuevoCliente.telefono": ficticio, +1 202 555 0101–0199.',
  )
  need(isText(nuevo.servicio, 80), '"nuevoCliente.servicio": qué le interesa.')
  need(
    typeof nuevo.valor === 'number' && nuevo.valor > 0,
    '"nuevoCliente.valor": monto estimado en pesos.',
  )
  const usedPhones = [...oportunidades.map((lead) => lead.telefono)]
  need(
    !usedPhones.includes(digitsOnlyPhone(nuevo.telefono ?? '')),
    '"nuevoCliente.telefono" no puede ser el de otro cliente del video.',
  )

  const plantilla = data.plantilla ?? {}
  need(isText(plantilla.nombre, 60), '"plantilla.nombre": máximo 60 caracteres.')
  need(isText(plantilla.texto, 1000), '"plantilla.texto": el mensaje, máximo 1000 caracteres.')
  const unknown = [...String(plantilla.texto ?? '').matchAll(/\{([^{}]+)\}/g)]
    .map((match) => match[1])
    .filter((name) => !TEMPLATE_VARIABLES.includes(name))
  need(
    unknown.length === 0,
    `"plantilla.texto": variables desconocidas ${unknown.map((v) => `{${v}}`).join(', ')}. Usa ${TEMPLATE_VARIABLES.map((v) => `{${v}}`).join(', ')}.`,
  )

  need(
    isText(data.cierre, 140),
    '"cierre": texto final de llamada a la acción (máximo 140 caracteres).',
  )
  const subtitulos = { ...DEFAULT_SUBTITLES, ...(data.subtitulos ?? {}) }
  for (const [key, text] of Object.entries(subtitulos)) {
    need(key in DEFAULT_SUBTITLES, `"subtitulos.${key}": no existe esa escena.`)
    need(isText(text, 90), `"subtitulos.${key}": texto de máximo 90 caracteres.`)
  }
  need(
    data.copiarA === undefined ||
      (typeof data.copiarA === 'string' && data.copiarA.endsWith('.mp4')),
    '"copiarA": ruta de un archivo .mp4.',
  )

  if (problems.length > 0) {
    throw new DemoConfigError(`La configuración tiene problemas:\n- ${problems.join('\n- ')}`)
  }
  return {
    slug,
    taller: data.taller.trim(),
    giro: data.giro.trim(),
    sector,
    usuario: usuario.trim(),
    oportunidades,
    nuevoCliente: {
      nombre: nuevo.nombre.trim(),
      telefono: nuevo.telefono.trim(),
      servicio: nuevo.servicio.trim(),
      valor: nuevo.valor,
    },
    plantilla: { nombre: plantilla.nombre.trim(), texto: plantilla.texto.trim() },
    cierre: data.cierre.trim(),
    subtitulos,
    copiarA: data.copiarA ?? null,
    extras: EXTRA_CONTACT_NAMES.map((name, index) => ({
      nombre: name,
      telefono: fictionalPhone(20 + index),
    })),
  }
}

export function loadDemoConfig(path) {
  let raw
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    throw new DemoConfigError(`No se pudo leer ${path}: ${error.message}`)
  }
  return parseDemoConfig(raw, slugFromPath(path))
}
