import {
  CircleCheckIcon,
  CircleIcon,
  EyeIcon,
  EyeOffIcon,
  PartyPopperIcon,
  ShieldXIcon,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'

import { ErrorState } from '@/components/shared/error-state'
import { PageTitle } from '@/components/shared/page-title'
import { ProgressBar } from '@/components/shared/progress-bar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/features/auth/use-auth'
import { useOnboardingProgress } from '@/features/onboarding/hooks'
import {
  completedSteps,
  onboardingSteps,
  progressLabel,
  type OnboardingStep,
} from '@/features/onboarding/rules'
import { useGettingStartedHidden } from '@/features/onboarding/visibility'
import { useCurrentOrganization } from '@/features/organizations/hooks'
import { canManageSettings } from '@/features/team/permissions'
import { cn } from '@/lib/utils'

function StepItem({
  step,
  index,
  organizationId,
  isNext,
}: {
  step: OnboardingStep
  index: number
  organizationId: string
  isNext: boolean
}) {
  return (
    <li
      data-testid={`getting-started-step-${step.key}`}
      className={cn(
        'flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between',
        isNext && 'border-sky/50 bg-sky/5',
      )}
    >
      <div className="flex gap-3">
        {step.done ? (
          <CircleCheckIcon className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
        ) : (
          <CircleIcon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <div className="space-y-1">
          <h3 className={cn('font-medium', step.done && 'text-muted-foreground')}>
            {index + 1}. {step.title}{' '}
            <span className="sr-only">{step.done ? '(hecho)' : '(pendiente)'}</span>
          </h3>
          <p className="text-sm text-muted-foreground">{step.description}</p>
        </div>
      </div>
      {step.done ? (
        <span className="shrink-0 pl-8 text-sm font-medium text-success sm:pl-0" aria-hidden="true">
          Hecho
        </span>
      ) : (
        <Button
          asChild
          variant={isNext ? 'default' : 'outline'}
          className="shrink-0 self-start sm:self-auto"
        >
          <Link to={`/app/${organizationId}/${step.path}`}>{step.actionLabel}</Link>
        </Button>
      )}
    </li>
  )
}

/**
 * Cómo empezar (Owner y Admin): los 5 primeros pasos y cuáles ya hizo el negocio, calculados con sus datos
 * (api.ts). Se puede ocultar del menú; es una comodidad de cada persona en su navegador (visibility.ts).
 */
export function GettingStartedPage() {
  const { organization } = useCurrentOrganization()
  const { user } = useAuth()
  const navigate = useNavigate()
  const allowed = canManageSettings(organization.role)
  const [hidden, setHidden] = useGettingStartedHidden(user?.id ?? '', organization.id)
  const progress = useOnboardingProgress(organization.id, allowed)

  if (!allowed) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
        <title>{`Cómo empezar · ${organization.name} · CierreFlow`}</title>
        <ShieldXIcon className="size-10 text-muted-foreground" aria-hidden="true" />
        <h1 className="text-2xl font-semibold tracking-tight">
          Solo para el propietario y los administradores
        </h1>
        <p className="text-muted-foreground">
          Esta guía ayuda a quien organiza el negocio a dejar todo listo. Si tienes dudas sobre cómo
          usar CierreFlow, pregúntale al propietario o a un administrador.
        </p>
        <Button asChild>
          <Link to={`/app/${organization.id}`}>Volver al inicio</Link>
        </Button>
      </div>
    )
  }

  const steps = progress.data ? onboardingSteps(progress.data) : []
  const done = completedSteps(steps)
  const allDone = steps.length > 0 && done === steps.length
  const next = steps.find((step) => !step.done)

  function hide() {
    setHidden(true)
    toast.success('Ocultamos "Cómo empezar" del menú.', {
      description: 'Puedes volver a mostrarlo en Configuración → Preferencias.',
    })
    void navigate(`/app/${organization.id}`)
  }

  function show() {
    setHidden(false)
    toast.success('"Cómo empezar" vuelve a aparecer en el menú.')
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <title>{`Cómo empezar · ${organization.name} · CierreFlow`}</title>
      <div className="space-y-1">
        <PageTitle detail={organization.name}>Cómo empezar</PageTitle>
        <p className="text-muted-foreground">
          Cinco pasos para que CierreFlow te ayude desde el primer día. Se marcan solos cuando los
          haces.
        </p>
      </div>

      {progress.isError ? (
        <ErrorState error={progress.error} onRetry={() => void progress.refetch()} />
      ) : !progress.data ? (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando tus avances">
          <Skeleton className="h-10 w-full" />
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </div>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <h2 className="text-base font-semibold" data-testid="getting-started-progress">
                  {allDone ? '¡Listo! Ya hiciste los 5 pasos' : `Llevas ${progressLabel(steps)}`}
                </h2>
              </CardTitle>
              <CardDescription>
                {allDone
                  ? 'Tu negocio ya está usando todo lo básico. Revisa Inicio y Seguimientos cada día para no dejar ningún cliente sin respuesta.'
                  : next
                    ? `Lo siguiente: ${next.title.toLowerCase()}.`
                    : null}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ProgressBar value={done} max={steps.length} tone={allDone ? 'success' : 'sky'} />
            </CardContent>
          </Card>

          {allDone && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <PartyPopperIcon className="size-4 text-success" aria-hidden="true" />
              Ya no necesitas esta guía en el menú: puedes ocultarla.
            </p>
          )}

          <ol className="space-y-3" aria-label="Pasos para empezar">
            {steps.map((step, index) => (
              <StepItem
                key={step.key}
                step={step}
                index={index}
                organizationId={organization.id}
                isNext={step.key === next?.key}
              />
            ))}
          </ol>
        </>
      )}

      <div className="flex flex-col gap-2 border-t pt-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        {hidden ? (
          <>
            <p>Esta guía está oculta del menú en este navegador.</p>
            <Button variant="outline" onClick={show}>
              <EyeIcon aria-hidden="true" />
              Mostrar en el menú
            </Button>
          </>
        ) : (
          <>
            <p>
              ¿Ya no la necesitas? Ocúltala del menú; la puedes volver a mostrar cuando quieras.
            </p>
            <Button variant="outline" onClick={hide}>
              <EyeOffIcon aria-hidden="true" />
              Ocultar del menú
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
