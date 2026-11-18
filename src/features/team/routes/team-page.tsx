import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LogOutIcon } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

import { formatCountOf } from '@/lib/format'
import { PageTitle } from '@/components/shared/page-title'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/features/auth/use-auth'
import type { MyOrganization } from '@/features/organizations/api'
import {
  LAST_ORGANIZATION_KEY,
  myOrganizationsQueryKey,
  useCurrentOrganization,
} from '@/features/organizations/hooks'
import { useTeamMembers } from '@/features/organizations/team'
import { removeMember } from '@/features/team/api'
import { InviteCard } from '@/features/team/components/invite-card'
import { MembersCard } from '@/features/team/components/members-card'
import { PendingInvitationsCard } from '@/features/team/components/pending-invitations-card'
import { useMemberCapacity } from '@/features/team/hooks'
import { canInvite, canLeave } from '@/features/team/permissions'
import { toUserMessage } from '@/lib/errors'
import { readLocal, removeLocal } from '@/lib/storage'

function LeaveCard({
  organizationId,
  organizationName,
  isOwner,
}: {
  organizationId: string
  organizationName: string
  isOwner: boolean
}) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const navigate = useNavigate()

  const leave = useMutation({
    mutationFn: () => removeMember(organizationId, user?.id ?? ''),
    onSuccess: () => {
      const key = myOrganizationsQueryKey(user?.id ?? '')
      if (readLocal(LAST_ORGANIZATION_KEY) === organizationId) removeLocal(LAST_ORGANIZATION_KEY)
      // Primero se quita de la lista en memoria: así /app no regresa a este negocio mientras recarga.
      queryClient.setQueryData<MyOrganization[]>(key, (current) =>
        current?.filter((item) => item.id !== organizationId),
      )
      toast.success(`Saliste de ${organizationName}.`)
      void navigate('/app', { replace: true })
      // Lo cargado de este negocio ya no debe quedar en memoria.
      queryClient.removeQueries({ predicate: (query) => query.queryKey.includes(organizationId) })
      void queryClient.invalidateQueries({ queryKey: key })
    },
    onError: (error) => toast.error(toUserMessage(error)),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <LogOutIcon className="size-4" aria-hidden="true" />
            Salir del negocio
          </h2>
        </CardTitle>
        <CardDescription>
          {isOwner
            ? 'Eres el propietario: para salir, primero transfiere la propiedad a otra persona del equipo desde el menú de acciones de la lista de miembros.'
            : `Dejarás de ver ${organizationName}. Para volver, alguien del equipo tendrá que invitarte de nuevo.`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="destructive" disabled={isOwner || leave.isPending}>
              Salir de {organizationName}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>¿Salir de {organizationName}?</AlertDialogTitle>
              <AlertDialogDescription>
                Dejarás de ver sus contactos, oportunidades y tareas de inmediato. Lo que creaste se
                queda en el negocio y tus invitaciones pendientes se cancelan.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={() => leave.mutate()}>
                Salir del negocio
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  )
}

export function TeamPage() {
  const { organization } = useCurrentOrganization()
  const { user } = useAuth()
  const team = useTeamMembers(organization.id)
  const isManager = canInvite(organization.role)
  const capacity = useMemberCapacity(organization.id, isManager)

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <title>{`Equipo · ${organization.name} · CierreFlow`}</title>
      <div className="space-y-1">
        <PageTitle
          detail={team.data ? formatCountOf(team.data.length, 'persona', 'personas') : undefined}
        >
          Equipo
        </PageTitle>
        <p className="text-muted-foreground">
          Quiénes trabajan en {organization.name} y qué puede hacer cada quien.
        </p>
      </div>

      {isManager && (
        <InviteCard
          organizationId={organization.id}
          role={organization.role}
          capacity={capacity.data}
          capacityPending={capacity.isPending}
        />
      )}

      <MembersCard
        organizationId={organization.id}
        organizationName={organization.name}
        myRole={organization.role}
        myUserId={user?.id ?? ''}
        members={team.data}
        isPending={team.isPending}
        error={team.error}
        onRetry={() => void team.refetch()}
      />

      {isManager && <PendingInvitationsCard organizationId={organization.id} />}

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Qué puede hacer cada rol</h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 text-sm sm:grid-cols-3">
            <div className="space-y-1">
              <dt className="font-medium">Propietario</dt>
              <dd className="text-muted-foreground">
                Todo: datos del negocio, embudo, invitar, cambiar roles, quitar a cualquiera y ver
                el plan. Hay uno solo; para cambiarlo se transfiere la propiedad.
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="font-medium">Administrador</dt>
              <dd className="text-muted-foreground">
                Datos del negocio, embudo, plan y bitácora. Invita y quita solo a miembros. Puede
                eliminar contactos y oportunidades.
              </dd>
            </div>
            <div className="space-y-1">
              <dt className="font-medium">Miembro</dt>
              <dd className="text-muted-foreground">
                Trabaja con contactos, oportunidades y tareas. Borra solo las tareas que creó.
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <LeaveCard
        organizationId={organization.id}
        organizationName={organization.name}
        isOwner={!canLeave(organization.role)}
      />
    </div>
  )
}
