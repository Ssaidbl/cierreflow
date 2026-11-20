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
export const MUSIC_STYLES = ['completa', 'fondo']
/** Audio por defecto (los videos de talleres): música completa, efectos 20 dB arriba, −20 LUFS. */
export const DEFAULT_AUDIO = { lufs: -20, musica: 'completa', efectosDb: 20, realceDb: 0 }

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

/**
 * Historias del video. "clasica": Inicio, tablero, Agregar rápido, Seguimientos y ventas, con 4 oportunidades (los
 * videos de prospección). "cotizaciones": el problema (chat), registrar, tablero con el dinero por etapa,
 * seguimientos, WhatsApp y mover una cotización a la ganada, con 4 a 12 oportunidades.
 */
export const STORIES = ['clasica', 'cotizaciones']

/** Textos de la historia "cotizaciones" (máximo 8 palabras cada uno). */
export const QUOTE_SUBTITLES = {
  problema: 'Cotizas por WhatsApp…',
  problemaRemate: '…y muchas se quedan en “lo pienso”',
  agregar: 'Registra una cotización en segundos',
  tablero: 'Cada etapa, con su dinero en juego',
  seguimientos: 'Hoy te dice a quién escribirle',
  whatsapp: 'El mensaje ya va escrito',
  ganar: 'Cierras la venta y el total sube',
}

/** El chat de la escena del problema (ilustración, no la app). `de`: "cliente" o "taller". */
export const DEFAULT_PROBLEM_CHAT = [
  { de: 'cliente', texto: 'Buenas, ¿cuánto me cobran por este golpe?', foto: true },
  { de: 'taller', texto: 'Queda en $4,500 con pintura' },
  { de: 'cliente', texto: 'Ok, lo pienso y le aviso' },
]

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

/** Caracteres que caben cómodos en una línea de subtítulo (70 px de alto en un lienzo de 1080). */
export const MAX_CHARS_PER_LINE = 26

/**
 * Parte un subtítulo en líneas parejas: las menos posibles (máximo 8 palabras y ~26 caracteres por línea) y, entre
 * todas las formas de partirlo en ese número de líneas, la que deja la línea más larga lo más corta posible. Así no
 * queda una palabra sola abajo ("…en un solo / lugar").
 */
export function splitSubtitle(text, maxWords = MAX_WORDS_PER_LINE, maxChars = MAX_CHARS_PER_LINE) {
  const words = text.trim().split(/\s+/)
  const chars = words.join(' ').length
  const count = Math.min(
    words.length,
    Math.max(Math.ceil(words.length / maxWords), Math.ceil(chars / maxChars)),
  )
  const width = (from, to) => words.slice(from, to).join(' ').length
  // best(i, k): la mejor partición de words[i..] en k líneas → [línea más larga, cortes].
  const memo = new Map()
  const best = (i, k) => {
    const key = `${i}:${k}`
    if (memo.has(key)) return memo.get(key)
    let result = null
    if (k === 1) {
      result = words.length - i <= maxWords ? [width(i, words.length), []] : null
    } else {
      for (let j = i + 1; j <= Math.min(words.length - k + 1, i + maxWords); j += 1) {
        const rest = best(j, k - 1)
        if (!rest) continue
        const longest = Math.max(width(i, j), rest[0])
        if (!result || longest < result[0]) result = [longest, [j, ...rest[1]]]
      }
    }
    memo.set(key, result)
    return result
  }
  const cuts = [0, ...(best(0, count)?.[1] ?? []), words.length]
  return cuts.slice(1).map((end, i) => words.slice(cuts[i], end).join(' '))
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

  // Etapas propias (opcional): reemplazan las del giro. Sin ellas, las del giro más Ganado y Perdido.
  let etapas = null
  if (data.etapas !== undefined) {
    const raw = data.etapas ?? {}
    const abiertas = Array.isArray(raw.abiertas) ? raw.abiertas.map((n) => String(n).trim()) : []
    need(
      abiertas.length >= 1 && abiertas.length <= 8 && abiertas.every((n) => isText(n, 40)),
      '"etapas.abiertas": de 1 a 8 nombres de etapa (máximo 40 caracteres).',
    )
    need(
      isText(raw.ganada, 40),
      '"etapas.ganada": la etapa de venta registrada, por ejemplo "Entregado".',
    )
    need(
      isText(raw.perdida, 40),
      '"etapas.perdida": la etapa de perdidas, por ejemplo "No se concretó".',
    )
    etapas = {
      abiertas,
      ganada: String(raw.ganada ?? '').trim(),
      perdida: String(raw.perdida ?? '').trim(),
    }
    const all = [...etapas.abiertas, etapas.ganada, etapas.perdida]
    need(
      new Set(all.map((n) => n.toLowerCase())).size === all.length,
      '"etapas": sin nombres repetidos.',
    )
  }
  const wonStage = etapas?.ganada ?? 'Ganado'
  const closedStages = etapas ? [etapas.ganada, etapas.perdida] : CLOSED_STAGES

  const historia = data.historia ?? 'clasica'
  need(STORIES.includes(historia), `"historia": ${STORIES.map((s) => `"${s}"`).join(' o ')}.`)
  const quotes = historia === 'cotizaciones'
  const leads = Array.isArray(data.oportunidades) ? data.oportunidades : []
  need(
    quotes ? leads.length >= 4 && leads.length <= 12 : leads.length === 4,
    quotes ? '"oportunidades": de 4 a 12.' : '"oportunidades": deben ser exactamente 4.',
  )
  const oportunidades = leads.map((lead, index) => {
    const n = index + 1
    const where = `"oportunidades"[${n}]`
    need(isText(lead?.cliente, 60), `${where}.cliente: nombre inventado del cliente.`)
    need(isText(lead?.servicio, 80), `${where}.servicio: qué trabajo es.`)
    need(
      lead?.vehiculo === undefined || isText(lead.vehiculo, 40),
      `${where}.vehiculo (opcional): por ejemplo "Audi Q3".`,
    )
    need(
      lead?.nombre === undefined ||
        (isText(lead.nombre, 60) &&
          String(lead?.cliente ?? '')
            .trim()
            .startsWith(lead.nombre.trim())),
      `${where}.nombre (opcional): el inicio de "cliente" que se usa en {nombre}, por ejemplo "Familia Garza".`,
    )
    need(
      typeof lead?.valor === 'number' && lead.valor > 0 && lead.valor < 10_000_000,
      `${where}.valor: monto en pesos sin IVA, mayor que 0.`,
    )
    need(isText(lead?.etapa, 40), `${where}.etapa: nombre de la etapa del embudo.`)
    if (etapas && isText(lead?.etapa, 40)) {
      need(
        [...etapas.abiertas, etapas.ganada, etapas.perdida].includes(lead.etapa.trim()),
        `${where}.etapa: "${lead.etapa}" no está en "etapas".`,
      )
    }
    need(
      FOLLOW_UPS.includes(lead?.seguimiento),
      `${where}.seguimiento: "vencido", "programado" o "sin".`,
    )
    if (closedStages.includes(lead?.etapa)) {
      need(lead?.seguimiento === 'sin', `${where}: una etapa cerrada no lleva seguimiento.`)
    }
    need(
      lead?.telefono === undefined || isFictionalPhone(lead.telefono),
      `${where}.telefono: solo teléfonos ficticios +1 202 555 0101–0199.`,
    )
    need(
      lead?.creadaHace === undefined ||
        (Number.isInteger(lead.creadaHace) && lead.creadaHace >= 0 && lead.creadaHace <= 60),
      `${where}.creadaHace (opcional): hace cuántos días se registró (0 a 60).`,
    )
    // Días del próximo seguimiento: negativo = vencido hace N días; positivo = dentro de N días.
    const dias = lead?.seguimientoDias
    need(
      dias === undefined ||
        (Number.isInteger(dias) &&
          ((lead?.seguimiento === 'vencido' && dias <= -1 && dias >= -30) ||
            (lead?.seguimiento === 'programado' && dias >= 1 && dias <= 30))),
      `${where}.seguimientoDias (opcional): de -30 a -1 si está "vencido", de 1 a 30 si está "programado".`,
    )
    need(
      lead?.abrir === undefined || (quotes && typeof lead.abrir === 'boolean'),
      `${where}.abrir: solo en "historia": "cotizaciones" (true = la que se abre en Seguimientos).`,
    )
    need(
      lead?.ganar === undefined || (quotes && typeof lead.ganar === 'boolean'),
      `${where}.ganar: solo en "historia": "cotizaciones" (true = la que se mueve a la ganada).`,
    )
    const servicio = String(lead?.servicio ?? '').trim()
    const vehiculo = String(lead?.vehiculo ?? '').trim()
    return {
      cliente: String(lead?.cliente ?? '').trim(),
      nombre: lead?.nombre ? String(lead.nombre).trim() : null,
      servicio,
      vehiculo,
      titulo: vehiculo ? `${servicio} — ${vehiculo}` : servicio,
      valor: Number(lead?.valor),
      etapa: String(lead?.etapa ?? '').trim(),
      seguimiento: lead?.seguimiento,
      seguimientoDias:
        dias ??
        (lead?.seguimiento === 'vencido' ? -1 : lead?.seguimiento === 'programado' ? 2 : null),
      creadaHace: lead?.creadaHace ?? null,
      abrir: lead?.abrir === true || (!quotes && lead?.seguimiento === 'vencido'),
      ganar: lead?.ganar === true,
      telefono: lead?.telefono ? digitsOnlyPhone(lead.telefono) : fictionalPhone(n),
    }
  })
  if (quotes) {
    const toOpen = oportunidades.filter((lead) => lead.abrir)
    need(
      toOpen.length === 1 && toOpen[0].seguimiento === 'vencido',
      'Exactamente una oportunidad lleva "abrir": true y su seguimiento está "vencido" (la que se abre en Seguimientos).',
    )
    const toWin = oportunidades.filter((lead) => lead.ganar)
    need(
      toWin.length === 1 && !closedStages.includes(toWin[0].etapa) && !toWin[0].abrir,
      'Exactamente una oportunidad lleva "ganar": true, en una etapa abierta y distinta de la que se abre (la que se mueve a la ganada).',
    )
    need(
      new Set(oportunidades.map((lead) => lead.telefono)).size === oportunidades.length,
      'Cada cliente necesita un teléfono distinto.',
    )
  } else {
    need(
      oportunidades.filter((lead) => lead.seguimiento === 'vencido').length === 1,
      'Exactamente una oportunidad lleva "seguimiento": "vencido" (la que se abre en Seguimientos).',
    )
  }
  need(
    oportunidades.some((lead) => lead.etapa === wonStage),
    `Al menos una oportunidad en "${wonStage}", para que Inicio muestre ventas del mes.`,
  )
  need(
    new Set(oportunidades.map((lead) => lead.titulo)).size === oportunidades.length,
    'Cada oportunidad necesita un servicio (y vehículo, si lo lleva) distinto.',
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
    '"cierre": la frase final (máximo 140 caracteres). Lo que va después de " · " sale como firma.',
  )
  need(
    data.cierreContacto === undefined || typeof data.cierreContacto === 'boolean',
    '"cierreContacto": true (muestra el correo de contacto en el cierre) o false.',
  )
  const audioRaw = data.audio ?? {}
  const audio = { ...DEFAULT_AUDIO, ...audioRaw }
  need(
    typeof audio.lufs === 'number' && audio.lufs >= -30 && audio.lufs <= -10,
    '"audio.lufs": volumen final entre -30 y -10.',
  )
  need(MUSIC_STYLES.includes(audio.musica), '"audio.musica": "completa" o "fondo".')
  need(
    typeof audio.efectosDb === 'number' && audio.efectosDb >= 6 && audio.efectosDb <= 30,
    '"audio.efectosDb": cuántos dB va el pico de un "pop" sobre la música (6 a 30).',
  )
  need(
    typeof audio.realceDb === 'number' && audio.realceDb >= 0 && audio.realceDb <= 8,
    '"audio.realceDb": cuánto sube la música en la portada y el cierre (0 a 8 dB).',
  )
  for (const key of Object.keys(audioRaw)) {
    need(key in DEFAULT_AUDIO, `"audio.${key}": no existe esa opción.`)
  }
  const baseSubtitles = quotes ? QUOTE_SUBTITLES : DEFAULT_SUBTITLES
  const subtitulos = { ...baseSubtitles, ...(data.subtitulos ?? {}) }
  for (const [key, text] of Object.entries(subtitulos)) {
    need(key in baseSubtitles, `"subtitulos.${key}": no existe esa escena.`)
    need(isText(text, 90), `"subtitulos.${key}": texto de máximo 90 caracteres.`)
    if (quotes) {
      need(
        String(text).trim().split(/\s+/).length <= MAX_WORDS_PER_LINE,
        `"subtitulos.${key}": máximo ${MAX_WORDS_PER_LINE} palabras.`,
      )
    }
  }
  need(
    data.portada === undefined || (quotes && typeof data.portada === 'boolean'),
    '"portada": solo en "historia": "cotizaciones" (true = el video abre con la portada "Así se vería … en CierreFlow").',
  )
  const chatRaw = data.problema?.chat ?? DEFAULT_PROBLEM_CHAT
  need(data.problema === undefined || quotes, '"problema": solo en "historia": "cotizaciones".')
  need(
    Array.isArray(chatRaw) &&
      chatRaw.length === 3 &&
      chatRaw.every((m) => ['cliente', 'taller'].includes(m?.de) && isText(m?.texto, 60)),
    '"problema.chat": 3 mensajes { "de": "cliente" | "taller", "texto": máximo 60 caracteres }.',
  )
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
    historia,
    // La historia clásica siempre abre con la portada; en "cotizaciones" es opcional (antes del problema).
    portada: quotes ? data.portada === true : true,
    oportunidades,
    problema: {
      chat: (Array.isArray(chatRaw) ? chatRaw : []).map((m) => ({
        de: m.de,
        texto: String(m.texto).trim(),
        foto: m.foto === true,
      })),
    },
    nuevoCliente: {
      nombre: nuevo.nombre.trim(),
      telefono: nuevo.telefono.trim(),
      servicio: nuevo.servicio.trim(),
      valor: nuevo.valor,
    },
    plantilla: { nombre: plantilla.nombre.trim(), texto: plantilla.texto.trim() },
    cierre: data.cierre.trim(),
    cierreContacto: data.cierreContacto ?? true,
    etapas,
    etapaGanada: wonStage,
    audio,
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
