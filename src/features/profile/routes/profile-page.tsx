import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { ErrorState } from '@/components/shared/error-state'
import { FormAlert } from '@/components/shared/form-alert'
import { SubmitButton } from '@/components/shared/submit-button'
import { TextField } from '@/components/shared/text-field'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { resetPasswordSchema, type ResetPasswordValues } from '@/features/auth/schemas'
import { useAuth } from '@/features/auth/use-auth'
import { updateProfileName } from '@/features/profile/api'
import { profileQueryKey, useProfile } from '@/features/profile/hooks'
import { profileSchema, type ProfileValues } from '@/features/profile/schemas'
import { toUserMessage } from '@/lib/errors'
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

function PasswordForm() {
  const [formError, setFormError] = useState<string | null>(null)
  const form = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
    mode: 'onTouched',
  })

  async function onSubmit(values: ResetPasswordValues) {
    setFormError(null)
    const { error } = await supabase.auth.updateUser({ password: values.password })
    if (error) {
      setFormError(toUserMessage(error))
      return
    }
    form.reset()
    toast.success('Tu contraseña se actualizó.')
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
        <h1 className="text-2xl font-semibold tracking-tight">Mi perfil</h1>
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
          <PasswordForm />
        </CardContent>
      </Card>
    </div>
  )
}
