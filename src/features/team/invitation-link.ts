import { readLocal, removeLocal, writeLocal } from '@/lib/storage'

// El token viaja en el FRAGMENTO de la URL (#token=…): el navegador nunca lo envía al servidor ni en el
// Referer. En cuanto la pantalla lo lee, lo quita de la barra de direcciones y del historial
// (history.replaceState) y lo guarda en este navegador mientras la persona inicia sesión o crea su cuenta
// (el correo de confirmación puede abrirse en otra pestaña, por eso no basta sessionStorage).

export const INVITATION_PATH = '/invitacion'
export const PENDING_INVITATION_KEY = 'cierreflow.pendingInvitation'
const TOKEN_PATTERN = /^[0-9a-f]{64}$/
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

export function buildInvitationLink(origin: string, token: string): string {
  return `${origin}${INVITATION_PATH}#token=${token}`
}

/** Token del fragmento (`#token=…`), solo si tiene el formato que genera create_invitation. */
export function readTokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token')?.trim().toLowerCase()
  return token && TOKEN_PATTERN.test(token) ? token : null
}

type StoredInvitation = { token: string; savedAt: number }

export function parseStoredInvitation(raw: string | null, now = Date.now()): string | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<StoredInvitation>
    if (typeof value.token !== 'string' || !TOKEN_PATTERN.test(value.token)) return null
    if (typeof value.savedAt !== 'number' || now - value.savedAt > MAX_AGE_MS) return null
    return value.token
  } catch {
    return null
  }
}

export function savePendingInvitation(token: string): void {
  writeLocal(PENDING_INVITATION_KEY, JSON.stringify({ token, savedAt: Date.now() }))
}

export function readPendingInvitation(): string | null {
  const token = parseStoredInvitation(readLocal(PENDING_INVITATION_KEY))
  if (!token) removeLocal(PENDING_INVITATION_KEY)
  return token
}

export function clearPendingInvitation(): void {
  removeLocal(PENDING_INVITATION_KEY)
}

/**
 * Lee el token de la URL actual, lo guarda y lo borra de la barra de direcciones y del historial.
 * Devuelve el token pendiente (el de la URL o uno guardado antes).
 */
export function takeInvitationTokenFromUrl(): string | null {
  const fromHash = readTokenFromHash(window.location.hash)
  if (window.location.hash) {
    // Reemplaza la entrada actual del historial: "atrás" tampoco regresa a la URL con el token.
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}`,
    )
  }
  if (fromHash) {
    savePendingInvitation(fromHash)
    return fromHash
  }
  return readPendingInvitation()
}
