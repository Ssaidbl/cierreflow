import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  completedSteps,
  onboardingSteps,
  progressLabel,
  type OnboardingProgress,
} from '@/features/onboarding/rules'
import {
  gettingStartedHiddenKey,
  isGettingStartedHidden,
  setGettingStartedHidden,
} from '@/features/onboarding/visibility'

const none: OnboardingProgress = {
  contacts: false,
  leads: false,
  boardMoves: false,
  tasks: false,
  team: false,
}

describe('Cómo empezar: pasos', () => {
  it('son 5, en el orden en que se usa la app, cada uno con su acción', () => {
    const steps = onboardingSteps(none)
    expect(steps.map((step) => step.key)).toEqual([
      'contacts',
      'leads',
      'boardMoves',
      'tasks',
      'team',
    ])
    expect(steps.map((step) => step.path)).toEqual([
      'contactos/nuevo',
      'oportunidades/nueva',
      'oportunidades',
      'tareas',
      'equipo',
    ])
    expect(steps.every((step) => step.title && step.description && step.actionLabel)).toBe(true)
  })

  it('cada paso se marca con su propio dato, sin depender del orden', () => {
    const steps = onboardingSteps({ ...none, tasks: true, team: true })
    expect(steps.map((step) => step.done)).toEqual([false, false, false, true, true])
    expect(completedSteps(steps)).toBe(2)
    expect(progressLabel(steps)).toBe('2 de 5 pasos')
  })

  it('negocio nuevo: 0 de 5; con todo: 5 de 5', () => {
    expect(progressLabel(onboardingSteps(none))).toBe('0 de 5 pasos')
    const all = onboardingSteps({
      contacts: true,
      leads: true,
      boardMoves: true,
      tasks: true,
      team: true,
    })
    expect(completedSteps(all)).toBe(5)
  })
})

describe('Cómo empezar: ocultar (por persona, negocio y navegador)', () => {
  let store: Map<string, string>
  let failing = false

  beforeEach(() => {
    store = new Map()
    failing = false
    const check = () => {
      if (failing) throw new Error('almacenamiento bloqueado')
    }
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => (check(), store.get(key) ?? null),
        setItem: (key: string, value: string) => (check(), store.set(key, value)),
        removeItem: (key: string) => (check(), store.delete(key)),
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('se muestra por defecto', () => {
    expect(isGettingStartedHidden('user-1', 'org-1')).toBe(false)
  })

  it('se oculta y se vuelve a mostrar', () => {
    setGettingStartedHidden('user-1', 'org-1', true)
    expect(isGettingStartedHidden('user-1', 'org-1')).toBe(true)
    expect(store.get(gettingStartedHiddenKey('user-1', 'org-1'))).toBe('1')
    setGettingStartedHidden('user-1', 'org-1', false)
    expect(isGettingStartedHidden('user-1', 'org-1')).toBe(false)
    expect(store.size).toBe(0)
  })

  it('ocultarlo en un negocio no lo oculta en otro ni para otra persona', () => {
    setGettingStartedHidden('user-1', 'org-1', true)
    expect(isGettingStartedHidden('user-1', 'org-2')).toBe(false)
    expect(isGettingStartedHidden('user-2', 'org-1')).toBe(false)
  })

  it('sin almacenamiento (modo privado, bloqueado) se muestra y no falla', () => {
    failing = true
    expect(() => setGettingStartedHidden('user-1', 'org-1', true)).not.toThrow()
    expect(isGettingStartedHidden('user-1', 'org-1')).toBe(false)
  })
})
