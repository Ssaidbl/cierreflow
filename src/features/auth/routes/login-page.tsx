import { zodResolver } from '@hookform/resolvers/zod'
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
import { signInSchema, type SignInValues } from '@/features/auth/schemas'
import { toUserMessage } from '@/lib/errors'
import { safeNextPath } from '@/lib/safe-redirect'
import { supabase } from '@/lib/supabase'

export function LoginPage() {
  const [searchParams] = useSearchParams()
  const next = safeNextPath(searchParams.get('next'))
  const nextQuery = next ? `?next=${encodeURIComponent(next)}` : ''
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
    // Iniciar sesión valida al enviar (y luego al escribir): es la pantalla con más enlaces.
    mode: 'onSubmit',
  })

  async function onSubmit(values: SignInValues) {
    setFormError(null)
    const { error } = await supabase.auth.signInWithPassword(values)
    // Si todo sale bien, RequireGuest redirige en cuanto cambia la sesión.
    if (error) setFormError(toUserMessage(error))
  }

  return (
    <AuthCard
      title="Inicia sesión"
      description="Entra para ver tus contactos, oportunidades y tareas."
      footer={
        pilot.closed ? (
          <p>
            Acceso por invitación. ¿Quieres usar CierreFlow en tu negocio? Escríbenos a{' '}
            <PilotContactLink />.
          </p>
        ) : (
          <p>
            ¿Todavía no tienes cuenta?{' '}
            <TextLink to={`/registro${nextQuery}`}>Crea una gratis</TextLink>
          </p>
        )
      }
    >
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
          <TextField
            control={form.control}
            name="password"
            label="Contraseña"
            type="password"
            autoComplete="current-password"
          />
          <SubmitButton
            isLoading={form.formState.isSubmitting}
            loadingText="Entrando…"
            className="w-full"
          >
            Iniciar sesión
          </SubmitButton>
          {pilot.closed ? (
            <p className="text-center text-sm text-muted-foreground">
              ¿Olvidaste tu contraseña? Escríbenos a <PilotContactLink /> y te ayudamos a
              restablecerla.
            </p>
          ) : (
            <p className="text-center text-sm">
              <TextLink to="/recuperar">¿Olvidaste tu contraseña?</TextLink>
            </p>
          )}
        </FieldGroup>
      </form>
    </AuthCard>
  )
}
