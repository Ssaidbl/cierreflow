import { CreditCardIcon, MailIcon, MessageCircleIcon, type LucideIcon } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useCurrentOrganization } from '@/features/organizations/hooks'

// Integraciones que todavía NO existen: se anuncian como "Próximamente", sin botones ni estados de conexión
// (CLAUDE.md: nada simulado). La de WhatsApp será solo con la API oficial y no forma parte del MVP; lo que sí
// existe hoy es abrir WhatsApp con el mensaje listo (enlace wa.me, src/features/whatsapp), que no es una
// integración: no conecta nada ni envía por la persona.
const INTEGRATIONS: { name: string; icon: LucideIcon; description: string; today?: string }[] = [
  {
    name: 'WhatsApp',
    icon: MessageCircleIcon,
    description:
      'Conectar la API oficial de WhatsApp Business para enviar y recibir mensajes sin salir de CierreFlow.',
    today:
      'La conexión aún no está disponible. Hoy ya puedes abrir WhatsApp con el mensaje listo desde la ficha de un contacto o de una oportunidad; el mensaje lo envías tú.',
  },
  {
    name: 'Pagos',
    icon: CreditCardIcon,
    description: 'Cobrar en línea y registrar los pagos de tus ventas.',
  },
  {
    name: 'Correo',
    icon: MailIcon,
    description: 'Enviar correos desde CierreFlow y guardar las respuestas en el historial.',
  },
]

export function IntegrationsPage() {
  const { organization } = useCurrentOrganization()
  return (
    <div className="space-y-4">
      <title>{`Integraciones · ${organization.name} · CierreFlow`}</title>
      <p className="text-muted-foreground">
        Todavía no hay integraciones disponibles. No hay nada que conectar por ahora: estas son las
        que estamos preparando.
      </p>
      <ul className="grid gap-4 md:grid-cols-3">
        {INTEGRATIONS.map(({ name, icon: Icon, description, today }) => (
          <li key={name}>
            <Card className="h-full" data-testid="integration-card">
              <CardHeader>
                <CardTitle>
                  <h2 className="flex items-center gap-2 text-base font-semibold">
                    <Icon className="size-4" aria-hidden="true" />
                    {name}
                    <Badge variant="outline" className="ml-auto">
                      Próximamente
                    </Badge>
                  </h2>
                </CardTitle>
                <CardDescription>{description}</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-muted-foreground">{today ?? 'Aún no disponible.'}</p>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  )
}
