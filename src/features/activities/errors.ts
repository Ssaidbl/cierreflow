import { NotAvailableError, toUserMessage } from '@/lib/errors'

export function activityErrorMessage(error: unknown): string {
  return error instanceof NotAvailableError ? error.message : toUserMessage(error)
}
