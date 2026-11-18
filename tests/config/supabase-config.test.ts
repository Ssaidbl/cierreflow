import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// docs/SECURITY.md §6, prueba meta 6, y ARCHITECTURE.md §6.
const config = readFileSync(resolve(import.meta.dirname, '../../supabase/config.toml'), 'utf8')

function section(name: string): string {
  const start = config.indexOf(`\n[${name}]\n`)
  if (start === -1) throw new Error(`No existe la sección [${name}] en config.toml`)
  const rest = config.slice(start + name.length + 4)
  const next = rest.search(/\n\[/)
  return next === -1 ? rest : rest.slice(0, next)
}

function setting(sectionName: string, key: string): string | undefined {
  const match = new RegExp(`^${key}\\s*=\\s*(.+)$`, 'm').exec(section(sectionName))
  return match?.[1]?.trim()
}

describe('supabase/config.toml', () => {
  it('no expone el esquema private en la Data API', () => {
    const schemas = setting('api', 'schemas')
    expect(schemas).toBeDefined()
    expect(schemas).not.toMatch(/private/)
  })

  it('exige GRANT explícitos para tablas nuevas', () => {
    expect(setting('api', 'auto_expose_new_tables')).toBe('false')
  })

  it('pide reautenticación para cambiar la contraseña con una sesión vieja', () => {
    expect(setting('auth.email', 'secure_password_change')).toBe('true')
  })

  it('avisa por correo cuando cambia la contraseña', () => {
    expect(setting('auth.email.notification.password_changed', 'enabled')).toBe('true')
  })

  it.each(['realtime', 'storage', 'storage.image_transformation', 'edge_runtime', 'analytics'])(
    'mantiene desactivado [%s]',
    (name) => {
      expect(setting(name, 'enabled')).toBe('false')
    },
  )
})
