import { expect, test, type Page } from '@playwright/test'
import sharp from 'sharp'

import { signIn } from './support/helpers'

// Sistema de diseño (docs/DESIGN.md): el texto que va sobre un paisaje debe cumplir WCAG AA (4.5:1) contra
// CADA pixel que tiene detrás, y los paisajes son decorativos y se ven pixelados.

type TextBox = { x: number; y: number; width: number; height: number; color: string; text: string }

const luminance = ([r = 0, g = 0, b = 0]: (number | undefined)[]) => {
  const [lr = 0, lg = 0, lb = 0] = [r, g, b].map((value) => {
    const v = value / 255
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

// Corre en el navegador. Va como texto porque las pruebas E2E no cargan los tipos del DOM (support/helpers.ts).
const TEXT_BOXES = `(selector) => {
  const root = document.querySelector(selector)
  if (!root) throw new Error('No existe ' + selector)
  const out = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    const parent = node.parentElement
    if (!node.textContent.trim() || !parent) continue
    const style = getComputedStyle(parent)
    const range = document.createRange()
    range.selectNodeContents(node)
    for (const rect of range.getClientRects()) {
      if (rect.width === 0 || rect.height === 0) continue
      out.push({ x: rect.x, y: rect.y, width: rect.width, height: rect.height, color: style.color, text: node.textContent.trim() })
    }
  }
  return out
}`

const horizontalOverflow = (page: Page) =>
  page.evaluate<number>('document.documentElement.scrollWidth - window.innerWidth')

/** Peor contraste entre el texto de `selector` y el paisaje que tiene detrás (con el texto oculto). */
async function worstContrastOverScene(page: Page, selector: string) {
  await page.evaluate('document.fonts.ready.then(() => true)')
  // Sin esto se mediría contra el fondo si el paisaje todavía no se pinta (daría por bueno cualquier texto).
  await page.waitForFunction(
    `[...document.querySelectorAll('img[data-scene]')].every((img) => img.complete && img.naturalWidth > 0)`,
  )
  await page.evaluate(
    `Promise.all([...document.querySelectorAll('img[data-scene]')].map((img) => img.decode())).then(() => true)`,
  )
  const boxes = await page.evaluate<TextBox[]>(`(${TEXT_BOXES})(${JSON.stringify(selector)})`)
  expect(boxes.length).toBeGreaterThan(0)

  await page.addStyleTag({ content: `${selector} { visibility: hidden !important; }` })
  const shot = await page.screenshot()
  await page.addStyleTag({ content: `${selector} { visibility: visible !important; }` })
  const { data, info } = await sharp(shot).removeAlpha().raw().toBuffer({ resolveWithObject: true })

  let worst = { ratio: Infinity, text: '' }
  // "Cielo azul limpio": azul intenso, sin el blanco ni el celeste de las nubes ni los verdes y grises.
  let notSky = 0
  for (const box of boxes) {
    const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(box.color)
    expect(rgb, `color de "${box.text}"`).not.toBeNull()
    const textLuminance = luminance([Number(rgb?.[1]), Number(rgb?.[2]), Number(rgb?.[3])])
    const x0 = Math.max(0, Math.floor(box.x))
    const y0 = Math.max(0, Math.floor(box.y))
    const x1 = Math.min(info.width, Math.ceil(box.x + box.width))
    const y1 = Math.min(info.height, Math.ceil(box.y + box.height))
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * info.width + x) * info.channels
        const [r = 0, , b = 0] = [data[i], data[i + 1], data[i + 2]]
        const ratio = contrast(textLuminance, luminance([data[i], data[i + 1], data[i + 2]]))
        if (ratio < worst.ratio) worst = { ratio, text: box.text }
        if (!(b >= 200 && b - r >= 120)) notSky++
      }
    }
  }
  return { ...worst, notSky }
}

test.describe('login en escritorio: la frase va completa sobre cielo azul limpio', () => {
  for (const viewport of [
    { width: 1024, height: 768 },
    { width: 1280, height: 720 },
    { width: 1280, height: 800 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    test(`${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto('/login')
      await expect(page.getByTestId('scene-text').getByText(/^Tus clientes/)).toBeVisible()
      const result = await worstContrastOverScene(page, '[data-testid="scene-text"]')
      expect(result.notSky, 'pixeles detrás del texto que no son cielo azul').toBe(0)
      expect(result.ratio).toBeGreaterThanOrEqual(4.5)
    })
  }
})

async function expectDecorativeScenes(page: Page) {
  const scenes = page.locator('img[data-scene]')
  await expect(scenes.first()).toBeVisible()
  for (const scene of await scenes.all()) {
    await expect(scene).toHaveAttribute('alt', '')
    await expect(scene).toHaveCSS('image-rendering', 'pixelated')
  }
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 390, height: 844 },
]) {
  test.describe(`${viewport.width} px`, () => {
    test.use({ viewport })

    for (const path of ['/login', '/registro']) {
      test(`${path}: el texto sobre el paisaje tiene contraste AA y no hay desborde`, async ({
        page,
      }) => {
        await page.goto(path)
        await expectDecorativeScenes(page)
        const worst = await worstContrastOverScene(page, '[data-testid="scene-text"]')
        expect(worst.ratio, `peor contraste en "${worst.text}"`).toBeGreaterThanOrEqual(4.5)
        expect(await horizontalOverflow(page)).toBe(0)
      })
    }

    test('crear tu negocio: el texto sobre el paisaje tiene contraste AA', async ({ page }) => {
      await signIn(page, 'member.a@example.com')
      await page.goto('/app/nuevo')
      await expect(page.getByRole('heading', { name: 'Crea tu negocio' })).toBeVisible()
      await expectDecorativeScenes(page)
      const worst = await worstContrastOverScene(page, '[data-testid="scene-text"]')
      expect(worst.ratio, `peor contraste en "${worst.text}"`).toBeGreaterThanOrEqual(4.5)
      expect(await horizontalOverflow(page)).toBe(0)
    })
  })
}
