function hasControlCharacters(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/**
 * Devuelve `next` solo si es una ruta interna de la app (empieza con "/" y no con "//" ni "/\").
 * Evita redirecciones abiertas a otros sitios desde enlaces manipulados.
 */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next) return null
  if (!next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null
  if (hasControlCharacters(next)) return null
  return next
}
