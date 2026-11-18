import { useId, type CSSProperties } from 'react'

import inicio from '@/assets/landscapes/inicio.webp'
import login from '@/assets/landscapes/login.webp'
import manifest from '@/assets/landscapes/manifest.json'
import onboarding from '@/assets/landscapes/onboarding.webp'
import sinAcceso from '@/assets/landscapes/sin-acceso.webp'
import vacioClientes from '@/assets/landscapes/vacio-clientes.webp'
import vacioOportunidades from '@/assets/landscapes/vacio-oportunidades.webp'
import vacioTareas from '@/assets/landscapes/vacio-tareas.webp'
import { cn } from '@/lib/utils'

// Paisajes en pixel art generados por `pnpm pixelate` (scripts/pixelate-landscapes.mjs). Son decorativos:
// alt vacío y nunca detrás de tablas, tableros ni formularios.

export type SceneName = keyof typeof manifest

const SOURCES: Record<SceneName, string> = {
  login,
  onboarding,
  inicio,
  'vacio-clientes': vacioClientes,
  'vacio-oportunidades': vacioOportunidades,
  'vacio-tareas': vacioTareas,
  'sin-acceso': sinAcceso,
}

/**
 * Paisaje que llena su contenedor (object-fit: cover), recortado alrededor del punto focal de la escena
 * (manifest.json: `focus`, y `focusLg` desde 1024 px), para que siempre se vea lo principal.
 */
export function Landscape({
  scene,
  className,
  eager = false,
}: {
  scene: SceneName
  className?: string
  /** Solo para el paisaje que se ve al cargar la pantalla; los demás se cargan al acercarse. */
  eager?: boolean
}) {
  const { width, height, focus, focusLg } = manifest[scene]
  return (
    <img
      src={SOURCES[scene]}
      alt=""
      width={width}
      height={height}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      draggable={false}
      data-scene={scene}
      className={cn(
        'pixelated pointer-events-none size-full object-cover object-(--scene-focus) select-none lg:object-(--scene-focus-lg)',
        className,
      )}
      style={
        {
          '--scene-focus': `${focus[0] ?? 50}% ${focus[1] ?? 50}%`,
          '--scene-focus-lg': `${focusLg[0] ?? 50}% ${focusLg[1] ?? 50}%`,
        } as CSSProperties
      }
    />
  )
}

/**
 * Ilustración recortada (fondo transparente) a un múltiplo entero de su cuadrícula, para que cada pixel
 * mida lo mismo: `zoom` pixeles de pantalla por pixel del dibujo.
 */
export function SceneSprite({
  scene,
  zoom = 2,
  className,
}: {
  scene: SceneName
  zoom?: number
  className?: string
}) {
  const [gridWidth = 0, gridHeight = 0] = manifest[scene].grid
  return (
    <img
      src={SOURCES[scene]}
      alt=""
      width={gridWidth * zoom}
      height={gridHeight * zoom}
      loading="lazy"
      decoding="async"
      draggable={false}
      data-scene={scene}
      className={cn('pixelated pointer-events-none h-auto max-w-full select-none', className)}
    />
  )
}

// Perfil del borde "rasgado": cuántas celdas del fondo entran en el paisaje en cada columna. Diseñado a mano
// para que no se note la repetición (32 columnas); DEBRIS son celdas sueltas un poco más adentro.
const PROFILE = [
  1, 1, 2, 1, 0, 0, 1, 2, 3, 2, 1, 1, 0, 1, 1, 2, 2, 1, 0, 0, 0, 1, 2, 1, 1, 0, 1, 3, 2, 2, 1, 0,
]
const DEBRIS = [3, 9, 16, 22, 27]
const DEPTH = Math.max(...PROFILE) + 3

function edgePath(cell: number) {
  const rects: string[] = []
  const rect = (x: number, y: number, h: number) => `M${x} ${y}h${cell}v${h}h-${cell}z`
  PROFILE.forEach((depth, column) => {
    const h = (depth + 1) * cell
    rects.push(rect(column * cell, DEPTH * cell - h, h))
  })
  for (const column of DEBRIS) {
    const depth = PROFILE[column] ?? 0
    rects.push(rect(column * cell, (DEPTH - depth - 3) * cell, cell))
  }
  return rects.join('')
}

/**
 * Borde de pixeles "rasgado" entre un paisaje y el fondo. Se coloca dentro del contenedor del paisaje
 * (position: relative) en el lado indicado y se pinta con el color del texto (`text-background` por
 * defecto), que debe ser el de la superficie que sigue.
 */
export function PixelEdge({
  side,
  cell = 6,
  className,
}: {
  side: 'top' | 'bottom' | 'left' | 'right'
  /** Tamaño de cada pixel del borde, en pixeles de pantalla. */
  cell?: number
  className?: string
}) {
  const id = `edge-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const vertical = side === 'left' || side === 'right'
  const tile = PROFILE.length * cell
  const depth = DEPTH * cell
  const style: CSSProperties = vertical ? { width: depth } : { height: depth }
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      style={style}
      className={cn(
        'pointer-events-none absolute text-background',
        side === 'bottom' && 'inset-x-0 bottom-0 w-full',
        side === 'top' && 'inset-x-0 top-0 w-full -scale-y-100',
        side === 'left' && 'inset-y-0 left-0 h-full',
        side === 'right' && 'inset-y-0 right-0 h-full -scale-x-100',
        className,
      )}
    >
      <defs>
        <pattern
          id={id}
          patternUnits="userSpaceOnUse"
          width={tile}
          height={depth}
          // En vertical, el mismo dibujo girado 90°: la parte sólida queda pegada al lado izquierdo del SVG.
          patternTransform={vertical ? `translate(${depth} 0) rotate(90)` : undefined}
        >
          <path d={edgePath(cell)} fill="currentColor" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  )
}
