import { isAuthError, type AuthError } from '@supabase/supabase-js'

const GENERIC = 'Ocurrió un error inesperado. Intenta de nuevo.'
const NETWORK = 'No pudimos conectar con el servidor. Revisa tu conexión e intenta de nuevo.'
const LINK_EXPIRED = 'El enlace ya venció o ya se usó. Pide uno nuevo.'
// Fallas de configuración o del servicio de cuentas: no son culpa de la persona y reintentar no lo arregla
// (p. ej. el proveedor de correo apagado en Supabase, sesión 9B). Se dicen así, no como "error inesperado".
export const AUTH_CONFIG =
  'El inicio de sesión no está disponible por un problema de configuración de CierreFlow. No es un error tuyo: avísanos y vuelve a intentarlo más tarde.'
export const AUTH_UNAVAILABLE =
  'El servicio de cuentas no está respondiendo. No es un error tuyo: intenta de nuevo en unos minutos.'

// Códigos de Supabase Auth → mensajes para personas, sin jerga ni códigos técnicos.
const AUTH_MESSAGES: Record<string, string> = {
  invalid_credentials: 'El correo o la contraseña no son correctos.',
  user_not_found: 'El correo o la contraseña no son correctos.',
  email_not_confirmed:
    'Todavía no confirmas tu correo. Abre el enlace que te enviamos o vuelve a registrarte para recibir otro.',
  user_already_exists: 'Ya existe una cuenta con ese correo. Inicia sesión.',
  email_exists: 'Ya existe una cuenta con ese correo. Inicia sesión.',
  weak_password: 'La contraseña es muy débil: usa al menos 8 caracteres, con letras y números.',
  same_password: 'La contraseña nueva debe ser distinta de la actual.',
  email_address_invalid: 'El correo no es válido.',
  signup_disabled: 'El registro de cuentas nuevas está desactivado por ahora.',
  over_email_send_rate_limit:
    'Enviamos demasiados correos. Espera unos minutos e intenta de nuevo.',
  over_request_rate_limit: 'Hiciste demasiados intentos. Espera unos minutos e intenta de nuevo.',
  otp_expired: LINK_EXPIRED,
  flow_state_expired: LINK_EXPIRED,
  flow_state_not_found: LINK_EXPIRED,
  bad_code_verifier: 'Abre el enlace en el mismo navegador donde lo pediste.',
  pkce_code_verifier_not_found: 'Abre el enlace en el mismo navegador donde lo pediste.',
  session_not_found: 'Tu sesión terminó. Inicia sesión de nuevo.',
  session_expired: 'Tu sesión terminó. Inicia sesión de nuevo.',
  refresh_token_not_found: 'Tu sesión terminó. Inicia sesión de nuevo.',
  reauthentication_needed: 'Por seguridad, vuelve a iniciar sesión e intenta de nuevo.',
  reauthentication_not_valid: 'El código no es correcto o ya venció. Revisa tu correo o pide otro.',
  // Configuración de Supabase Auth (proveedor apagado, llave del proyecto inválida…).
  email_provider_disabled: AUTH_CONFIG,
  provider_disabled: AUTH_CONFIG,
  phone_provider_disabled: AUTH_CONFIG,
  no_authorization: AUTH_CONFIG,
  unexpected_failure: AUTH_UNAVAILABLE,
}

/** Mensaje para un error de Auth: por código y, si no trae código, por el tipo de respuesta. */
function authMessage(error: AuthError): string {
  if (error.name === 'AuthRetryableFetchError') {
    // 502/503/504: el servidor respondió que no está disponible; status 0: no hubo respuesta (red).
    return typeof error.status === 'number' && error.status >= 500 ? AUTH_UNAVAILABLE : NETWORK
  }
  if (error.code && AUTH_MESSAGES[error.code]) return AUTH_MESSAGES[error.code] as string
  // Respuesta que no es JSON (p. ej. una página HTML de otro servidor): la URL de Supabase está mal.
  if (error.name === 'AuthUnknownError') return AUTH_CONFIG
  if (!error.code && typeof error.status === 'number') {
    // 401/403/404 sin código: la llave publicable o la URL del proyecto no son las correctas.
    if ([401, 403, 404].includes(error.status)) return AUTH_CONFIG
    if (error.status >= 500) return AUTH_UNAVAILABLE
  }
  return GENERIC
}

// Errores de Postgres/PostgREST.
const DB_MESSAGES: Record<string, string> = {
  '42501': 'No tienes permiso para hacer esto.',
  '23505': 'Ya existe un registro con esos datos.',
  '23503': 'Algún dato relacionado ya no existe. Recarga la página e intenta de nuevo.',
  '23502': 'Falta un dato obligatorio. Revisa el formulario.',
  '23514': 'Algún dato no es válido. Revisa el formulario.',
  '22P02': 'Algún dato no es válido. Revisa el formulario.',
  PGRST301: 'Tu sesión terminó. Inicia sesión de nuevo.',
  PGRST303: 'Tu sesión terminó. Inicia sesión de nuevo.',
}

// Códigos con los que nuestras funciones SQL lanzan mensajes ya escritos en español para la interfaz.
const OWN_MESSAGE_CODES = new Set(['P0001', '22023'])

function hasCode(error: unknown): error is { code: string; message?: unknown } {
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string'
  )
}

/** Código de error de Auth o de la base de datos, si existe. */
export function errorCode(error: unknown): string | null {
  return hasCode(error) ? error.code : null
}

/** Convierte cualquier error de Supabase, red o JavaScript en un mensaje claro en español. */
export function toUserMessage(error: unknown): string {
  if (isAuthError(error)) return authMessage(error)
  if (hasCode(error)) {
    if (!error.code && typeof error.message === 'string' && /fetch|network/i.test(error.message)) {
      return NETWORK
    }
    if (OWN_MESSAGE_CODES.has(error.code) && typeof error.message === 'string' && error.message) {
      return error.message
    }
    return DB_MESSAGES[error.code] ?? AUTH_MESSAGES[error.code] ?? GENERIC
  }
  if (error instanceof TypeError && /fetch|network/i.test(error.message)) return NETWORK
  return GENERIC
}

/** Una escritura que la RLS filtró (0 filas): el registro ya no existe o no hay permiso. */
export class NotAvailableError extends Error {
  readonly code = 'not_available'
  constructor(message = 'Este registro ya no está disponible o no tienes permiso para cambiarlo.') {
    super(message)
    this.name = 'NotAvailableError'
  }
}
