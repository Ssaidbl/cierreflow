// Cálculos puros sobre el registro de grabación (sin ffmpeg ni navegador): tramos de cada escena, subtítulos y
// expresiones de acercamiento para zoompan. Probados en tests/unit/demo-video.test.ts.

/** Escenas del registro → segundos dentro de la línea de tiempo de los cuadros (0 = primer cuadro). */
export function sceneWindows(timeline) {
  const t0 = timeline.frames[0].at
  return timeline.scenes.map((scene) => ({
    key: scene.key,
    start: (scene.start - t0) / 1000,
    end: (scene.end - t0) / 1000,
    seconds: (scene.end - scene.start) / 1000,
    zooms: scene.zooms,
    marks: scene.marks,
  }))
}

/** Segundos de la transición (fundido) entre una escena y la siguiente. */
export const SCENE_FADE = 0.6

export const COVER_SECONDS = 3.5
export const CLOSING_SECONDS = 4.5
/** Historia "cotizaciones": el problema (chat que se arma en 3 pasos) y el cierre duran 5 s cada uno. */
export const PROBLEM_SECONDS = 5
export const QUOTE_CLOSING_SECONDS = 5
/** Segundo en que aparece cada mensaje del chat del problema (el tercero trae el texto "…lo pienso"). */
export const PROBLEM_STEPS = [0, 1.4, 2.8]
/**
 * Con portada, el problema entra por negro al final de la portada y va un poco más corto: segundos, desde que
 * empieza ese fundido, en que el chat ya se ve completo, en que salen el segundo y el tercer mensaje, y en que
 * termina la escena.
 */
export const COVER_PROBLEM_STEPS = [0.6, 1.7, 2.9]
export const COVER_PROBLEM_SECONDS = 5.1
/** Fundido de la escena inicial a la app (y de la portada al problema). */
export const INTRO_FADE = 0.6
/** Fundido corto entre un paso del chat del problema y el siguiente. */
export const PROBLEM_XFADE = 0.3

/**
 * Escena inicial y cierre según la historia. `introSteps`: las imágenes fijas de la escena inicial, en orden; cada
 * una (menos la primera) entra con un fundido de `fade` segundos centrado en el segundo `at`.
 * - "clasica": la portada.
 * - "cotizaciones": el chat del problema en 3 pasos; con `portada`, primero la portada (la misma, 3.5 s) y después
 *   el problema, un poco más corto.
 */
export function storyLayout(config) {
  if (config.historia !== 'cotizaciones') {
    return {
      intro: COVER_SECONDS,
      closing: CLOSING_SECONDS,
      introSteps: [{ card: 'cover' }],
      introEvents: [],
      cut: 'fade',
      sceneCut: 'fade',
    }
  }
  // Fundidos por color (no cruzados): nunca se ven dos pantallas, ni sus textos, encimadas.
  const quotes = { closing: QUOTE_CLOSING_SECONDS, cut: 'fadeblack', sceneCut: 'fadewhite' }
  const chat = (index, at) => ({
    card: 'problem',
    index,
    at,
    fade: PROBLEM_XFADE,
    transition: 'fade',
  })
  if (!config.portada) {
    return {
      ...quotes,
      intro: PROBLEM_SECONDS,
      introSteps: [
        { card: 'problem', index: 0 },
        ...PROBLEM_STEPS.slice(1).map((at, i) => chat(i + 1, at)),
      ],
      introEvents: [
        { type: 'pop', t: 0.25 },
        ...PROBLEM_STEPS.slice(1).map((t) => ({ type: 'pop', t })),
      ],
    }
  }
  const start = COVER_SECONDS - INTRO_FADE
  const [shown, ...changes] = COVER_PROBLEM_STEPS.map((t) => start + t)
  return {
    ...quotes,
    intro: start + COVER_PROBLEM_SECONDS,
    introSteps: [
      { card: 'cover' },
      {
        card: 'problem',
        index: 0,
        at: start + INTRO_FADE / 2,
        fade: INTRO_FADE,
        transition: 'fadeblack',
      },
      ...changes.map((at, i) => chat(i + 1, at)),
    ],
    introEvents: [
      { type: 'whoosh', t: start },
      { type: 'pop', t: shown + 0.05 },
      ...changes.map((t) => ({ type: 'pop', t })),
    ],
  }
}

/**
 * Tramo de cada imagen de la escena inicial: `length` (segundos que dura su clip) y, menos en la primera, `offset`
 * (segundo en que empieza el fundido con el que entra). El último clip termina en `intro`.
 */
export function introClips(layout) {
  const steps = layout.introSteps
  return steps.map((step, i) => {
    const offset = i === 0 ? 0 : step.at - step.fade / 2
    const next = steps[i + 1]
    const end = next ? next.at + next.fade / 2 : layout.intro
    return { ...step, offset, length: end - offset }
  })
}

/**
 * Inicio de cada escena en el video de escenas cuando cada una entra con un fundido de `fade` segundos sobre la
 * anterior (se enciman `fade` segundos). Con `fade` = 0, una tras otra.
 */
export function sceneOffsets(windows, fade = 0) {
  const offsets = []
  let offset = 0
  for (const scene of windows) {
    offsets.push(offset)
    offset += scene.seconds - fade
  }
  return offsets
}

/** Duración del video de escenas con sus fundidos. */
export function scenesDuration(windows, fade = 0) {
  return (
    windows.reduce((sum, scene) => sum + scene.seconds, 0) - fade * Math.max(0, windows.length - 1)
  )
}

/**
 * Subtítulos con su tramo en el video de escenas (segundos desde el inicio de la primera escena): uno por escena;
 * en Seguimientos, dos (antes y después de tocar "Enviar WhatsApp"). Con fundidos entre escenas, el subtítulo
 * cambia a la mitad del fundido.
 */
export function subtitleTrack(windows, subtitulos, fade = 0) {
  const track = []
  const offsets = sceneOffsets(windows, fade)
  windows.forEach((scene, i) => {
    const offset = offsets[i]
    const from = i === 0 ? 0 : offset + fade / 2
    const to = i === windows.length - 1 ? offset + scene.seconds : offsets[i + 1] + fade / 2
    const push = (text, a, b) => {
      // Sin texto propio (o el mismo que la anterior), la escena sigue con el subtítulo de la anterior.
      const previous = track.at(-1)
      if (previous && (!text || text === previous.text)) previous.to = b
      else if (text) track.push({ text, from: a, to: b })
    }
    if (scene.key === 'seguimientos') {
      const split = offset + (scene.marks?.whatsapp ?? scene.seconds / 2)
      push(subtitulos.seguimientos, from, split)
      push(subtitulos.whatsapp, split, to)
    } else {
      push(subtitulos[scene.key], from, to)
    }
  })
  return track
}

/**
 * z, x, y de zoompan: cada acercamiento sube y baja con una curva suave (coseno) y deja fijo en pantalla su punto
 * (x, y en px del cuadro). `it` es el segundo dentro de la escena.
 */
export function zoomExpressions(zooms, seconds) {
  const events = zooms
    .map((zoom) => ({ ...zoom, to: Math.min(zoom.to, seconds) }))
    .filter((zoom) => zoom.to - zoom.from > 0.4 && zoom.scale > 1)
  if (events.length === 0) return { z: '1', x: '0', y: '0' }
  const weight = ({ from, to }) => {
    const ramp = Math.min(0.6, (to - from) / 2).toFixed(3)
    return `(0.5-0.5*cos(PI*clip(min((it-${from.toFixed(3)})/${ramp},(${to.toFixed(3)}-it)/${ramp}),0,1)))`
  }
  const focus = (axis) =>
    events
      .map((e) => `${e[axis].toFixed(1)}*between(it,${e.from.toFixed(3)},${e.to.toFixed(3)})`)
      .join('+')
  return {
    z: `1+${events.map((e) => `${(e.scale - 1).toFixed(3)}*${weight(e)}`).join('+')}`,
    x: `(${focus('x')})*(1-1/zoom)`,
    y: `(${focus('y')})*(1-1/zoom)`,
  }
}

/** Lista del demuxer concat: cada cuadro dura hasta que llegó el siguiente; el último, hasta el final. */
export function frameList(timeline) {
  const { frames } = timeline
  const lines = ['ffconcat version 1.0']
  frames.forEach((frame, index) => {
    const next = index + 1 < frames.length ? frames[index + 1].at : timeline.endAt
    lines.push(
      `file '${frame.file}'`,
      `duration ${Math.max(0.001, (next - frame.at) / 1000).toFixed(4)}`,
    )
  })
  lines.push(`file '${frames.at(-1).file}'`)
  return `${lines.join('\n')}\n`
}

/** Tipo de evento grabado → efecto de sonido. */
const EFFECT_OF = { tap: 'pop', key: 'key', ding: 'ding', coin: 'coin' }

/**
 * Efectos de sonido en segundos del video final. Los toques, teclas, el "ding" y las monedas vienen de la hora real
 * en que Playwright los hizo (`timeline.events`, misma hora que el inicio y fin de cada escena); los "whoosh", de los
 * cortes: portada → primera escena (`mainStart`), entre escenas y última escena → cierre (`closingStart`).
 */
export function soundEvents(timeline, { mainStart, closingStart, fade = 0, intro = [] }) {
  const out = intro.map((event) => ({ ...event }))
  const windows = timeline.scenes.map((scene) => ({ seconds: (scene.end - scene.start) / 1000 }))
  const offsets = sceneOffsets(windows, fade)
  timeline.scenes.forEach((scene, i) => {
    const offset = mainStart + offsets[i]
    // El "whoosh" va a la mitad del fundido (en la primera escena, cuando termina la portada).
    out.push({ type: 'whoosh', t: i === 0 ? offset : offset + fade / 2 })
    for (const event of timeline.events ?? []) {
      const type = EFFECT_OF[event.type]
      if (type && event.at >= scene.start && event.at < scene.end) {
        out.push({ type, t: offset + (event.at - scene.start) / 1000 })
      }
    }
  })
  out.push({ type: 'whoosh', t: closingStart })
  return out.sort((a, b) => a.t - b.t)
}
