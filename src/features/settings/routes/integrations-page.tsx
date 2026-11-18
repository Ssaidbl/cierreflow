import { CreditCardIcon, MailIcon, MessageCircleIcon, type LucideIcon } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useCurrentOrganization } from '@/features/organizations/hooks'

// Integraciones que todavía NO existen: se anuncian como "Próximamente", sin botones ni estados de conexión
// (CLAUDE.md: nada simulado). WhatsApp será solo con la API oficial y no forma parte del MVP.
const INTEGRATIONS: { name: string; icon: LucideIcon; description: string }[] = [
  {
    name: 'WhatsApp',
    icon: MessageCircleIcon,
    description:
      'Enviar y recibir mensajes desde la ficha de cada contacto, con la API oficial de WhatsApp Business.',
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
        {INTEGRATIONS.map(({ name, icon: Icon, description }) => (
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
                <p className="text-sm text-muted-foreground">Aún no disponible.</p>
              </CardContent>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  )
}
