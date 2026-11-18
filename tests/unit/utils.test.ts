import { describe, expect, it } from 'vitest'

import { httpsRedirectTarget } from '@/lib/https'
import { purgeDateOf, TRASH_RETENTION_DAYS } from '@/lib/trash'
import { cn } from '@/lib/utils'

describe('cn', () => {
  it('combina clases y descarta valores vacíos', () => {
    expect(cn('px-2', false, undefined, 'py-1')).toBe('px-2 py-1')
  })

  it('resuelve conflictos de Tailwind dejando la última clase', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4')
  })
})

describe('papelera', () => {
  it('lo eliminado se borra definitivamente 30 días después', () => {
    expect(TRASH_RETENTION_DAYS).toBe(30)
    expect(purgeDateOf('2026-11-18T15:00:00.000Z').toISOString()).toBe('2026-12-18T15:00:00.000Z')
    // Cruza el cambio de mes y de año sin depender de la zona horaria.
    expect(purgeDateOf(new Date('2026-12-20T00:00:00Z')).toISOString()).toBe(
      '2027-01-19T00:00:00.000Z',
    )
  })
})

describe('HTTPS obligatorio', () => {
  const at = (href: string) => {
    const url = new URL(href)
    return httpsRedirectTarget({ protocol: url.protocol, hostname: url.hostname, href: url.href })
  }
  it('cambia http:// a https:// conservando ruta, búsqueda y fragmento', () => {
    expect(at('http://cierreflow.cierreflow.workers.dev/app/x?periodo=90-dias#token=abc')).toBe(
      'https://cierreflow.cierreflow.workers.dev/app/x?periodo=90-dias#token=abc',
    )
  })
  it('no toca https ni el desarrollo local', () => {
    expect(at('https://cierreflow.cierreflow.workers.dev/')).toBeNull()
    expect(at('http://localhost:4173/login')).toBeNull()
    expect(at('http://127.0.0.1:5173/')).toBeNull()
  })
})
