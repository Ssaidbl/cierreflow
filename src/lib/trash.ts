// Papelera de contactos y oportunidades: lo eliminado se borra definitivamente después de 30 días
// (private.purge_trash con pg_cron, migración 20261118210000_trash_and_usage_retention.sql).

export const TRASH_RETENTION_DAYS = 30

const DAY_MS = 24 * 60 * 60 * 1000

/** Desde cuándo se puede borrar definitivamente algo que se eliminó en `deletedAt` (30 días después). */
export function purgeDateOf(deletedAt: string | Date): Date {
  return new Date(new Date(deletedAt).getTime() + TRASH_RETENTION_DAYS * DAY_MS)
}

/** private.purge_trash no borra oportunidades con un pago de CoDi de los últimos 5 años, ni sus contactos. */
export const KEEP_WITH_PAYMENTS_NOTE =
  'Las oportunidades con pagos de CoDi (y sus contactos) se conservan 5 años desde el último pago, para tu contabilidad.'
