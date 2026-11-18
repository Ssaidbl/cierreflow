import { describe, expect, it } from 'vitest'

import { hasFreeSeat, isInvitationExpired } from '@/features/team/api'
import {
  buildInvitationLink,
  parseStoredInvitation,
  readTokenFromHash,
} from '@/features/team/invitation-link'
import {
  canInvite,
  canLeave,
  canManageRoles,
  canManageSettings,
  canRemove,
  invitableRoles,
} from '@/features/team/permissions'
import { invitationSchema } from '@/features/team/schemas'

const TOKEN = 'a'.repeat(64)

describe('matriz de roles del equipo (CLAUDE.md)', () => {
  it('invitar: owner y admin; member no', () => {
    expect(canInvite('owner')).toBe(true)
    expect(canInvite('admin')).toBe(true)
    expect(canInvite('member')).toBe(false)
  })

  it('el owner invita como admin o member; un admin solo como member', () => {
    expect(invitableRoles('owner')).toEqual(['admin', 'member'])
    expect(invitableRoles('admin')).toEqual(['member'])
    expect(invitableRoles('member')).toEqual([])
  })

  it('cambiar roles y transferir: solo el owner, nunca sobre sí mismo', () => {
    expect(canManageRoles('owner', 'admin')).toBe(true)
    expect(canManageRoles('owner', 'member')).toBe(true)
    expect(canManageRoles('owner', 'owner')).toBe(false)
    expect(canManageRoles('admin', 'member')).toBe(false)
    expect(canManageRoles('member', 'member')).toBe(false)
  })

  it('quitar: el owner a admins y members; un admin solo a members; nadie al owner', () => {
    expect(canRemove('owner', 'admin', false)).toBe(true)
    expect(canRemove('owner', 'member', false)).toBe(true)
    expect(canRemove('admin', 'member', false)).toBe(true)
    expect(canRemove('admin', 'admin', false)).toBe(false)
    expect(canRemove('admin', 'owner', false)).toBe(false)
    expect(canRemove('member', 'member', false)).toBe(false)
    // Para uno mismo se usa "Salir del negocio".
    expect(canRemove('owner', 'member', true)).toBe(false)
  })

  it('salir: cualquiera excepto el owner', () => {
    expect(canLeave('owner')).toBe(false)
    expect(canLeave('admin')).toBe(true)
    expect(canLeave('member')).toBe(true)
  })

  it('configuración: owner y admin', () => {
    expect(canManageSettings('owner')).toBe(true)
    expect(canManageSettings('admin')).toBe(true)
    expect(canManageSettings('member')).toBe(false)
  })
})

describe('enlace de invitación', () => {
  it('el token va en el fragmento (#), que el navegador no envía al servidor', () => {
    const link = buildInvitationLink('https://app.example.com', TOKEN)
    expect(link).toBe(`https://app.example.com/invitacion#token=${TOKEN}`)
    expect(new URL(link).search).toBe('')
    expect(readTokenFromHash(new URL(link).hash)).toBe(TOKEN)
  })

  it('solo acepta tokens con el formato de create_invitation', () => {
    expect(readTokenFromHash(`#token=${TOKEN.toUpperCase()}`)).toBe(TOKEN)
    expect(readTokenFromHash('#token=abc')).toBeNull()
    expect(readTokenFromHash(`#token=${'g'.repeat(64)}`)).toBeNull()
    expect(readTokenFromHash('')).toBeNull()
    expect(readTokenFromHash('#otro=1')).toBeNull()
  })

  it('el token guardado vence a los 7 días y se ignora si está dañado', () => {
    const now = Date.UTC(2026, 10, 17)
    const saved = (savedAt: number) => JSON.stringify({ token: TOKEN, savedAt })
    expect(parseStoredInvitation(saved(now - 1000), now)).toBe(TOKEN)
    expect(parseStoredInvitation(saved(now - 8 * 24 * 60 * 60 * 1000), now)).toBeNull()
    expect(parseStoredInvitation('{no es json', now)).toBeNull()
    expect(parseStoredInvitation(JSON.stringify({ token: 'x', savedAt: now }), now)).toBeNull()
    expect(parseStoredInvitation(null, now)).toBeNull()
  })
})

describe('invitaciones y lugares del plan', () => {
  it('normaliza el correo y solo permite admin o member', () => {
    expect(invitationSchema.parse({ email: '  Ana@Example.COM ', role: 'member' })).toEqual({
      email: 'ana@example.com',
      role: 'member',
    })
    expect(invitationSchema.safeParse({ email: 'ana@example.com', role: 'owner' }).success).toBe(
      false,
    )
    expect(invitationSchema.safeParse({ email: 'no-es-correo', role: 'admin' }).success).toBe(false)
  })

  it('miembros + invitaciones vigentes contra el límite (como el trigger de la base)', () => {
    expect(hasFreeSeat({ limit: 3, members: 2, pending: 0 })).toBe(true)
    expect(hasFreeSeat({ limit: 3, members: 2, pending: 1 })).toBe(false)
    expect(hasFreeSeat({ limit: 3, members: 3, pending: 0 })).toBe(false)
    expect(hasFreeSeat({ limit: null, members: 50, pending: 9 })).toBe(true)
  })

  it('una invitación vence exactamente en expires_at', () => {
    const now = new Date('2026-11-17T12:00:00Z')
    expect(isInvitationExpired({ expiresAt: '2026-11-17T12:00:00Z' }, now)).toBe(true)
    expect(isInvitationExpired({ expiresAt: '2026-11-17T12:00:01Z' }, now)).toBe(false)
  })
})
