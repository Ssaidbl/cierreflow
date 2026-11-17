// Escribe en .env.local la URL y la llave PUBLICABLE de Supabase local (`supabase status`).
// Conserva las demás líneas del archivo. Nunca escribe la llave secreta.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const output = execFileSync('pnpm', ['exec', 'supabase', 'status', '-o', 'json'], {
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'ignore'],
})
const status = JSON.parse(output.slice(output.indexOf('{')))

const values = {
  VITE_SUPABASE_URL: status.API_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
}
for (const [key, value] of Object.entries(values)) {
  if (!value)
    throw new Error(
      `supabase status no devolvió ${key}. ¿Está encendido Supabase local (pnpm db:start)?`,
    )
}
if (!values.VITE_SUPABASE_PUBLISHABLE_KEY.startsWith('sb_publishable_')) {
  throw new Error('La llave obtenida no es publicable (sb_publishable_…); no se escribe.')
}

const path = '.env.local'
const kept = existsSync(path)
  ? readFileSync(path, 'utf8')
      .split('\n')
      .filter(
        (line) => line.trim() && !Object.keys(values).some((key) => line.startsWith(`${key}=`)),
      )
  : []
const lines = [...kept, ...Object.entries(values).map(([key, value]) => `${key}=${value}`)]
writeFileSync(path, `${lines.join('\n')}\n`)
console.log(`.env.local actualizado (${Object.keys(values).join(', ')}).`)
