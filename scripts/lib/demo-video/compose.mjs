// Edición con ffmpeg: celular con acercamientos → lienzo vertical 1080×1920 con fondo, marco y subtítulos →
// portada (3 s) + escenas + cierre (4 s), H.264, menos de 15 MB. Audio: música y efectos originales (audio.mjs),
// voz opcional (demo/voz.m4a) con ducking, normalizado a −20 LUFS (ajustable) y −1.5 dBTP, AAC estéreo 48 kHz.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import {
  MUSIC_BELOW_EFFECTS_DB,
  deinterleave,
  interleave,
  mixdown,
  popPeakDb,
  renderEffects,
  renderMusic,
  SAMPLE_RATE,
} from './audio.mjs'
import { PHONE, renderCards, renderContactSheet } from './cards.mjs'
import {
  SCENE_FADE,
  frameList,
  sceneOffsets,
  sceneWindows,
  soundEvents,
  subtitleTrack,
  zoomExpressions,
} from './timeline.mjs'

export const FPS = 30
export const COVER_SECONDS = 3.5
export const CLOSING_SECONDS = 4.5
/** Historia "cotizaciones": el problema (chat que se arma en 3 pasos) y el cierre duran 5 s cada uno. */
export const PROBLEM_SECONDS = 5
export const QUOTE_CLOSING_SECONDS = 5
/** Segundo en que aparece cada mensaje del chat del problema (el tercero trae el texto "…lo pienso"). */
export const PROBLEM_STEPS = [0, 1.4, 2.8]
const PROBLEM_XFADE = 0.3

/** Duración de la escena inicial y del cierre, y efectos de la inicial, según la historia. */
export function storyLayout(config) {
  if (config.historia === 'cotizaciones') {
    return {
      intro: PROBLEM_SECONDS,
      closing: QUOTE_CLOSING_SECONDS,
      // Fundidos por color (no cruzados): nunca se ven dos pantallas, ni sus textos, encimadas.
      cut: 'fadeblack',
      sceneCut: 'fadewhite',
      introEvents: [
        { type: 'pop', t: 0.25 },
        ...PROBLEM_STEPS.slice(1).map((t) => ({ type: 'pop', t })),
      ],
    }
  }
  return {
    intro: COVER_SECONDS,
    closing: CLOSING_SECONDS,
    introEvents: [],
    cut: 'fade',
    sceneCut: 'fade',
  }
}
const FADE_IN = 0.6
const FADE_OUT = 0.7
/** Los subtítulos aparecen y se van con un fundido de este largo (segundos). */
const SUBTITLE_FADE = 0.2
/** Hoja de contacto: un cuadro cada tantos segundos. */
const CONTACT_EVERY = 2
export const MAX_BYTES = 15 * 1024 * 1024
const VOICE = 'demo/voz.m4a'
const WINDOWS_USERS = '/mnt/c/Users'
// Los cuadros (JPEG) y las imágenes (PNG) son de rango completo; los celulares esperan video BT.709 de rango
// limitado. Se convierte explícitamente y se marca así para que los colores no cambien al reproducirlo.
const TO_BT709 = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p'
const BT709_TAGS = [
  '-colorspace',
  'bt709',
  '-color_primaries',
  'bt709',
  '-color_trc',
  'bt709',
  '-color_range',
  'tv',
]

/** ffmpeg de Linux si existe; si no, el de Windows instalado con winget (desde WSL). FFMPEG lo fija a mano. */
export function findFfmpeg() {
  const candidates = process.env.FFMPEG ? [process.env.FFMPEG] : []
  try {
    candidates.push(execFileSync('which', ['ffmpeg'], { encoding: 'utf8' }).trim())
  } catch {
    // No hay ffmpeg en el PATH.
  }
  if (existsSync(WINDOWS_USERS)) {
    for (const user of readdirSync(WINDOWS_USERS)) {
      const packages = join(WINDOWS_USERS, user, 'AppData/Local/Microsoft/WinGet/Packages')
      if (!existsSync(packages)) continue
      for (const pkg of readdirSync(packages).filter((name) => name.startsWith('Gyan.FFmpeg'))) {
        for (const build of readdirSync(join(packages, pkg))) {
          candidates.push(join(packages, pkg, build, 'bin/ffmpeg.exe'))
        }
      }
    }
  }
  const ffmpeg = candidates.find((path) => path && existsSync(path))
  if (!ffmpeg) {
    throw new Error(
      'No encontré ffmpeg. Instálalo (`winget install Gyan.FFmpeg` en Windows) o define FFMPEG.',
    )
  }
  const windows = ffmpeg.endsWith('.exe')
  return {
    ffmpeg,
    ffprobe: ffmpeg.replace(/ffmpeg(\.exe)?$/, (_, exe) => `ffprobe${exe ?? ''}`),
    /** Rutas que entiende ese ffmpeg (las de WSL, convertidas para el de Windows). */
    path: (path) =>
      windows
        ? execFileSync('wslpath', ['-w', resolve(path)], { encoding: 'utf8' }).trim()
        : resolve(path),
  }
}

function run(tool, args, cwd) {
  try {
    execFileSync(tool, args, {
      cwd,
      stdio: ['ignore', 'ignore', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch (error) {
    const stderr = String(error.stderr ?? '')
      .trim()
      .split('\n')
      .slice(-15)
      .join('\n')
    throw new Error(`ffmpeg falló:\n${stderr}`, { cause: error })
  }
}

function probeDuration({ ffprobe, path }, file) {
  const out = execFileSync(
    ffprobe,
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', path(file)],
    { encoding: 'utf8' },
  )
  return Number(out.trim())
}

/** Escenas → celular.mp4 (676×1464, 30 fps) con los acercamientos y un fundido de SCENE_FADE entre escenas. */
function renderPhone(tools, timeline, windows, workDir, transition = 'fade') {
  const framesDir = join(workDir, 'frames')
  writeFileSync(join(framesDir, 'cuadros.txt'), frameList(timeline))
  const n = windows.length
  // Los acercamientos vienen en px CSS; los cuadros miden frameSize (390 CSS → 780 px con densidad 2).
  const k = timeline.frameSize.width / timeline.viewport.width
  const parts = [
    `[0:v]fps=${FPS},format=rgb24,split=${n}${windows.map((_, i) => `[s${i}]`).join('')}`,
    ...windows.map((scene, i) => {
      const zooms = scene.zooms.map((zoom) => ({ ...zoom, x: zoom.x * k, y: zoom.y * k }))
      const { z, x, y } = zoomExpressions(zooms, scene.seconds)
      return (
        `[s${i}]trim=start=${scene.start.toFixed(3)}:end=${scene.end.toFixed(3)},setpts=PTS-STARTPTS,` +
        `zoompan=z='${z}':x='${x}':y='${y}':d=1:s=${PHONE.width}x${PHONE.height}:fps=${FPS}[z${i}]`
      )
    }),
    ...sceneOffsets(windows, SCENE_FADE)
      .slice(1)
      .map(
        (offset, j) =>
          `[${j === 0 ? 'z0' : `x${j}`}][z${j + 1}]xfade=transition=${transition}:duration=${SCENE_FADE}:offset=${offset.toFixed(3)}[x${j + 1}]`,
      ),
    `[${n === 1 ? 'z0' : `x${n - 1}`}]${TO_BT709}[phone]`,
  ]
  const graph = join(workDir, 'grafo-celular.txt')
  writeFileSync(graph, parts.join(';\n'))
  const output = join(workDir, 'celular.mp4')
  // ffmpeg corre dentro de la carpeta de cuadros: la lista los nombra sin ruta.
  run(
    tools.ffmpeg,
    [
      '-y',
      '-v',
      'error',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      'cuadros.txt',
      '-/filter_complex',
      tools.path(graph),
      '-map',
      '[phone]',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '12',
      '-r',
      String(FPS),
      ...BT709_TAGS,
      tools.path(output),
    ],
    framesDir,
  )
  return output
}

/** Solo video (el audio se agrega después, ya normalizado). */
function encodeVideo(
  tools,
  { cards, layout, phone, phoneSeconds, track, graph, output, crf, maxrate },
) {
  const still = (path, seconds) => [
    '-loop',
    '1',
    '-framerate',
    String(FPS),
    ...(seconds ? ['-t', seconds.toFixed(3)] : []),
    '-i',
    tools.path(path),
  ]
  // Escena inicial: la portada fija o, en "cotizaciones", el chat que se arma en 3 pasos (fundidos cortos).
  const steps = cards.problem.length > 0 ? cards.problem : [cards.cover]
  const changes = cards.problem.length > 0 ? PROBLEM_STEPS.slice(1) : []
  const ends = [...changes.map((t) => t + PROBLEM_XFADE / 2), layout.intro]
  const lengths = ends.map((end, i) => end - (i === 0 ? 0 : changes[i - 1] - PROBLEM_XFADE / 2))
  const inputs = [
    still(steps[0], lengths[0]), // 0
    still(cards.closing, layout.closing), // 1
    still(cards.background), // 2
    ['-i', tools.path(phone)], // 3
    still(cards.mask, phoneSeconds), // 4
    still(cards.frame), // 5
    ...cards.subtitles.map((path) => still(path)), // 6…
    ...steps.slice(1).map((path, i) => still(path, lengths[i + 1])),
  ]
  const firstSubtitle = 6
  const firstStep = firstSubtitle + cards.subtitles.length
  const normalize = `${TO_BT709},setsar=1,settb=AVTB,fps=${FPS}`
  const parts = [
    // Pantalla con esquinas redondeadas (máscara) sobre el fondo, y encima el marco del celular.
    `[4:v]format=gray[mask]`,
    `[3:v]format=rgba[screen0]`,
    `[screen0][mask]alphamerge[screen]`,
    `[2:v][screen]overlay=x=${PHONE.x}:y=${PHONE.y}:shortest=1[m0]`,
    `[m0][5:v]overlay=0:0:shortest=1[m1]`,
    // Cada subtítulo se va con un fundido corto que termina justo en el cambio, y el siguiente entra igual: nunca hay
    // dos textos encimados. El último sigue mientras el video funde hacia el cierre.
    ...track.flatMap((item, i) => {
      const last = i === track.length - 1
      const from = item.from
      const to = last ? item.to + 1 : item.to
      const fades = [
        `fade=t=in:st=${from.toFixed(3)}:d=${SUBTITLE_FADE}:alpha=1`,
        ...(last
          ? []
          : [`fade=t=out:st=${(to - SUBTITLE_FADE).toFixed(3)}:d=${SUBTITLE_FADE}:alpha=1`]),
      ]
      return [
        `[${firstSubtitle + i}:v]format=rgba,${fades.join(',')}[t${i}]`,
        `[m${i + 1}][t${i}]overlay=0:0:shortest=1:enable='between(t,${from.toFixed(3)},${to.toFixed(3)})'[m${i + 2}]`,
      ]
    }),
    `[m${track.length + 1}]${normalize}[main]`,
    `[0:v]${normalize}[p0]`,
    ...steps
      .slice(1)
      .flatMap((_, i) => [
        `[${firstStep + i}:v]${normalize}[q${i + 1}]`,
        `[p${i}][q${i + 1}]xfade=transition=fade:duration=${PROBLEM_XFADE}:offset=${(changes[i] - PROBLEM_XFADE / 2).toFixed(3)}[p${i + 1}]`,
      ]),
    `[p${steps.length - 1}]null[cover]`,
    `[1:v]${normalize}[closing]`,
    `[cover][main]xfade=transition=${layout.cut}:duration=${FADE_IN}:offset=${(layout.intro - FADE_IN).toFixed(3)}[cm]`,
    `[cm][closing]xfade=transition=${layout.cut}:duration=${FADE_OUT}:offset=${(layout.intro - FADE_IN + phoneSeconds - FADE_OUT).toFixed(3)}[v]`,
  ]
  writeFileSync(graph, parts.join(';\n'))
  run(tools.ffmpeg, [
    '-y',
    '-v',
    'error',
    ...inputs.flat(),
    '-/filter_complex',
    tools.path(graph),
    '-map',
    '[v]',
    '-an',
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    String(crf),
    '-maxrate',
    maxrate,
    '-bufsize',
    '4M',
    '-profile:v',
    'high',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(FPS),
    ...BT709_TAGS,
    '-movflags',
    '+faststart',
    tools.path(output),
  ])
}

// ——— Audio ———

/** Sonoridad final por defecto. Era −16 LUFS (lo típico de redes); en la bocina de un celular se oía muy fuerte. */
export const TARGET_LUFS = -20
export const MAX_TRUE_PEAK = -1.5

/** Sonoridad integrada (LUFS) y pico verdadero (dBTP) medidos por el filtro loudnorm de ffmpeg (EBU R128). */
function loudness(tools, inputArgs) {
  const result = spawnSync(
    tools.ffmpeg,
    [
      '-hide_banner',
      '-nostats',
      ...inputArgs,
      '-vn',
      '-af',
      `loudnorm=I=${TARGET_LUFS}:TP=${MAX_TRUE_PEAK}:LRA=11:print_format=json`,
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  )
  const text = result.stderr ?? ''
  const json = text.slice(text.lastIndexOf('{'), text.lastIndexOf('}') + 1)
  if (result.status !== 0 || !json)
    throw new Error(`No se pudo medir el audio:\n${text.slice(-600)}`)
  const data = JSON.parse(json)
  return {
    lufs: Number(data.input_i),
    truePeak: Number(data.input_tp),
    lra: Number(data.input_lra),
  }
}

/**
 * Música, efectos (sincronizados con lo que hizo Playwright) y voz opcional → mezcla.f32 (PCM float, 48 kHz,
 * estéreo) de la duración exacta del video. null si no hay nada que sonar.
 */
function buildMix(
  tools,
  { timeline, layout, duration, workDir, music, effects, voice, style, effectsDb, boostDb },
) {
  const closingStart = duration - layout.closing
  const events = soundEvents(timeline, {
    mainStart: layout.intro - FADE_IN,
    closingStart,
    fade: SCENE_FADE,
    intro: layout.introEvents,
  })
  const musicBus = music
    ? renderMusic(duration, {
        rmsDb: popPeakDb() - effectsDb,
        style,
        boost: { db: boostDb, coverEnd: layout.intro - FADE_IN / 2, closingStart },
      })
    : null
  const effectsBus = effects ? renderEffects(duration, events) : null
  const voiceBus = voice
    ? deinterleave(
        execFileSync(
          tools.ffmpeg,
          [
            '-v',
            'error',
            '-i',
            tools.path(voice),
            '-ac',
            '2',
            '-ar',
            String(SAMPLE_RATE),
            '-f',
            'f32le',
            '-',
          ],
          { maxBuffer: 512 * 1024 * 1024 },
        ),
        duration,
      )
    : null
  if (!musicBus && !effectsBus && !voiceBus) return null
  const raw = join(workDir, 'mezcla.f32')
  writeFileSync(
    raw,
    interleave(mixdown(duration, { music: musicBus, effects: effectsBus, voice: voiceBus })),
  )
  return { raw, events: effects ? events : [] }
}

/**
 * Une video y audio: ganancia para llegar a −16 LUFS y un limitador para no pasar de −1.5 dBTP; mide el AAC ya
 * codificado y, si se desvía más de 0.5 LU o el pico se pasa, ajusta y repite.
 */
function muxAudio(tools, { video, raw, duration, output, target = TARGET_LUFS }) {
  const rawInput = ['-f', 'f32le', '-ar', String(SAMPLE_RATE), '-ac', '2', '-i', tools.path(raw)]
  let gain = target - loudness(tools, rawInput).lufs
  let limitDb = -2.2
  let measured = null
  for (let attempt = 0; attempt < 4; attempt += 1) {
    run(tools.ffmpeg, [
      '-y',
      '-v',
      'error',
      '-i',
      tools.path(video),
      ...rawInput,
      '-map',
      '0:v',
      '-map',
      '1:a',
      '-c:v',
      'copy',
      '-af',
      `volume=${gain.toFixed(2)}dB,alimiter=limit=${(10 ** (limitDb / 20)).toFixed(4)}:attack=1:release=60:level=0:latency=1`,
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-ar',
      String(SAMPLE_RATE),
      '-ac',
      '2',
      '-t',
      duration.toFixed(3),
      '-movflags',
      '+faststart',
      tools.path(output),
    ])
    measured = loudness(tools, ['-i', tools.path(output)])
    const loudOk = Math.abs(measured.lufs - target) <= 0.5
    const peakOk = measured.truePeak <= MAX_TRUE_PEAK
    if (loudOk && peakOk) return { ...measured, gainDb: gain, limitDb }
    if (!loudOk) gain += target - measured.lufs
    if (!peakOk) limitDb -= measured.truePeak - MAX_TRUE_PEAK + 0.2
  }
  throw new Error(
    `No se llegó a ${target} LUFS / ${MAX_TRUE_PEAK} dBTP (quedó ${measured.lufs} LUFS, ${measured.truePeak} dBTP).`,
  )
}

function grab(tools, video, second, output) {
  run(tools.ffmpeg, [
    '-y',
    '-v',
    'error',
    '-ss',
    second.toFixed(3),
    '-i',
    tools.path(video),
    '-frames:v',
    '1',
    '-q:v',
    '2',
    tools.path(output),
  ])
  return output
}

/**
 * Hoja de contacto: un cuadro cada CONTACT_EVERY segundos con su minuto y segundo, para revisar el video completo de
 * un vistazo (errores en pantalla, texto cortado, cargas a la vista, subtítulos desfasados).
 */
async function contactSheet(tools, { video, duration, workDir, output, title }) {
  const dir = join(workDir, 'hoja')
  mkdirSync(dir, { recursive: true })
  const frames = []
  for (let t = 0; t < duration - 0.05; t += CONTACT_EVERY) {
    const path = join(dir, `c${String(frames.length).padStart(3, '0')}.jpg`)
    run(tools.ffmpeg, [
      '-y',
      '-v',
      'error',
      '-ss',
      t.toFixed(3),
      '-i',
      tools.path(video),
      '-frames:v',
      '1',
      '-vf',
      'scale=360:640',
      '-q:v',
      '3',
      tools.path(path),
    ])
    frames.push({ path, t })
  }
  await renderContactSheet({ frames, output, title })
  return { output, count: frames.length }
}

/**
 * `audio`: { music, effects } (true por defecto), `lufs`, y del JSON `musica` (estilo), `efectosDb` y `realceDb`.
 * La voz se usa si existe demo/voz.m4a.
 */
export async function composeVideo({
  config,
  slug,
  timeline,
  workDir,
  outDir,
  log,
  audio = { music: true, effects: true },
}) {
  const tools = findFfmpeg()
  const layout = storyLayout(config)
  const windows = sceneWindows(timeline)
  const track = subtitleTrack(windows, config.subtitulos, SCENE_FADE)
  // El problema trae su propio texto: el primer subtítulo entra cuando termina el fundido, nunca encimado.
  if (config.historia === 'cotizaciones' && track[0])
    track[0].from = Math.max(track[0].from, FADE_IN)
  const cardsDir = join(workDir, 'imagenes')
  mkdirSync(cardsDir, { recursive: true })
  const cards = await renderCards({
    config,
    subtitles: track.map((item) => item.text),
    dir: cardsDir,
  })

  log('   Celular con acercamientos…')
  const phone = renderPhone(tools, timeline, windows, workDir, layout.sceneCut)
  const phoneSeconds = probeDuration(tools, phone)

  log('   Lienzo vertical, subtítulos, portada y cierre…')
  const video = join(outDir, `${slug}.mp4`)
  const videoOnly = join(workDir, 'video-sin-audio.mp4')
  const common = {
    cards,
    layout,
    phone,
    phoneSeconds,
    track,
    graph: join(workDir, 'grafo-final.txt'),
    output: videoOnly,
  }
  encodeVideo(tools, { ...common, crf: 21, maxrate: '1800k' })
  const duration = probeDuration(tools, videoOnly)

  const voice = existsSync(VOICE) ? VOICE : null
  log(
    `   Audio: música ${audio.music ? 'sí' : 'no'}, efectos ${audio.effects ? 'sí' : 'no'}, voz ${voice ? VOICE : 'no'}…`,
  )
  const settings = config.audio ?? {}
  const mix = buildMix(tools, {
    timeline,
    layout,
    duration,
    workDir,
    ...audio,
    voice,
    style: settings.musica ?? 'completa',
    effectsDb: settings.efectosDb ?? MUSIC_BELOW_EFFECTS_DB,
    boostDb: settings.realceDb ?? 0,
  })
  let sound = null
  const finish = () => {
    if (mix)
      sound = muxAudio(tools, {
        video: videoOnly,
        raw: mix.raw,
        duration,
        output: video,
        target: audio.lufs ?? settings.lufs ?? TARGET_LUFS,
      })
    else
      run(tools.ffmpeg, [
        '-y',
        '-v',
        'error',
        '-i',
        tools.path(videoOnly),
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        tools.path(video),
      ])
  }
  finish()
  if (statSync(video).size > MAX_BYTES * 0.97) {
    log('   Pesa demasiado; se vuelve a comprimir…')
    encodeVideo(tools, { ...common, crf: 25, maxrate: '1300k' })
    finish()
  }
  if (statSync(video).size > MAX_BYTES)
    throw new Error(`El video pesa más de 15 MB (${statSync(video).size} bytes).`)
  if (sound) {
    const counts = {}
    for (const event of mix.events) counts[event.type] = (counts[event.type] ?? 0) + 1
    // Cuánto del margen entre el "pop" y la música se comió el limitador.
    const margin = settings.efectosDb ?? MUSIC_BELOW_EFFECTS_DB
    const limited = Math.max(0, popPeakDb() + sound.gainDb - sound.limitDb)
    sound.effectsOverMusicDb = margin - limited
    log(
      `   ${sound.lufs.toFixed(1)} LUFS, pico ${sound.truePeak.toFixed(1)} dBTP, ganancia ${sound.gainDb.toFixed(1)} dB${
        audio.music && audio.effects
          ? `; pico de un "pop" ~${sound.effectsOverMusicDb.toFixed(0)} dB sobre el RMS de la música`
          : ''
      }; efectos: ${
        Object.entries(counts)
          .map(([type, n]) => `${n} ${type}`)
          .join(', ') || 'ninguno'
      }`,
    )
  }

  const cover = join(outDir, `${slug}-portada.jpg`)
  run(tools.ffmpeg, [
    '-y',
    '-v',
    'error',
    '-i',
    tools.path(cards.cover),
    '-q:v',
    '2',
    tools.path(cover),
  ])

  // Capturas: portada, tablero (columna de la cotización), WhatsApp listo y cierre.
  const capturesDir = join(outDir, `${slug}-capturas`)
  mkdirSync(capturesDir, { recursive: true })
  const offsets = sceneOffsets(windows, SCENE_FADE)
  const sceneStart = (key) => {
    const index = Math.max(
      0,
      windows.findIndex((scene) => scene.key === key),
    )
    return layout.intro - FADE_IN + offsets[index]
  }
  const captures =
    config.historia === 'cotizaciones'
      ? [
          grab(tools, video, 4.0, join(capturesDir, '1-problema.jpg')),
          grab(tools, video, sceneStart('tablero') + 2.5, join(capturesDir, '2-tablero.jpg')),
          grab(
            tools,
            video,
            sceneStart('seguimientos') + 15.5,
            join(capturesDir, '3-whatsapp.jpg'),
          ),
          grab(tools, video, sceneStart('ganar') + 10.5, join(capturesDir, '4-ganada.jpg')),
          grab(tools, video, duration - 1.2, join(capturesDir, '5-cierre.jpg')),
        ]
      : [
          grab(tools, video, 1.2, join(capturesDir, '1-portada.jpg')),
          grab(tools, video, sceneStart('tablero') + 4.3, join(capturesDir, '2-tablero.jpg')),
          grab(
            tools,
            video,
            sceneStart('seguimientos') + 12.1,
            join(capturesDir, '3-whatsapp.jpg'),
          ),
          grab(tools, video, duration - 1.2, join(capturesDir, '4-cierre.jpg')),
        ]
  log('   Hoja de contacto…')
  const sheet = await contactSheet(tools, {
    video,
    duration,
    workDir,
    output: join(outDir, `${slug}-hoja-de-contacto.jpg`),
    title: `${config.taller} · un cuadro cada ${CONTACT_EVERY} s · ${duration.toFixed(1)} s`,
  })
  return { video, cover, captures, duration, sound, sheet }
}
