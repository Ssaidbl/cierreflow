import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { FullPageLoader } from '@/components/shared/full-page-loader'
import { Button } from '@/components/ui/button'
import { AuthCard } from '@/features/auth/components/auth-card'
import { errorCode, toUserMessage } from '@/lib/errors'
import { safeNextPath } from '@/lib/safe-redirect'
import { supabase } from '@/lib/supabase'

const OTHER_BROWSER_CODES = new Set(['pkce_code_verifier_not_found', 'bad_code_verifier'])

type Failure = { title: string; message: string; action: { to: string; label: string } }

function failureFor(code: string | null, next: string, fallback: string): Failure {
  const isRecovery = next === '/restablecer'
  if (code && OTHER_BROWSER_CODES.has(code)) {
    return isRecovery
      ? {
          title: 'Abre el enlace en el mismo navegador',
          message:
            'Por seguridad, el enlace para cambiar tu contraseña solo funciona en el navegador donde lo pediste. Ábrelo ahí o pide uno nuevo desde aquí.',
          action: { to: '/recuperar', label: 'Pedir otro enlace' },
        }
      : {
          title: 'Tu correo quedó confirmado',
          message:
            'Abriste el enlace en otro navegador o dispositivo, así que no pudimos iniciar tu sesión automáticamente. Inicia sesión para continuar.',
          action: { to: '/login', label: 'Iniciar sesión' },
        }
  }
  return {
    title: 'No pudimos usar este enlace',
    message: fallback,
    action: isRecovery
      ? { to: '/recuperar', label: 'Pedir otro enlace' }
      : { to: '/login', label: 'Ir a iniciar sesión' },
  }
}

type LinkParams = { next: string; code: string | null; initialFailure: Failure | null }

function readLinkParams(): LinkParams {
  const url = new URL(window.location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const next = safeNextPath(url.searchParams.get('next')) ?? '/app'
  const linkError =
    url.searchParams.get('error_code') ?? hash.get('error_code') ?? url.searchParams.get('error')
  const code = url.searchParams.get('code')

  if (linkError)
    return {
      next,
      code: null,
      initialFailure: failureFor(linkError, next, toUserMessage({ code: linkError })),
    }
  if (!code) {
    return {
      next,
      code: null,
      initialFailure: failureFor(
        null,
        next,
        'El enlace está incompleto. Ábrelo de nuevo desde tu correo.',
      ),
    }
  }
  return { next, code, initialFailure: null }
}

/** Destino de los enlaces de correo (confirmación y recuperación) con el flujo PKCE. */
export function AuthCallbackPage() {
  const navigate = useNavigate()
  const [params] = useState(readLinkParams)
  const [failure, setFailure] = useState<Failure | null>(params.initialFailure)
  const started = useRef(false)

  useEffect(() => {
    // El código es de un solo uso: el ref evita canjearlo dos veces (StrictMode repite los efectos).
    if (started.current || !params.code) return
    started.current = true
    void supabase.auth.exchangeCodeForSession(params.code).then(({ error }) => {
      if (error) {
        setFailure(failureFor(errorCode(error), params.next, toUserMessage(error)))
        return
      }
      void navigate(params.next, { replace: true })
    })
  }, [navigate, params])

  if (!failure) return <FullPageLoader label="Verificando el enlace…" />

  return (
    <AuthCard title={failure.title}>
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground" role="alert">
          {failure.message}
        </p>
        <Button asChild className="w-full">
          <Link to={failure.action.to}>{failure.action.label}</Link>
        </Button>
      </div>
    </AuthCard>
  )
}
