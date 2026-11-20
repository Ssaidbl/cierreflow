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

/**
 * Subtítulos con su tramo en el video de escenas (segundos desde el inicio de la primera escena): uno por escena;
 * en Seguimientos, dos (antes y después de tocar "Enviar WhatsApp").
 */
export function subtitleTrack(windows, subtitulos) {
  const track = []
  let offset = 0
  for (const scene of windows) {
    if (scene.key === 'seguimientos') {
      const split = scene.marks?.whatsapp ?? scene.seconds / 2
      track.push({ text: subtitulos.seguimientos, from: offset, to: offset + split })
      track.push({ text: subtitulos.whatsapp, from: offset + split, to: offset + scene.seconds })
    } else {
      track.push({ text: subtitulos[scene.key], from: offset, to: offset + scene.seconds })
    }
    offset += scene.seconds
  }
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
export function soundEvents(timeline, { mainStart, closingStart }) {
  const out = []
  let offset = mainStart
  for (const scene of timeline.scenes) {
    out.push({ type: 'whoosh', t: offset })
    for (const event of timeline.events ?? []) {
      const type = EFFECT_OF[event.type]
      if (type && event.at >= scene.start && event.at < scene.end) {
        out.push({ type, t: offset + (event.at - scene.start) / 1000 })
      }
    }
    offset += (scene.end - scene.start) / 1000
  }
  out.push({ type: 'whoosh', t: closingStart })
  return out.sort((a, b) => a.t - b.t)
}
