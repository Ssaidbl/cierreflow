import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { MailQuestionIcon, UsersIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { pilot } from '@/lib/pilot'
import { PilotContactLink } from '@/components/shared/pilot-contact'
import { FormAlert } from '@/components/shared/form-alert'
import { FullPageLoader } from '@/components/shared/full-page-loader'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { AuthCard, TextLink } from '@/features/auth/components/auth-card'
import { useAuth } from '@/features/auth/use-auth'
import { ROLE_LABELS } from '@/features/organizations/catalogs'
import { myOrganizationsQueryKey } from '@/features/organizations/hooks'
import { acceptInvitation, getInvitationPreview } from '@/features/team/api'
import {
  clearPendingInvitation,
  INVITATION_PATH,
  takeInvitationTokenFromUrl,
} from '@/features/team/invitation-link'
import { toUserMessage } from '@/lib/errors'
import { formatDate } from '@/lib/format'
import { supabase } from '@/lib/supabase'

const WRONG_EMAIL = 'Esta invitación es para otro correo.'
const next = encodeURIComponent(INVITATION_PATH)

/**
 * /invitacion#token=…  Pantalla "Te invitaron a…". Funciona con o sin sesión: sin sesión pide iniciar sesión
 * o crear la cuenta con el correo invitado y regresa aquí. El token se quita de la URL al leerlo.
 */
export function AcceptInvitationPage() {
  // Se lee una sola vez, antes de pintar: el token sale de la barra de direcciones de inmediato.
  const [token] = useState(takeInvitationTokenFromUrl)
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { session, user, isLoading: authLoading } = useAuth()
  const [acceptError, setAcceptError] = useState<string | null>(null)

  // El router todavía recuerda el fragmento: se sincroniza sin crear otra entrada en el historial.
  useEffect(() => {
    if (location.hash) void navigate(location.pathname, { replace: true })
  }, [location.hash, location.pathname, navigate])

  const preview = useQuery({
    queryKey: ['invitation-preview', token],
    queryFn: () => getInvitationPreview(token ?? ''),
    enabled: token !== null,
    retry: false,
    staleTime: 60_000,
  })

  useEffect(() => {
    if (preview.data === null) clearPendingInvitation()
  }, [preview.data])

  const accept = useMutation({
    mutationFn: () => acceptInvitation(token ?? ''),
    onSuccess: async (organizationId) => {
      clearPendingInvitation()
      await queryClient.invalidateQueries({ queryKey: myOrganizationsQueryKey(user?.id ?? '') })
      toast.success(
        `¡Bienvenido! Ya eres parte de ${preview.data?.organizationName ?? 'el negocio'}.`,
      )
      void navigate(`/app/${organizationId}`, { replace: true })
    },
    onError: (error) => setAcceptError(toUserMessage(error)),
  })

  async function switchAccount() {
    setAcceptError(null)
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) toast.error(toUserMessage(error))
  }

  function decline() {
    clearPendingInvitation()
    void navigate(session ? '/app' : '/', { replace: true })
  }

  if (!token) {
    return (
      <AuthCard
        title="No encontramos tu invitación"
        description="Abre otra vez el enlace completo que te compartieron. Si no funciona, pide a quien te invitó que te envíe uno nuevo."
        footer={
          <p>
            <TextLink to={session ? '/app' : '/login'}>
              {session ? 'Ir a mis negocios' : 'Ir a iniciar sesión'}
            </TextLink>
          </p>
        }
      >
        <MailQuestionIcon className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
      </AuthCard>
    )
  }

  if (authLoading || preview.isPending) return <FullPageLoader label="Revisando tu invitación…" />

  if (preview.isError || preview.data === null) {
    return (
      <AuthCard
        title="Esta invitación ya no es válida"
        description={
          preview.isError
            ? toUserMessage(preview.error)
            : 'Puede que haya vencido, que la hayan cancelado o que ya se haya usado. Pide a quien te invitó un enlace nuevo.'
        }
        footer={
          <p>
            <TextLink to={session ? '/app' : '/login'}>
              {session ? 'Ir a mis negocios' : 'Ir a iniciar sesión'}
            </TextLink>
          </p>
        }
      >
        <MailQuestionIcon className="mx-auto size-10 text-muted-foreground" aria-hidden="true" />
      </AuthCard>
    )
  }

  const invitation = preview.data
  return (
    <AuthCard
      title={`Te invitaron a ${invitation.organizationName}`}
      description={
        <>
          Entrarás como <strong className="text-foreground">{ROLE_LABELS[invitation.role]}</strong>.
          La invitación vence el {formatDate(invitation.expiresAt)}.
        </>
      }
      footer={
        <button
          type="button"
          onClick={decline}
          className="text-muted-foreground underline underline-offset-4 hover:text-foreground"
        >
          No aceptar por ahora
        </button>
      }
    >
      <div className="space-y-4">
        <div className="flex gap-3 text-sm text-muted-foreground">
          <UsersIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <p>
            Solo puedes aceptarla con la cuenta del <strong>correo al que te invitaron</strong>.
          </p>
        </div>

        {session ? (
          <>
            <p className="text-sm">
              Entraste como <strong>{user?.email}</strong>.
            </p>
            <FormAlert message={acceptError} />
            {acceptError === WRONG_EMAIL ? (
              <Button className="w-full" onClick={() => void switchAccount()}>
                Cerrar sesión y entrar con otra cuenta
              </Button>
            ) : (
              <Button
                className="w-full"
                disabled={accept.isPending}
                onClick={() => {
                  setAcceptError(null)
                  accept.mutate()
                }}
              >
                {accept.isPending && <Spinner aria-hidden="true" />}
                {accept.isPending ? 'Aceptando…' : 'Aceptar invitación'}
              </Button>
            )}
          </>
        ) : (
          <div className="grid gap-2">
            <Button asChild className="w-full">
              <Link to={`/login?next=${next}`}>Iniciar sesión</Link>
            </Button>
            {pilot.closed ? (
              <p className="text-center text-sm text-muted-foreground">
                El acceso a CierreFlow es por invitación: entra con la cuenta que te dieron. Si
                todavía no tienes una, escríbenos a <PilotContactLink />.
              </p>
            ) : (
              <Button asChild variant="outline" className="w-full">
                <Link to={`/registro?next=${next}`}>Crear mi cuenta</Link>
              </Button>
            )}
          </div>
        )}
      </div>
    </AuthCard>
  )
}
