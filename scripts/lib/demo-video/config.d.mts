export class DemoConfigError extends Error {}

export const TEMPLATE_VARIABLES: string[]
export const FOLLOW_UPS: ['vencido', 'programado', 'sin']
export const CLOSED_STAGES: string[]
export const DEFAULT_SUBTITLES: Record<SceneSubtitle, string>
export const MAX_WORDS_PER_LINE: number
export const EXTRA_CONTACT_NAMES: string[]

export type SceneSubtitle =
  'inicio' | 'tablero' | 'agregar' | 'seguimientos' | 'whatsapp' | 'ventas'
export type FollowUp = 'vencido' | 'programado' | 'sin'

export interface DemoOpportunity {
  cliente: string
  servicio: string
  vehiculo: string
  titulo: string
  valor: number
  etapa: string
  seguimiento: FollowUp
  telefono: string
}

export interface DemoConfig {
  slug: string
  taller: string
  giro: string
  sector: string
  usuario: string
  oportunidades: DemoOpportunity[]
  nuevoCliente: { nombre: string; telefono: string; servicio: string; valor: number }
  plantilla: { nombre: string; texto: string }
  cierre: string
  subtitulos: Record<SceneSubtitle, string>
  copiarA: string | null
  extras: { nombre: string; telefono: string }[]
}

export function fictionalPhone(index: number): string
export function digitsOnlyPhone(value: unknown): string
export function isFictionalPhone(value: unknown): boolean
export function splitSubtitle(text: string, maxWords?: number): string[]
export function slugFromPath(path: string): string
export function parseDemoConfig(raw: unknown, slug: string): DemoConfig
export function loadDemoConfig(path: string): DemoConfig
