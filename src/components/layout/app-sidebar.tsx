import {
  BellRingIcon,
  BriefcaseIcon,
  ContactIcon,
  HouseIcon,
  ListChecksIcon,
  ListTodoIcon,
  SettingsIcon,
  UsersIcon,
} from 'lucide-react'
import { Link, useMatch } from 'react-router'

import { OrganizationSwitcher } from '@/components/layout/organization-switcher'
import { UserMenu } from '@/components/layout/user-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import { useAuth } from '@/features/auth/use-auth'
import { totalPending } from '@/features/follow-ups/channels'
import { useFollowUpSummary } from '@/features/follow-ups/hooks'
import { useOnboardingProgress } from '@/features/onboarding/hooks'
import { completedSteps, onboardingSteps } from '@/features/onboarding/rules'
import { useGettingStartedHidden } from '@/features/onboarding/visibility'
import type { MyOrganization } from '@/features/organizations/api'
import { canManageSettings } from '@/features/team/permissions'

const count = new Intl.NumberFormat('es-MX')

export function AppSidebar({
  organization,
  organizations,
}: {
  organization: MyOrganization
  organizations: MyOrganization[]
}) {
  const { setOpenMobile } = useSidebar()
  const isHome = useMatch({ path: '/app/:orgId', end: true }) !== null
  const isContacts = useMatch({ path: '/app/:orgId/contactos', end: false }) !== null
  const isLeads = useMatch({ path: '/app/:orgId/oportunidades', end: false }) !== null
  const isFollowUps = useMatch({ path: '/app/:orgId/seguimientos', end: false }) !== null
  const isTasks = useMatch({ path: '/app/:orgId/tareas', end: false }) !== null
  const isTeam = useMatch({ path: '/app/:orgId/equipo', end: false }) !== null
  const isSettings = useMatch({ path: '/app/:orgId/configuracion', end: false }) !== null
  // Contador de seguimientos pendientes: tareas vencidas + oportunidades activas sin seguimiento al día.
  const followUps = useFollowUpSummary(organization.id)
  const pending = followUps.data ? totalPending(followUps.data) : 0
  // "Cómo empezar": Owner y Admin, mientras no lo oculten (cada persona, en su navegador).
  const { user } = useAuth()
  const isGettingStarted = useMatch({ path: '/app/:orgId/como-empezar', end: true }) !== null
  const [gettingStartedHidden] = useGettingStartedHidden(user?.id ?? '', organization.id)
  const showGettingStarted = canManageSettings(organization.role) && !gettingStartedHidden
  const onboarding = useOnboardingProgress(organization.id, showGettingStarted)
  const gettingStartedSteps = onboarding.data ? onboardingSteps(onboarding.data) : null
  const stepsDone = gettingStartedSteps ? completedSteps(gettingStartedSteps) : 0
  const stepsTotal = gettingStartedSteps?.length ?? 0

  return (
    <Sidebar collapsible="icon" aria-label="Menú principal">
      <SidebarHeader>
        <OrganizationSwitcher current={organization} organizations={organizations} />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Menú</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isHome} tooltip="Inicio">
                  <Link
                    to={`/app/${organization.id}`}
                    aria-current={isHome ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <HouseIcon aria-hidden="true" />
                    <span>Inicio</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {showGettingStarted && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    asChild
                    isActive={isGettingStarted}
                    tooltip={
                      gettingStartedSteps
                        ? `Cómo empezar: ${stepsDone} de ${stepsTotal} pasos`
                        : 'Cómo empezar'
                    }
                  >
                    <Link
                      to={`/app/${organization.id}/como-empezar`}
                      aria-current={isGettingStarted ? 'page' : undefined}
                      onClick={() => setOpenMobile(false)}
                    >
                      <ListChecksIcon aria-hidden="true" />
                      <span>Cómo empezar</span>
                      {gettingStartedSteps && (
                        <span className="sr-only">{`(${stepsDone} de ${stepsTotal} pasos)`}</span>
                      )}
                    </Link>
                  </SidebarMenuButton>
                  {gettingStartedSteps && (
                    <SidebarMenuBadge
                      aria-hidden="true"
                      data-testid="getting-started-count"
                      className="rounded-full bg-sky/15 text-foreground"
                    >
                      {`${stepsDone}/${stepsTotal}`}
                    </SidebarMenuBadge>
                  )}
                </SidebarMenuItem>
              )}
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isContacts} tooltip="Contactos">
                  <Link
                    to={`/app/${organization.id}/contactos`}
                    aria-current={isContacts ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <ContactIcon aria-hidden="true" />
                    <span>Contactos</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isLeads} tooltip="Oportunidades">
                  <Link
                    to={`/app/${organization.id}/oportunidades`}
                    aria-current={isLeads ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <BriefcaseIcon aria-hidden="true" />
                    <span>Oportunidades</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  asChild
                  isActive={isFollowUps}
                  tooltip={
                    pending > 0
                      ? `Seguimientos pendientes: ${count.format(pending)}`
                      : 'Seguimientos'
                  }
                >
                  <Link
                    to={`/app/${organization.id}/seguimientos`}
                    aria-current={isFollowUps ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <BellRingIcon aria-hidden="true" />
                    <span>Seguimientos</span>
                    {pending > 0 && (
                      <span className="sr-only">
                        {`(${count.format(pending)} ${pending === 1 ? 'pendiente' : 'pendientes'})`}
                      </span>
                    )}
                  </Link>
                </SidebarMenuButton>
                {pending > 0 && (
                  <SidebarMenuBadge
                    aria-hidden="true"
                    data-testid="follow-ups-count"
                    className="rounded-full bg-danger-soft text-danger"
                  >
                    {pending > 99 ? '99+' : count.format(pending)}
                  </SidebarMenuBadge>
                )}
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isTasks} tooltip="Tareas">
                  <Link
                    to={`/app/${organization.id}/tareas`}
                    aria-current={isTasks ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <ListTodoIcon aria-hidden="true" />
                    <span>Tareas</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isTeam} tooltip="Equipo">
                  <Link
                    to={`/app/${organization.id}/equipo`}
                    aria-current={isTeam ? 'page' : undefined}
                    onClick={() => setOpenMobile(false)}
                  >
                    <UsersIcon aria-hidden="true" />
                    <span>Equipo</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>
              {/* Solo Owner y Admin: un member no ve la configuración (la base también lo impide). */}
              {canManageSettings(organization.role) && (
                <SidebarMenuItem>
                  <SidebarMenuButton asChild isActive={isSettings} tooltip="Configuración">
                    <Link
                      to={`/app/${organization.id}/configuracion`}
                      aria-current={isSettings ? 'page' : undefined}
                      onClick={() => setOpenMobile(false)}
                    >
                      <SettingsIcon aria-hidden="true" />
                      <span>Configuración</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <UserMenu organizationId={organization.id} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
