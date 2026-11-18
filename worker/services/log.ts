// Registros del Worker sin datos personales (Workers Logs, `observability` en wrangler.jsonc).
//
// wrangler.jsonc desactiva los "invocation logs" de Cloudflare (traerían IP, cabeceras y la URL de cada
// petición) y quita el query string. Lo único que se guarda es lo que el código escribe aquí: JSON con
// campos fijos (Workers Logs los vuelve consultables), sin IP, sin cabeceras, sin cuerpo y con el texto
// libre limpio de correos, teléfonos, llaves, tokens e identificadores. docs/MONITORING.md §2.

const MAX_TEXT = 300

const PATTERNS: [RegExp, string][] = [
  // Tokens y llaves primero: un JWT o una llave contienen secuencias que parecerían otras cosas.
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]'],
  [/\bsb_(?:secret|publishable)_[\w-]+/g, '[llave]'],
  [/\b(?:bearer|basic)\s+[\w.~+/=-]+/gi, '[token]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[correo]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]'],
  [/\b[0-9a-f]{32,}\b/gi, '[token]'],
  // Teléfonos: 10 o más dígitos, con o sin +, espacios, guiones o paréntesis.
  [/\+?\d[\d\s().-]{8,}\d/g, '[teléfono]'],
]

/** Quita datos personales y secretos de un texto libre y lo recorta. */
export function scrub(text: string): string {
  let clean = text
  for (const [pattern, replacement] of PATTERNS) clean = clean.replace(pattern, replacement)
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT)}…` : clean
}

type LogContext = { req: { method: string; url: string } }

function requestFields(c: LogContext) {
  // Solo método y ruta (sin query string, sin host); la ruta también se limpia.
  return { method: c.req.method, path: scrub(new URL(c.req.url).pathname) }
}

/** Error no controlado: nombre, mensaje limpio y la ruta. Nunca el objeto completo (podría traer datos). */
export function logError(c: LogContext, error: unknown): void {
  const name = error instanceof Error ? error.name : typeof error
  const message = error instanceof Error ? error.message : String(error)
  console.error(
    JSON.stringify({
      level: 'error',
      event: 'unhandled_error',
      ...requestFields(c),
      error: { name: scrub(name), message: scrub(message) },
    }),
  )
}

/** Evento operativo sin datos de la persona (p. ej. el limitador no respondió). */
export function logEvent(c: LogContext, event: string, detail?: string): void {
  console.warn(
    JSON.stringify({
      level: 'warn',
      event,
      ...requestFields(c),
      ...(detail === undefined ? {} : { detail: scrub(detail) }),
    }),
  )
}
