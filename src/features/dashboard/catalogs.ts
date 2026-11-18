// Periodos del panel. La URL usa palabras en español; la base, los códigos de dashboard_summary.
export const DASHBOARD_PERIODS = {
  'este-mes': { label: 'Este mes', code: 'this_month' },
  'mes-pasado': { label: 'Mes pasado', code: 'last_month' },
  '90-dias': { label: 'Últimos 90 días', code: 'last_90_days' },
} as const

export type DashboardPeriod = keyof typeof DASHBOARD_PERIODS
export type DashboardPeriodCode = (typeof DASHBOARD_PERIODS)[DashboardPeriod]['code']

export const DEFAULT_PERIOD: DashboardPeriod = 'este-mes'

export function isDashboardPeriod(value: string | null): value is DashboardPeriod {
  return value !== null && Object.hasOwn(DASHBOARD_PERIODS, value)
}

export const RECENT_ACTIVITY_LIMIT = 8
