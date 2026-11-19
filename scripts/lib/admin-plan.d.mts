export const UUID_PATTERN: RegExp
export const PLAN_CODE_PATTERN: RegExp
export const MAX_SEARCH_LENGTH: number
export const MAX_REFERENCE_LENGTH: number
export const EXPORT_DAYS: number
export const HELP: string

export class AdminPlanError extends Error {
  constructor(message: string, options?: { showHelp?: boolean })
  showHelp: boolean
}

export type Target = 'remote' | 'local'

export type AdminPlanOptions =
  | { action: 'help' }
  | { action: 'search'; target: Target; search: string; yes: boolean }
  | { action: 'show'; target: Target; organizationId: string; yes: boolean }
  | {
      action: 'assign'
      target: Target
      organizationId: string
      planCode: string
      paidUntil: string | null
      reference: string | null
      yes: boolean
    }
  | {
      action: 'renew'
      target: Target
      organizationId: string
      reference: string | null
      yes: boolean
    }
  | {
      action: 'cancel'
      target: Target
      organizationId: string
      serviceEndsOn: string | null
      yes: boolean
    }

export type ChangeOptions = Extract<AdminPlanOptions, { action: 'assign' | 'renew' | 'cancel' }>

/** Fila de businessSql. */
export interface BusinessInfo {
  organization_id: string
  name: string
  owner_email: string
  plan_name: string
  plan_code: string
  price_monthly: number
  status: string
  paid_until: string | null
  terms_accepted: boolean
  today: string
  plans: { code: string; name: string; price_monthly: number }[]
}

/** Fila de findSql. */
export interface SearchRow {
  organization_id: string
  name: string
  owner_email: string
  plan_name: string
  status: string
  paid_until: string | null
  terms_accepted: boolean
  created_at: string
  today: string
}

export interface PlanResult {
  organization_id: string
  action: 'plan_assign' | 'plan_renew' | 'plan_cancel'
  plan: string
  status?: string
  paid_until?: string | null
  service_ends_on?: string
  export_until?: string
}

export function isCalendarDate(text: string): boolean
export function addDays(day: string, days: number): string
export function addOneMonth(day: string): string
export function formatDay(day: string | null | undefined): string
export function parseArgs(argv: readonly string[]): AdminPlanOptions
export function sqlLiteral(value: string | null | undefined): string
export function findSql(search: string): string
export function businessSql(organizationId: string): string
export function setPlanSql(input: {
  organizationId: string
  planCode: string
  paidUntil: string | null
  reference: string | null
}): string
export function cancelSql(input: { organizationId: string; serviceEndsOn: string | null }): string
export function supabaseQueryArgs(input: { target: Target; sql: string; write?: boolean }): string[]
export function cleanErrorMessage(message: unknown): string
export function parseQueryOutput(result: {
  stdout: string | null
  stderr: string | null
  status: number | null
}): unknown[]
export function targetLabel(target: Target): string
export function statusText(status: string, paidUntil: string | null, today: string | null): string
export function describeBusiness(info: BusinessInfo): string
export function searchReport(search: string, rows: SearchRow[], target: Target): string
export function showHint(info: Pick<BusinessInfo, 'organization_id'>, target: Target): string
export function planChange(
  info: BusinessInfo,
  options: ChangeOptions,
): { lines: string[]; sql: string }
export function isConfirmation(answer: string | null | undefined): boolean
export function successMessage(result: PlanResult, businessName: string): string
