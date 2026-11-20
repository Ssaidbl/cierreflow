export interface DemoZoom {
  from: number
  to: number
  scale: number
  x: number
  y: number
}

export interface RecordedScene {
  key: string
  seconds: number
  start: number
  end: number
  zooms: DemoZoom[]
  marks: Record<string, number>
}

export interface DemoTimeline {
  frames: { file: string; at: number }[]
  scenes: RecordedScene[]
  /** Toques, teclas, "ding" y monedas, con la hora (ms) en que ocurrieron. */
  events?: { type: 'tap' | 'key' | 'ding' | 'coin'; at: number }[]
  endAt: number
  frameSize: { width: number; height: number }
  viewport: { width: number; height: number }
}

export interface SceneWindow {
  key: string
  start: number
  end: number
  seconds: number
  zooms: DemoZoom[]
  marks: Record<string, number>
}

export function sceneWindows(timeline: Pick<DemoTimeline, 'frames' | 'scenes'>): SceneWindow[]
export const SCENE_FADE: number
export const COVER_SECONDS: number
export const CLOSING_SECONDS: number
export const PROBLEM_SECONDS: number
export const QUOTE_CLOSING_SECONDS: number
export const PROBLEM_STEPS: number[]
export const COVER_PROBLEM_STEPS: number[]
export const COVER_PROBLEM_SECONDS: number
export const INTRO_FADE: number
export const PROBLEM_XFADE: number

export type SoundEvent = { type: 'pop' | 'key' | 'ding' | 'coin' | 'whoosh'; t: number }
/** Imagen fija de la escena inicial; menos la primera, entra con un fundido de `fade` s centrado en `at`. */
export interface IntroStep {
  card: 'cover' | 'problem'
  /** Paso del chat del problema (0 a 2). */
  index?: number
  at?: number
  fade?: number
  transition?: string
}
export interface StoryLayout {
  intro: number
  closing: number
  introSteps: IntroStep[]
  introEvents: SoundEvent[]
  cut: string
  sceneCut: string
}
export function storyLayout(config: { historia: string; portada?: boolean }): StoryLayout
export function introClips(
  layout: Pick<StoryLayout, 'intro' | 'introSteps'>,
): (IntroStep & { offset: number; length: number })[]
export function sceneOffsets(windows: Pick<SceneWindow, 'seconds'>[], fade?: number): number[]
export function scenesDuration(windows: Pick<SceneWindow, 'seconds'>[], fade?: number): number
export function subtitleTrack(
  windows: Pick<SceneWindow, 'key' | 'seconds' | 'marks'>[],
  subtitulos: Record<string, string>,
  fade?: number,
): { text: string; from: number; to: number }[]
export function zoomExpressions(
  zooms: DemoZoom[],
  seconds: number,
): { z: string; x: string; y: string }
export function soundEvents(
  timeline: Pick<DemoTimeline, 'scenes' | 'events'>,
  options: {
    mainStart: number
    closingStart: number
    fade?: number
    /** Efectos de la escena inicial (antes de la primera escena grabada), en segundos del video. */
    intro?: { type: 'pop' | 'key' | 'ding' | 'coin' | 'whoosh'; t: number }[]
  },
): { type: 'pop' | 'key' | 'ding' | 'coin' | 'whoosh'; t: number }[]
export function frameList(timeline: Pick<DemoTimeline, 'frames' | 'endAt'>): string
