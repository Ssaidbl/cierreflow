// Datos del aviso de privacidad (/privacidad). Lo que no se ha confirmado queda en null y la página lo muestra
// como "pendiente de completar": nada se inventa.

/**
 * false mientras el aviso sea un BORRADOR. Cambiarlo a true solo cuando el usuario confirme que un abogado lo
 * revisó (docs/OPERACION-PILOTO.md §7); entonces la página deja de mostrar la franja de borrador.
 */
export const PRIVACY_NOTICE_REVIEWED = false

/** Fecha de la versión vigente del texto (cambia con cada modificación del aviso). */
export const PRIVACY_NOTICE_UPDATED_AT = '2026-12-04'

/**
 * Responsable del tratamiento: persona física o moral que ofrece CierreFlow. Datos dados por el usuario
 * (2026-11-18). El domicilio es por ahora la ciudad; el abogado confirmará si hace falta el completo.
 */
export const PRIVACY_RESPONSIBLE: { name: string | null; address: string | null } = {
  name: 'Narciso Said Garrido Ortiz',
  address: 'Monterrey, Nuevo León, México',
}
