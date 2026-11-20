// Edición con ffmpeg: celular con acercamientos → lienzo vertical 1080×1920 con fondo, marco y subtítulos →
// portada (3 s) + escenas + cierre (4 s), H.264, menos de 15 MB. Sin música; voz opcional (demo/voz.m4a).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { PHONE, renderCards } from './cards.mjs'
import { frameList, sceneWindows, subtitleTrack, zoomExpressions } from './timeline.mjs'

export const FPS = 30
export const COVER_SECONDS = 3
export const CLOSING_SECONDS = 4
const FADE_IN = 0.4
const FADE_OUT = 0.5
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

/** Escenas → celular.mp4 (676×1464, 30 fps) con los acercamientos. */
function renderPhone(tools, timeline, windows, workDir) {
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
    `${windows.map((_, i) => `[z${i}]`).join('')}concat=n=${n}:v=1:a=0,${TO_BT709}[phone]`,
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

function encodeFinal(
  tools,
  { cards, phone, phoneSeconds, track, voice, graph, output, crf, maxrate },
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
  const inputs = [
    still(cards.cover, COVER_SECONDS), // 0
    still(cards.closing, CLOSING_SECONDS), // 1
    still(cards.background), // 2
    ['-i', tools.path(phone)], // 3
    still(cards.mask, phoneSeconds), // 4
    still(cards.frame), // 5
    ...cards.subtitles.map((path) => still(path)), // 6…
  ]
  const firstSubtitle = 6
  const voiceIndex = inputs.length
  if (voice) inputs.push(['-i', tools.path(voice)])

  const normalize = `${TO_BT709},setsar=1,settb=AVTB,fps=${FPS}`
  const parts = [
    // Pantalla con esquinas redondeadas (máscara) sobre el fondo, y encima el marco del celular.
    `[4:v]format=gray[mask]`,
    `[3:v]format=rgba[screen0]`,
    `[screen0][mask]alphamerge[screen]`,
    `[2:v][screen]overlay=x=${PHONE.x}:y=${PHONE.y}:shortest=1[m0]`,
    `[m0][5:v]overlay=0:0:shortest=1[m1]`,
    ...track.map((item, i) => {
      const to = i === track.length - 1 ? item.to + 1 : item.to
      return `[m${i + 1}][${firstSubtitle + i}:v]overlay=0:0:shortest=1:enable='between(t,${item.from.toFixed(3)},${to.toFixed(3)})'[m${i + 2}]`
    }),
    `[m${track.length + 1}]${normalize}[main]`,
    `[0:v]${normalize}[cover]`,
    `[1:v]${normalize}[closing]`,
    `[cover][main]xfade=transition=fade:duration=${FADE_IN}:offset=${(COVER_SECONDS - FADE_IN).toFixed(3)}[cm]`,
    `[cm][closing]xfade=transition=fade:duration=${FADE_OUT}:offset=${(COVER_SECONDS - FADE_IN + phoneSeconds - FADE_OUT).toFixed(3)}[v]`,
  ]
  const total = COVER_SECONDS - FADE_IN + phoneSeconds - FADE_OUT + CLOSING_SECONDS
  if (voice) parts.push(`[${voiceIndex}:a]apad,atrim=0:${total.toFixed(3)}[a]`)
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
    ...(voice ? ['-map', '[a]', '-c:a', 'aac', '-b:a', '96k'] : ['-an']),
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

export async function composeVideo({ config, slug, timeline, workDir, outDir, log }) {
  const tools = findFfmpeg()
  const windows = sceneWindows(timeline)
  const track = subtitleTrack(windows, config.subtitulos)
  const cardsDir = join(workDir, 'imagenes')
  mkdirSync(cardsDir, { recursive: true })
  const cards = await renderCards({
    config,
    subtitles: track.map((item) => item.text),
    dir: cardsDir,
  })

  log('   Celular con acercamientos…')
  const phone = renderPhone(tools, timeline, windows, workDir)
  const phoneSeconds = probeDuration(tools, phone)

  log('   Lienzo vertical, subtítulos, portada y cierre…')
  const video = join(outDir, `${slug}.mp4`)
  const voice = existsSync(VOICE) ? VOICE : null
  if (voice) log(`   Con voz: ${VOICE}`)
  const common = {
    cards,
    phone,
    phoneSeconds,
    track,
    voice,
    graph: join(workDir, 'grafo-final.txt'),
    output: video,
  }
  encodeFinal(tools, { ...common, crf: 21, maxrate: '1800k' })
  if (statSync(video).size > MAX_BYTES * 0.97) {
    log('   Pesa demasiado; se vuelve a comprimir…')
    encodeFinal(tools, { ...common, crf: 25, maxrate: '1300k' })
  }
  if (statSync(video).size > MAX_BYTES)
    throw new Error(`El video pesa más de 15 MB (${statSync(video).size} bytes).`)
  const duration = probeDuration(tools, video)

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
  const sceneStart = (key) => {
    let offset = COVER_SECONDS - FADE_IN
    for (const scene of windows) {
      if (scene.key === key) return offset
      offset += scene.seconds
    }
    return offset
  }
  const captures = [
    grab(tools, video, 1.2, join(capturesDir, '1-portada.jpg')),
    grab(tools, video, sceneStart('tablero') + 4.3, join(capturesDir, '2-tablero.jpg')),
    grab(tools, video, sceneStart('seguimientos') + 12.1, join(capturesDir, '3-whatsapp.jpg')),
    grab(tools, video, duration - 1.2, join(capturesDir, '4-cierre.jpg')),
  ]
  return { video, cover, captures, duration }
}
