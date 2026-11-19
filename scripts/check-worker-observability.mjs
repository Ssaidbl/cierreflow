// Comprueba en la API de Cloudflare que el Worker desplegado guarda sus registros (Workers Logs) sin
// "invocation logs" (IP, cabeceras y URL de cada petición), como dice wrangler.jsonc. docs/MONITORING.md §2.3.
//
// Por qué existe: el 2026-11-18 el panel mostraba Logs, Traces e Issues apagados aunque wrangler.jsonc los
// tenía encendidos (docs/PROGRESS.md). La configuración de observability es del Worker, no de cada versión, y
// se puede cambiar desde el panel sin que el repositorio se entere. Este script lo detecta.
//
// Usa la sesión de `wrangler login` (o CLOUDFLARE_API_TOKEN) solo dentro de este proceso: nunca imprime el
// token. Solo lee; no cambia nada.
//
// Uso: pnpm check:worker-observability   (lo corre también `pnpm deploy:worker` después de desplegar)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { evaluateObservability, parseJsonc } from './lib/worker-observability.mjs'

const root = resolve(import.meta.dirname, '..')
const wranglerBin = resolve(root, 'node_modules/.bin/wrangler')

function wrangler(args) {
  return execFileSync(wranglerBin, args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function parseJson(text) {
  return JSON.parse(text.slice(text.search(/[[{]/)))
}

const config = parseJsonc(readFileSync(resolve(root, 'wrangler.jsonc'), 'utf8'))
const scriptName = config.name

let token
try {
  const auth = parseJson(wrangler(['auth', 'token', '--json']))
  if (auth.type === 'global_api_key') {
    console.error('Wrangler usa una Global API Key. Inicia sesión con `pnpm exec wrangler login`.')
    process.exit(2)
  }
  token = auth.token
} catch {
  console.error(
    'No hay sesión de Cloudflare. Corre `pnpm exec wrangler login` y vuelve a intentar.',
  )
  process.exit(2)
}

let accountId = process.env.CLOUDFLARE_ACCOUNT_ID ?? config.account_id
if (!accountId) {
  const accounts = parseJson(wrangler(['whoami', '--json'])).accounts ?? []
  if (accounts.length !== 1) {
    console.error(`La sesión tiene ${accounts.length} cuentas. Define CLOUDFLARE_ACCOUNT_ID.`)
    process.exit(2)
  }
  accountId = accounts[0].id
}

const response = await fetch(
  `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/${scriptName}/script-settings`,
  { headers: { Authorization: `Bearer ${token}` } },
)
const body = await response.json().catch(() => ({}))
if (!response.ok || !body.success) {
  const errors = (body.errors ?? []).map((e) => `${e.code} ${e.message}`).join('; ')
  console.error(`La API de Cloudflare respondió ${response.status}: ${errors || 'sin detalle'}`)
  process.exit(2)
}

const remote = body.result?.observability ?? null
console.log(`Worker "${scriptName}", observability en Cloudflare: ${JSON.stringify(remote)}`)

const checks = evaluateObservability(remote, config.observability)
for (const { name, ok, detail } of checks)
  console.log(`${ok ? 'OK  ' : 'FALLA'} ${name} (${detail})`)

if (checks.some(({ ok }) => !ok)) {
  console.error(
    '\nEl Worker desplegado no coincide con wrangler.jsonc. Vuelve a desplegar con `pnpm deploy:worker` ' +
      '(docs/DEPLOYMENT.md §2) y no cambies Observability desde el panel.',
  )
  process.exit(1)
}
