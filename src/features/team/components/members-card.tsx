import { useMutation } from '@tanstack/react-query'
import { CrownIcon, EllipsisVerticalIcon, UsersIcon } from 'lucide-react'
import { useState } from 'react'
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
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ROLE_LABELS, type OrganizationRole } from '@/features/organizations/catalogs'
import type { TeamMember } from '@/features/organizations/team'
import { changeMemberRole, removeMember, transferOwnership } from '@/features/team/api'
import { useRefreshTeam } from '@/features/team/hooks'
import { canManageRoles, canRemove } from '@/features/team/permissions'
import { toUserMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'

type PendingAction = { kind: 'transfer' | 'remove'; member: TeamMember }

const displayName = (member: TeamMember) => member.fullName ?? member.email

export function RoleBadge({ role }: { role: OrganizationRole }) {
  return (
    <Badge variant={role === 'owner' ? 'default' : role === 'admin' ? 'secondary' : 'outline'}>
      {role === 'owner' && <CrownIcon aria-hidden="true" />}
      {ROLE_LABELS[role]}
    </Badge>
  )
}

export function MembersCard({
  organizationId,
  organizationName,
  myRole,
  myUserId,
  members,
  isPending,
  error,
  onRetry,
}: {
  organizationId: string
  organizationName: string
  myRole: OrganizationRole
  myUserId: string
  members: TeamMember[] | undefined
  isPending: boolean
  error: unknown
  onRetry: () => void
}) {
  const refreshTeam = useRefreshTeam(organizationId)
  const [pending, setPending] = useState<PendingAction | null>(null)

  const roleMutation = useMutation({
    mutationFn: ({ member, role }: { member: TeamMember; role: 'admin' | 'member' }) =>
      changeMemberRole(organizationId, member.userId, role),
    onSuccess: async (_, { member, role }) => {
      await refreshTeam()
      toast.success(`${displayName(member)} ahora es ${ROLE_LABELS[role]}.`)
    },
    onError: (mutationError) => toast.error(toUserMessage(mutationError)),
  })

  const actionMutation = useMutation({
    mutationFn: async ({ kind, member }: PendingAction) => {
      if (kind === 'transfer') await transferOwnership(organizationId, member.userId)
      else await removeMember(organizationId, member.userId)
    },
    onSuccess: async (_, { kind, member }) => {
      setPending(null)
      await refreshTeam()
      toast.success(
        kind === 'transfer'
          ? `${displayName(member)} es el nuevo propietario. Tú quedaste como Administrador.`
          : `Quitaste a ${displayName(member)} del equipo.`,
      )
    },
    onError: (mutationError) => {
      setPending(null)
      toast.error(toUserMessage(mutationError))
    },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <UsersIcon className="size-4" aria-hidden="true" />
            Miembros
          </h2>
        </CardTitle>
        <CardDescription>
          {myRole === 'owner'
            ? 'Puedes cambiar roles, transferir la propiedad y quitar a cualquier persona.'
            : myRole === 'admin'
              ? 'Puedes quitar a los miembros. Solo el propietario cambia roles.'
              : 'Las personas con las que compartes este negocio.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : isPending || !members ? (
          <div className="space-y-3" aria-busy="true" aria-label="Cargando el equipo">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Persona</TableHead>
                <TableHead>Rol</TableHead>
                <TableHead className="hidden sm:table-cell">En el equipo desde</TableHead>
                <TableHead className="w-12">
                  <span className="sr-only">Acciones</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {members.map((member) => {
                const isSelf = member.userId === myUserId
                const manageRoles = canManageRoles(myRole, member.role)
                const remove = canRemove(myRole, member.role, isSelf)
                const name = displayName(member)
                return (
                  <TableRow key={member.userId} data-testid="team-member-row">
                    <TableCell className="max-w-0 whitespace-normal sm:max-w-none">
                      <div className="font-medium">
                        {name}
                        {isSelf && <span className="font-normal text-muted-foreground"> (tú)</span>}
                      </div>
                      {member.fullName && (
                        <div className="truncate text-sm text-muted-foreground">{member.email}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <RoleBadge role={member.role} />
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {formatDate(member.joinedAt)}
                    </TableCell>
                    <TableCell>
                      {(manageRoles || remove) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Acciones para ${name}`}
                            >
                              <EllipsisVerticalIcon aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuLabel>{name}</DropdownMenuLabel>
                            <DropdownMenuSeparator />
                            {manageRoles && member.role === 'member' && (
                              <DropdownMenuItem
                                onSelect={() => roleMutation.mutate({ member, role: 'admin' })}
                              >
                                Cambiar rol a Administrador
                              </DropdownMenuItem>
                            )}
                            {manageRoles && member.role === 'admin' && (
                              <DropdownMenuItem
                                onSelect={() => roleMutation.mutate({ member, role: 'member' })}
                              >
                                Cambiar rol a Miembro
                              </DropdownMenuItem>
                            )}
                            {manageRoles && (
                              <DropdownMenuItem
                                onSelect={() => setPending({ kind: 'transfer', member })}
                              >
                                Transferir la propiedad
                              </DropdownMenuItem>
                            )}
                            {remove && (
                              <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => setPending({ kind: 'remove', member })}
                              >
                                Quitar del equipo
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <AlertDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !actionMutation.isPending) setPending(null)
        }}
      >
        <AlertDialogContent>
          {pending && (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {pending.kind === 'transfer'
                    ? `¿Transferir la propiedad a ${displayName(pending.member)}?`
                    : `¿Quitar a ${displayName(pending.member)} del equipo?`}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {pending.kind === 'transfer'
                    ? `${displayName(pending.member)} será el propietario de ${organizationName}: podrá cambiar roles, el plan y quitar a cualquiera. Tú quedarás como Administrador y solo el nuevo propietario podrá devolverte la propiedad.`
                    : `Dejará de ver ${organizationName} de inmediato. Sus contactos, oportunidades y tareas se quedan en el negocio; las tareas que tenía asignadas quedan sin esa persona y sus invitaciones pendientes se cancelan.`}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={actionMutation.isPending}>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  variant={pending.kind === 'remove' ? 'destructive' : 'default'}
                  disabled={actionMutation.isPending}
                  onClick={(event) => {
                    // Se cierra al terminar (o al fallar), no antes.
                    event.preventDefault()
                    actionMutation.mutate(pending)
                  }}
                >
                  {pending.kind === 'transfer' ? 'Transferir la propiedad' : 'Quitar del equipo'}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
