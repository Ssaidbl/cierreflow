import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { pilot } from '@/lib/pilot'
import { PageTitle } from '@/components/shared/page-title'
import { ErrorState } from '@/components/shared/error-state'
import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { resetPasswordSchema, type ResetPasswordValues } from '@/features/auth/schemas'
import { useAuth } from '@/features/auth/use-auth'
import { updateProfileName } from '@/features/profile/api'
import { profileQueryKey, useProfile } from '@/features/profile/hooks'
import {
  profileSchema,
  verificationCodeSchema,
  type ProfileValues,
  type VerificationCodeValues,
} from '@/features/profile/schemas'
import { errorCode, toUserMessage } from '@/lib/errors'
import { supabase } from '@/lib/supabase'

function NameForm({
  userId,
  email,
  fullName,
}: {
  userId: string
  email: string
  fullName: string
}) {
  const queryClient = useQueryClient()
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { fullName },
    mode: 'onTouched',
  })

  const mutation = useMutation({
    mutationFn: (values: ProfileValues) => updateProfileName(userId, values.fullName),
    onSuccess: async (_, values) => {
      await queryClient.invalidateQueries({ queryKey: profileQueryKey(userId) })
      form.reset(values)
      toast.success('Guardamos tu nombre.')
    },
    onError: (error) => setFormError(toUserMessage(error)),
  })

  return (
    <form
      noValidate
      onSubmit={(event) =>
        void form.handleSubmit((values) => {
          setFormError(null)
          mutation.mutate(values)
        })(event)
      }
    >
      <FieldGroup>
        <FormAlert message={formError} />
        <TextField control={form.control} name="fullName" label="Nombre" autoComplete="name" />
        <Field>
          <FieldLabel htmlFor="profile-email">Correo</FieldLabel>
          <Input id="profile-email" value={email} readOnly aria-describedby="profile-email-help" />
          <FieldDescription id="profile-email-help">
            Con este correo inicias sesión.
          </FieldDescription>
        </Field>
        <SubmitButton
          isLoading={mutation.isPending}
          loadingText="Guardando…"
          disabled={mutation.isPending || !form.formState.isDirty}
          className="w-fit"
        >
          Guardar cambios
        </SubmitButton>
      </FieldGroup>
    </form>
  )
}

/**
 * Cambio de contraseña. Con una sesión de más de 24 h, Supabase pide confirmar con un código que envía
 * por correo (secure_password_change): el formulario lo pide en un segundo paso y reintenta con ese código.
 */
function PasswordForm({ email }: { email: string }) {
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingPassword, setPendingPassword] = useState<string | null>(null)
  const [isResending, setIsResending] = useState(false)
  // Piloto cerrado: sin proveedor de correo el código no llegaría; se pide volver a iniciar sesión.
  const [needsFreshSession, setNeedsFreshSession] = useState(false)
  const navigate = useNavigate()

  async function signOut() {
    // Igual que el menú de la cuenta: cierra la sesión de este navegador y lleva a /login.
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (error) {
      setFormError(toUserMessage(error))
      return
    }
    void navigate('/login')
  }
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
    mode: 'onTouched',
  })
  const codeForm = useForm<VerificationCodeValues>({
    resolver: zodResolver(verificationCodeSchema),
    defaultValues: { code: '' },
    mode: 'onTouched',
  })

  function finish() {
    form.reset()
    codeForm.reset()
    setPendingPassword(null)
    // En el piloto cerrado no hay correo de aviso: el mensaje no lo promete.
    toast.success(
      pilot.closed
        ? 'Tu contraseña se actualizó.'
        : 'Tu contraseña se actualizó. Te avisamos por correo.',
    )
  }

  async function sendCode(): Promise<boolean> {
    const { error } = await supabase.auth.reauthenticate()
    if (error) {
      setFormError(toUserMessage(error))
      return false
    }
    return true
  }

  async function onSubmit(values: ResetPasswordValues) {
    setFormError(null)
    const { error } = await supabase.auth.updateUser({ password: values.password })
    if (!error) {
      finish()
      return
    }
    if (errorCode(error) !== 'reauthentication_needed') {
      setFormError(toUserMessage(error))
      return
    }
    if (pilot.closed) {
      setNeedsFreshSession(true)
      return
    }
    if (await sendCode()) setPendingPassword(values.password)
  }

  async function onSubmitCode(values: VerificationCodeValues) {
    if (!pendingPassword) return
    setFormError(null)
    const { error } = await supabase.auth.updateUser({
      password: pendingPassword,
      nonce: values.code,
    })
    if (error) {
      setFormError(toUserMessage(error))
      return
    }
    finish()
  }

  async function resendCode() {
    setFormError(null)
    setIsResending(true)
    if (await sendCode()) toast.success('Te enviamos un código nuevo.')
    setIsResending(false)
  }

  function cancel() {
    setFormError(null)
    setPendingPassword(null)
    codeForm.reset()
  }

  if (needsFreshSession) {
    return (
      <div className="space-y-3">
        <FormAlert message={formError} />
        <p className="text-sm" role="status">
          Por seguridad, después de 24 horas con la sesión abierta necesitamos confirmar que eres
          tú. Cierra sesión, vuelve a entrar con tu contraseña actual y cámbiala aquí mismo.
        </p>
        <Button type="button" onClick={() => void signOut()}>
          Cerrar sesión
        </Button>
      </div>
    )
  }

  if (pendingPassword) {
    return (
      <form noValidate onSubmit={(event) => void codeForm.handleSubmit(onSubmitCode)(event)}>
        <FieldGroup>
          <FormAlert message={formError} />
          <p className="text-sm" role="status">
            Por seguridad, confirma que eres tú: te enviamos un código de 6 dígitos a{' '}
            <span className="font-medium">{email}</span>.
          </p>
          <TextField
            control={codeForm.control}
            name="code"
            label="Código de verificación"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            autoFocus
            description="Vence en 1 hora."
          />
          <div className="flex flex-wrap gap-2">
            <SubmitButton
              isLoading={codeForm.formState.isSubmitting}
              loadingText="Confirmando…"
              className="w-fit"
            >
              Confirmar cambio
            </SubmitButton>
            <Button
              type="button"
              variant="outline"
              disabled={isResending}
              onClick={() => void resendCode()}
            >
              {isResending ? 'Enviando…' : 'Enviar otro código'}
            </Button>
            <Button type="button" variant="ghost" onClick={cancel}>
              Cancelar
            </Button>
          </div>
        </FieldGroup>
      </form>
    )
  }

  return (
    <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
      <FieldGroup>
        <FormAlert message={formError} />
        <TextField
          control={form.control}
          name="password"
          label="Contraseña nueva"
          type="password"
          autoComplete="new-password"
          description="Al menos 8 caracteres, con letras y números."
        />
        <TextField
          control={form.control}
          name="confirmPassword"
          label="Confirma la contraseña nueva"
          type="password"
          autoComplete="new-password"
        />
        <SubmitButton
          isLoading={form.formState.isSubmitting}
          loadingText="Guardando…"
          className="w-fit"
        >
          Cambiar contraseña
        </SubmitButton>
      </FieldGroup>
    </form>
  )
}

export function ProfilePage() {
  const { user } = useAuth()
  const profile = useProfile()

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <title>Mi perfil · CierreFlow</title>
      <div className="space-y-1">
        <PageTitle>Mi perfil</PageTitle>
        <p className="text-muted-foreground">Tus datos son los mismos en todos tus negocios.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Datos personales</h2>
          </CardTitle>
          <CardDescription>Así te verá tu equipo.</CardDescription>
        </CardHeader>
        <CardContent>
          {profile.isPending && (
            <div className="space-y-4" aria-busy="true" aria-label="Cargando tu perfil">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          )}
          {profile.isError && (
            <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />
          )}
          {profile.data && user && (
            <NameForm
              userId={user.id}
              email={profile.data.email}
              fullName={profile.data.fullName ?? ''}
            />
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>
            <h2>Contraseña</h2>
          </CardTitle>
          <CardDescription>Elige una contraseña que no uses en otros sitios.</CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordForm email={profile.data?.email ?? user?.email ?? ''} />
        </CardContent>
      </Card>
    </div>
  )
}
