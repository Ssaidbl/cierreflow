import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { isWhatsAppLinkActivity } from '@/features/activities/catalogs'
import { activityTitle } from '@/features/dashboard/rules'
import type { TeamMember } from '@/features/organizations/team'
import {
  fillTemplate,
  listVariables,
  memberName,
  templateValues,
  unfilledVariables,
  type TemplateContext,
} from '@/features/whatsapp/fill'
import {
  buildWhatsAppLink,
  isWhatsAppReady,
  normalizeLineBreaks,
  whatsappDigits,
} from '@/features/whatsapp/link'
import {
  followUpGoesToLead,
  followUpTaskTitle,
  whatsAppActivityTarget,
  whatsAppMetadata,
} from '@/features/whatsapp/mutations'
import {
  clearPendingWhatsApp,
  parsePendingWhatsApp,
  PENDING_TTL_MS,
  pendingWhatsAppKey,
  readPendingWhatsApp,
  savePendingWhatsApp,
  type PendingWhatsApp,
} from '@/features/whatsapp/pending'
import { formatCurrency } from '@/lib/format'

/** El texto que lleva el enlace, ya decodificado (null si no lleva ?text). */
function textOf(link: string | null): string | null {
  if (!link) return null
  const index = link.indexOf('?text=')
  return index === -1 ? null : decodeURIComponent(link.slice(index + '?text='.length))
}

describe('enlace de WhatsApp (wa.me)', () => {
  it('acentos y signos de español: el texto se codifica y regresa igual', () => {
    const text = 'Hola Lucía, ¿cómo estás?'
    const link = buildWhatsAppLink('+525512345678', text)
    expect(link).toBe(`https://wa.me/525512345678?text=${encodeURIComponent(text)}`)
    expect(link).not.toMatch(/[\sí¿ó]/)
    expect(textOf(link)).toBe(text)
  })

  it('emojis y caracteres reservados de la URL (&, ?, #, +, %)', () => {
    const text = 'Gracias 👍 Total: $1,500 & IVA? #12 +1 al 100%'
    const link = buildWhatsAppLink('+525512345678', text)
    expect(link?.split('?')).toHaveLength(2)
    expect(link).not.toContain('#')
    expect(link).not.toContain('👍')
    expect(textOf(link)).toBe(text)
  })

  it('saltos de línea: \\n se conserva; \\r\\n y \\r quedan como \\n', () => {
    expect(textOf(buildWhatsAppLink('+525512345678', 'Hola\nAdiós'))).toBe('Hola\nAdiós')
    expect(buildWhatsAppLink('+525512345678', 'Hola\nAdiós')).toContain('Hola%0AAdi%C3%B3s')
    expect(textOf(buildWhatsAppLink('+525512345678', 'Uno\r\nDos\rTres'))).toBe('Uno\nDos\nTres')
    expect(normalizeLineBreaks('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
  })

  it('número: sin "+"; el celular viejo de México (+52 1) pierde el 1', () => {
    expect(buildWhatsAppLink('+5215512345678', 'Hola')).toMatch(/^https:\/\/wa\.me\/525512345678\?/)
    expect(buildWhatsAppLink('+525512345678', '')).toBe('https://wa.me/525512345678')
    expect(buildWhatsAppLink('+14155550100', '')).toBe('https://wa.me/14155550100')
    expect(whatsappDigits('+52 55 1234 5678')).toBe('525512345678')
    expect(whatsappDigits('+5215512345678')).toBe('525512345678')
  })

  it('sin texto (o solo espacios) no lleva ?text', () => {
    expect(buildWhatsAppLink('+525512345678')).toBe('https://wa.me/525512345678')
    expect(buildWhatsAppLink('+525512345678', '   \n ')).toBe('https://wa.me/525512345678')
  })

  it('un teléfono vacío o inválido no da enlace', () => {
    for (const phone of [null, undefined, '', '   ', 'abc', '+52', '+1234567', '+0525512345678']) {
      expect(buildWhatsAppLink(phone, 'Hola')).toBeNull()
    }
    // Sin "+" no se adivina el país.
    expect(buildWhatsAppLink('5512345678', 'Hola')).toBeNull()
    // Más de 15 dígitos.
    expect(buildWhatsAppLink('+5255123456789012', 'Hola')).toBeNull()
  })

  it('¿se le puede escribir? Solo con un número válido', () => {
    expect(isWhatsAppReady('+525511110001')).toBe(true)
    expect(isWhatsAppReady('+5215512345678')).toBe(true)
    expect(isWhatsAppReady('+14155550100')).toBe(true)
    expect(isWhatsAppReady(null)).toBe(false)
    expect(isWhatsAppReady('')).toBe(false)
    expect(isWhatsAppReady('+5255')).toBe(false)
    expect(isWhatsAppReady('5512345678')).toBe(false)
  })
})

describe('plantillas: llenar las variables', () => {
  const body =
    'Hola {nombre}, soy {responsable} de {negocio}. ¿Pudiste revisar la cotización de {servicio} por {monto}?'

  it('con todos los datos no queda ninguna variable', () => {
    const result = fillTemplate(body, {
      nombre: 'Lucía',
      responsable: 'Olga',
      negocio: 'Taller Demo',
      servicio: 'Mantenimiento de flotilla',
      monto: '$45,000.00',
    })
    expect(result.text).toBe(
      'Hola Lucía, soy Olga de Taller Demo. ¿Pudiste revisar la cotización de Mantenimiento de flotilla por $45,000.00?',
    )
    expect(result.missing).toEqual([])
  })

  it('sin dato: la variable se queda escrita y se reporta una vez, en orden', () => {
    const result = fillTemplate(`${body} {servicio}`, {
      nombre: 'Lucía',
      responsable: 'Olga',
      negocio: 'Taller Demo',
      monto: '   ',
    })
    expect(result.text).toContain('la cotización de {servicio} por {monto}? {servicio}')
    expect(result.missing).toEqual(['servicio', 'monto'])
    expect(unfilledVariables(result.text)).toEqual(['servicio', 'monto'])
  })

  it('una variable desconocida se deja igual y no se reporta', () => {
    const result = fillTemplate('Hola {cliente}, soy {nombre} {Nombre} { nombre }', {
      nombre: 'Ana',
    })
    expect(result.text).toBe('Hola {cliente}, soy Ana {Nombre} { nombre }')
    expect(result.missing).toEqual([])
    expect(unfilledVariables('Hola {cliente}')).toEqual([])
  })

  const team: TeamMember[] = [
    { userId: 'u-lead', role: 'member', fullName: 'Mara', email: 'm@example.com', joinedAt: '' },
    { userId: 'u-contact', role: 'admin', fullName: 'Adán', email: 'a@example.com', joinedAt: '' },
    { userId: 'u-me', role: 'owner', fullName: 'Olga', email: 'o@example.com', joinedAt: '' },
    { userId: 'u-noname', role: 'member', fullName: null, email: 'x@example.com', joinedAt: '' },
  ]
  const context = (overrides: Partial<TemplateContext> = {}): TemplateContext => ({
    contactFirstName: 'Lucía',
    organizationName: 'Taller Demo',
    lead: { title: 'Mantenimiento de flotilla', value: 45000 },
    leadOwnerName: memberName(team, 'u-lead'),
    contactOwnerName: memberName(team, 'u-contact'),
    senderName: memberName(team, 'u-me'),
    ...overrides,
  })

  it('datos: nombre, negocio, servicio, monto en pesos y responsable', () => {
    expect(templateValues(context())).toEqual({
      nombre: 'Lucía',
      negocio: 'Taller Demo',
      servicio: 'Mantenimiento de flotilla',
      monto: formatCurrency(45000),
      responsable: 'Mara',
    })
    expect(formatCurrency(45000)).toBe('$45,000.00')
  })

  it('monto 0 (o sin oportunidad) no llena {monto} ni {servicio}', () => {
    const zero = templateValues(context({ lead: { title: 'Afinación', value: 0 } }))
    expect(zero.monto).toBeUndefined()
    expect(fillTemplate('Por {monto}', zero)).toEqual({ text: 'Por {monto}', missing: ['monto'] })
    const none = templateValues(context({ lead: null, leadOwnerName: null }))
    expect(none.servicio).toBeUndefined()
    expect(none.monto).toBeUndefined()
  })

  it('responsable: el de la oportunidad → el del contacto → quien envía', () => {
    expect(templateValues(context()).responsable).toBe('Mara')
    expect(templateValues(context({ leadOwnerName: null })).responsable).toBe('Adán')
    expect(
      templateValues(context({ leadOwnerName: null, contactOwnerName: null })).responsable,
    ).toBe('Olga')
    expect(
      templateValues(context({ leadOwnerName: null, contactOwnerName: null, senderName: null }))
        .responsable,
    ).toBeUndefined()
  })

  it('el nombre de alguien del equipo nunca es su correo', () => {
    expect(memberName(team, 'u-noname')).toBeNull()
    expect(memberName(team, 'u-otro')).toBeNull()
    expect(memberName(undefined, 'u-me')).toBeNull()
    expect(memberName(team, null)).toBeNull()
  })

  it('aviso: lista de variables en español', () => {
    expect(listVariables(['servicio'])).toBe('{servicio}')
    expect(listVariables(['servicio', 'monto'])).toBe('{servicio} y {monto}')
    expect(listVariables(['nombre', 'servicio', 'monto'])).toBe('{nombre}, {servicio} y {monto}')
  })
})

describe('registro del mensaje y próximo seguimiento', () => {
  const record: PendingWhatsApp = {
    id: 'p1',
    contactId: 'c1',
    leadId: 'l1',
    leadActive: true,
    contactFirstName: 'Lucía',
    text: 'Hola Lucía',
    templateName: 'Seguimiento de cotización',
    createdAt: Date.now(),
  }

  it('va en la oportunidad si la hay; si no, en el contacto', () => {
    expect(whatsAppActivityTarget(record)).toEqual({ kind: 'lead', id: 'l1' })
    expect(whatsAppActivityTarget({ ...record, leadId: null })).toEqual({
      kind: 'contact',
      id: 'c1',
    })
  })

  it('metadata: via wa_link y la plantilla solo si se usó una', () => {
    expect(whatsAppMetadata(record)).toEqual({
      via: 'wa_link',
      template_name: 'Seguimiento de cotización',
    })
    expect(whatsAppMetadata({ ...record, templateName: null })).toEqual({ via: 'wa_link' })
  })

  it('seguimiento: en la oportunidad activa; si no hay o está cerrada, en una tarea', () => {
    expect(followUpGoesToLead(record)).toBe(true)
    expect(followUpGoesToLead({ ...record, leadActive: false })).toBe(false)
    expect(followUpGoesToLead({ ...record, leadId: null, leadActive: false })).toBe(false)
    expect(followUpTaskTitle('Lucía')).toBe('Dar seguimiento por WhatsApp a Lucía')
  })

  it('historial e Inicio: "Mensaje de WhatsApp" solo para los abiertos con el enlace', () => {
    expect(isWhatsAppLinkActivity('whatsapp', { via: 'wa_link' })).toBe(true)
    expect(isWhatsAppLinkActivity('whatsapp', {})).toBe(false)
    expect(isWhatsAppLinkActivity('note', { via: 'wa_link' })).toBe(false)
    expect(activityTitle('whatsapp', { via: 'wa_link', template_name: 'Agradecimiento' })).toBe(
      'Mensaje de WhatsApp',
    )
    expect(activityTitle('whatsapp', {})).toBe('WhatsApp')
  })
})

describe('mensaje pendiente de confirmar (sessionStorage)', () => {
  let store: Map<string, string>
  let failing = false
  const NOW = Date.UTC(2026, 10, 18, 18, 0)
  const pending = (overrides: Partial<PendingWhatsApp> = {}): PendingWhatsApp => ({
    id: 'p1',
    contactId: 'c1',
    leadId: null,
    leadActive: false,
    contactFirstName: 'Lucía',
    text: 'Hola Lucía\n¿cómo estás?',
    templateName: null,
    createdAt: NOW,
    ...overrides,
  })

  beforeEach(() => {
    store = new Map()
    failing = false
    const check = () => {
      if (failing) throw new Error('almacenamiento bloqueado')
    }
    vi.stubGlobal('window', {
      sessionStorage: {
        getItem: (key: string) => (check(), store.get(key) ?? null),
        setItem: (key: string, value: string) => (check(), store.set(key, value)),
        removeItem: (key: string) => (check(), store.delete(key)),
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('se guarda por persona y negocio, y se vuelve a leer igual', () => {
    savePendingWhatsApp('user-1', 'org-1', pending())
    expect(store.has(pendingWhatsAppKey('user-1', 'org-1'))).toBe(true)
    expect(readPendingWhatsApp('user-1', 'org-1', NOW + 60_000)).toEqual(pending())
    expect(readPendingWhatsApp('user-2', 'org-1', NOW)).toBeNull()
    expect(readPendingWhatsApp('user-1', 'org-2', NOW)).toBeNull()
  })

  it('al responder se borra', () => {
    savePendingWhatsApp('user-1', 'org-1', pending())
    clearPendingWhatsApp('user-1', 'org-1')
    expect(readPendingWhatsApp('user-1', 'org-1', NOW)).toBeNull()
    expect(store.size).toBe(0)
  })

  it('responder por un mensaje no borra otro que se abrió después', () => {
    // clearPendingWhatsApp revisa el vencimiento con la hora real.
    const createdAt = Date.now()
    savePendingWhatsApp('user-1', 'org-1', pending({ id: 'nuevo', createdAt }))
    clearPendingWhatsApp('user-1', 'org-1', 'viejo')
    expect(readPendingWhatsApp('user-1', 'org-1', createdAt + 1000)?.id).toBe('nuevo')
    clearPendingWhatsApp('user-1', 'org-1', 'nuevo')
    expect(store.size).toBe(0)
  })

  it('vence a las 24 horas (y lo vencido se borra)', () => {
    savePendingWhatsApp('user-1', 'org-1', pending())
    expect(readPendingWhatsApp('user-1', 'org-1', NOW + PENDING_TTL_MS)).not.toBeNull()
    expect(readPendingWhatsApp('user-1', 'org-1', NOW + PENDING_TTL_MS + 1)).toBeNull()
    expect(store.size).toBe(0)
  })

  it('un registro dañado o incompleto no cuenta y se borra', () => {
    const key = pendingWhatsAppKey('user-1', 'org-1')
    store.set(key, '{no es json')
    expect(readPendingWhatsApp('user-1', 'org-1', NOW)).toBeNull()
    expect(store.has(key)).toBe(false)
    for (const broken of [
      { ...pending(), text: '  ' },
      { ...pending(), contactId: '' },
      { ...pending(), leadId: 5 },
      { ...pending(), createdAt: 'ayer' },
      { ...pending(), leadActive: undefined },
      null,
      [],
    ]) {
      expect(parsePendingWhatsApp(JSON.stringify(broken), NOW)).toBeNull()
    }
  })

  it('sin almacenamiento (modo privado, bloqueado) no falla: simplemente no hay pendiente', () => {
    failing = true
    expect(() => savePendingWhatsApp('user-1', 'org-1', pending())).not.toThrow()
    expect(readPendingWhatsApp('user-1', 'org-1', NOW)).toBeNull()
    expect(() => clearPendingWhatsApp('user-1', 'org-1')).not.toThrow()
  })
})
