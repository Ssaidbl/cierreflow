import { zodResolver } from '@hookform/resolvers/zod'
import { MailCheckIcon } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'react-router'

import { pilot } from '@/lib/pilot'
import { PilotContactLink } from '@/components/shared/pilot-contact'
import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { FieldGroup } from '@/components/ui/field'
import { AuthCard, TextLink } from '@/features/auth/components/auth-card'
import { authCallbackUrl } from '@/features/auth/redirects'
import { signUpSchema, type SignUpValues } from '@/features/auth/schemas'
import { INVITATION_PATH } from '@/features/team/invitation-link'
import { toUserMessage } from '@/lib/errors'
import { safeNextPath } from '@/lib/safe-redirect'
import { supabase } from '@/lib/supabase'

/** /registro. En el piloto cerrado no hay registro público: las cuentas las crea el equipo (OPERACION-PILOTO.md). */
export function SignupPage() {
  return pilot.closed ? <InvitationOnlyPage /> : <OpenSignupPage />
}

function InvitationOnlyPage() {
  return (
    <AuthCard
      title="Acceso por invitación"
      description="El acceso a CierreFlow es por invitación: nosotros creamos tu cuenta y te damos los datos para entrar."
      footer={
        <p>
          ¿Ya tienes cuenta? <TextLink to="/login">Inicia sesión</TextLink>
        </p>
      }
    >
      <p className="text-sm">
        ¿Quieres usar CierreFlow en tu negocio? Escríbenos a <PilotContactLink />.
      </p>
    </AuthCard>
  )
}

function OpenSignupPage() {
  const [searchParams] = useSearchParams()
  // A dónde llevar después de confirmar el correo (p. ej. de regreso a la invitación).
  const next = safeNextPath(searchParams.get('next'))
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : ''
  const fromInvitation = next === INVITATION_PATH
  const [formError, setFormError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const form = useForm<SignUpValues>({
    resolver: zodResolver(signUpSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
    mode: 'onTouched',
  })

  async function onSubmit(values: SignUpValues) {
    setFormError(null)
    const { data, error } = await supabase.auth.signUp({
      email: values.email,
      password: values.password,
      options: {
        data: { full_name: values.fullName },
        emailRedirectTo: authCallbackUrl(next ?? '/app'),
      },
    })
    if (error) {
      setFormError(toUserMessage(error))
      return
    }
    // Con confirmación obligatoria no hay sesión todavía. Por privacidad, el mensaje es el mismo
    // aunque el correo ya tuviera cuenta (Supabase no revela si existe).
    if (!data.session) setSentTo(values.email)
  }

  if (sentTo) {
    return (
      <AuthCard
        title="Revisa tu correo"
        description={
          <>
            Te enviamos un enlace a <strong className="text-foreground">{sentTo}</strong> para
            confirmar tu cuenta.
          </>
        }
        footer={
          <p>
            ¿Ya la confirmaste? <TextLink to={`/login${nextQuery}`}>Inicia sesión</TextLink>
          </p>
        }
      >
        <div className="flex gap-3 text-sm text-muted-foreground">
          <MailCheckIcon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="space-y-2">
            <p>
              {fromInvitation
                ? 'Abre el enlace en este mismo navegador para volver directo a tu invitación.'
                : 'Abre el enlace en este mismo navegador para entrar directo a crear tu negocio.'}
            </p>
            <p>
              ¿No te llegó? Revisa la carpeta de spam o vuelve a registrarte con el mismo correo en
              unos minutos.
            </p>
          </div>
        </div>
      </AuthCard>
    )
  }

  return (
    <AuthCard
      title="Crea tu cuenta"
      description={
        fromInvitation
          ? 'Usa el mismo correo al que te invitaron. Es gratis.'
          : 'Es gratis. Solo necesitas tu nombre y un correo.'
      }
      footer={
        <p>
          ¿Ya tienes cuenta? <TextLink to={`/login${nextQuery}`}>Inicia sesión</TextLink>
        </p>
      }
    >
      <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
        <FieldGroup>
          <FormAlert message={formError} />
          <TextField
            control={form.control}
            name="fullName"
            label="Tu nombre"
            autoComplete="name"
            autoFocus
          />
          <TextField
            control={form.control}
            name="email"
            label="Correo"
            type="email"
            autoComplete="email"
          />
          <TextField
            control={form.control}
            name="password"
            label="Contraseña"
            type="password"
            autoComplete="new-password"
            description="Al menos 8 caracteres, con letras y números."
          />
          <TextField
            control={form.control}
            name="confirmPassword"
            label="Confirma tu contraseña"
            type="password"
            autoComplete="new-password"
          />
          <SubmitButton
            isLoading={form.formState.isSubmitting}
            loadingText="Creando tu cuenta…"
            className="w-full"
          >
            Crear cuenta
          </SubmitButton>
        </FieldGroup>
      </form>
    </AuthCard>
  )
}
