import { DEFAULT_TIME_ZONE } from '@/lib/datetime'

// Zonas horarias de México que se pueden elegir en Configuración → Preferencias (IANA). La base acepta
// cualquier zona que exista (trigger validate_timezone); la interfaz ofrece solo las del país.
export type BusinessTimeZone = {
  id: string
  /** Opción de la lista. */
  label: string
  /** Para "hora de …". */
  city: string
}

export const MEXICAN_TIME_ZONES: readonly BusinessTimeZone[] = [
  {
    id: 'America/Mexico_City',
    label: 'Centro: Ciudad de México, Guadalajara, Monterrey y la mayor parte del país',
    city: 'la Ciudad de México',
  },
  { id: 'America/Cancun', label: 'Sureste: Quintana Roo', city: 'Cancún' },
  {
    id: 'America/Mazatlan',
    label: 'Pacífico: Baja California Sur, Sinaloa y Nayarit',
    city: 'Mazatlán',
  },
  { id: 'America/Hermosillo', label: 'Sonora', city: 'Hermosillo' },
  { id: 'America/Tijuana', label: 'Noroeste: Baja California', city: 'Tijuana' },
  {
    id: 'America/Ciudad_Juarez',
    label: 'Frontera de Chihuahua: Ciudad Juárez (con horario de verano)',
    city: 'Ciudad Juárez',
  },
  {
    id: 'America/Matamoros',
    label: 'Frontera noreste: Matamoros, Reynosa, Nuevo Laredo (con horario de verano)',
    city: 'Matamoros',
  },
]

export function findTimeZone(id: string): BusinessTimeZone | undefined {
  return MEXICAN_TIME_ZONES.find((zone) => zone.id === id)
}

/** "hora de Tijuana"; una zona fuera de la lista se muestra con su nombre técnico. */
export function timeZonePhrase(id: string = DEFAULT_TIME_ZONE): string {
  return `hora de ${findTimeZone(id)?.city ?? id}`
}
