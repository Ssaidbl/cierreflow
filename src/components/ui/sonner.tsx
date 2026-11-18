'use client'

import { Toaster as Sonner, type ToasterProps } from 'sonner'
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
} from 'lucide-react'

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      // La app no tiene modo oscuro: los avisos siempre en claro, como el resto de la interfaz.
      theme="light"
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
          // richColors con los tokens del sistema de diseño (pastillas suaves).
          '--success-bg': 'var(--success-soft)',
          '--success-border': 'color-mix(in oklab, var(--success) 25%, transparent)',
          '--success-text': 'var(--success)',
          '--error-bg': 'var(--danger-soft)',
          '--error-border': 'color-mix(in oklab, var(--danger) 25%, transparent)',
          '--error-text': 'var(--danger)',
          '--warning-bg': 'var(--warning-soft)',
          '--warning-border': 'color-mix(in oklab, var(--warning) 25%, transparent)',
          '--warning-text': 'var(--warning)',
          '--info-bg': 'var(--sky-soft)',
          '--info-border': 'color-mix(in oklab, var(--sky-ink) 25%, transparent)',
          '--info-text': 'var(--sky-ink)',
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: 'cn-toast',
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
