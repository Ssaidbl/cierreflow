// Modo "piloto cerrado" (sesión 9B): en producción, sin proveedor de correo, las cuentas las crea el equipo de
// CierreFlow en el panel de Supabase y no hay registro público ni recuperación por correo. Lo activan variables
// de BUILD; en local no se definen y todo funciona como siempre. docs/OPERACION-PILOTO.md.
//
//   VITE_PILOT_MODE=closed
//   VITE_PILOT_CONTACT="hola@ejemplo.com"            (texto que se muestra)
//   VITE_PILOT_CONTACT_URL="mailto:hola@ejemplo.com"  (o https://wa.me/5215512345678)

export type PilotConfig =
  { closed: false } | { closed: true; contactLabel: string; contactUrl: string }

type PilotEnv = {
  VITE_PILOT_MODE?: string
  VITE_PILOT_CONTACT?: string
  VITE_PILOT_CONTACT_URL?: string
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const WHATSAPP = /^https:\/\/wa\.me\/\d{10,15}$/

/** Solo `mailto:` con un correo o `https://wa.me/<número>`: nada que pueda ejecutar código ni sacar a otro sitio. */
export function isValidContactUrl(url: string): boolean {
  if (url.startsWith('mailto:')) return EMAIL.test(url.slice('mailto:'.length))
  return WHATSAPP.test(url)
}

/** Lee la configuración del piloto. Lanza un error claro si el modo está activo y falta el contacto. */
export function parsePilotConfig(env: PilotEnv): PilotConfig {
  const mode = env.VITE_PILOT_MODE?.trim()
  if (!mode) return { closed: false }
  if (mode !== 'closed') {
    throw new Error(`VITE_PILOT_MODE solo admite "closed" (recibido: "${mode}").`)
  }
  const contactLabel = env.VITE_PILOT_CONTACT?.trim() ?? ''
  const contactUrl = env.VITE_PILOT_CONTACT_URL?.trim() ?? ''
  if (!contactLabel) {
    throw new Error(
      'Con VITE_PILOT_MODE=closed falta VITE_PILOT_CONTACT (el correo o WhatsApp de contacto).',
    )
  }
  if (!isValidContactUrl(contactUrl)) {
    throw new Error(
      'VITE_PILOT_CONTACT_URL debe ser "mailto:correo@dominio" o "https://wa.me/<número con lada>".',
    )
  }
  return { closed: true, contactLabel, contactUrl }
}
