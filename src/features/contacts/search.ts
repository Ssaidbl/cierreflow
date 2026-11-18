// La base guarda en contacts.search_text el nombre, correo, teléfono y empresa en minúsculas y sin acentos.
// El término se normaliza igual para que "jose" encuentre a "José" y "55 1234 5678" a "+525512345678".

const PHONE_LIKE = /^[\d\s()+.-]+$/

/** Término listo para `ilike '%…%'`, o null si no queda nada que buscar. */
export function normalizeSearchTerm(input: string): string | null {
  let term = input
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
    // Comodines de LIKE y de PostgREST: se quitan para que el texto se busque tal cual.
    .replace(/[%_*\\]/g, '')
    .replace(/\s+/g, ' ')
  if (PHONE_LIKE.test(term) && /\d/.test(term)) {
    // Un teléfono se busca solo por sus dígitos (y el + inicial, si lo tiene).
    term = (term.startsWith('+') ? '+' : '') + term.replace(/\D/g, '')
  }
  return term === '' ? null : term
}
