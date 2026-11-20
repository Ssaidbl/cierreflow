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
export function subtitleTrack(
  windows: Pick<SceneWindow, 'key' | 'seconds' | 'marks'>[],
  subtitulos: Record<string, string>,
): { text: string; from: number; to: number }[]
export function zoomExpressions(
  zooms: DemoZoom[],
  seconds: number,
): { z: string; x: string; y: string }
export function frameList(timeline: Pick<DemoTimeline, 'frames' | 'endAt'>): string
