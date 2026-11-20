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
