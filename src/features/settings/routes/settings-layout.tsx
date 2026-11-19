import {
  BuildingIcon,
  DownloadIcon,
  GaugeIcon,
  HistoryIcon,
  KanbanIcon,
  MessageSquareTextIcon,
  PlugIcon,
  ShieldXIcon,
  SlidersHorizontalIcon,
  type LucideIcon,
} from 'lucide-react'
import { Link, Navigate, NavLink, Outlet, useOutletContext } from 'react-router'

import { segmentedGroupClass, segmentedItemClass } from '@/components/shared/segmented'
import { PageTitle } from '@/components/shared/page-title'
import { Button } from '@/components/ui/button'
import {
  useCurrentOrganization,
  type OrganizationOutletContext,
} from '@/features/organizations/hooks'
import { canManageSettings } from '@/features/team/permissions'

const SECTIONS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: 'negocio', label: 'Negocio', icon: BuildingIcon },
  { path: 'embudo', label: 'Embudo', icon: KanbanIcon },
  { path: 'mensajes', label: 'Mensajes', icon: MessageSquareTextIcon },
  { path: 'preferencias', label: 'Preferencias', icon: SlidersHorizontalIcon },
  { path: 'plan', label: 'Plan y uso', icon: GaugeIcon },
  { path: 'exportar', label: 'Exportar datos', icon: DownloadIcon },
  { path: 'bitacora', label: 'Bitácora', icon: HistoryIcon },
  { path: 'integraciones', label: 'Integraciones', icon: PlugIcon },
]

/** /app/:orgId/configuracion → la primera sección. */
export function SettingsIndexRedirect() {
  return <Navigate to="negocio" replace />
}

/**
 * Configuración del negocio: solo Owner y Admin (CLAUDE.md, matriz de roles). A un member se le explica que no
 * tiene acceso; la base de datos lo impide de todos modos (RLS de organizations, pipelines, pipeline_stages,
 * organization_subscriptions y audit_logs).
 */
export function SettingsLayout() {
  const context = useOutletContext<OrganizationOutletContext>()
  const { organization } = useCurrentOrganization()

  if (!canManageSettings(organization.role)) {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-16 text-center">
        <title>{`Configuración · ${organization.name} · CierreFlow`}</title>
        <ShieldXIcon className="size-10 text-muted-foreground" aria-hidden="true" />
        <h1 className="text-2xl font-semibold tracking-tight">
          Solo para el propietario y los administradores
        </h1>
        <p className="text-muted-foreground">
          La configuración del negocio (datos, embudo, mensajes, preferencias, plan y bitácora) la
          ven el propietario y los administradores. Si necesitas cambiar algo, pídeselo a ellos.
        </p>
        <Button asChild>
          <Link to={`/app/${organization.id}`}>Volver al inicio</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="space-y-1">
        <PageTitle detail={organization.name}>Configuración</PageTitle>
        <p className="text-muted-foreground">
          Los datos de {organization.name}, tu embudo de ventas, los mensajes de WhatsApp, las
          preferencias, el plan y el registro de cambios.
        </p>
      </div>
      <nav aria-label="Secciones de configuración" className="overflow-x-auto">
        <div className={segmentedGroupClass}>
          {SECTIONS.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={`/app/${organization.id}/configuracion/${path}`}
              className={({ isActive }) => segmentedItemClass(isActive)}
            >
              <Icon className="size-4" aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </div>
      </nav>
      <Outlet context={context} />
    </div>
  )
}
