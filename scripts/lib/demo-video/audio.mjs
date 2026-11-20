// Música y efectos de sonido ORIGINALES del video demo, sintetizados aquí mismo con osciladores y ruido (estilo
// chiptune de 8 bits, como los paisajes pixel de CierreFlow). No se descarga ninguna canción ni se usa ningún
// sample: cada nota y cada efecto sale de una fórmula de este archivo. Funciones puras (sin archivos ni ffmpeg),
// probadas en tests/unit/demo-video.test.ts. docs/DEMO-VIDEOS.md explica la composición.

export const SAMPLE_RATE = 48000
export const BPM = 116
/** La música va unos 20 dB debajo de los efectos: su nivel RMS, 20 dB bajo el pico de un "pop". */
export const MUSIC_BELOW_EFFECTS_DB = 20
/** Ducking: cuánto baja la música mientras habla la voz. */
export const DUCK_DB = 8

const TAU = Math.PI * 2
export const midiToHz = (midi) => 440 * 2 ** ((midi - 69) / 12)
export const dbToGain = (db) => 10 ** (db / 20)
export const gainToDb = (gain) => 20 * Math.log10(Math.max(gain, 1e-9))

export function createBus(seconds) {
  const length = Math.max(1, Math.round(seconds * SAMPLE_RATE))
  return { left: new Float32Array(length), right: new Float32Array(length) }
}

/** Pseudoaleatorio con semilla (mulberry32): el mismo video suena igual cada vez. */
export function random(seed) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Corrección PolyBLEP: quita el aliasing de los saltos de la onda cuadrada sin perder su carácter. */
function polyBlep(t, dt) {
  if (t < dt) {
    const x = t / dt
    return x + x - x * x - 1
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt
    return x * x + x + x + 1
  }
  return 0
}

function wave(kind, phase, dt, duty) {
  if (kind === 'pulse') {
    let value = phase < duty ? 1 : -1
    value += polyBlep(phase, dt)
    value -= polyBlep((phase - duty + 1) % 1, dt)
    return value
  }
  if (kind === 'triangle') {
    // Triángulo de 16 escalones, como el canal de bajo de las consolas de 8 bits.
    return Math.round((4 * Math.abs(phase - 0.5) - 1) * 7.5) / 7.5
  }
  return Math.sin(TAU * phase)
}

const panGains = (pan) => [Math.cos(((pan + 1) * Math.PI) / 4), Math.sin(((pan + 1) * Math.PI) / 4)]

/**
 * Suma una nota al bus. `decay` (s) hace que se apague sola (exponencial); `glideTo` desliza la frecuencia;
 * `vibrato` en centésimas de semitono.
 */
export function addTone(bus, options) {
  const {
    start,
    duration,
    freq,
    kind = 'pulse',
    duty = 0.5,
    gain = 0.1,
    pan = 0,
    attack = 0.004,
    release = 0.05,
    decay = 0,
    glideTo = null,
    vibrato = 0,
  } = options
  const from = Math.round(start * SAMPLE_RATE)
  const total = Math.round((duration + release) * SAMPLE_RATE)
  const [gl, gr] = panGains(pan)
  let phase = 0
  for (let i = 0; i < total; i += 1) {
    const index = from + i
    if (index < 0) continue
    if (index >= bus.left.length) break
    const t = i / SAMPLE_RATE
    let f = glideTo ? freq * (glideTo / freq) ** Math.min(1, t / duration) : freq
    if (vibrato && t > 0.12) f *= 2 ** ((vibrato / 1200) * Math.sin(TAU * 5.5 * t))
    const dt = f / SAMPLE_RATE
    let env = t < attack ? t / attack : 1
    if (decay) env *= Math.exp(-t / decay)
    if (t > duration) env *= Math.max(0, 1 - (t - duration) / release)
    const value = wave(kind, phase, dt, duty) * env * gain
    bus.left[index] += value * gl
    bus.right[index] += value * gr
    phase = (phase + dt) % 1
  }
}

/** Ruido (platillos, caja, "whoosh"). `band` [desde, hasta] Hz barre un filtro pasabanda. */
export function addNoise(bus, options) {
  const {
    start,
    duration,
    gain = 0.1,
    pan = 0,
    decay = 0,
    rise = 0,
    band = null,
    seed = 1,
  } = options
  const next = random(seed)
  const from = Math.round(start * SAMPLE_RATE)
  const total = Math.round(duration * SAMPLE_RATE)
  const [gl, gr] = panGains(pan)
  let previous = 0
  let low = 0
  let mid = 0
  for (let i = 0; i < total; i += 1) {
    const index = from + i
    if (index < 0) continue
    if (index >= bus.left.length) break
    const t = i / SAMPLE_RATE
    const white = next() * 2 - 1
    let value
    if (band) {
      // Filtro de estado variable con la frecuencia central barriendo de band[0] a band[1] y de regreso.
      const p = t / duration
      const center = band[0] + (band[1] - band[0]) * Math.sin(Math.PI * p)
      const f = 2 * Math.sin((Math.PI * center) / SAMPLE_RATE)
      low += f * mid
      const high = white - low - 0.35 * mid
      mid += f * high
      value = mid * 1.6
    } else {
      value = white - previous // pasa altos sencillo: más brillante, menos ruido sordo
      previous = white
    }
    let env = 1
    if (decay) env *= Math.exp(-t / decay)
    if (rise) env *= Math.sin((Math.PI * Math.min(t, duration)) / duration) ** 2
    bus.left[index] += value * env * gain * gl
    bus.right[index] += value * env * gain * gr
  }
}

// ——— Música ———

/** I–V–vi–IV en Do mayor: alegre y sin sobresaltos. Acorde (cerca de Do4) y bajo. */
const PROGRESSION = [
  { chord: [60, 64, 67], bass: 48 }, // C
  { chord: [59, 62, 67], bass: 43 }, // G
  { chord: [60, 64, 69], bass: 45 }, // Am
  { chord: [60, 65, 69], bass: 41 }, // F
]
/** Melodía de 8 compases en octavos: número = nota MIDI, 0 = silencio, -1 = sostener la anterior. */
const MELODY = [
  [72, 0, 76, 0, 79, 0, 76, 74],
  [74, 0, 71, 0, 74, 0, 79, -1],
  [76, 0, 72, 0, 76, 0, 81, 79],
  [77, -1, -1, 76, 74, -1, 72, -1],
  [72, 0, 76, 0, 79, 0, 84, -1],
  [83, -1, 79, -1, 74, -1, 79, -1],
  [81, -1, 79, 76, 72, -1, 76, -1],
  [77, -1, 76, -1, 74, -1, -1, -1],
]

function drums(bus, start, beat, seed, level = 1) {
  const add = (fn, options) => fn(bus, { ...options, gain: options.gain * level })
  for (let b = 0; b < 4; b += 1) {
    const t = start + b * beat
    if (b % 2 === 0) {
      add(addTone, {
        start: t,
        duration: 0.12,
        freq: 150,
        glideTo: 45,
        kind: 'sine',
        gain: 0.32,
        release: 0.02,
        decay: 0.08,
      })
    } else {
      add(addNoise, { start: t, duration: 0.12, gain: 0.09, decay: 0.04, seed: seed + b })
      add(addTone, {
        start: t,
        duration: 0.05,
        freq: 210,
        kind: 'triangle',
        gain: 0.05,
        release: 0.02,
        decay: 0.03,
      })
    }
    for (const half of [0, 0.5]) {
      add(addNoise, {
        start: t + half * beat,
        duration: 0.035,
        gain: half ? 0.05 : 0.03,
        decay: 0.012,
        pan: 0.25,
        seed: seed + b * 7 + (half ? 3 : 1),
      })
    }
  }
}

function bassBar(bus, start, beat, root) {
  const eighth = beat / 2
  ;[0, null, 12, 0, 0, null, 12, 7].forEach((step, i) => {
    if (step === null) return
    const t = start + i * eighth
    addTone(bus, {
      start: t,
      duration: eighth * 0.85,
      freq: midiToHz(root + step),
      kind: 'triangle',
      gain: 0.3,
      release: 0.02,
    })
    // Una octava arriba, muy baja: en la bocina de un celular el bajo se oye por sus armónicos.
    addTone(bus, {
      start: t,
      duration: eighth * 0.6,
      freq: midiToHz(root + step + 12),
      duty: 0.125,
      gain: 0.035,
      release: 0.02,
    })
  })
}

function arpBar(bus, start, beat, chord, gain) {
  const eighth = beat / 2
  ;[0, 1, 2, 1, 0, 1, 2, 1].forEach((n, i) => {
    addTone(bus, {
      start: start + i * eighth,
      duration: 0.07,
      freq: midiToHz(chord[n]),
      duty: 0.5,
      gain,
      pan: 0.35,
      release: 0.05,
      decay: 0.12,
    })
  })
}

function melodyBar(bus, start, beat, notes, gain = 0.12) {
  const eighth = beat / 2
  notes.forEach((note, i) => {
    if (note <= 0) return
    let steps = 1
    while (notes[i + steps] === -1) steps += 1
    addTone(bus, {
      start: start + i * eighth,
      duration: steps * eighth * 0.9,
      freq: midiToHz(note),
      duty: 0.25,
      gain,
      pan: -0.2,
      release: 0.08,
      vibrato: 12,
    })
  })
}

/**
 * Plan de la música para `seconds`: un "sting" libre al inicio (portada), compases de 116 BPM alineados para que
 * los dos últimos (IV–V → I) caigan en la tarjeta de cierre y el acorde final de Do termine con el video.
 */
export function musicPlan(seconds) {
  const beat = 60 / BPM
  const bar = beat * 4
  const bars = Math.max(3, Math.floor((seconds - 1) / bar))
  const origin = seconds - bars * bar
  return {
    beat,
    bar,
    bars,
    origin,
    outroStart: origin + (bars - 2) * bar,
    finalStart: origin + (bars - 1) * bar,
  }
}

/**
 * Cuánto suena cada parte de la música según el estilo. "completa": melodía al frente en las secciones A.
 * "fondo": la melodía casi no se oye, el arpegio va parejo y la batería a la mitad, para que acompañe sin llamar
 * la atención y no cambie de nivel entre secciones.
 */
export const MUSIC_LEVELS = {
  completa: { melody: 0.12, arpA: 0.045, arpB: 0.065, drums: 1, outro: 1 },
  fondo: { melody: 0.035, arpA: 0.05, arpB: 0.055, drums: 0.45, outro: 0.55 },
}

/**
 * Ganancia de la música en el segundo `t` con un realce de `db` en la portada (hasta `coverEnd`) y el cierre (desde
 * `closingStart`), con rampas suaves de ~1 s para que no se note el cambio.
 */
export function musicBoost(t, { db = 0, coverEnd = 0, closingStart = Infinity, ramp = 1 } = {}) {
  if (db <= 0) return 1
  const smooth = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)))
  const cover = 1 - smooth((t - (coverEnd - ramp / 2)) / ramp)
  const closing = smooth((t - (closingStart - ramp / 2)) / ramp)
  return 1 + (dbToGain(db) - 1) * Math.max(cover, closing)
}

/**
 * Música completa (duración exacta). El cuerpo queda a un nivel RMS de `rmsDb` dBFS; `boost` la sube en la portada y
 * el cierre (ver musicBoost).
 */
export function renderMusic(
  seconds,
  { rmsDb = -25, seed = 116, style = 'completa', boost = null } = {},
) {
  const levels = MUSIC_LEVELS[style] ?? MUSIC_LEVELS.completa
  const bus = createBus(seconds)
  const { beat, bar, bars, origin, outroStart, finalStart } = musicPlan(seconds)

  // Sting de entrada: arpegio ascendente de Do mayor y un brillo que se abre hacia el primer compás.
  ;[72, 76, 79, 84].forEach((note, i) => {
    addTone(bus, {
      start: 0.04 + i * 0.09,
      duration: 0.08,
      freq: midiToHz(note),
      duty: 0.25,
      gain: 0.14,
      release: 0.06,
    })
  })
  for (const note of [84, 88]) {
    addTone(bus, {
      start: 0.42,
      duration: Math.max(0.2, origin - 0.5),
      freq: midiToHz(note),
      duty: 0.5,
      gain: 0.05,
      decay: 0.7,
      release: 0.1,
    })
  }
  addNoise(bus, {
    start: Math.max(0, origin - 0.7),
    duration: 0.7,
    gain: 0.05,
    rise: 1,
    band: [2000, 7000],
    seed,
  })

  // Cuerpo: secciones de 8 compases, con melodía (A) y solo acompañamiento (B), para que no canse.
  for (let k = 0; k < bars - 2; k += 1) {
    const start = origin + k * bar
    const { chord, bass } = PROGRESSION[k % 4]
    const withMelody = Math.floor(k / 8) % 2 === 0
    drums(bus, start, beat, seed + k * 31, levels.drums)
    bassBar(bus, start, beat, bass)
    arpBar(bus, start, beat, chord, withMelody ? levels.arpA : levels.arpB)
    if (withMelody) melodyBar(bus, start, beat, MELODY[k % 8], levels.melody)
  }

  // Cierre: IV–V y resolución en I.
  const outro = [
    { chord: [60, 65, 69], bass: 41, note: [77, 76] },
    { chord: [59, 62, 67], bass: 43, note: [74, 71] },
  ]
  outro.forEach(({ chord, bass, note }, half) => {
    const start = outroStart + half * 2 * beat
    for (const n of chord) {
      addTone(bus, {
        start,
        duration: 2 * beat * 0.9,
        freq: midiToHz(n),
        gain: 0.04,
        pan: 0.35,
        decay: 0.8,
      })
    }
    addTone(bus, { start, duration: beat * 0.9, freq: midiToHz(bass), kind: 'triangle', gain: 0.3 })
    addTone(bus, {
      start: start + beat,
      duration: beat * 0.9,
      freq: midiToHz(bass + 12),
      kind: 'triangle',
      gain: 0.3,
    })
    note.forEach((m, i) => {
      addTone(bus, {
        start: start + i * beat,
        duration: beat * 0.85,
        freq: midiToHz(m),
        duty: 0.25,
        gain: 0.12 * levels.outro,
        pan: -0.2,
      })
    })
  })
  drums(bus, outroStart, beat, seed + 999, levels.outro)
  const tail = seconds - finalStart
  for (const n of [60, 64, 67, 72]) {
    addTone(bus, {
      start: finalStart,
      duration: tail,
      freq: midiToHz(n),
      gain: 0.05,
      pan: 0.3,
      decay: 1.1,
      release: 0.01,
    })
  }
  ;[72, 76, 79, 84].forEach((note, i) => {
    addTone(bus, {
      start: finalStart + i * 0.07,
      duration: tail - i * 0.07,
      freq: midiToHz(note),
      duty: 0.25,
      gain: 0.09 * levels.outro,
      pan: -0.2,
      decay: 0.9,
      release: 0.01,
    })
  })
  addTone(bus, {
    start: finalStart,
    duration: tail,
    freq: midiToHz(48),
    kind: 'triangle',
    gain: 0.3,
    decay: 1.0,
    release: 0.01,
  })
  addTone(bus, {
    start: finalStart,
    duration: 0.12,
    freq: 150,
    glideTo: 45,
    kind: 'sine',
    gain: 0.32,
    decay: 0.08,
  })

  lowpass(bus, 7000)
  fadeOut(bus, 0.25)
  scaleToRms(bus, rmsDb)
  if (boost?.db > 0) {
    for (let i = 0; i < bus.left.length; i += 1) {
      const gain = musicBoost(i / SAMPLE_RATE, boost)
      bus.left[i] *= gain
      bus.right[i] *= gain
    }
  }
  return bus
}

// ——— Efectos ———

/** Cada efecto: una función que lo dibuja en el bus en el segundo `t`. */
export const EFFECTS = {
  /** "Pop" suave de un toque: seno que cae de tono, muy corto. */
  pop: (bus, t, seed) =>
    addTone(bus, {
      start: t,
      duration: 0.07,
      freq: 820 + (seed % 5) * 20,
      glideTo: 380,
      kind: 'sine',
      gain: 0.6,
      attack: 0.002,
      release: 0.03,
      decay: 0.035,
    }),
  /** "Whoosh": ruido con un filtro que barre hacia arriba y regresa, centrado en el corte. */
  whoosh: (bus, t, seed) =>
    addNoise(bus, {
      start: t - 0.22,
      duration: 0.42,
      gain: 0.32,
      rise: 1,
      band: [350, 2600],
      seed,
    }),
  /** Tecla: clic agudo y breve, con un poco de variación para que no suene a metralleta. */
  key: (bus, t, seed) => {
    const next = random(seed)
    addNoise(bus, {
      start: t,
      duration: 0.018,
      gain: 0.1 + next() * 0.04,
      decay: 0.004,
      pan: next() * 0.4 - 0.2,
      seed,
    })
    addTone(bus, {
      start: t,
      duration: 0.012,
      freq: 2600 + next() * 600,
      kind: 'sine',
      gain: 0.05,
      attack: 0.001,
      release: 0.006,
      decay: 0.006,
    })
  },
  /** "Ding" de mensaje listo: campana con parciales armónicos de Mi6. */
  ding: (bus, t) => {
    ;[
      [1, 0.34, 0.9],
      [2, 0.12, 0.45],
      [3, 0.05, 0.25],
    ].forEach(([ratio, gain, decay]) =>
      addTone(bus, {
        start: t,
        duration: 1.2,
        freq: midiToHz(88) * ratio,
        kind: 'sine',
        gain,
        attack: 0.002,
        decay,
        release: 0.05,
      }),
    )
  },
  /** Moneda de 8 bits: Si5 corto y Mi6 que se apaga. */
  coin: (bus, t) => {
    addTone(bus, {
      start: t,
      duration: 0.07,
      freq: midiToHz(83),
      duty: 0.5,
      gain: 0.2,
      attack: 0.001,
      release: 0.005,
    })
    addTone(bus, {
      start: t + 0.075,
      duration: 0.42,
      freq: midiToHz(88),
      duty: 0.5,
      gain: 0.2,
      attack: 0.001,
      decay: 0.16,
      release: 0.05,
    })
  },
}

/** Pista de efectos (duración exacta) con cada evento `{ type, t }` en su segundo. */
export function renderEffects(seconds, events) {
  const bus = createBus(seconds)
  events.forEach((event, index) => {
    const draw = EFFECTS[event.type]
    if (draw && event.t >= 0 && event.t < seconds) draw(bus, event.t, 1000 + index * 17)
  })
  return bus
}

/** Pico (dBFS) de un "pop" aislado: la referencia para dejar la música 20 dB debajo de los efectos. */
export function popPeakDb() {
  const bus = createBus(0.2)
  EFFECTS.pop(bus, 0, 1000)
  return gainToDb(peak(bus))
}

// ——— Mezcla ———

export function peak(bus) {
  let max = 0
  for (const channel of [bus.left, bus.right])
    for (const v of channel) max = Math.max(max, Math.abs(v))
  return max
}

export function rms(bus) {
  let sum = 0
  for (const channel of [bus.left, bus.right]) for (const v of channel) sum += v * v
  return Math.sqrt(sum / (bus.left.length * 2))
}

function scaleToRms(bus, db) {
  const current = rms(bus)
  if (current === 0) return
  const k = dbToGain(db) / current
  for (const channel of [bus.left, bus.right])
    for (let i = 0; i < channel.length; i += 1) channel[i] *= k
}

function lowpass(bus, hz) {
  const a = 1 - Math.exp((-TAU * hz) / SAMPLE_RATE)
  for (const channel of [bus.left, bus.right]) {
    let y = 0
    for (let i = 0; i < channel.length; i += 1) channel[i] = y += a * (channel[i] - y)
  }
}

/** Pasa altos de un polo: quita graves que la bocina de un celular no reproduce y solo gastan volumen. */
export function highpass(bus, hz) {
  const a = Math.exp((-TAU * hz) / SAMPLE_RATE)
  for (const channel of [bus.left, bus.right]) {
    let x1 = 0
    let y = 0
    for (let i = 0; i < channel.length; i += 1) {
      const x = channel[i]
      y = a * (y + x - x1)
      x1 = x
      channel[i] = y
    }
  }
}

function fadeOut(bus, seconds) {
  const n = Math.round(seconds * SAMPLE_RATE)
  const length = bus.left.length
  for (let i = 0; i < n && i < length; i += 1) {
    const k = i / n
    bus.left[length - 1 - i] *= k
    bus.right[length - 1 - i] *= k
  }
}

/**
 * Ganancia de la música mientras habla la voz (ducking): DUCK_DB menos cuando la voz pasa de `thresholdDb`
 * (ventanas de 10 ms), con subida rápida, bajada lenta y un pequeño sostén para no "bombear" entre palabras.
 */
export function duckingGain(
  voice,
  { thresholdDb = -45, depthDb = DUCK_DB, attack = 0.06, release = 0.4, hold = 0.25 } = {},
) {
  const length = voice.left.length
  const gains = new Float32Array(length)
  const window = Math.round(0.01 * SAMPLE_RATE)
  const threshold = dbToGain(thresholdDb)
  const ducked = dbToGain(-depthDb)
  const attackStep = (1 - ducked) / Math.max(1, attack / 0.01)
  const releaseStep = (1 - ducked) / Math.max(1, release / 0.01)
  let current = 1
  let holdLeft = 0
  for (let start = 0; start < length; start += window) {
    let sum = 0
    const end = Math.min(length, start + window)
    for (let i = start; i < end; i += 1) sum += (voice.left[i] ** 2 + voice.right[i] ** 2) / 2
    const speaking = Math.sqrt(sum / (end - start)) > threshold
    if (speaking) holdLeft = hold
    else holdLeft = Math.max(0, holdLeft - 0.01)
    const target = speaking || holdLeft > 0 ? ducked : 1
    current =
      target < current
        ? Math.max(target, current - attackStep)
        : Math.min(target, current + releaseStep)
    gains.fill(current, start, end)
  }
  return gains
}

/** Suma música (con ducking si hay voz), efectos y voz; quita graves inaudibles en un celular. */
export function mixdown(seconds, { music = null, effects = null, voice = null }) {
  const out = createBus(seconds)
  const duck = music && voice ? duckingGain(voice) : null
  for (const [bus, gains] of [
    [music, duck],
    [effects, null],
    [voice, null],
  ]) {
    if (!bus) continue
    for (const [from, to] of [
      [bus.left, out.left],
      [bus.right, out.right],
    ]) {
      const n = Math.min(from.length, to.length)
      for (let i = 0; i < n; i += 1) to[i] += from[i] * (gains ? gains[i] : 1)
    }
  }
  highpass(out, 90)
  return out
}

/** PCM float32 intercalado (L R L R…), lo que lee ffmpeg con `-f f32le -ac 2`. */
export function interleave(bus) {
  const data = new Float32Array(bus.left.length * 2)
  for (let i = 0; i < bus.left.length; i += 1) {
    data[2 * i] = bus.left[i]
    data[2 * i + 1] = bus.right[i]
  }
  return Buffer.from(data.buffer)
}

/** Lo contrario de interleave: para la voz decodificada por ffmpeg. Recorta o completa con silencio. */
export function deinterleave(buffer, seconds) {
  const bytes = Math.floor(buffer.byteLength / 4) * 4
  const copy = new Uint8Array(bytes) // alineado a 4 bytes, como lo exige Float32Array
  copy.set(buffer.subarray(0, bytes))
  const samples = new Float32Array(copy.buffer)
  const bus = createBus(seconds)
  const n = Math.min(bus.left.length, Math.floor(samples.length / 2))
  for (let i = 0; i < n; i += 1) {
    bus.left[i] = samples[2 * i]
    bus.right[i] = samples[2 * i + 1]
  }
  return bus
}
