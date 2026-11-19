import { useMemo, useSyncExternalStore } from 'react'

import { readSession, removeSession, writeSession } from '@/lib/storage'

// Mensaje de WhatsApp abierto y todavía sin respuesta a "¿Enviaste el mensaje?". Se guarda en sessionStorage
// (por persona y negocio) porque en el celular WhatsApp puede cerrar o recargar la pestaña: al volver, la
// pregunta sigue ahí. Dura lo que la pestaña y como máximo 24 horas. Si el almacenamiento no está disponible
// (modo privado, bloqueado), la pregunta solo vive mientras la pantalla siga abierta.

export const PENDING_TTL_MS = 24 * 60 * 60 * 1000

export type PendingWhatsApp = {
  /** Identifica este mensaje (para no volver a preguntar si la persona cerró la pregunta). */
  id: string
  contactId: string
  /** Oportunidad sobre la que se escribió, o null si fue solo al contacto. */
  leadId: string | null
  /** ¿La oportunidad estaba activa? Activa: el seguimiento va en la oportunidad; si no, en una tarea. */
  leadActive: boolean
  contactFirstName: string
  /** El texto final, tal como se abrió en WhatsApp. */
  text: string
  templateName: string | null
  /** Cuándo se abrió WhatsApp (ms). */
  createdAt: number
}

export const pendingWhatsAppKey = (userId: string, organizationId: string) =>
  `cierreflow.whatsappPending.${userId}.${organizationId}`

const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

const isString = (value: unknown): value is string => typeof value === 'string'

/** Lee y valida lo guardado. Un registro dañado, de otra versión o vencido no cuenta. */
export function parsePendingWhatsApp(
  raw: string | null,
  now: number = Date.now(),
): PendingWhatsApp | null {
  if (!raw) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const record = value as Record<string, unknown>
  if (
    !isString(record.id) ||
    !isString(record.contactId) ||
    record.contactId === '' ||
    !(record.leadId === null || isString(record.leadId)) ||
    typeof record.leadActive !== 'boolean' ||
    !isString(record.contactFirstName) ||
    !isString(record.text) ||
    record.text.trim() === '' ||
    !(record.templateName === null || isString(record.templateName)) ||
    typeof record.createdAt !== 'number' ||
    !Number.isFinite(record.createdAt)
  ) {
    return null
  }
  // Vencido (más de 24 horas) o con una fecha del futuro (reloj cambiado): ya no se pregunta.
  if (now - record.createdAt > PENDING_TTL_MS || record.createdAt - now > PENDING_TTL_MS)
    return null
  return {
    id: record.id,
    contactId: record.contactId,
    leadId: record.leadId,
    leadActive: record.leadActive,
    contactFirstName: record.contactFirstName,
    text: record.text,
    templateName: record.templateName,
    createdAt: record.createdAt,
  }
}

export function readPendingWhatsApp(
  userId: string,
  organizationId: string,
  now: number = Date.now(),
): PendingWhatsApp | null {
  const key = pendingWhatsAppKey(userId, organizationId)
  const raw = readSession(key)
  const record = parsePendingWhatsApp(raw, now)
  // Lo que ya no sirve se borra para no volver a leerlo.
  if (raw !== null && record === null) removeSession(key)
  return record
}

export function savePendingWhatsApp(
  userId: string,
  organizationId: string,
  record: PendingWhatsApp,
): void {
  writeSession(pendingWhatsAppKey(userId, organizationId), JSON.stringify(record))
  notify()
}

/** Borra el pendiente. Con `id`, solo si el guardado es ese mismo mensaje (no uno abierto después). */
export function clearPendingWhatsApp(userId: string, organizationId: string, id?: string): void {
  const key = pendingWhatsAppKey(userId, organizationId)
  if (id !== undefined) {
    const stored = parsePendingWhatsApp(readSession(key))
    // Hay otro mensaje pendiente (válido): se conserva.
    if (stored !== null && stored.id !== id) return
  }
  removeSession(key)
  notify()
}

// ── Estado de la pantalla (no se guarda) ────────────────────────────────────
// La pregunta global (PendingWhatsAppPrompt) no se muestra mientras el panel de "Enviar WhatsApp" está abierto
// (ese panel hace la misma pregunta) ni después de que la persona la cerró sin responder: vuelve a aparecer al
// recargar la página.

let composersOpen = 0
const dismissed = new Set<string>()

export function setComposerOpen(open: boolean): void {
  composersOpen = Math.max(0, composersOpen + (open ? 1 : -1))
  notify()
}

export function isComposerOpen(): boolean {
  return composersOpen > 0
}

export function dismissPendingWhatsApp(id: string): void {
  dismissed.add(id)
  notify()
}

export function isPendingWhatsAppDismissed(id: string): boolean {
  return dismissed.has(id)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** El mensaje pendiente de esta persona en este negocio, o null. Se actualiza en toda la app. */
export function usePendingWhatsApp(userId: string, organizationId: string) {
  const key = pendingWhatsAppKey(userId, organizationId)
  // La instantánea es el texto guardado (un string se compara por valor; un objeto nuevo en cada lectura
  // haría que React volviera a pintar sin fin).
  const raw = useSyncExternalStore(
    subscribe,
    () => (userId ? readSession(key) : null),
    () => null,
  )
  const composerOpen = useSyncExternalStore(subscribe, isComposerOpen, () => false)
  const record = useMemo(() => parsePendingWhatsApp(raw), [raw])
  const isDismissed = useSyncExternalStore(
    subscribe,
    () => (record ? isPendingWhatsAppDismissed(record.id) : false),
    () => false,
  )
  return { record, composerOpen, isDismissed }
}
