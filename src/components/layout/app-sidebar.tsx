import {
  BriefcaseIcon,
  ContactIcon,
  HouseIcon,
  ListTodoIcon,
  SettingsIcon,
  UsersIcon,
} from 'lucide-react'
import { Link, useMatch } from 'react-router'

import { OrganizationSwitcher } from '@/components/layout/organization-switcher'
import { UserMenu } from '@/components/layout/user-menu'
import { Badge } from '@/components/ui/badge'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import type { MyOrganization } from '@/features/organizations/api'

// Módulos que llegan en las próximas sesiones: se muestran como "Próximamente", sin enlace.
const UPCOMING = [
  { label: 'Tareas', icon: ListTodoIcon },
  { label: 'Equipo', icon: UsersIcon },
  { label: 'Configuración', icon: SettingsIcon },
] as const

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
              {UPCOMING.map(({ label, icon: Icon }) => (
                <SidebarMenuItem key={label}>
                  <SidebarMenuButton
                    aria-disabled="true"
                    disabled
                    className="cursor-default"
                    tooltip={`${label}: próximamente`}
                  >
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                    <Badge variant="secondary" className="ml-auto text-[0.65rem]">
                      Próximamente
                    </Badge>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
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
