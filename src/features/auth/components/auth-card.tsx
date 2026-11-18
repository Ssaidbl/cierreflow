import type { ReactNode } from 'react'
import { Link } from 'react-router'

import { SceneShell } from '@/components/shared/scene-shell'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

type AuthCardProps = {
  title: string
  description?: ReactNode
  children: ReactNode
  footer?: ReactNode
}

/** Marco común de las pantallas de acceso: paisaje con la marca y tarjeta con el formulario. */
export function AuthCard({ title, description, children, footer }: AuthCardProps) {
  return (
    <SceneShell scene="login" tagline="Tus contactos, oportunidades y tareas, en un solo lugar.">
      <title>{`${title} · CierreFlow`}</title>
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          </CardTitle>
          {description && <CardDescription>{description}</CardDescription>}
        </CardHeader>
        <CardContent>{children}</CardContent>
        {footer && (
          <CardFooter className="flex-col items-stretch gap-2 text-center text-sm">
            {footer}
          </CardFooter>
        )}
      </Card>
    </SceneShell>
  )
}

export function TextLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="link">
      {children}
    </Link>
  )
}
