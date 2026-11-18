// Primero: configura Zod antes de que cualquier módulo valide algo (CSP sin eval).
import '@/lib/zod-config'

import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router/dom'

import { router } from '@/app/router'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/features/auth/auth-provider'
import { httpsRedirectTarget } from '@/lib/https'
import { queryClient } from '@/lib/query-client'
import '@/index.css'

const rootElement = document.getElementById('root')
if (!rootElement) {
  throw new Error('No se encontró el elemento #root')
}

const httpsTarget = httpsRedirectTarget(window.location)
if (httpsTarget) {
  // Antes de pintar: así nadie inicia sesión en http:// (otro origen, con su propio almacenamiento).
  window.location.replace(httpsTarget)
} else {
  render(rootElement)
}

function render(element: HTMLElement) {
  createRoot(element).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TooltipProvider>
            <RouterProvider router={router} />
            <Toaster richColors closeButton position="top-center" />
          </TooltipProvider>
        </AuthProvider>
      </QueryClientProvider>
    </StrictMode>,
  )
}
