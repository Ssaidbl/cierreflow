import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { CheckIcon, CopyIcon, LinkIcon, UserPlusIcon } from 'lucide-react'
import { useId, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { toast } from 'sonner'

import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ROLE_LABELS, type OrganizationRole } from '@/features/organizations/catalogs'
import { createInvitation, hasFreeSeat, type MemberCapacity } from '@/features/team/api'
import { useRefreshTeam } from '@/features/team/hooks'
import { buildInvitationLink } from '@/features/team/invitation-link'
import { invitableRoles } from '@/features/team/permissions'
import {
  invitationSchema,
  type InvitationFormValues,
  type InvitationValues,
} from '@/features/team/schemas'
import { toUserMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import { useSubmitOnce } from '@/hooks/use-submit-once'

const INVITATION_DAYS = 7

type CreatedLink = { email: string; role: InvitationValues['role']; url: string; expiresAt: Date }

/** El enlace recién creado: se muestra una sola vez (en la base solo queda el hash del token). */
function InvitationLinkAlert({ link, onDone }: { link: CreatedLink; onDone: () => void }) {
  const inputId = useId()
  const [copied, setCopied] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true)
      toast.success('Enlace copiado. Compártelo con la persona invitada.')
    } catch {
      // Sin permiso para el portapapeles: se selecciona el texto para copiarlo a mano.
      const input = document.getElementById(inputId)
      if (input instanceof HTMLInputElement) input.select()
      toast.info('Selecciona el enlace y cópialo con Ctrl+C (o mantén presionado en el celular).')
    }
  }

  return (
    <Alert>
      <LinkIcon aria-hidden="true" />
      <AlertTitle>Enlace listo para {link.email}</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>
          Envíaselo tú mismo por WhatsApp, correo o como prefieras. Entrará como{' '}
          <strong className="text-foreground">{ROLE_LABELS[link.role]}</strong> y deberá iniciar
          sesión (o crear su cuenta) con ese mismo correo. Vence el {formatDate(link.expiresAt)}.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label htmlFor={inputId} className="sr-only">
            Enlace de invitación
          </label>
          <Input
            id={inputId}
            readOnly
            value={link.url}
            className="font-mono text-xs"
            onFocus={(event) => event.currentTarget.select()}
          />
          <Button type="button" onClick={() => void copy()} className="shrink-0">
            {copied ? <CheckIcon aria-hidden="true" /> : <CopyIcon aria-hidden="true" />}
            {copied ? 'Copiado' : 'Copiar enlace'}
          </Button>
        </div>
        <p>
          Por seguridad no volveremos a mostrar este enlace. Si se pierde, cancela la invitación y
          crea otra.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={onDone}>
          Listo
        </Button>
      </AlertDescription>
    </Alert>
  )
}

export function InviteCard({
  organizationId,
  role,
  capacity,
  capacityPending,
}: {
  organizationId: string
  role: OrganizationRole
  capacity: MemberCapacity | undefined
  capacityPending: boolean
}) {
  const refreshTeam = useRefreshTeam(organizationId)
  const roles = invitableRoles(role)
  const [formError, setFormError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreatedLink | null>(null)
  const roleId = useId()

  const form = useForm<InvitationFormValues, unknown, InvitationValues>({
    resolver: zodResolver(invitationSchema),
    defaultValues: { email: '', role: 'member' },
    mode: 'onTouched',
  })

  // Una invitación pendiente por correo (índice único en la base); el candado evita el segundo envío.
  const once = useSubmitOnce()
  const mutation = useMutation({
    mutationFn: (values: InvitationValues) => createInvitation(organizationId, values),
    onSuccess: async (token, values) => {
      setCreated({
        email: values.email,
        role: values.role,
        url: buildInvitationLink(window.location.origin, token),
        expiresAt: new Date(Date.now() + INVITATION_DAYS * 24 * 60 * 60 * 1000),
      })
      form.reset({ email: '', role: 'member' })
      await refreshTeam()
    },
    onError: (error) => setFormError(toUserMessage(error)),
  })

  const isFull = capacity ? !hasFreeSeat(capacity) : false
  const used = capacity ? capacity.members + capacity.pending : 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <UserPlusIcon className="size-4" aria-hidden="true" />
            Invitar a alguien
          </h2>
        </CardTitle>
        <CardDescription>
          Creamos un enlace para que lo compartas tú; no enviamos correos. Vale por{' '}
          {INVITATION_DAYS} días y solo funciona con el correo que escribas.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {capacityPending ? (
          <Skeleton className="h-5 w-64" />
        ) : (
          capacity &&
          capacity.limit !== null && (
            <p className="text-sm text-muted-foreground" data-testid="member-capacity">
              Lugares ocupados: <strong className="text-foreground">{used}</strong> de{' '}
              {capacity.limit}
              {capacity.pending > 0 &&
                ` (incluye ${capacity.pending} ${capacity.pending === 1 ? 'invitación pendiente' : 'invitaciones pendientes'})`}
              .
            </p>
          )
        )}

        {created && <InvitationLinkAlert link={created} onDone={() => setCreated(null)} />}

        {isFull ? (
          <Alert>
            <AlertTitle>Ya no hay lugares en tu plan</AlertTitle>
            <AlertDescription>
              Tu plan permite hasta {capacity?.limit} personas, contando las invitaciones
              pendientes. Para invitar a alguien más, cancela una invitación o quita a alguien del
              equipo.{' '}
              <Link to={`/app/${organizationId}/configuracion/plan`} className="link">
                Ver plan y uso
              </Link>
            </AlertDescription>
          </Alert>
        ) : (
          <form
            noValidate
            onSubmit={(event) =>
              void form.handleSubmit((values) =>
                once.run(() => {
                  setFormError(null)
                  return mutation.mutateAsync(values)
                }),
              )(event)
            }
          >
            <FieldGroup>
              <FormAlert message={formError} />
              <div className="grid gap-6 sm:grid-cols-[1fr_14rem]">
                <TextField
                  control={form.control}
                  name="email"
                  label="Correo de la persona"
                  type="email"
                  autoComplete="off"
                  placeholder="nombre@negocio.com"
                />
                {roles.length > 1 ? (
                  <Controller
                    control={form.control}
                    name="role"
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel htmlFor={roleId}>Rol</FieldLabel>
                        <Select
                          name={field.name}
                          value={field.value}
                          onValueChange={field.onChange}
                        >
                          <SelectTrigger
                            id={roleId}
                            aria-invalid={fieldState.invalid}
                            onBlur={field.onBlur}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {roles.map((value) => (
                              <SelectItem key={value} value={value}>
                                {ROLE_LABELS[value]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                      </Field>
                    )}
                  />
                ) : (
                  <Field>
                    <FieldLabel htmlFor={roleId}>Rol</FieldLabel>
                    <Input
                      id={roleId}
                      readOnly
                      value={ROLE_LABELS.member}
                      aria-describedby={`${roleId}-help`}
                    />
                    <FieldDescription id={`${roleId}-help`}>
                      Como administrador, solo puedes invitar como Miembro.
                    </FieldDescription>
                  </Field>
                )}
              </div>
              <SubmitButton
                isLoading={mutation.isPending}
                loadingText="Creando enlace…"
                className="w-fit"
              >
                Crear enlace de invitación
              </SubmitButton>
            </FieldGroup>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
