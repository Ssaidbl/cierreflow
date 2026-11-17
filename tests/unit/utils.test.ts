import { describe, expect, it } from 'vitest'

import { cn } from '@/lib/utils'

describe('cn', () => {
  it('combina clases y descarta valores vacíos', () => {
    expect(cn('px-2', false, undefined, 'py-1')).toBe('px-2 py-1')
  })

  it('resuelve conflictos de Tailwind dejando la última clase', () => {
    expect(cn('px-2', 'px-4')).toBe('px-4')
  })
})
