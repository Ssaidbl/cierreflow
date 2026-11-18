import { describe, expect, it } from 'vitest'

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
