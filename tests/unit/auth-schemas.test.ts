import { describe, expect, it } from 'vitest'

import {
  emailSchema,
  forgotPasswordSchema,
  fullNameSchema,
  newPasswordSchema,
  resetPasswordSchema,
  signInSchema,
  signUpSchema,
} from '@/features/auth/schemas'

function firstError(result: {
  success: boolean
  error?: { issues: { message: string; path: PropertyKey[] }[] }
}) {
  return result.error?.issues[0]
}

describe('emailSchema', () => {
  it('normaliza espacios y mayúsculas', () => {
    expect(emailSchema.parse('  Ana.Perez@Example.COM ')).toBe('ana.perez@example.com')
  })
  it('pide el correo si está vacío', () => {
    expect(firstError(emailSchema.safeParse('   '))?.message).toBe('Escribe tu correo.')
  })
  it('rechaza un correo sin dominio', () => {
    expect(firstError(emailSchema.safeParse('ana@'))?.message).toBe(
      'Escribe un correo válido, por ejemplo nombre@negocio.com.',
    )
  })
  it('rechaza correos de más de 254 caracteres', () => {
    expect(firstError(emailSchema.safeParse(`${'a'.repeat(250)}@x.mx`))?.message).toBe(
      'El correo es demasiado largo.',
    )
  })
})

describe('newPasswordSchema (igual que la política de Supabase Auth)', () => {
  it.each([
    ['Clave123', true],
    ['12345678a', true],
    ['abcdefgh', false],
    ['12345678', false],
    ['abc123', false],
  ])('"%s" válida: %s', (password, valid) => {
    expect(newPasswordSchema.safeParse(password).success).toBe(valid)
  })
  it('explica cada requisito en español', () => {
    expect(firstError(newPasswordSchema.safeParse('abc1'))?.message).toBe(
      'Usa al menos 8 caracteres.',
    )
    expect(firstError(newPasswordSchema.safeParse('12345678'))?.message).toBe(
      'Incluye al menos una letra.',
    )
    expect(firstError(newPasswordSchema.safeParse('abcdefgh'))?.message).toBe(
      'Incluye al menos un número.',
    )
    expect(firstError(newPasswordSchema.safeParse(`a1${'x'.repeat(71)}`))?.message).toBe(
      'Usa como máximo 72 caracteres.',
    )
  })
  it('las letras con acento no cuentan como letra (Supabase solo acepta a–z)', () => {
    expect(newPasswordSchema.safeParse('ñññ12345').success).toBe(false)
  })
})

describe('fullNameSchema', () => {
  it('recorta espacios', () => {
    expect(fullNameSchema.parse('  Ana Pérez ')).toBe('Ana Pérez')
  })
  it('pide al menos 2 caracteres y máximo 120', () => {
    expect(firstError(fullNameSchema.safeParse(' A '))?.message).toBe('Escribe tu nombre.')
    expect(fullNameSchema.safeParse('x'.repeat(121)).success).toBe(false)
  })
})

describe('signUpSchema', () => {
  const valid = {
    fullName: 'Ana Pérez',
    email: 'ana@example.com',
    password: 'Clave123',
    confirmPassword: 'Clave123',
  }
  it('acepta datos válidos', () => {
    expect(signUpSchema.parse(valid)).toEqual(valid)
  })
  it('marca el error en confirmPassword si no coinciden', () => {
    const issue = firstError(signUpSchema.safeParse({ ...valid, confirmPassword: 'Clave124' }))
    expect(issue?.message).toBe('Las contraseñas no coinciden.')
    expect(issue?.path).toEqual(['confirmPassword'])
  })
  it('pide confirmar la contraseña', () => {
    expect(firstError(signUpSchema.safeParse({ ...valid, confirmPassword: '' }))?.message).toBe(
      'Confirma tu contraseña.',
    )
  })
})

describe('signInSchema', () => {
  it('no aplica la política de contraseña nueva al iniciar sesión', () => {
    expect(signInSchema.safeParse({ email: 'ana@example.com', password: 'vieja' }).success).toBe(
      true,
    )
  })
  it('pide la contraseña', () => {
    expect(
      firstError(signInSchema.safeParse({ email: 'ana@example.com', password: '' }))?.message,
    ).toBe('Escribe tu contraseña.')
  })
})

describe('forgotPasswordSchema y resetPasswordSchema', () => {
  it('forgotPassword solo pide un correo válido', () => {
    expect(forgotPasswordSchema.safeParse({ email: 'ana@example.com' }).success).toBe(true)
    expect(forgotPasswordSchema.safeParse({ email: 'no-es-correo' }).success).toBe(false)
  })
  it('resetPassword aplica la política y exige que coincidan', () => {
    expect(
      resetPasswordSchema.safeParse({ password: 'Nueva1234', confirmPassword: 'Nueva1234' })
        .success,
    ).toBe(true)
    expect(
      firstError(
        resetPasswordSchema.safeParse({ password: 'Nueva1234', confirmPassword: 'Otra1234' }),
      )?.path,
    ).toEqual(['confirmPassword'])
    expect(
      resetPasswordSchema.safeParse({ password: 'corta1', confirmPassword: 'corta1' }).success,
    ).toBe(false)
  })
})
