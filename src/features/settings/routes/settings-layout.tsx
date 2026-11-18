import {
  BuildingIcon,
  GaugeIcon,
  HistoryIcon,
  KanbanIcon,
  PlugIcon,
  ShieldXIcon,
  type LucideIcon,
} from 'lucide-react'
import { Link, Navigate, NavLink, Outlet, useOutletContext } from 'react-router'

import { Button } from '@/components/ui/button'
import {
  useCurrentOrganization,
  type OrganizationOutletContext,
} from '@/features/organizations/hooks'
import { canManageSettings } from '@/features/team/permissions'
import { cn } from '@/lib/utils'

const SECTIONS: { path: string; label: string; icon: LucideIcon }[] = [
  { path: 'negocio', label: 'Negocio', icon: BuildingIcon },
  { path: 'embudo', label: 'Embudo', icon: KanbanIcon },
  { path: 'plan', label: 'Plan y uso', icon: GaugeIcon },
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
        <h1 className="text-2xl font-semibold">Solo para el propietario y los administradores</h1>
        <p className="text-muted-foreground">
          La configuración del negocio (datos, embudo, plan y bitácora) la ven el propietario y los
          administradores. Si necesitas cambiar algo, pídeselo a ellos.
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
        <h1 className="text-2xl font-semibold tracking-tight">Configuración</h1>
        <p className="text-muted-foreground">
          Los datos de {organization.name}, tu embudo de ventas, el plan y el registro de cambios.
        </p>
      </div>
      <nav aria-label="Secciones de configuración" className="overflow-x-auto">
        <div className="inline-flex rounded-lg border bg-muted/40 p-1">
          {SECTIONS.map(({ path, label, icon: Icon }) => (
            <NavLink
              key={path}
              to={`/app/${organization.id}/configuracion/${path}`}
              className={({ isActive }) =>
                cn(
                  'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
                  isActive && 'bg-background text-foreground shadow-xs',
                )
              }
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
