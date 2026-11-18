import { keepPreviousData, useQuery } from '@tanstack/react-query'

import {
  findDuplicates,
  getContact,
  listActivities,
  listContacts,
  listTeamMembers,
  type ContactListParams,
} from '@/features/contacts/api'
import { useCurrentOrganization } from '@/features/organizations/hooks'

export const contactKeys = {
  all: (organizationId: string) => ['contacts', organizationId] as const,
  list: (params: ContactListParams) => ['contacts', params.organizationId, 'list', params] as const,
  detail: (organizationId: string, contactId: string) =>
    ['contacts', organizationId, 'detail', contactId] as const,
  activities: (organizationId: string, contactId: string) =>
    ['contacts', organizationId, 'activities', contactId] as const,
  duplicates: (organizationId: string, keys: object, excludeId?: string) =>
    ['contacts', organizationId, 'duplicates', keys, excludeId ?? null] as const,
}

export const teamKey = (organizationId: string) => ['team', organizationId] as const

export function useContactList(params: ContactListParams) {
  return useQuery({
    queryKey: contactKeys.list(params),
    queryFn: () => listContacts(params),
    // Al cambiar de página o de búsqueda se conserva la tabla anterior en lugar de parpadear.
    placeholderData: keepPreviousData,
  })
}

export function useContact(organizationId: string, contactId: string) {
  return useQuery({
    queryKey: contactKeys.detail(organizationId, contactId),
    queryFn: () => getContact(organizationId, contactId),
  })
}

export function useContactActivities(organizationId: string, contactId: string, enabled = true) {
  return useQuery({
    queryKey: contactKeys.activities(organizationId, contactId),
    queryFn: () => listActivities(organizationId, contactId),
    enabled,
  })
}

export function useTeamMembers(organizationId: string) {
  return useQuery({
    queryKey: teamKey(organizationId),
    queryFn: () => listTeamMembers(organizationId),
    staleTime: 60_000,
  })
}

export function useDuplicateCheck(
  organizationId: string,
  keys: { email: string | null; phone: string | null; displayName: string | null },
  excludeId?: string,
) {
  return useQuery({
    queryKey: contactKeys.duplicates(organizationId, keys, excludeId),
    queryFn: () => findDuplicates(organizationId, keys, excludeId),
    enabled: Boolean(keys.email || keys.phone || keys.displayName),
    staleTime: 10_000,
  })
}

/** Owner y Admin borran contactos, ven la papelera y restauran (la base lo vuelve a verificar). */
export function useCanManageContacts(): boolean {
  const { organization } = useCurrentOrganization()
  return organization.role === 'owner' || organization.role === 'admin'
}
