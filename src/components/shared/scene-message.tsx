import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { BrandMark } from '@/components/shared/brand'
import { Landscape, PixelEdge } from '@/components/shared/landscape'

/**
 * Pantalla completa con un mensaje y el paisaje "sin acceso" a un lado (arriba en celular): "No tienes
 * acceso" y la página que no existe. El paisaje se muestra a 2× o 3× de su cuadrícula para que cada
 * pixel mida lo mismo.
 */
export function SceneMessage({
  title,
  children,
  actions,
}: {
  title: string
  children: ReactNode
  actions: ReactNode
}) {
  return (
    <main className="flex min-h-svh items-center justify-center bg-background px-4 py-10 text-foreground">
      <div className="grid w-full max-w-5xl items-center justify-items-center gap-8 lg:grid-cols-[auto_1fr] lg:gap-14">
        <div className="relative size-80 shrink-0 overflow-hidden rounded-t-2xl lg:size-120">
          <Landscape scene="sin-acceso" eager />
          <PixelEdge side="bottom" cell={4} />
        </div>
        <div className="flex max-w-md flex-col items-center gap-4 text-center lg:items-start lg:text-left">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-md font-semibold tracking-tight"
          >
            <BrandMark className="size-7" />
            CierreFlow
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight text-balance">{title}</h1>
          <div className="text-pretty text-muted-foreground">{children}</div>
          <div className="mt-2 flex flex-wrap justify-center gap-3 lg:justify-start">{actions}</div>
        </div>
      </div>
    </main>
  )
}
