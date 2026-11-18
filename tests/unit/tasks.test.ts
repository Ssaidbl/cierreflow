import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  describeFollowUps,
  FOLLOW_UP_CHANNELS,
  followUpsTitle,
  inAppChannel,
  totalPending,
} from '@/features/follow-ups/channels'
import { taskErrorMessage } from '@/features/tasks/errors'
import {
  compareTasks,
  dueState,
  isDueToday,
  isOverdueTask,
  isUpcomingTask,
  upcomingWindowEnd,
} from '@/features/tasks/rules'
import {
  emptyTaskForm,
  taskFormSchema,
  toTaskFormValues,
  toTaskWrite,
} from '@/features/tasks/schemas'
import { dayKeyInZone, startOfDayInZone } from '@/lib/datetime'
import { NotAvailableError } from '@/lib/errors'

// CDMX es UTC−6 todo el año (sin horario de verano desde 2022).
// "Ahora" de referencia: martes 17 de noviembre de 2026, 23:30 en CDMX = miércoles 18, 05:30 UTC.
const NOW = new Date('2026-11-18T05:30:00Z')
const pending = (due_at: string | null) => ({ status: 'pending' as const, due_at })

describe('tarea vencida (pendiente y con vencimiento anterior a ahora)', () => {
  it('sin fecha no está vencida', () => {
    expect(isOverdueTask(pending(null), NOW)).toBe(false)
  })
  it('completada no está vencida, aunque su fecha ya pasó', () => {
    expect(isOverdueTask({ status: 'done', due_at: '2026-11-01T16:00:00Z' }, NOW)).toBe(false)
  })
  it('cancelada no está vencida', () => {
    expect(isOverdueTask({ status: 'cancelled', due_at: '2026-11-01T16:00:00Z' }, NOW)).toBe(false)
  })
  it('vence hace 1 minuto → vencida', () => {
    expect(isOverdueTask(pending('2026-11-18T05:29:00Z'), NOW)).toBe(true)
  })
  it('vence dentro de 1 minuto → no vencida', () => {
    expect(isOverdueTask(pending('2026-11-18T05:31:00Z'), NOW)).toBe(false)
  })
  it('vence justo ahora → todavía no está vencida', () => {
    expect(isOverdueTask(pending(NOW.toISOString()), NOW)).toBe(false)
  })
  it('cambio de día en CDMX: a las 23:30 del 17, una tarea de las 23:00 del 17 ya venció aunque en UTC sea el 18', () => {
    // 23:00 del 17 en CDMX = 05:00 del 18 en UTC.
    expect(isOverdueTask(pending('2026-11-18T05:00:00Z'), NOW)).toBe(true)
    expect(isDueToday(pending('2026-11-18T05:00:00Z'), NOW)).toBe(true)
    expect(dueState(pending('2026-11-18T05:00:00Z'), NOW)).toBe('overdue')
  })
})

describe('tarea próxima (vence de ahora al final del día que está a 7 días, hora de CDMX)', () => {
  it('el periodo termina a las 00:00 de CDMX del 8.º día (exclusivo)', () => {
    // Hoy en CDMX es 17; el periodo cubre del 17 al 24 y termina el 25 a las 00:00 (06:00 UTC).
    expect(upcomingWindowEnd(NOW).toISOString()).toBe('2026-11-25T06:00:00.000Z')
  })
  it('usa el día de CDMX, no el de UTC (en UTC ya es 18)', () => {
    expect(dayKeyInZone(NOW)).toBe('2026-11-17')
    expect(startOfDayInZone(NOW).toISOString()).toBe('2026-11-17T06:00:00.000Z')
  })
  it('vence en 10 minutos (todavía hoy, 23:40) → próxima y de hoy', () => {
    const task = pending('2026-11-18T05:40:00Z')
    expect(isUpcomingTask(task, NOW)).toBe(true)
    expect(isDueToday(task, NOW)).toBe(true)
    expect(dueState(task, NOW)).toBe('today')
  })
  it('vence mañana 00:10 de CDMX → próxima, pero ya no es de hoy', () => {
    const task = pending('2026-11-18T06:10:00Z')
    expect(isUpcomingTask(task, NOW)).toBe(true)
    expect(isDueToday(task, NOW)).toBe(false)
    expect(dueState(task, NOW)).toBe('upcoming')
  })
  it('último minuto del 24 en CDMX → próxima; 00:00 del 25 → ya no', () => {
    expect(isUpcomingTask(pending('2026-11-25T05:59:00Z'), NOW)).toBe(true)
    expect(isUpcomingTask(pending('2026-11-25T06:00:00Z'), NOW)).toBe(false)
    expect(dueState(pending('2026-11-25T06:00:00Z'), NOW)).toBe('later')
  })
  it('vencida, sin fecha o completada no es próxima', () => {
    expect(isUpcomingTask(pending('2026-11-18T05:29:00Z'), NOW)).toBe(false)
    expect(isUpcomingTask(pending(null), NOW)).toBe(false)
    expect(isUpcomingTask({ status: 'done', due_at: '2026-11-19T16:00:00Z' }, NOW)).toBe(false)
  })
  it('en otra zona horaria el día cambia en otro momento', () => {
    // 05:30 UTC del 18 ya es 18 en Madrid (06:30): una tarea de las 05:00 UTC no es "de hoy" allá.
    expect(isDueToday(pending('2026-11-17T22:00:00Z'), NOW, 'Europe/Madrid')).toBe(false)
    expect(isDueToday(pending('2026-11-18T10:00:00Z'), NOW, 'Europe/Madrid')).toBe(true)
  })
  it('estado de una tarea cerrada o sin fecha', () => {
    expect(dueState({ status: 'done', due_at: null }, NOW)).toBe('closed')
    expect(dueState(pending(null), NOW)).toBe('none')
  })
})

describe('orden de las tareas en una ficha', () => {
  const base = { created_at: '2026-11-01T00:00:00Z', completed_at: null }
  it('pendientes por vencimiento (sin fecha al final) y luego completadas, la más reciente arriba', () => {
    const tasks = [
      {
        ...base,
        id: 'd',
        status: 'done' as const,
        due_at: null,
        completed_at: '2026-11-10T00:00:00Z',
      },
      { ...base, id: 'n', status: 'pending' as const, due_at: null },
      { ...base, id: 'b', status: 'pending' as const, due_at: '2026-11-20T00:00:00Z' },
      {
        ...base,
        id: 'e',
        status: 'done' as const,
        due_at: null,
        completed_at: '2026-11-12T00:00:00Z',
      },
      { ...base, id: 'a', status: 'pending' as const, due_at: '2026-11-19T00:00:00Z' },
    ]
    expect([...tasks].sort(compareTasks).map((task) => task.id)).toEqual(['a', 'b', 'n', 'e', 'd'])
  })
})

describe('formulario de tarea', () => {
  const valid = { ...emptyTaskForm('11111111-1111-4111-8111-111111111111'), title: 'Llamar' }
  it('propone como responsable a quien la crea', () => {
    expect(emptyTaskForm('11111111-1111-4111-8111-111111111111').assigneeIds).toEqual([
      '11111111-1111-4111-8111-111111111111',
    ])
    expect(emptyTaskForm(null).assigneeIds).toEqual([])
  })
  it('título obligatorio y de hasta 200 caracteres', () => {
    expect(taskFormSchema.safeParse({ ...valid, title: '   ' }).success).toBe(false)
    expect(taskFormSchema.safeParse({ ...valid, title: 'x'.repeat(201) }).success).toBe(false)
    expect(taskFormSchema.safeParse(valid).success).toBe(true)
  })
  it('la fecha se captura en hora de CDMX', () => {
    const parsed = taskFormSchema.parse({ ...valid, dueAt: '2026-11-17T23:00' })
    expect(toTaskWrite(parsed).due_at).toBe('2026-11-18T05:00:00.000Z')
  })
  it('rechaza fechas inválidas o anteriores al 2000', () => {
    expect(taskFormSchema.safeParse({ ...valid, dueAt: '2026-02-31T10:00' }).success).toBe(false)
    expect(taskFormSchema.safeParse({ ...valid, dueAt: '1999-12-31T10:00' }).success).toBe(false)
  })
  it('sin fecha, sin detalles y sin responsables repetidos', () => {
    const write = toTaskWrite(
      taskFormSchema.parse({
        ...valid,
        description: '  ',
        assigneeIds: [valid.assigneeIds[0], valid.assigneeIds[0]],
      }),
    )
    expect(write).toEqual({
      title: 'Llamar',
      description: null,
      due_at: null,
      priority: 'normal',
      assignee_ids: [valid.assigneeIds[0]],
    })
  })
  it('una tarea guardada vuelve al formulario en hora de CDMX', () => {
    expect(
      toTaskFormValues({
        title: 'Llamar',
        description: null,
        due_at: '2026-11-18T05:00:00Z',
        priority: 'high',
        assignee_ids: [],
      }),
    ).toEqual({
      title: 'Llamar',
      description: '',
      dueAt: '2026-11-17T23:00',
      priority: 'high',
      assigneeIds: [],
    })
  })
})

describe('mensajes de error de tareas', () => {
  it('responsable que ya no es del equipo', () => {
    expect(
      taskErrorMessage({
        code: '23503',
        message: 'violates foreign key constraint "task_assignments_member_fk"',
      }),
    ).toMatch(/ya no es parte de tu equipo/)
  })
  it('contacto u oportunidad en la papelera o ajenos (RLS)', () => {
    expect(
      taskErrorMessage({
        code: '42501',
        message: 'new row violates row-level security policy for table "tasks"',
      }),
    ).toMatch(/ya no está disponible/)
  })
  it('mensajes propios de la base y registros no disponibles', () => {
    expect(taskErrorMessage({ code: 'P0001', message: 'Esta tarea ya no está disponible.' })).toBe(
      'Esta tarea ya no está disponible.',
    )
    expect(taskErrorMessage(new NotAvailableError('No existe.'))).toBe('No existe.')
  })
})

describe('canal de seguimientos', () => {
  it('solo existe el canal in_app', () => {
    expect(FOLLOW_UP_CHANNELS.map((channel) => channel.id)).toEqual(['in_app'])
    expect(inAppChannel.id).toBe('in_app')
  })
  it('describe lo pendiente en español', () => {
    expect(describeFollowUps({ overdueTasks: 2, pendingLeads: 1 })).toBe(
      '2 tareas vencidas y 1 oportunidad sin seguimiento al día.',
    )
    expect(describeFollowUps({ overdueTasks: 1, pendingLeads: 0 })).toBe('1 tarea vencida.')
    expect(describeFollowUps({ overdueTasks: 0, pendingLeads: 1200 })).toBe(
      '1,200 oportunidades sin seguimiento al día.',
    )
    expect(describeFollowUps({ overdueTasks: 0, pendingLeads: 0 })).toBe('Nada pendiente.')
    expect(totalPending({ overdueTasks: 2, pendingLeads: 3 })).toBe(5)
    expect(followUpsTitle({ overdueTasks: 1, pendingLeads: 0 })).toBe(
      'Tienes 1 seguimiento pendiente',
    )
    expect(followUpsTitle({ overdueTasks: 2, pendingLeads: 1 })).toBe(
      'Tienes 3 seguimientos pendientes',
    )
  })

  describe('cómo avisa', () => {
    afterEach(() => vi.restoreAllMocks())
    const summary = { overdueTasks: 2, pendingLeads: 1 }

    it('en el celular: recuadro dentro de la página, nunca un aviso flotante', () => {
      const warning = vi.spyOn(toast, 'warning')
      const showInline = vi.fn()
      inAppChannel.notify(summary, { open: vi.fn(), inline: true, showInline })
      expect(showInline).toHaveBeenCalledWith(summary)
      expect(warning).not.toHaveBeenCalled()
    })
    it('en escritorio: aviso flotante abajo a la derecha con el botón "Ver pendientes"', () => {
      const warning = vi.spyOn(toast, 'warning').mockReturnValue('follow-ups-on-enter')
      const showInline = vi.fn()
      inAppChannel.notify(summary, { open: vi.fn(), inline: false, showInline })
      expect(showInline).not.toHaveBeenCalled()
      expect(warning).toHaveBeenCalledWith(
        'Tienes 3 seguimientos pendientes',
        expect.objectContaining({
          position: 'bottom-right',
          action: expect.objectContaining({ label: 'Ver pendientes' }) as unknown,
        }),
      )
    })
    it('sin pendientes no avisa de ninguna forma', () => {
      const warning = vi.spyOn(toast, 'warning')
      const showInline = vi.fn()
      inAppChannel.notify(
        { overdueTasks: 0, pendingLeads: 0 },
        { open: vi.fn(), inline: true, showInline },
      )
      inAppChannel.notify(
        { overdueTasks: 0, pendingLeads: 0 },
        { open: vi.fn(), inline: false, showInline },
      )
      expect(showInline).not.toHaveBeenCalled()
      expect(warning).not.toHaveBeenCalled()
    })
  })
})
