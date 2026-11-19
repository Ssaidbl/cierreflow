import { ArrowLeftIcon, ShieldXIcon } from 'lucide-react'
import { Link, useParams } from 'react-router'

import { ErrorState } from '@/components/shared/error-state'
import { LegalLinks } from '@/components/shared/legal-links'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DataExportPanel } from '@/features/data-export/components/data-export-panel'
import { TermsGateShell } from '@/features/legal/components/terms-acceptance-screen'
import { useMyOrganizations } from '@/features/organizations/hooks'
import { useOrganizationPreferences } from '@/features/settings/hooks'
import { canManageSettings } from '@/features/team/permissions'
import { CIERREFLOW_CONTACT_EMAIL, CIERREFLOW_CONTACT_URL } from '@/lib/contact'
import { setBusinessTimeZone } from '@/lib/datetime'

/**
 * /exportar/:orgId: exportar los datos de un negocio sin haber aceptado la versión vigente de los Términos y
 * condiciones. Los términos (secciones 5 y 11) y el aviso de privacidad prometen que el negocio puede llevarse sus
 * datos cuando quiera, también si rechaza una versión nueva y cancela; por eso esta ruta va dentro de RequireAuth
 * pero fuera de RequireTermsAccepted.
 *
 * Solo Owner y Admin, según las membresías propias (useMyOrganizations): un id ajeno o desconocido nunca se le pide
 * a la base, y las funciones export_* y start_data_export vuelven a verificar el rol en cada llamada.
 */
export function StandaloneExportPage() {
  const { orgId } = useParams()
  const organizations = useMyOrganizations()
  const organization = organizations.data?.find((item) => item.id === orgId)
  const allowed = organization !== undefined && canManageSettings(organization.role)
  // Zona horaria del negocio: las fechas del archivo se escriben en ella (como dentro de la app, donde la fija
  // OrganizationLayout). Solo se pide si el negocio es suyo y puede exportarlo.
  const preferences = useOrganizationPreferences(allowed ? organization.id : '')

  if (organizations.isPending || (allowed && preferences.isPending)) {
    return (
      <TermsGateShell wide>
        <title>Exportar datos · CierreFlow</title>
        <div className="space-y-4" aria-busy="true" aria-label="Cargando">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-5 w-full max-w-prose" />
          <Skeleton className="h-48 w-full" />
        </div>
      </TermsGateShell>
    )
  }

  const error = organizations.isError
    ? { error: organizations.error, retry: () => void organizations.refetch() }
    : preferences.isError
      ? { error: preferences.error, retry: () => void preferences.refetch() }
      : null
  if (error) {
    return (
      <TermsGateShell wide>
        <title>Exportar datos · CierreFlow</title>
        <ErrorState error={error.error} onRetry={error.retry} />
        <BackLink />
      </TermsGateShell>
    )
  }

  if (!allowed) {
    return (
      <TermsGateShell>
        <title>Exportar datos · CierreFlow</title>
        <div className="flex flex-col items-start gap-4">
          <ShieldXIcon className="size-10 text-muted-foreground" aria-hidden="true" />
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
            Exportar datos
          </h1>
          <p className="max-w-prose text-pretty text-muted-foreground">
            Solo el propietario o un administrador del negocio pueden exportar sus datos. Si
            necesitas una copia, pídesela a ellos.
          </p>
          <Button asChild>
            <Link to="/app">
              <ArrowLeftIcon aria-hidden="true" />
              Volver
            </Link>
          </Button>
        </div>
        <LegalLinks newTab className="justify-start" />
      </TermsGateShell>
    )
  }

  setBusinessTimeZone(preferences.data?.timezone)

  return (
    <TermsGateShell wide>
      <title>{`Exportar datos · ${organization.name} · CierreFlow`}</title>
      <BackLink />
      <DataExportPanel organization={organization} titleLevel={1} />
      <p className="max-w-prose text-pretty text-muted-foreground">
        Para cancelar tu plan, escríbenos a{' '}
        <a href={CIERREFLOW_CONTACT_URL} className="link">
          {CIERREFLOW_CONTACT_EMAIL}
        </a>
        .
      </p>
      <LegalLinks newTab className="justify-start" />
    </TermsGateShell>
  )
}

/** A /app: la app si ya aceptó los términos; si no, otra vez la pantalla de aceptación. */
function BackLink() {
  return (
    <Button asChild variant="ghost" size="sm" className="-ml-2.5">
      <Link to="/app">
        <ArrowLeftIcon aria-hidden="true" />
        Volver
      </Link>
    </Button>
  )
}
