export interface ObservabilityConfig {
  enabled?: boolean
  logs?: { enabled?: boolean; invocation_logs?: boolean }
  traces?: { enabled?: boolean }
}
export interface ObservabilityCheck {
  name: string
  ok: boolean
  detail: string
}
export function parseJsonc(text: string): unknown
export function evaluateObservability(
  remote: ObservabilityConfig | null | undefined,
  expected: ObservabilityConfig | null | undefined,
): ObservabilityCheck[]
