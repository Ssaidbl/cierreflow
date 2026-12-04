// Secretos y variables del cobro con CoDi (docs/INTEGRATIONS.md §2.7). Todos opcionales en el tipo: si falta
// alguno, las rutas responden "no configurado" en vez de fallar o simular.
type PaymentBindings = {
  /** Secret. Llave secreta de Supabase (sb_secret_…). */
  SUPABASE_SECRET_KEY?: string
  /** Secret. API key de pey. */
  PEY_API_KEY?: string
  /** Secret. Secreto del webhook de pey (whsec_…). */
  PEY_WEBHOOK_SECRET?: string
  /** "true" para permitir cobros nuevos. Cualquier otro valor los pausa (los avisos se siguen procesando). */
  PEY_CHARGES_ENABLED?: string
  /** Tope por cobro en MXN. Por omisión 0.01. */
  PEY_MAX_AMOUNT_MXN?: string
  /** Ids de los negocios que pueden cobrar, separados por comas. Vacío: ninguno. */
  PEY_ALLOWED_ORG_IDS?: string
  /** Solo pruebas: doble local de pey (se ignora si no es 127.0.0.1 o localhost). */
  PEY_API_BASE_URL?: string
}

export type AppEnv = { Bindings: CloudflareBindings & PaymentBindings }
