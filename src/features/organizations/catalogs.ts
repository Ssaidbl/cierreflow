// Opciones de "Crear tu negocio". Se guardan como texto en organizations.industry / state.
export const INDUSTRIES = [
  'Taller mecánico o automotriz',
  'Comercio o tienda',
  'Restaurante o alimentos',
  'Servicios profesionales',
  'Salud y belleza',
  'Construcción y remodelación',
  'Manufactura',
  'Educación y capacitación',
  'Tecnología',
  'Otro',
] as const

export const MEXICAN_STATES = [
  'Aguascalientes',
  'Baja California',
  'Baja California Sur',
  'Campeche',
  'Chiapas',
  'Chihuahua',
  'Ciudad de México',
  'Coahuila',
  'Colima',
  'Durango',
  'Estado de México',
  'Guanajuato',
  'Guerrero',
  'Hidalgo',
  'Jalisco',
  'Michoacán',
  'Morelos',
  'Nayarit',
  'Nuevo León',
  'Oaxaca',
  'Puebla',
  'Querétaro',
  'Quintana Roo',
  'San Luis Potosí',
  'Sinaloa',
  'Sonora',
  'Tabasco',
  'Tamaulipas',
  'Tlaxcala',
  'Veracruz',
  'Yucatán',
  'Zacatecas',
] as const

export const ROLE_LABELS = {
  owner: 'Propietario',
  admin: 'Administrador',
  member: 'Miembro',
} as const

export type OrganizationRole = keyof typeof ROLE_LABELS
