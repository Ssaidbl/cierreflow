import { useRef } from 'react'

/** El título de la pantalla (h1 dentro de <main>), enfocable sin entrar al orden del tabulador. */
function pageHeading(): HTMLElement | null {
  const heading = document.querySelector<HTMLElement>('main h1') ?? document.querySelector('h1')
  if (heading && !heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1')
  return heading
}

function tryFocus(element: HTMLElement | null | undefined): boolean {
  if (!element?.isConnected) return false
  element.focus()
  return document.activeElement === element
}

/** Lo que tiene el foco ahora (null si es <body>). */
function focusedElement(): HTMLElement | null {
  const active = document.activeElement
  return active instanceof HTMLElement && active !== document.body ? active : null
}

/**
 * Para un Sheet o diálogo de Radix que se abre sin su propio Trigger (desde varios botones o solo): al cerrarse,
 * Radix devolvería el foco a <body>. `remember` se llama al abrirlo (con el botón que lo abrió o, sin él, lo que
 * tenga el foco); `onOpenAutoFocus` y `onCloseAutoFocus` van en SheetContent. Si nadie llamó a `remember`,
 * `onOpenAutoFocus` toma lo que tenía el foco antes de abrir (Radix no lo llama si un campo con autoFocus ya
 * tomó el foco: por eso existe `remember`). Al cerrar, el foco vuelve ahí; si ya no está o no se puede
 * enfocar, a lo que dé `fallback` (p. ej. la lista) o al título de la pantalla.
 */
export function useReturnFocus(fallback?: () => HTMLElement | null) {
  const opener = useRef<HTMLElement | null>(null)

  return {
    remember: (element?: HTMLElement | null) => {
      opener.current = element ?? focusedElement()
    },
    onOpenAutoFocus: () => {
      opener.current ??= focusedElement()
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault()
      const target = opener.current
      opener.current = null
      if (tryFocus(target)) return
      if (tryFocus(fallback?.())) return
      tryFocus(pageHeading())
    },
  }
}

/** Lo que un Sheet sin Trigger recibe de useReturnFocus. */
export type ReturnFocusHandlers = Pick<
  ReturnType<typeof useReturnFocus>,
  'onOpenAutoFocus' | 'onCloseAutoFocus'
>
