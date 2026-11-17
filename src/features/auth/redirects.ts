/** URL a la que Supabase Auth regresa desde los correos (debe estar en additional_redirect_urls). */
export function authCallbackUrl(next: string): string {
  return `${window.location.origin}/auth/confirmar?next=${encodeURIComponent(next)}`
}
