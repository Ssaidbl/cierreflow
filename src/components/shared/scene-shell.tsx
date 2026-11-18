import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { BrandMark } from '@/components/shared/brand'
import { Landscape, PixelEdge, type SceneName } from '@/components/shared/landscape'

/**
 * Pantallas de acceso y "Crea tu negocio": paisaje grande con la marca y una frase sobre el cielo libre
 * (esquina superior izquierda) y, aparte, el formulario sobre el fondo. El paisaje nunca queda detrás del
 * formulario: en escritorio va a la izquierda; en celular, arriba, recortado alrededor de lo principal.
 */
export function SceneShell({
  scene,
  tagline,
  children,
}: {
  scene: SceneName
  tagline: ReactNode
  children: ReactNode
}) {
  return (
    <div className="min-h-svh bg-background lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <header
        className="relative h-80 overflow-hidden sm:h-96 lg:sticky lg:top-0 lg:h-svh"
        data-testid="scene-panel"
      >
        <Landscape scene={scene} eager />
        <div className="absolute inset-x-0 top-0 p-5 sm:p-8 lg:p-10" data-testid="scene-text">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-md text-lg font-semibold tracking-tight text-foreground"
          >
            <BrandMark />
            CierreFlow
          </Link>
          <p className="mt-6 hidden max-w-sm text-2xl leading-snug font-semibold tracking-tight text-balance text-foreground sm:block lg:mt-8 lg:max-w-lg lg:text-3xl lg:leading-tight">
            {tagline}
          </p>
        </div>
        <PixelEdge side="bottom" className="lg:hidden" />
        <PixelEdge side="right" cell={8} className="hidden lg:block" />
      </header>
      <main className="flex flex-col items-center justify-center gap-6 px-4 pt-4 pb-12 sm:px-6 lg:py-12">
        {children}
        <p className="text-sm text-muted-foreground">
          <Link to="/privacidad" className="link">
            Aviso de privacidad
          </Link>
        </p>
      </main>
    </div>
  )
}
