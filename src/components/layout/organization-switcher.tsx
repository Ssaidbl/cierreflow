import { CheckIcon, ChevronsUpDownIcon, PlusIcon } from 'lucide-react'
import { useNavigate } from 'react-router'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from '@/components/ui/sidebar'
import type { MyOrganization } from '@/features/organizations/api'
import { ROLE_LABELS } from '@/features/organizations/catalogs'

// Decisión del usuario (2026-11-17): máximo 2 negocios como propietario.
const MAX_OWNED_ORGANIZATIONS = 2

function OrganizationBadge({ name }: { name: string }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-semibold text-primary-foreground"
    >
      {name.charAt(0).toUpperCase()}
    </span>
  )
}

export function OrganizationSwitcher({
  current,
  organizations,
}: {
  current: MyOrganization
  organizations: MyOrganization[]
}) {
  const navigate = useNavigate()
  const { isMobile, setOpenMobile } = useSidebar()
  const ownedCount = organizations.filter((organization) => organization.role === 'owner').length
  const canCreate = ownedCount < MAX_OWNED_ORGANIZATIONS

  function go(path: string) {
    setOpenMobile(false)
    void navigate(path)
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* Sin aria-label: el nombre accesible incluye el texto visible (WCAG 2.5.3, axe
                label-content-name-mismatch) y el contexto va como texto solo para lectores de pantalla. */}
            <SidebarMenuButton size="lg">
              <OrganizationBadge name={current.name} />
              <span className="grid flex-1 text-left leading-tight">
                <span className="truncate font-semibold">
                  <span className="sr-only">Negocio activo: </span>
                  {current.name}
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {ROLE_LABELS[current.role]}
                  <span className="sr-only">. Cambiar de negocio</span>
                </span>
              </span>
              <ChevronsUpDownIcon className="ml-auto size-4" aria-hidden="true" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-60"
            side={isMobile ? 'bottom' : 'right'}
            align="start"
          >
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              Tus negocios
            </DropdownMenuLabel>
            {organizations.map((organization) => (
              <DropdownMenuItem
                key={organization.id}
                onSelect={() => go(`/app/${organization.id}`)}
              >
                <span className="flex-1 truncate">{organization.name}</span>
                <span className="text-xs text-muted-foreground">
                  {ROLE_LABELS[organization.role]}
                </span>
                {organization.id === current.id && (
                  <CheckIcon className="size-4" aria-label="Activo" />
                )}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            {canCreate ? (
              <DropdownMenuItem onSelect={() => go('/app/nuevo')}>
                <PlusIcon className="size-4" aria-hidden="true" />
                Crear otro negocio
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem disabled>
                <PlusIcon className="size-4" aria-hidden="true" />
                Ya tienes el máximo de 2 negocios propios
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
