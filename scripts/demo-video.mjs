// Video demo personalizado para un negocio: `pnpm demo:video --config demo/<taller>.json`.
// Todo corre en LOCAL: compila la app contra Supabase local, crea un negocio temporal con datos inventados, graba
// las 5 escenas, borra el negocio (la seed queda intacta) y arma el MP4 vertical con ffmpeg. docs/DEMO-VIDEOS.md.
import { spawn, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { loadDemoConfig, slugFromPath } from './lib/demo-video/config.mjs'
import { composeVideo } from './lib/demo-video/compose.mjs'
import {
  createDemoBusiness,
  fingerprint,
  fingerprintChanges,
  localSupabase,
} from './lib/demo-video/local.mjs'
import { recordScenes } from './lib/demo-video/record.mjs'

const PORT = 4180
const BASE_URL = `http://localhost:${PORT}`
const EMOJI_FONT = '/mnt/c/Windows/Fonts/seguiemj.ttf'
const log = (message) => console.log(message)
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

const { values } = parseArgs({
  options: {
    config: { type: 'string' },
    'copiar-a': { type: 'string' },
    'sin-build': { type: 'boolean', default: false },
    'conservar-cuadros': { type: 'boolean', default: false },
    musica: { type: 'string', default: 'on' },
    efectos: { type: 'string', default: 'on' },
    lufs: { type: 'string' },
  },
})
// Sin --lufs, el del JSON ("audio.lufs", −20 por defecto).
const lufs = values.lufs === undefined ? undefined : Number(values.lufs)
if (lufs !== undefined && (!Number.isFinite(lufs) || lufs < -30 || lufs > -10)) {
  console.error(`--lufs acepta un número entre -30 y -10 (recibió "${values.lufs}").`)
  process.exit(1)
}
const onOff = (name) => {
  if (values[name] !== 'on' && values[name] !== 'off') {
    console.error(`--${name} acepta "on" u "off" (recibió "${values[name]}").`)
    process.exit(1)
  }
  return values[name] === 'on'
}
const audio = { music: onOff('musica'), effects: onOff('efectos'), lufs }
if (!values.config) {
  console.error(
    'Uso: pnpm demo:video --config demo/<taller>.json [--copiar-a <ruta.mp4>] [--musica on|off] [--efectos on|off] [--lufs -20]',
  )
  process.exit(1)
}

/** Cada archivo de texto del build, para revisar a qué Supabase apunta. */
function builtText(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return builtText(path)
    return /\.(js|mjs|html|json)$/.test(entry.name) ? [readFileSync(path, 'utf8')] : []
  })
}

function build(supabase) {
  log('1/6 Compilando la app contra Supabase local…')
  const env = {
    ...process.env,
    VITE_SUPABASE_URL: supabase.apiUrl,
    VITE_SUPABASE_PUBLISHABLE_KEY: supabase.publishableKey,
    VITE_PILOT_MODE: '',
  }
  const result = spawnSync('pnpm', ['build'], { env, stdio: ['ignore', 'ignore', 'inherit'] })
  if (result.status !== 0) throw new Error('`pnpm build` falló.')
}

/** El build que se va a grabar debe apuntar a Supabase local y a ninguna base en la nube. */
function checkBuild(supabase) {
  if (!existsSync('dist')) throw new Error('No hay build (dist/). Corre sin --sin-build.')
  const texts = builtText('dist')
  if (!texts.some((text) => text.includes(supabase.apiUrl))) {
    throw new Error(`El build no apunta a ${supabase.apiUrl}; no se graba.`)
  }
  if (texts.some((text) => /[a-z0-9]{20}\.supabase\.co/.test(text))) {
    throw new Error('El build contiene una URL de Supabase en la nube; no se graba.')
  }
}

async function startPreview() {
  const server = spawn(
    'pnpm',
    ['exec', 'vite', 'preview', '--port', String(PORT), '--strictPort'],
    {
      detached: true,
      stdio: 'ignore',
    },
  )
  const stop = () => {
    try {
      process.kill(-server.pid, 'SIGTERM')
    } catch {
      // Ya terminó.
    }
  }
  for (let attempt = 0; attempt < 120; attempt += 1) {
    try {
      const response = await fetch(BASE_URL)
      if (response.ok) return stop
    } catch {
      // Todavía no arranca.
    }
    if (server.exitCode !== null) break
    await sleep(500)
  }
  stop()
  throw new Error(`El servidor local no arrancó en ${BASE_URL} (¿el puerto ${PORT} está ocupado?).`)
}

async function main() {
  const started = Date.now()
  const configPath = resolve(values.config)
  const config = loadDemoConfig(configPath)
  const slug = slugFromPath(configPath)
  const outDir = resolve('demo/videos')
  const workDir = join(outDir, `.trabajo-${slug}`)
  rmSync(workDir, { recursive: true, force: true })
  mkdirSync(workDir, { recursive: true })
  log(`Video demo de "${config.taller}" (${configPath})`)

  const supabase = localSupabase()
  if (!values['sin-build']) build(supabase)
  checkBuild(supabase)

  log('2/6 Encendiendo la app local…')
  const stopPreview = await startPreview()
  const before = fingerprint()
  let business = null
  const cleanup = () => {
    if (business) {
      business.cleanup()
      business = null
    }
  }
  const onSignal = () => {
    log('\nInterrumpido: borrando el negocio temporal…')
    cleanup()
    stopPreview()
    process.exit(130)
  }
  process.once('SIGINT', onSignal)
  process.once('SIGTERM', onSignal)

  let timeline
  try {
    log('3/6 Creando el negocio temporal en la base local…')
    business = createDemoBusiness(config)
    log('4/6 Grabando las escenas…')
    timeline = await recordScenes({
      baseUrl: BASE_URL,
      organizationId: business.organizationId,
      email: business.email,
      password: business.password,
      config,
      workDir,
      emojiFont: existsSync(EMOJI_FONT) ? EMOJI_FONT : null,
      log,
    })
  } finally {
    cleanup()
    stopPreview()
    process.removeListener('SIGINT', onSignal)
    process.removeListener('SIGTERM', onSignal)
  }
  const changed = fingerprintChanges(before, fingerprint())
  if (changed.length > 0)
    throw new Error(`La base local cambió después de borrar el negocio: ${changed.join(', ')}`)
  log('   Negocio temporal borrado; la seed quedó intacta.')

  log('5/6 Armando el video con ffmpeg…')
  const result = await composeVideo({ config, slug, timeline, workDir, outDir, log, audio })

  log('6/6 Entregando…')
  const copyTo = values['copiar-a'] ?? config.copiarA
  if (copyTo) {
    mkdirSync(dirname(copyTo), { recursive: true })
    copyFileSync(result.video, copyTo)
    log(`   Copia: ${copyTo}`)
  }
  if (!values['conservar-cuadros']) rmSync(workDir, { recursive: true, force: true })
  const mb = statSync(result.video).size / 1024 / 1024
  log(`\nListo en ${Math.round((Date.now() - started) / 1000)} s:`)
  log(`   Video: ${result.video} (${result.duration.toFixed(1)} s, ${mb.toFixed(2)} MB)`)
  log(
    result.sound
      ? `   Audio: ${result.sound.lufs.toFixed(1)} LUFS, pico ${result.sound.truePeak.toFixed(1)} dBTP, AAC estéreo 48 kHz`
      : '   Sin audio.',
  )
  log(`   Portada: ${result.cover}`)
  log(`   Hoja de contacto: ${result.sheet.output} (${result.sheet.count} cuadros)`)
  for (const capture of result.captures) log(`   Captura: ${capture}`)
}

main().catch((error) => {
  console.error(`\n✗ ${error.message}`)
  process.exit(1)
})
