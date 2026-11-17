// Revisa que el build del navegador (dist/client) no contenga secretos.
// Un simple `grep sb_secret_` no sirve: supabase-js incluye ese prefijo en su propio código.
// Aquí se buscan llaves reales: el prefijo seguido de los caracteres de una llave, JWT, y los valores
// de .dev.vars (secretos locales del Worker) si el archivo existe.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = 'dist/client'
if (!existsSync(ROOT)) {
  console.error(`No existe ${ROOT}. Ejecuta \`pnpm build\` primero.`)
  process.exit(2)
}

const patterns = [
  { name: 'llave secreta de Supabase', regex: /sb_secret_[A-Za-z0-9_-]{16,}/ },
  {
    name: 'JWT (p. ej. llave service_role heredada)',
    regex: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+/,
  },
]

const devVarsValues = existsSync('.dev.vars')
  ? readFileSync('.dev.vars', 'utf8')
      .split('\n')
      .map((line) => line.split('=').slice(1).join('=').trim())
      .filter((value) => value.length >= 12)
  : []

function* files(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) yield* files(path)
    else yield path
  }
}

const findings = []
let scanned = 0
for (const file of files(ROOT)) {
  scanned += 1
  const content = readFileSync(file, 'utf8')
  for (const { name, regex } of patterns) {
    if (regex.test(content)) findings.push(`${file}: ${name}`)
  }
  for (const value of devVarsValues) {
    if (content.includes(value)) findings.push(`${file}: valor de .dev.vars`)
  }
}

if (findings.length > 0) {
  console.error(`✖ Posibles secretos en el build:\n${findings.join('\n')}`)
  process.exit(1)
}
console.log(`✔ Sin secretos en ${ROOT} (${scanned} archivos revisados).`)
