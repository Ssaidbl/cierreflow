// "Cómo empezar": los primeros pasos de un negocio y cuáles ya hizo, con sus datos reales (api.ts).

/** Qué ya existe en el negocio. Cada campo es un paso hecho. */
export type OnboardingProgress = {
  /** Al menos un contacto (también en la papelera: ya lo registró). */
  contacts: boolean
  /** Al menos una oportunidad. */
  leads: boolean
  /** Al menos una oportunidad cambió de etapa (actividad `stage_change`). */
  boardMoves: boolean
  /** Al menos una tarea. */
  tasks: boolean
  /** Hay alguien más en el equipo o una invitación vigente o aceptada. */
  team: boolean
}

export type OnboardingStepKey = keyof OnboardingProgress

export type OnboardingStep = {
  key: OnboardingStepKey
  title: string
  description: string
  /** Texto del botón que lleva a hacerlo. */
  actionLabel: string
  /** Ruta dentro del negocio: /app/:orgId/<path>. */
  path: string
  done: boolean
}

const STEPS: Omit<OnboardingStep, 'done'>[] = [
  {
    key: 'contacts',
    title: 'Agrega a tus clientes',
    description:
      'Registra a las personas o empresas que te piden un servicio. Con el nombre y un teléfono o correo basta.',
    actionLabel: 'Agregar contacto',
    path: 'contactos/nuevo',
  },
  {
    key: 'leads',
    title: 'Registra una oportunidad de venta',
    description:
      'Cada trabajo que te piden (una cotización, un servicio) es una oportunidad. Así sabes cuánto dinero viene en camino.',
    actionLabel: 'Crear oportunidad',
    path: 'oportunidades/nueva',
  },
  {
    key: 'boardMoves',
    title: 'Mueve una oportunidad en el tablero',
    description:
      'Cuando avance (ya la contactaste, mandaste la cotización, la ganaste), pásala a la siguiente columna del tablero.',
    actionLabel: 'Abrir el tablero',
    path: 'oportunidades',
  },
  {
    key: 'tasks',
    title: 'Crea una tarea',
    description:
      'Anota lo que tienes que hacer y para cuándo: llamar a un cliente, entregar un trabajo, cobrar.',
    actionLabel: 'Ir a tareas',
    path: 'tareas',
  },
  {
    key: 'team',
    title: 'Invita a tu equipo',
    description:
      'Si alguien más atiende a tus clientes, invítalo para que todos trabajen con la misma información.',
    actionLabel: 'Invitar a alguien',
    path: 'equipo',
  },
]

/** Los 5 pasos, en orden, con cuáles ya están hechos. */
export function onboardingSteps(progress: OnboardingProgress): OnboardingStep[] {
  return STEPS.map((step) => ({ ...step, done: progress[step.key] }))
}

export function completedSteps(steps: OnboardingStep[]): number {
  return steps.filter((step) => step.done).length
}

/** "2 de 5 pasos" o "1 de 5 pasos" (siempre "pasos": cuenta el total). */
export function progressLabel(steps: OnboardingStep[]): string {
  return `${completedSteps(steps)} de ${steps.length} pasos`
}
