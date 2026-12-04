// Variables del Worker para las pruebas E2E (playwright.config.ts). Sobrescribe dist/cierreflow/.dev.vars, que es
// lo que lee `vite preview`, DESPUÉS del build: así el Worker de las E2E usa siempre Supabase LOCAL y un doble
// local de pey, aunque .dev.vars tenga llaves reales. No toca .dev.vars ni nada fuera de dist/ (ignorado por Git).
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'

import { E2E_PEY } from '../tests/e2e/support/pey-double.config.ts'

const output = execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
})
const status = JSON.parse(output.slice(output.indexOf('{')))
if (!status.SECRET_KEY || !String(status.API_URL).startsWith('http://127.0.0.1')) {
  throw new Error('Las E2E necesitan Supabase LOCAL encendido (pnpm db:start).')
}
if (!existsSync('dist/cierreflow')) throw new Error('Falta dist/cierreflow: ejecuta pnpm build.')

const vars = {
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
  PEY_API_KEY: E2E_PEY.apiKey,
  PEY_WEBHOOK_SECRET: E2E_PEY.webhookSecret,
  PEY_API_BASE_URL: E2E_PEY.baseUrl,
  PEY_CHARGES_ENABLED: 'true',
  PEY_MAX_AMOUNT_MXN: '500',
  // Comodín: solo funciona con el doble local (worker/routes/payments.ts).
  PEY_ALLOWED_ORG_IDS: '*',
}
writeFileSync(
  'dist/cierreflow/.dev.vars',
  `${Object.entries(vars)
    .map(([key, value]) => `${key}="${value}"`)
    .join('\n')}\n`,
)
console.log(`dist/cierreflow/.dev.vars escrito para las E2E (${Object.keys(vars).join(', ')}).`)
