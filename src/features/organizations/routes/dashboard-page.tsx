import { BriefcaseIcon, ContactIcon, ListTodoIcon } from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/badge'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FollowUpsAlert } from '@/features/follow-ups/components/follow-ups-alert'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { useProfile } from '@/features/profile/hooks'

// Las métricas reales llegan en la sesión 8. Aquí no se muestran números inventados.
const UPCOMING_CARDS = [
  {
    title: 'Ventas del mes',
    description: 'Lo que cerraste como ganado este mes, en pesos.',
    icon: BriefcaseIcon,
  },
  {
    title: 'Oportunidades activas',
    description: 'Las que siguen en proceso y las que esperan seguimiento.',
    icon: ContactIcon,
  },
  { title: 'Tareas vencidas', description: 'Pendientes cuya fecha ya pasó.', icon: ListTodoIcon },
] as const

export function DashboardPage() {
  const { organization } = useCurrentOrganization()
  const profile = useProfile()
  const firstName = profile.data?.fullName?.split(/\s+/)[0]

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <title>{`Inicio · ${organization.name} · CierreFlow`}</title>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {firstName ? `Hola, ${firstName}` : 'Inicio'}
        </h1>
        <p className="text-muted-foreground">
          Este es el panel de{' '}
          <span className="font-medium text-foreground">{organization.name}</span>.
        </p>
      </div>
      <FollowUpsAlert organizationId={organization.id} />
      <section aria-labelledby="dashboard-upcoming" className="space-y-3">
        <h2 id="dashboard-upcoming" className="text-sm font-medium text-muted-foreground">
          Tu resumen
        </h2>
        <div className="grid gap-4 md:grid-cols-3">
          {UPCOMING_CARDS.map(({ title, description, icon: Icon }) => (
            <Card key={title}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <Icon className="size-5 text-muted-foreground" aria-hidden="true" />
                  <Badge variant="secondary">Próximamente</Badge>
                </div>
                <CardTitle className="text-base">{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      </section>
      <p className="text-sm text-muted-foreground">
        Tu negocio ya tiene un embudo de ventas listo con las etapas Nuevo, Contactado, Cotización
        enviada, Negociación, Ganado y Perdido. Empieza por{' '}
        <Link
          to={`/app/${organization.id}/contactos`}
          className="font-medium text-foreground underline underline-offset-4"
        >
          registrar tus contactos
        </Link>{' '}
        y después da seguimiento a sus{' '}
        <Link
          to={`/app/${organization.id}/oportunidades`}
          className="font-medium text-foreground underline underline-offset-4"
        >
          oportunidades
        </Link>
        .
      </p>
    </div>
  )
}
