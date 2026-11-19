import { ChevronsUpDownIcon, LogOutIcon, UserIcon } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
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
import { useAuth } from '@/features/auth/use-auth'
import { useSignOut } from '@/features/auth/use-sign-out'
import { initialsOf, useProfile } from '@/features/profile/hooks'

export function UserMenu({ organizationId }: { organizationId: string }) {
  const navigate = useNavigate()
  const { user } = useAuth()
  const profile = useProfile()
  const { isMobile, setOpenMobile } = useSidebar()
  const signOut = useSignOut()

  const email = profile.data?.email ?? user?.email ?? ''
  const name = profile.data?.fullName ?? email

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {/* Sin aria-label: el nombre accesible incluye el texto visible (WCAG 2.5.3). */}
            <SidebarMenuButton size="lg">
              <Avatar className="size-8 rounded-lg" aria-hidden="true">
                <AvatarFallback className="rounded-lg">
                  {initialsOf(profile.data?.fullName, email || '?')}
                </AvatarFallback>
              </Avatar>
              <span className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">
                  <span className="sr-only">Tu cuenta: </span>
                  {name}
                </span>
                <span className="truncate text-xs text-muted-foreground">{email}</span>
              </span>
              <ChevronsUpDownIcon className="ml-auto size-4" aria-hidden="true" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-(--radix-dropdown-menu-trigger-width) min-w-56"
            side={isMobile ? 'bottom' : 'right'}
            align="end"
          >
            <DropdownMenuLabel className="truncate text-xs text-muted-foreground">
              {email}
            </DropdownMenuLabel>
            <DropdownMenuItem
              onSelect={() => {
                setOpenMobile(false)
                void navigate(`/app/${organizationId}/perfil`)
              }}
            >
              <UserIcon className="size-4" aria-hidden="true" />
              Mi perfil
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => void signOut()}>
              <LogOutIcon className="size-4" aria-hidden="true" />
              Cerrar sesión
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
