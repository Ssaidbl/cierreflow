// Escaneo de secretos de TODO el repositorio: el historial completo de Git (cada commit de cada rama local),
// no solo el build (eso es `pnpm check:secrets`). Usa gitleaks (MIT) en una versión fija, descargada a
// node_modules/.cache y verificada con su SHA-256 antes de ejecutarla; no instala nada global.
// Reglas: las de gitleaks más las de Supabase en .gitleaks.toml, que solo permite las llaves LOCALES por
// defecto de la CLI de Supabase.
//
//   pnpm check:repo-secrets            autodiagnóstico + historial completo
//
// Autodiagnóstico: antes de escanear, comprueba que gitleaks detecta llaves inventadas con formato real
// (generadas al momento en una carpeta temporal, nunca en el repositorio). Si no las detecta, falla: así el
// escaneo no puede "pasar en verde" por estar mal configurado.
// Solo usa módulos de Node (sin dependencias): corre en GitHub Actions sin `pnpm install`.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const VERSION = '8.30.1'
// gitleaks_8.30.1_checksums.txt de la release oficial (https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1).
const SHA256 = {
  linux_x64: '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb',
  linux_arm64: 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080',
  darwin_x64: 'dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709',
  darwin_arm64: 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5',
}

const root = resolve(import.meta.dirname, '..')
const config = join(root, '.gitleaks.toml')

function fail(message) {
  console.error(`✖ ${message}`)
  process.exit(1)
}

function platformKey() {
  const os = { linux: 'linux', darwin: 'darwin' }[process.platform]
  const arch = { x64: 'x64', arm64: 'arm64' }[process.arch]
  const key = os && arch ? `${os}_${arch}` : null
  if (!key || !SHA256[key]) {
    fail(
      `gitleaks ${VERSION} no está preparado para ${process.platform}/${process.arch} (usa Linux, WSL o macOS).`,
    )
  }
  return key
}

async function gitleaksBinary() {
  const key = platformKey()
  const dir = join(root, 'node_modules', '.cache', 'gitleaks', VERSION, key)
  const binary = join(dir, 'gitleaks')
  if (existsSync(binary)) return binary

  const asset = `gitleaks_${VERSION}_${key}.tar.gz`
  const url = `https://github.com/gitleaks/gitleaks/releases/download/v${VERSION}/${asset}`
  console.log(`Descargando ${asset}…`)
  const response = await fetch(url)
  if (!response.ok) fail(`No se pudo descargar ${url} (HTTP ${response.status}).`)
  const archive = Buffer.from(await response.arrayBuffer())
  const digest = createHash('sha256').update(archive).digest('hex')
  if (digest !== SHA256[key]) fail(`SHA-256 de ${asset} no coincide (${digest}). No se ejecuta.`)

  mkdirSync(dir, { recursive: true })
  const archivePath = join(dir, asset)
  writeFileSync(archivePath, archive)
  execFileSync('tar', ['-xzf', archivePath, '-C', dir, 'gitleaks'])
  rmSync(archivePath)
  chmodSync(binary, 0o755)
  return binary
}

function run(binary, args) {
  return spawnSync(binary, [...args, '--config', config, '--no-banner', '--redact'], {
    cwd: root,
    encoding: 'utf8',
  })
}

/** Llaves inventadas con formato real, generadas al momento (nunca quedan en el repositorio). */
function selfTest(binary) {
  const base62 = (length) => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    return [...randomBytes(length)].map((byte) => alphabet[byte % alphabet.length]).join('')
  }
  const canaries = {
    'supabase.env': `SUPABASE_SECRET_KEY=sb_secret_${base62(22)}_${base62(8)}\n`,
    'github.ts': `const token = 'ghp_${base62(36)}'\n`,
    'stripe.ts': `const stripe = 'sk_live_${base62(24)}'\n`,
  }
  // Y lo contrario: las llaves locales por defecto de la CLI de Supabase (la única excepción de .gitleaks.toml)
  // NO deben marcarse… pero una casi igual (un carácter distinto) SÍ.
  const localSecret = 'sb_secret_N7UND0UgjKTVK-Uodkm0Hg_xSvEMPvz'
  const allowed = {
    'local.env': [
      `SUPABASE_SECRET_KEY=${localSecret}`,
      'VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH',
      'DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres',
      '',
    ].join('\n'),
  }
  // Se arma desde la permitida para que el script no contenga otra llave escrita.
  canaries['casi-local.env'] = `SUPABASE_SECRET_KEY=${localSecret.slice(0, -1)}Z\n`
  const dir = mkdtempSync(join(tmpdir(), 'gitleaks-autodiagnostico-'))
  try {
    for (const [name, content] of Object.entries({ ...canaries, ...allowed })) {
      writeFileSync(join(dir, name), content)
    }
    const result = run(binary, [
      'dir',
      dir,
      '--report-format',
      'json',
      '--report-path',
      join(dir, 'r.json'),
    ])
    const report = existsSync(join(dir, 'r.json'))
      ? JSON.parse(readFileSync(join(dir, 'r.json'), 'utf8'))
      : []
    const found = new Set(report.map((finding) => finding.File.split('/').pop()))
    const missed = Object.keys(canaries).filter((name) => !found.has(name))
    const overAllowed = [...found].filter((name) => !(name in canaries))
    if (overAllowed.length > 0) {
      fail(
        `Autodiagnóstico: marcó como secreto ${overAllowed.join(', ')}, que solo tiene las llaves locales por defecto permitidas.`,
      )
    }
    if (result.status !== 1 || missed.length > 0) {
      fail(
        `Autodiagnóstico: gitleaks NO detectó ${missed.join(', ') || 'las llaves de prueba'} (código ${result.status}). ` +
          'El escaneo no es confiable; revisa .gitleaks.toml.',
      )
    }
    console.log(
      `✔ Autodiagnóstico: detectó las ${Object.keys(canaries).length} llaves inventadas (Supabase, GitHub, Stripe y una casi igual a la local) y dejó pasar solo las locales por defecto.`,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const binary = await gitleaksBinary()
selfTest(binary)

const commits = execFileSync('git', ['rev-list', '--all', '--count'], {
  cwd: root,
  encoding: 'utf8',
}).trim()
const history = run(binary, ['git', '--log-opts=--all', '--verbose', '.'])
if (history.status !== 0) {
  process.stdout.write(history.stdout)
  process.stderr.write(history.stderr)
  fail(
    `Secretos en el historial de Git (${commits} commits revisados). Los valores aparecen ocultos (--redact).`,
  )
}
console.log(
  `✔ Sin secretos en el historial de Git (${commits} commits revisados, todas las ramas).`,
)
