import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  DUCK_DB,
  MUSIC_BELOW_EFFECTS_DB,
  SAMPLE_RATE,
  createBus,
  deinterleave,
  duckingGain,
  gainToDb,
  interleave,
  musicPlan,
  peak,
  popPeakDb,
  renderEffects,
  renderMusic,
  rms,
  type Bus,
} from '../../scripts/lib/demo-video/audio.mjs'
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
  soundEvents,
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

describe('audio del video demo (música y efectos originales)', () => {
  const at = (bus: Bus, second: number) => Math.abs(bus.left[Math.round(second * SAMPLE_RATE)] ?? 0)
  const windowPeak = (bus: Bus, from: number, to: number) => {
    let max = 0
    for (let i = Math.round(from * SAMPLE_RATE); i < Math.round(to * SAMPLE_RATE); i += 1) {
      max = Math.max(max, Math.abs(bus.left[i] ?? 0), Math.abs(bus.right[i] ?? 0))
    }
    return max
  }

  it('la música dura exactamente lo que el video y suena igual en cada corrida', () => {
    const a = renderMusic(12.3, { rmsDb: -30 })
    const b = renderMusic(12.3, { rmsDb: -30 })
    expect(a.left.length).toBe(Math.round(12.3 * SAMPLE_RATE))
    expect(a.left).toEqual(b.left)
    expect(gainToDb(rms(a))).toBeCloseTo(-30, 1)
    expect(peak(a)).toBeLessThan(1)
  })

  it('el plan de la música: tempo de 116, sting al inicio y cierre IV–V–I al final', () => {
    const plan = musicPlan(61.1)
    expect(plan.beat).toBeCloseTo(60 / 116, 6)
    expect(plan.origin).toBeGreaterThanOrEqual(1)
    expect(plan.origin).toBeLessThan(1 + plan.bar)
    // Los dos últimos compases (cierre) empiezan ~4 s antes del final: caen en la tarjeta de cierre.
    expect(61.1 - plan.outroStart).toBeCloseTo(2 * plan.bar, 6)
    expect(61.1 - plan.finalStart).toBeCloseTo(plan.bar, 6)
  })

  it('cada efecto suena en su segundo y en ningún otro lado', () => {
    const bus = renderEffects(4, [
      { type: 'pop', t: 0.5 },
      { type: 'coin', t: 2 },
    ])
    expect(windowPeak(bus, 0, 0.49)).toBe(0)
    expect(windowPeak(bus, 0.5, 0.6)).toBeGreaterThan(0.1)
    expect(windowPeak(bus, 0.75, 1.99)).toBeLessThan(0.001)
    expect(windowPeak(bus, 2, 2.5)).toBeGreaterThan(0.05)
    expect(at(bus, 3.5)).toBe(0)
  })

  it('la música va unos 20 dB debajo del pico de un "pop"', () => {
    const music = renderMusic(20, { rmsDb: popPeakDb() - MUSIC_BELOW_EFFECTS_DB })
    expect(popPeakDb() - gainToDb(rms(music))).toBeCloseTo(20, 1)
  })

  it('con voz, la música baja 8 dB mientras habla y regresa cuando calla', () => {
    const seconds = 4
    const voice = createBus(seconds)
    for (let i = SAMPLE_RATE; i < 2 * SAMPLE_RATE; i += 1) {
      voice.left[i] = voice.right[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / SAMPLE_RATE)
    }
    const gain = duckingGain(voice)
    expect(gain[Math.round(0.5 * SAMPLE_RATE)]).toBe(1)
    expect(gainToDb(gain[Math.round(1.6 * SAMPLE_RATE)] ?? 1)).toBeCloseTo(-DUCK_DB, 1)
    expect(gain[Math.round(3.5 * SAMPLE_RATE)]).toBe(1)
  })

  it('PCM intercalado de ida y vuelta (lo que lee y escribe ffmpeg)', () => {
    const bus = createBus(0.01)
    bus.left[3] = 0.25
    bus.right[3] = -0.5
    const back = deinterleave(interleave(bus), 0.01)
    expect(back.left[3]).toBe(0.25)
    expect(back.right[3]).toBe(-0.5)
  })

  it('sincroniza los efectos con lo que pasó en la grabación y pone un "whoosh" en cada corte', () => {
    const scenes = [
      { key: 'inicio', seconds: 2, start: 1_000, end: 3_000, zooms: [], marks: {} },
      { key: 'tablero', seconds: 2, start: 5_000, end: 7_000, zooms: [], marks: {} },
    ]
    const events = [
      { type: 'tap' as const, at: 500 }, // antes de la primera escena (inicio de sesión): no suena
      { type: 'tap' as const, at: 1_500 },
      { type: 'key' as const, at: 4_000 }, // entre escenas (cargando): no suena
      { type: 'coin' as const, at: 6_250 },
    ]
    expect(soundEvents({ scenes, events }, { mainStart: 2.6, closingStart: 6.1 })).toEqual([
      { type: 'whoosh', t: 2.6 },
      { type: 'pop', t: 3.1 },
      { type: 'whoosh', t: 4.6 },
      { type: 'coin', t: 5.85 },
      { type: 'whoosh', t: 6.1 },
    ])
  })
})
