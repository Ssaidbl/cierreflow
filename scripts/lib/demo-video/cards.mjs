/* global document */
// Imágenes fijas del video (1080×1920), dibujadas como HTML con Playwright: fondo, marco del celular, subtítulos,
// portada y cierre. Paisaje pixel art de src/assets/landscapes y la fuente Geist de la app.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

import { chromium } from '@playwright/test'

import { splitSubtitle } from './config.mjs'

export const CANVAS = { width: 1080, height: 1920 }
/** Ventana del celular dentro del lienzo (390×844 escalado ×1.733). */
export const PHONE = { x: 202, y: 380, width: 676, height: 1464 }
const BEZEL = 14
const RADIUS = 64
const require = createRequire(import.meta.url)

const dataUrl = (path, type) => `data:${type};base64,${readFileSync(path).toString('base64')}`
const landscape = (name) => dataUrl(join('src/assets/landscapes', `${name}.webp`), 'image/webp')
const escapeHtml = (text) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const lines = (text) => splitSubtitle(text).map(escapeHtml).join('<br>')

function page(body, extraCss = '') {
  const geist = dataUrl(
    require.resolve('@fontsource-variable/geist/files/geist-latin-wght-normal.woff2'),
    'font/woff2',
  )
  return `<!doctype html><html lang="es-MX"><head><meta charset="utf-8"><style>
    @font-face { font-family: 'Geist'; src: url(${geist}) format('woff2'); font-weight: 100 900; }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: ${CANVAS.width}px; height: ${CANVAS.height}px; background: transparent; overflow: hidden;
      font-family: 'Geist', sans-serif; -webkit-font-smoothing: antialiased; }
    .art { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; image-rendering: pixelated; }
    ${extraCss}
  </style></head><body>${body}</body></html>`
}

const backgroundHtml = () =>
  page(
    `<img class="art" src="${landscape('login')}" alt="">
     <div class="shade"></div><div class="shadow"></div>`,
    `.shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(20,19,17,.9) 0%,
       rgba(20,19,17,.55) 20%, rgba(20,19,17,.45) 60%, rgba(20,19,17,.7) 100%); }
     .shadow { position: absolute; left: ${PHONE.x - BEZEL}px; top: ${PHONE.y - BEZEL}px;
       width: ${PHONE.width + BEZEL * 2}px; height: ${PHONE.height + BEZEL * 2}px; border-radius: ${RADIUS}px;
       background: #1b1a18; box-shadow: 0 40px 90px rgba(0,0,0,.55), 0 0 0 2px rgba(255,255,255,.08); }`,
  )

const frameHtml = () =>
  page(
    `<div class="bezel"></div>`,
    `.bezel { position: absolute; left: ${PHONE.x - BEZEL}px; top: ${PHONE.y - BEZEL}px;
       width: ${PHONE.width + BEZEL * 2}px; height: ${PHONE.height + BEZEL * 2}px; border-radius: ${RADIUS}px;
       border: ${BEZEL}px solid #1b1a18; box-shadow: inset 0 0 0 1px rgba(255,255,255,.06); }`,
  )

/** Máscara de la pantalla: blanco = se ve, negro = se recorta (esquinas redondeadas). */
const maskHtml = () =>
  page(
    `<div class="screen"></div>`,
    `html, body { background: #000; }
     .screen { position: absolute; left: 0; top: 0; width: ${PHONE.width}px; height: ${PHONE.height}px;
       border-radius: ${RADIUS - BEZEL}px; background: #fff; }`,
  )

const subtitleHtml = (text) =>
  page(
    `<div class="band"><p class="text">${lines(text)}</p></div>`,
    `.band { position: absolute; left: 60px; right: 60px; top: 110px; height: 240px; display: flex;
       align-items: center; justify-content: center; }
     .text { color: #fff; font-size: 70px; font-weight: 720; line-height: 1.12; text-align: center;
       letter-spacing: -0.01em; text-shadow: 0 3px 14px rgba(0,0,0,.6); text-wrap: balance; }`,
  )

const coverHtml = (taller) =>
  page(
    `<img class="art" src="${landscape('login')}" alt="">
     <div class="shade"></div>
     <p class="brand">CierreFlow</p>
     <div class="title"><h1>Así se vería <span>${escapeHtml(taller)}</span> en CierreFlow</h1>
       <p class="note">Ejemplo con datos ficticios</p></div>`,
    `.shade { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(20,19,17,.55) 0%,
       rgba(20,19,17,.05) 30%, rgba(20,19,17,.25) 50%, rgba(20,19,17,.88) 100%); }
     .brand { position: absolute; top: 150px; left: 80px; color: #fff; font-size: 52px; font-weight: 700;
       letter-spacing: -0.02em; text-shadow: 0 2px 10px rgba(0,0,0,.4); }
     .title { position: absolute; left: 80px; right: 80px; bottom: 260px; }
     h1 { color: #fff; font-size: 104px; font-weight: 760; line-height: 1.04; letter-spacing: -0.03em;
       text-shadow: 0 4px 18px rgba(0,0,0,.45); text-wrap: balance; }
     h1 span { color: #9fd0f5; }
     .note { margin-top: 40px; color: rgba(255,255,255,.82); font-size: 36px; font-weight: 500; }`,
  )

const closingHtml = (cierre) =>
  page(
    `<img class="art top" src="${landscape('onboarding')}" alt="">
     <div class="panel"><p class="message">${lines(cierre)}</p>
       <p class="footer">CierreFlow · cierreflow.contacto@gmail.com</p></div>`,
    `body { background: #f5f4f0; }
     .top { height: 760px; bottom: auto; }
     .panel { position: absolute; left: 0; right: 0; top: 760px; bottom: 0; padding: 0 80px 80px;
       background: #f5f4f0; display: flex; flex-direction: column; justify-content: center; gap: 90px; }
     .message { color: #23221f; font-size: 84px; font-weight: 720; line-height: 1.1; letter-spacing: -0.025em;
       text-wrap: balance; }
     .footer { color: #0a62ab; font-size: 40px; font-weight: 600; }`,
  )

/** Dibuja todas las imágenes fijas en `dir` y devuelve sus rutas. */
export async function renderCards({ config, subtitles, dir }) {
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext({ viewport: CANVAS, deviceScaleFactor: 1 })
    const page_ = await context.newPage()
    const shot = async (name, html, transparent, clip) => {
      await page_.setContent(html, { waitUntil: 'load' })
      await page_.evaluate(() => document.fonts.ready)
      const path = join(dir, `${name}.png`)
      await page_.screenshot({ path, omitBackground: transparent, clip })
      return path
    }
    const cards = {
      background: await shot('fondo', backgroundHtml(), false),
      frame: await shot('marco', frameHtml(), true),
      mask: await shot('mascara', maskHtml(), false, {
        x: 0,
        y: 0,
        width: PHONE.width,
        height: PHONE.height,
      }),
      cover: await shot('portada', coverHtml(config.taller), false),
      closing: await shot('cierre', closingHtml(config.cierre), false),
      subtitles: [],
    }
    for (const [index, text] of subtitles.entries()) {
      cards.subtitles.push(await shot(`subtitulo-${index}`, subtitleHtml(text), true))
    }
    return cards
  } finally {
    await browser.close()
  }
}
