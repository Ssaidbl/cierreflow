import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { pilot } from '@/lib/pilot'
import { PilotContactLink } from '@/components/shared/pilot-contact'
import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { FieldGroup } from '@/components/ui/field'
import { AuthCard, TextLink } from '@/features/auth/components/auth-card'
import { authCallbackUrl } from '@/features/auth/redirects'
import { forgotPasswordSchema, type ForgotPasswordValues } from '@/features/auth/schemas'
import { toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

/** /recuperar. En el piloto cerrado no hay correo: la contraseña se restablece pidiéndolo al contacto. */
export function ForgotPasswordPage() {
  return pilot.closed ? <PilotPasswordHelpPage /> : <EmailRecoveryPage />
}

function PilotPasswordHelpPage() {
  return (
    <AuthCard
      title="Recupera tu contraseña"
      description="Durante el piloto, restablecemos las contraseñas a mano."
      footer={
        <p>
          ¿Ya la recordaste? <TextLink to="/login">Inicia sesión</TextLink>
        </p>
      }
    >
      <p className="text-sm">
        Escríbenos a <PilotContactLink /> desde el correo de tu cuenta. Te daremos una contraseña
        temporal y, al entrar, la cambias en <strong>Mi perfil</strong>.
      </p>
    </AuthCard>
  )
}

function EmailRecoveryPage() {
  const [formError, setFormError] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const form = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
    mode: 'onTouched',
  })

  async function onSubmit(values: ForgotPasswordValues) {
    setFormError(null)
    const { error } = await supabase.auth.resetPasswordForEmail(values.email, {
      redirectTo: authCallbackUrl('/restablecer'),
    })
    if (error) {
      setFormError(toUserMessage(error))
      return
    }
    setSent(true)
  }

  return (
    <AuthCard
      title="Recupera tu contraseña"
      description={sent ? undefined : 'Te enviaremos un enlace para elegir una contraseña nueva.'}
      footer={
        <p>
          <TextLink to="/login">Volver a iniciar sesión</TextLink>
        </p>
      }
    >
      {sent ? (
        <p className="text-sm text-muted-foreground" role="status">
          Si hay una cuenta con ese correo, te enviamos un enlace para cambiar la contraseña. Ábrelo
          en este mismo navegador.
        </p>
      ) : (
        <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
          <FieldGroup>
            <FormAlert message={formError} />
            <TextField
              control={form.control}
              name="email"
              label="Correo"
              type="email"
              autoComplete="email"
              autoFocus
            />
            <SubmitButton
              isLoading={form.formState.isSubmitting}
              loadingText="Enviando…"
              className="w-full"
            >
              Enviar enlace
            </SubmitButton>
          </FieldGroup>
        </form>
      )}
    </AuthCard>
  )
}
