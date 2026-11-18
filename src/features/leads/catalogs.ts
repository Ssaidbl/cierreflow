// Catálogos de oportunidades. `status` coincide con pipeline_stages.stage_type y con el check de public.leads.

export const LEAD_STATUSES = {
  open: 'Abierta',
  won: 'Ganada',
  lost: 'Perdida',
} as const

export type LeadStatus = keyof typeof LEAD_STATUSES

export const LEADS_PAGE_SIZE = 25

export const LEAD_SORTS = {
  seguimiento: 'Próximo seguimiento',
  recientes: 'Más recientes',
  valor: 'Mayor valor',
} as const

export type LeadSort = keyof typeof LEAD_SORTS

export const FOLLOW_UP_FILTERS = {
  vencido: 'Seguimiento vencido',
  pendiente: 'Pendientes (vencido o sin fecha)',
} as const

export type FollowUpFilter = keyof typeof FOLLOW_UP_FILTERS

/** El tablero muestra las ganadas y perdidas de los últimos días; las demás están en la lista. */
export const BOARD_CLOSED_DAYS = 30

/** numeric(14, 2): hasta 999,999,999,999.99. */
export const MAX_LEAD_VALUE = 999_999_999_999.99
