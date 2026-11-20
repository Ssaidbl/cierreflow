import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  DemoConfigError,
  MAX_WORDS_PER_LINE,
  loadDemoConfig,
  parseDemoConfig,
} from '../../scripts/lib/demo-video/config.mjs'
import {
  sceneWindows,
  soundEvents,
  subtitleTrack,
  type DemoTimeline,
} from '../../scripts/lib/demo-video/timeline.mjs'

// `pnpm demo:video` con "historia": "cotizaciones" (demo/automotriz-muro.json, demo/automotriz-hernandez.json):
// la validación del JSON y la línea de tiempo. La grabación y ffmpeg se comprueban corriendo el comando.

const muro = JSON.parse(readFileSync('demo/automotriz-muro.json', 'utf8')) as Record<
  string,
  unknown
>
const leads = () => structuredClone(muro.oportunidades) as Record<string, unknown>[]
const withLeads = (oportunidades: unknown[]) => ({ ...structuredClone(muro), oportunidades })
const problemsOf = (raw: unknown) => {
  try {
    parseDemoConfig(raw, 'taller-demo')
    return ''
  } catch (error) {
    expect(error).toBeInstanceOf(DemoConfigError)
    return (error as Error).message
  }
}

describe('config del video demo: historia "cotizaciones"', () => {
  for (const file of ['demo/automotriz-muro.json', 'demo/automotriz-hernandez.json']) {
    it(`acepta ${file}: de 8 a 12 cotizaciones, montos de Monterrey y textos de máximo 8 palabras`, () => {
      const config = loadDemoConfig(file)
      expect(config.historia).toBe('cotizaciones')
      // Con la que se escribe en "Agregar rápido", entre 8 y 12.
      expect(config.oportunidades.length + 1).toBeGreaterThanOrEqual(8)
      expect(config.oportunidades.length + 1).toBeLessThanOrEqual(12)
      for (const lead of [...config.oportunidades, config.nuevoCliente]) {
        expect(lead.valor).toBeGreaterThanOrEqual(1_800)
        expect(lead.valor).toBeLessThanOrEqual(18_000)
      }
      // Todas las etapas tienen al menos una cotización.
      const stages = [...config.etapas!.abiertas, config.etapas!.ganada, config.etapas!.perdida]
      for (const stage of stages) {
        expect(config.oportunidades.some((lead) => lead.etapa === stage)).toBe(true)
      }
      expect(config.oportunidades.filter((lead) => lead.abrir)).toHaveLength(1)
      expect(config.oportunidades.filter((lead) => lead.ganar)).toHaveLength(1)
      // Hay seguimientos vencidos de hace días (no solo de ayer), y ninguno antes de que se registrara la cotización.
      expect(config.oportunidades.some((lead) => (lead.seguimientoDias ?? 0) <= -2)).toBe(true)
      for (const lead of config.oportunidades) {
        if (lead.seguimientoDias !== null && lead.seguimientoDias < 0) {
          expect(-lead.seguimientoDias).toBeLessThan(lead.creadaHace ?? 0)
        }
      }
      for (const text of Object.values(config.subtitulos)) {
        expect(text.split(/\s+/).length).toBeLessThanOrEqual(MAX_WORDS_PER_LINE)
      }
      expect(config.plantilla.texto).toContain(config.taller)
      expect(config.cierre.split(' · ')[0]!.split(/\s+/).length).toBeLessThanOrEqual(
        MAX_WORDS_PER_LINE,
      )
    })
  }

  it('los videos de prospección siguen con exactamente 4 oportunidades y sin campos nuevos', () => {
    const gt = JSON.parse(readFileSync('demo/gt-body-shop.json', 'utf8')) as Record<string, unknown>
    const config = parseDemoConfig(gt, 'gt-body-shop')
    expect(config.historia).toBe('clasica')
    expect(config.oportunidades.filter((lead) => lead.abrir)).toHaveLength(1)
    const more = [...(gt.oportunidades as unknown[]), ...(gt.oportunidades as unknown[])]
    expect(problemsOf({ ...gt, oportunidades: more })).toContain('exactamente 4')
    const withWin = structuredClone(gt.oportunidades) as Record<string, unknown>[]
    withWin[0] = { ...withWin[0], ganar: true }
    expect(problemsOf({ ...gt, oportunidades: withWin })).toContain('.ganar')
  })

  it('exige una sola cotización que se abre (vencida) y una sola que se gana (abierta y distinta)', () => {
    const twoOpen = leads()
    twoOpen[1] = { ...twoOpen[1], abrir: true }
    expect(problemsOf(withLeads(twoOpen))).toContain('"abrir": true')

    const winClosed = leads().map(({ ganar: _ganar, ...lead }) => lead as Record<string, unknown>)
    winClosed[7] = { ...winClosed[7], ganar: true } // ya está en Ganada
    expect(problemsOf(withLeads(winClosed))).toContain('"ganar": true')
  })

  it('los días de seguimiento van con su signo: vencido hacia atrás, programado hacia adelante', () => {
    const wrong = leads()
    wrong[1] = { ...wrong[1], seguimientoDias: 2 } // está "vencido"
    expect(problemsOf(withLeads(wrong))).toContain('seguimientoDias')
    const config = parseDemoConfig(muro, 'automotriz-muro')
    expect(config.oportunidades.find((lead) => lead.abrir)?.seguimientoDias).toBe(-3)
  })

  it('no acepta más de 12 cotizaciones ni textos de más de 8 palabras', () => {
    const many = [...leads(), ...leads()].map((lead, index) => ({
      ...lead,
      servicio: `Servicio ${index}`,
      abrir: index === 4,
      ganar: index === 5,
    }))
    expect(problemsOf(withLeads(many))).toContain('de 4 a 12')
    expect(
      problemsOf({
        ...structuredClone(muro),
        subtitulos: { tablero: 'Un texto que tiene muchas más de ocho palabras en pantalla' },
      }),
    ).toContain('máximo 8 palabras')
  })
})

describe('línea de tiempo: historia "cotizaciones"', () => {
  const scene = (key: string, start: number, end: number, marks: Record<string, number> = {}) => ({
    key,
    seconds: (end - start) / 1000,
    start,
    end,
    zooms: [],
    marks,
  })
  const timeline: Pick<DemoTimeline, 'frames' | 'scenes' | 'endAt' | 'events'> = {
    frames: [{ file: 'f000000.jpg', at: 0 }],
    endAt: 30_000,
    scenes: [
      scene('agregar', 0, 10_000),
      scene('agregado', 10_000, 13_000),
      scene('ganar', 13_000, 23_000),
      scene('ventas', 23_000, 29_000),
    ],
    events: [{ type: 'coin', at: 20_000 }],
  }

  it('una escena sin texto propio sigue con el subtítulo de la anterior (nunca un corte de texto a medias)', () => {
    const track = subtitleTrack(
      sceneWindows(timeline),
      { agregar: 'Registra', ganar: 'Cierras la venta' },
      0.6,
    )
    expect(track.map((item) => [item.text, +item.from.toFixed(2), +item.to.toFixed(2)])).toEqual([
      ['Registra', 0, 12.1],
      ['Cierras la venta', 12.1, 27.2],
    ])
  })

  it('los efectos del chat del problema van antes de la primera escena grabada', () => {
    const events = soundEvents(timeline, {
      mainStart: 4.4,
      closingStart: 31.6,
      fade: 0.6,
      intro: [
        { type: 'pop', t: 0.25 },
        { type: 'pop', t: 1.4 },
      ],
    })
    expect(events.slice(0, 3).map((event) => [event.type, +event.t.toFixed(2)])).toEqual([
      ['pop', 0.25],
      ['pop', 1.4],
      ['whoosh', 4.4],
    ])
    expect(events.filter((event) => event.type === 'coin')).toHaveLength(1)
  })
})
