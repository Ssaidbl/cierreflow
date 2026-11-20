import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  DemoConfigError,
  fictionalPhone,
  isFictionalPhone,
  loadDemoConfig,
  parseDemoConfig,
  splitSubtitle,
} from '../../scripts/lib/demo-video/config.mjs'
import {
  frameList,
  sceneWindows,
  subtitleTrack,
  zoomExpressions,
  type DemoTimeline,
} from '../../scripts/lib/demo-video/timeline.mjs'

// `pnpm demo:video` (scripts/demo-video.mjs): la validación del JSON y los cálculos de la línea de tiempo. La
// grabación y ffmpeg se comprueban corriendo el comando (docs/DEMO-VIDEOS.md).

const gt = JSON.parse(readFileSync('demo/gt-body-shop.json', 'utf8')) as Record<string, unknown>
const withChanges = (changes: Record<string, unknown>) => ({ ...structuredClone(gt), ...changes })
const problemsOf = (raw: unknown) => {
  try {
    parseDemoConfig(raw, 'taller-demo')
    return ''
  } catch (error) {
    expect(error).toBeInstanceOf(DemoConfigError)
    return (error as Error).message
  }
}
const leads = () => structuredClone(gt.oportunidades) as Record<string, unknown>[]

describe('config del video demo', () => {
  it('acepta demo/gt-body-shop.json con lo que pidió el taller', () => {
    const config = loadDemoConfig('demo/gt-body-shop.json')
    expect(config.slug).toBe('gt-body-shop')
    expect(config.taller).toBe('GT Body Shop')
    expect(
      config.oportunidades.map((lead) => [lead.titulo, lead.valor, lead.etapa, lead.seguimiento]),
    ).toEqual([
      ['Pintura de 2 puertas — Audi Q3', 9500, 'Cotización enviada', 'vencido'],
      ['Pintura de 6 piezas + pulida espejo — Mazda 3', 14000, 'Negociación', 'programado'],
      ['Hojalatería y pintura de facia — Nissan Versa', 4800, 'Nuevo', 'sin'],
      ['Pulido y pintura de rines — Jetta', 3200, 'Ganado', 'sin'],
    ])
    expect(config.plantilla.texto).toContain('{nombre}')
    expect(config.cierre).toBe(
      'Se los dejo listo con sus trabajos esta semana. ¿Les marco 10 minutos?',
    )
    expect(config.subtitulos.whatsapp).toBe('Y le escriben por WhatsApp en un toque')
  })

  it('solo usa teléfonos ficticios y nombres "Demo"', () => {
    const config = loadDemoConfig('demo/gt-body-shop.json')
    const phones = [
      ...config.oportunidades.map((lead) => lead.telefono),
      ...config.extras.map((extra) => extra.telefono),
      config.nuevoCliente.telefono,
    ]
    expect(phones.every(isFictionalPhone)).toBe(true)
    expect(new Set(phones.map((phone) => phone.replace(/\D/g, ''))).size).toBe(phones.length)
    expect(config.extras).toHaveLength(6)
    expect([
      ...config.oportunidades.map((lead) => lead.cliente),
      ...config.extras.map((e) => e.nombre),
    ]).toSatisfy((names: string[]) => names.every((name) => name.endsWith(' Demo')))
  })

  it('el rango ficticio es +1 202 555 0101–0199', () => {
    expect(fictionalPhone(1)).toBe('+12025550101')
    expect(fictionalPhone(99)).toBe('+12025550199')
    expect(() => fictionalPhone(0)).toThrow(DemoConfigError)
    expect(isFictionalPhone('+1 202 555 0111')).toBe(true)
    expect(isFictionalPhone('+52 81 2001 8717')).toBe(false)
  })

  it('rechaza un archivo que no cumple, con todos los problemas juntos', () => {
    const message = problemsOf(
      withChanges({
        oportunidades: leads().slice(0, 3),
        plantilla: { nombre: 'X', texto: 'Hola {cliente}' },
        cierre: '',
      }),
    )
    expect(message).toContain('exactamente 4')
    expect(message).toContain('{cliente}')
    expect(message).toContain('"cierre"')
  })

  it('exige una sola oportunidad vencida y que las cerradas no lleven seguimiento', () => {
    const twoOverdue = leads()
    twoOverdue[1] = { ...twoOverdue[1], seguimiento: 'vencido' }
    expect(problemsOf(withChanges({ oportunidades: twoOverdue }))).toContain('Exactamente una')

    const wonWithFollowUp = leads()
    wonWithFollowUp[3] = { ...wonWithFollowUp[3], seguimiento: 'programado' }
    expect(problemsOf(withChanges({ oportunidades: wonWithFollowUp }))).toContain('etapa cerrada')
  })

  it('no acepta teléfonos que podrían ser de alguien', () => {
    const real = leads()
    real[0] = { ...real[0], telefono: '+52 81 2001 8717' }
    expect(problemsOf(withChanges({ oportunidades: real }))).toContain('teléfonos ficticios')
    expect(
      problemsOf(
        withChanges({
          nuevoCliente: { ...(gt.nuevoCliente as object), telefono: '+52 81 1234 5678' },
        }),
      ),
    ).toContain('nuevoCliente.telefono')
  })

  it('parte los subtítulos en líneas de máximo 8 palabras', () => {
    expect(splitSubtitle('Todas sus cotizaciones en un solo lugar')).toEqual([
      'Todas sus cotizaciones en un solo lugar',
    ])
    const lines = splitSubtitle('uno dos tres cuatro cinco seis siete ocho nueve diez')
    expect(lines).toEqual(['uno dos tres cuatro cinco seis siete ocho', 'nueve diez'])
  })
})

describe('línea de tiempo del video demo', () => {
  const timeline: Pick<DemoTimeline, 'frames' | 'scenes' | 'endAt'> = {
    frames: [
      { file: 'f000000.jpg', at: 10_000 },
      { file: 'f000001.jpg', at: 10_500 },
      { file: 'f000002.jpg', at: 12_000 },
    ],
    endAt: 31_000,
    scenes: [
      { key: 'inicio', seconds: 8, start: 11_000, end: 19_000, zooms: [], marks: {} },
      {
        key: 'seguimientos',
        seconds: 12,
        start: 19_000,
        end: 31_000,
        zooms: [],
        marks: { whatsapp: 4.5 },
      },
    ],
  }

  it('ubica cada escena respecto al primer cuadro', () => {
    expect(
      sceneWindows(timeline).map(({ key, start, end, seconds }) => [key, start, end, seconds]),
    ).toEqual([
      ['inicio', 1, 9, 8],
      ['seguimientos', 9, 21, 12],
    ])
  })

  it('en Seguimientos cambia el subtítulo cuando se toca "Enviar WhatsApp"', () => {
    const track = subtitleTrack(sceneWindows(timeline), {
      inicio: 'A',
      seguimientos: 'B',
      whatsapp: 'C',
    })
    expect(track).toEqual([
      { text: 'A', from: 0, to: 8 },
      { text: 'B', from: 8, to: 12.5 },
      { text: 'C', from: 12.5, to: 20 },
    ])
  })

  it('cada cuadro dura hasta el siguiente; el último se repite para cerrar la lista', () => {
    expect(frameList(timeline)).toBe(
      [
        'ffconcat version 1.0',
        "file 'f000000.jpg'",
        'duration 0.5000',
        "file 'f000001.jpg'",
        'duration 1.5000',
        "file 'f000002.jpg'",
        'duration 19.0000',
        "file 'f000002.jpg'",
        '',
      ].join('\n'),
    )
  })

  it('sin acercamientos, zoompan no mueve nada', () => {
    expect(zoomExpressions([], 8)).toEqual({ z: '1', x: '0', y: '0' })
    // Demasiado corto o sin escala: se ignora.
    expect(zoomExpressions([{ from: 1, to: 1.2, scale: 1.3, x: 10, y: 10 }], 8).z).toBe('1')
    expect(zoomExpressions([{ from: 1, to: 4, scale: 1, x: 10, y: 10 }], 8).z).toBe('1')
  })

  it('un acercamiento sube y baja suave, sin pasar del final de la escena', () => {
    const { z, x, y } = zoomExpressions([{ from: 1.2, to: 9, scale: 1.35, x: 390, y: 432 }], 8)
    expect(z).toBe('1+0.350*(0.5-0.5*cos(PI*clip(min((it-1.200)/0.600,(8.000-it)/0.600),0,1)))')
    expect(x).toBe('(390.0*between(it,1.200,8.000))*(1-1/zoom)')
    expect(y).toBe('(432.0*between(it,1.200,8.000))*(1-1/zoom)')
  })
})
