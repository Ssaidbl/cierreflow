import { useMutation } from '@tanstack/react-query'
import { MailIcon } from 'lucide-react'
import { toast } from 'sonner'

import { ErrorState } from '@/components/shared/error-state'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ROLE_LABELS } from '@/features/organizations/catalogs'
import { isInvitationExpired, revokeInvitation, type Invitation } from '@/features/team/api'
import { usePendingInvitations, useRefreshTeam } from '@/features/team/hooks'
import { toUserMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'

function RevokeButton({
  invitation,
  onConfirm,
  disabled,
}: {
  invitation: Invitation
  onConfirm: () => void
  disabled: boolean
}) {
  const expired = isInvitationExpired(invitation)
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled}
          aria-label={`Cancelar la invitación de ${invitation.email}`}
        >
          {expired ? 'Quitar' : 'Cancelar'}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Cancelar la invitación de {invitation.email}?</AlertDialogTitle>
          <AlertDialogDescription>
            {expired
              ? 'Ya venció, así que no se puede usar. Al cancelarla desaparece de esta lista.'
              : 'El enlace dejará de funcionar de inmediato y se libera su lugar en tu plan. Si después quieres invitarla, crea un enlace nuevo.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Volver</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            Cancelar invitación
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function PendingInvitationsCard({ organizationId }: { organizationId: string }) {
  const invitations = usePendingInvitations(organizationId, true)
  const refreshTeam = useRefreshTeam(organizationId)

  const revoke = useMutation({
    mutationFn: (invitation: Invitation) => revokeInvitation(organizationId, invitation.id),
    onSuccess: async (_, invitation) => {
      await refreshTeam()
      toast.success(`Cancelaste la invitación de ${invitation.email}.`)
    },
    onError: (error) => toast.error(toUserMessage(error)),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <MailIcon className="size-4" aria-hidden="true" />
            Invitaciones pendientes
          </h2>
        </CardTitle>
        <CardDescription>
          Enlaces que todavía nadie ha usado. Las vigentes ocupan un lugar de tu plan.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {invitations.isError ? (
          <ErrorState error={invitations.error} onRetry={() => void invitations.refetch()} />
        ) : invitations.isPending ? (
          <Skeleton className="h-10 w-full" />
        ) : invitations.data.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No hay invitaciones pendientes. Cuando crees un enlace, aparecerá aquí hasta que lo
            usen, venza o lo canceles.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Correo</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead className="hidden sm:table-cell">Vigencia</TableHead>
                <TableHead className="w-24">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invitations.data.map((invitation) => {
                const expired = isInvitationExpired(invitation)
                return (
                  <TableRow key={invitation.id} data-testid="pending-invitation-row">
                    <TableCell className="max-w-0 truncate sm:max-w-none">
                      {invitation.email}
                      <div className="text-sm text-muted-foreground sm:hidden">
                        {expired ? 'Vencida' : `Vence el ${formatDate(invitation.expiresAt)}`}
                      </div>
                    </TableCell>
                    <TableCell>{ROLE_LABELS[invitation.role]}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {expired ? (
                        <Badge variant="outline">Vencida</Badge>
                      ) : (
                        <span className="text-muted-foreground">
                          Vence el {formatDate(invitation.expiresAt)}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <RevokeButton
                        invitation={invitation}
                        disabled={revoke.isPending}
                        onConfirm={() => revoke.mutate(invitation)}
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
