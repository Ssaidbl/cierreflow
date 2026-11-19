import { useEffect } from 'react'
import { Outlet, useParams } from 'react-router'

import { AppSidebar } from '@/components/layout/app-sidebar'
import { ErrorState } from '@/components/shared/error-state'
import { LegalLinks } from '@/components/shared/legal-links'
import { Separator } from '@/components/ui/separator'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { Skeleton } from '@/components/ui/skeleton'
import { useRefreshDashboardOnWrites } from '@/features/dashboard/hooks'
import {
  LAST_ORGANIZATION_KEY,
  useMyOrganizations,
  type OrganizationOutletContext,
} from '@/features/organizations/hooks'
import { NoAccessPage } from '@/features/organizations/routes/no-access-page'
import { FollowUpNotifier } from '@/features/follow-ups/components/follow-up-notifier'
import { QuickAddButton } from '@/features/quick-add/components/quick-add-sheet'
import { BillingNotice } from '@/features/settings/components/billing-notice'
import { useOrganizationPreferences } from '@/features/settings/hooks'
import { PendingWhatsAppPrompt } from '@/features/whatsapp/components/pending-whatsapp-prompt'
import { setBusinessTimeZone } from '@/lib/datetime'
import { writeLocal } from '@/lib/storage'

function AppShellSkeleton() {
  return (
    <div className="flex min-h-svh" aria-busy="true" aria-label="Cargando tu negocio">
      <div className="hidden w-64 flex-col gap-3 border-r p-3 md:flex">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="mt-4 h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
      <div className="flex flex-1 flex-col gap-4 p-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-32 w-full" />
      </div>
    </div>
  )
}

/**
 * /app/:orgId. Solo muestra el negocio si está entre las membresías del usuario; si no,
 * "No tienes acceso". La lista viene de las membresías propias, así que nunca se consulta
 * una organización ajena.
 */
export function OrganizationLayout() {
  const { orgId } = useParams()
  const organizations = useMyOrganizations()
  const organization = organizations.data?.find((item) => item.id === orgId)
  // Zona horaria del negocio (Configuración → Preferencias): todas las fechas de la app se muestran y se
  // capturan en ella. Se pide en paralelo con las membresías; la RLS solo la entrega a sus miembros.
  const preferences = useOrganizationPreferences(organization ? organization.id : '')
  useRefreshDashboardOnWrites(orgId ?? '')

  useEffect(() => {
    if (organization) writeLocal(LAST_ORGANIZATION_KEY, organization.id)
  }, [organization])

  if (organizations.isPending) return <AppShellSkeleton />
  if (organizations.isError) {
    return <ErrorState error={organizations.error} onRetry={() => void organizations.refetch()} />
  }
  if (!organization) return <NoAccessPage />
  if (preferences.isPending) return <AppShellSkeleton />
  if (preferences.isError) {
    return <ErrorState error={preferences.error} onRetry={() => void preferences.refetch()} />
  }
  // Se fija antes de pintar las pantallas. Si la zona cambia, `key` vuelve a montar el contenido para que
  // ninguna fecha se quede en la zona anterior.
  const timeZone = setBusinessTimeZone(preferences.data.timezone)

  const context: OrganizationOutletContext = { organization, organizations: organizations.data }

  return (
    <SidebarProvider>
      <AppSidebar organization={organization} organizations={organizations.data} />
      {/* min-w-0: sin él, un contenido con scroll horizontal (el tablero) ensancha toda la página. */}
      <SidebarInset className="min-w-0">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
          <SidebarTrigger className="-ml-1" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <span className="truncate text-sm text-muted-foreground">{organization.name}</span>
          {/* key: al cambiar de negocio, el formulario empieza vacío. */}
          <QuickAddButton
            key={organization.id}
            organizationId={organization.id}
            className="ml-auto"
          />
        </header>
        <div key={timeZone} className="flex-1 p-4 md:p-8">
          <BillingNotice organizationId={organization.id} role={organization.role} />
          <FollowUpNotifier organizationId={organization.id} />
          <PendingWhatsAppPrompt organizationId={organization.id} />
          <Outlet context={context} />
        </div>
        <footer className="border-t px-4 py-4 md:px-8">
          <LegalLinks newTab className="justify-start text-xs" />
        </footer>
      </SidebarInset>
    </SidebarProvider>
  )
}
