import { pilot } from '@/lib/pilot'

/** Enlace al contacto del piloto cerrado (correo o WhatsApp). No muestra nada si el piloto no está activo. */
export function PilotContactLink() {
  if (!pilot.closed) return null
  const external = pilot.contactUrl.startsWith('https://')
  return (
    <a
      href={pilot.contactUrl}
      className="link"
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {pilot.contactLabel}
    </a>
  )
}
