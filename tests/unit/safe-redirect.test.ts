import { describe, expect, it } from 'vitest'

import { safeNextPath } from '@/lib/safe-redirect'

describe('safeNextPath', () => {
  it.each(['/app', '/app/123?tab=1', '/restablecer'])('acepta la ruta interna %s', (path) => {
    expect(safeNextPath(path)).toBe(path)
  })
  it.each([
    null,
    undefined,
    '',
    'app',
    'https://malo.example',
    '//malo.example',
    '/\\malo.example',
    '/app\n',
  ])('rechaza %j', (path) => {
    expect(safeNextPath(path)).toBeNull()
  })
})
