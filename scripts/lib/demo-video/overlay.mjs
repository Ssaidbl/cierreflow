/* global document, window, requestAnimationFrame */
// Código que corre DENTRO de la página grabada (addInitScript): el círculo del toque, el dedo que desliza el
// tablero y el aro que resalta un botón. Todo vive en una capa propia, encima de la app, que no recibe clics.
// También oculta los avisos emergentes (toasts) y las barras de desplazamiento, y agrega la fuente de emojis.
//
// El screencast de Chromium solo manda un cuadro cuando el hilo principal pinta algo: las animaciones CSS que
// corren en el compositor (opacidad, transform) no siempre llegan. Por eso las animaciones de esta capa se hacen
// cuadro a cuadro con requestAnimationFrame, y un "latido" invisible (1 px casi transparente) fuerza ~30 cuadros
// por segundo para que también se graben las animaciones propias de la app.
export const DEMO_STYLE = `
  [data-sonner-toaster] { display: none !important; }
  * { scrollbar-width: none !important; }
  *::-webkit-scrollbar { display: none !important; }
  #__demo-layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; }
  #__demo-beat { position: fixed; left: 0; top: 0; width: 1px; height: 1px; }
  .__demo-dot { position: fixed; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 9999px;
    background: rgba(35, 137, 219, 0.28); border: 2px solid rgba(255, 255, 255, 0.95);
    box-shadow: 0 0 0 1px rgba(10, 98, 171, 0.35), 0 4px 14px rgba(0, 0, 0, 0.18); }
  .__demo-ring { position: fixed; border: 3px solid #2389db; border-radius: 12px; }
`

/**
 * Emojis: Linux (WSL) no trae fuente de emojis y el 👋 de la plantilla saldría como un cuadro. Se agrega una cara
 * más a la familia "Geist Variable" de la app, solo para el rango de emojis, sin tocar el CSS de la app.
 */
export function emojiFontStyle(url) {
  return `
  @font-face { font-family: 'Geist Variable'; src: url('${url}'); font-weight: 100 900; font-style: normal;
    unicode-range: U+200D, U+2190-21FF, U+2300-23FF, U+2460-27BF, U+2900-297F, U+2B00-2BFF, U+3030, U+303D,
      U+FE0F, U+1F000-1FAFF; }
  `
}

/** Se inyecta con addInitScript; `css` es DEMO_STYLE más la fuente de emojis. */
export function installDemoOverlay(css) {
  const layer = () => {
    let el = document.getElementById('__demo-layer')
    if (!el) {
      el = document.createElement('div')
      el.id = '__demo-layer'
      document.documentElement.append(el)
    }
    return el
  }
  const addStyle = () => {
    if (document.getElementById('__demo-style')) return
    const style = document.createElement('style')
    style.id = '__demo-style'
    style.textContent = css
    document.documentElement.append(style)
  }
  if (document.documentElement) addStyle()
  else document.addEventListener('DOMContentLoaded', addStyle)

  /** Corre `step(p)` de 0 a 1 en `ms` milisegundos, un cuadro a la vez. */
  const animate = (ms, step) =>
    new Promise((resolve) => {
      const start = performance.now()
      const tick = (now) => {
        const p = Math.max(0, Math.min(1, (now - start) / ms))
        step(p)
        if (p < 1) requestAnimationFrame(tick)
        else resolve()
      }
      requestAnimationFrame(tick)
    })
  const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2)
  const dot = (x, y) => {
    const el = document.createElement('div')
    el.className = '__demo-dot'
    el.style.left = `${x}px`
    el.style.top = `${y}px`
    layer().append(el)
    return el
  }

  // Latido: un píxel que cambia de tono cada dos cuadros (~30 por segundo).
  let beat = 0
  const pulse = () => {
    if (document.body) {
      let px = document.getElementById('__demo-beat')
      if (!px) {
        px = document.createElement('div')
        px.id = '__demo-beat'
        layer().append(px)
      }
      beat += 1
      if (beat % 2 === 0)
        px.style.background = beat % 4 === 0 ? 'rgba(0,0,0,0.004)' : 'rgba(0,0,0,0.008)'
    }
    requestAnimationFrame(pulse)
  }
  requestAnimationFrame(pulse)

  window.addEventListener(
    'pointerdown',
    (event) => {
      // Para el "pop": la grabación anota la hora de cada toque (record.mjs expone __demoEvent).
      void window.__demoEvent?.('tap', Date.now())
      const el = dot(event.clientX, event.clientY)
      void animate(650, (p) => {
        el.style.transform = `scale(${0.55 + 0.7 * p})`
        el.style.opacity = String(p < 0.6 ? 0.95 : 0.95 * (1 - (p - 0.6) / 0.4))
      }).then(() => el.remove())
    },
    true,
  )
  // Para las teclitas de "Agregar rápido".
  window.addEventListener('keydown', () => void window.__demoEvent?.('key', Date.now()), true)

  window.__demo = {
    /** Desliza un contenedor horizontal hasta `left` con un dedo visible. Respeta el snap al terminar. */
    async swipe(selector, left, ms) {
      const scroller = document.querySelector(selector)
      if (!scroller) return false
      const snapped = [scroller, ...scroller.querySelectorAll('*')].map((el) => [
        el,
        el.style.scrollSnapType,
      ])
      for (const [el] of snapped) el.style.scrollSnapType = 'none'
      const from = scroller.scrollLeft
      const to = Math.max(0, Math.min(left, scroller.scrollWidth - scroller.clientWidth))
      const rect = scroller.getBoundingClientRect()
      const y = rect.top + Math.min(rect.height * 0.35, 220)
      const x0 = Math.min(window.innerWidth - 60, rect.left + rect.width * 0.8)
      const travel = Math.min(Math.abs(to - from), window.innerWidth * 0.55) * Math.sign(to - from)
      const finger = dot(x0, y)
      await animate(180, (p) => (finger.style.opacity = String(p)))
      await animate(ms, (p) => {
        const e = easeInOut(p)
        scroller.scrollLeft = from + (to - from) * e
        finger.style.left = `${x0 - travel * e}px`
      })
      await animate(220, (p) => (finger.style.opacity = String(1 - p)))
      finger.remove()
      for (const [el, value] of snapped) el.style.scrollSnapType = value
      return true
    },
    /** Aro que pulsa alrededor de un elemento (no lo toca) durante `ms`. */
    highlight(element, ms) {
      const rect = element.getBoundingClientRect()
      const ring = document.createElement('div')
      ring.className = '__demo-ring'
      const pad = 6
      ring.style.left = `${rect.left - pad}px`
      ring.style.top = `${rect.top - pad}px`
      ring.style.width = `${rect.width + pad * 2}px`
      ring.style.height = `${rect.height + pad * 2}px`
      layer().append(ring)
      void animate(ms, (p) => {
        const wave = (p * ms) / 1200
        const phase = wave - Math.floor(wave)
        ring.style.boxShadow = `0 0 0 ${(phase * 12).toFixed(1)}px rgba(35, 137, 219, ${(0.55 * (1 - phase)).toFixed(3)})`
      })
      return true
    },
  }
}
