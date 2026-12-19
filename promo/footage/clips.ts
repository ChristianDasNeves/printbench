/**
 * The interaction clips the reels cut to. Each one is a short take of the real
 * app on the sample instance (scripts/screenshots/seed.ts), so the library,
 * names and dates match the docs screenshots.
 *
 * To add one: give it a name, a viewport, where it starts and what happens.
 * `mark` records where something is, so a reel can point its camera at it by
 * name instead of at pixel coordinates that break when the layout moves.
 */
import type { Page } from '@playwright/test'
import type { Recorder } from './recorder'

export interface Clip {
  name: string
  /** CSS pixels. The reel crops and zooms, so wider than the phone frame is fine. */
  viewport: { width: number; height: number }
  /** Device pixel ratio. 2 keeps text sharp when the reel zooms in. */
  scale?: number
  /** A phone: touch events, mobile layout, and the reel draws a fingertip. */
  mobile?: boolean
  url: (models: Record<string, string>) => string
  /** Runs before the first frame, with the clock still. */
  prepare?: (page: Page, rec: Recorder) => Promise<void>
  script: (rec: Recorder, page: Page) => Promise<void>
}

const modelUrl = (models: Record<string, string>, name: string) => {
  const url = models[name]
  if (!url) throw new Error(`The sample instance has no model called ${name}`)
  return url
}

export const clips: Clip[] = [
  {
    // ⌘K, type a few letters, pick the model.
    name: 'command-search',
    viewport: { width: 1280, height: 960 },
    url: () => '/',
    script: async (rec, page) => {
      const input = page.getByPlaceholder(/Search models/)
      // The dialog element itself has no box; the visible panel is the input's grandparent.
      const dialog = input.locator('xpath=../..')
      await rec.hold(0.5)
      await rec.press('ControlOrMeta+k')
      await rec.waitFor(input)
      await rec.mark('menu-empty', dialog)
      // The menu focuses its input on a timer the paused clock holds back.
      await input.focus()
      await rec.hold(0.3)
      await rec.type('gear', 5)
      const hit = page.getByRole('option', { name: /Fidget Gear Set/ })
      await rec.waitFor(hit)
      await rec.hold(0.5)
      await rec.mark('menu', dialog)
      await rec.mark('hit', hit)
      await rec.moveTo(hit, 0.9)
      await rec.hold(0.3)
      await rec.click(hit, { move: 0.1 })
      rec.hideCursor()
      await rec.waitFor(page.getByRole('heading', { name: 'Fidget Gear Set' }))
      await rec.hold(0.3)
      await rec.mark('model-heading', page.getByRole('heading', { name: 'Fidget Gear Set' }))
      await rec.hold(1.6)
    },
  },
  {
    // The 3D viewer, turned by hand.
    name: 'viewer-spin',
    viewport: { width: 1280, height: 960 },
    url: (models) => modelUrl(models, 'Torus Knot Pendant'),
    prepare: async (page, rec) => {
      await page.getByRole('button', { name: '3D model', exact: true }).first().click()
      await rec.waitFor(page.getByText(/triangles$/), { record: false })
      // Let the mesh arrive and the damping settle before the take starts.
      await page.clock.runFor(1500)
    },
    script: async (rec, page) => {
      const canvas = page.locator('canvas').first()
      await rec.mark('viewer', canvas)
      await rec.hold(0.4)
      await rec.drag(canvas, { dx: 320, dy: 40 }, 2.2)
      await rec.hold(0.5)
      await rec.drag({ x: 760, y: 420 }, { dx: -220, dy: -90 }, 1.6)
      rec.hideCursor()
      await rec.hold(1.2)
    },
  },
  {
    // The library grid, browsed: what a folder of files turns into.
    name: 'models-browse',
    viewport: { width: 1280, height: 960 },
    url: () => '/models',
    script: async (rec, page) => {
      await rec.hold(0.6)
      await rec.scroll(520, 2.4)
      await rec.hold(0.3)
      const card = page.getByRole('link', { name: /Torus Knot Pendant/ }).first()
      await rec.moveTo(card, 0.8)
      await rec.hold(0.6)
      await rec.mark('card', card)
      await rec.click(card, { move: 0.1 })
      rec.hideCursor()
      await rec.waitFor(page.getByRole('heading', { name: 'Torus Knot Pendant' }))
      await rec.hold(1.5)
    },
  },
  {
    // A multi-file model: flick between its parts, then open one in 3D.
    name: 'gallery-switch',
    viewport: { width: 1280, height: 960 },
    url: (models) => modelUrl(models, 'Fidget Gear Set'),
    script: async (rec, page) => {
      await rec.hold(0.5)
      await rec.mark('preview', page.getByRole('button', { name: '3D model', exact: true }))
      await rec.click(page.getByText('gear_16t.stl').last(), { move: 0.8 })
      await rec.hold(0.7)
      await rec.click(page.getByText('gear_12t.stl').last(), { move: 0.5 })
      await rec.hold(0.7)
      await rec.click(page.getByRole('button', { name: '3D model', exact: true }).first(), {
        move: 0.7,
      })
      await rec.waitFor(page.getByText(/triangles$/))
      rec.hideCursor()
      await rec.hold(1.5)
    },
  },
  {
    // Requests typed the way people ask for them, turned into queue entries.
    name: 'queue-add',
    viewport: { width: 1280, height: 960 },
    url: () => '/queue',
    script: async (rec, page) => {
      await rec.hold(0.6)
      await rec.mark('queue', page.locator('main'))
      await rec.click(page.getByRole('button', { name: 'Add requests' }).first(), { move: 0.8 })
      const box = page.getByRole('textbox', { name: 'What needs printing' })
      await rec.waitFor(box)
      await box.focus()
      rec.hideCursor()
      await rec.mark('form', box)
      await rec.type(
        'Bud Vase x2\n- cable clips x4\n3x heart keychain\nsomething to hold the pens',
        16,
      )
      await rec.waitFor(page.getByText(/requests will be added/))
      await rec.mark('preview', page.getByText(/requests will be added/))
      await rec.hold(2)
    },
  },
  {
    // Point PrintBench at folders you already have.
    name: 'add-library',
    viewport: { width: 1280, height: 960 },
    url: () => '/admin/libraries/new',
    script: async (rec, page) => {
      await rec.hold(0.6)
      await rec.mark('kinds', page.locator('main'))
      await rec.click(page.getByRole('button', { name: /^Files I already have/ }).first(), {
        move: 0.8,
      })
      await rec.hold(0.4)
      await rec.click(page.getByRole('button', { name: /^On this server/ }).first(), { move: 0.6 })
      await rec.waitFor(page.getByText('Tabletop').first())
      await rec.hold(0.5)
      await rec.click(page.getByRole('button', { name: 'Choose this folder' }).first(), {
        move: 0.7,
      })
      await rec.hold(0.3)
      await rec.click(page.getByRole('button', { name: 'Preview what will be indexed' }).first(), {
        move: 0.6,
      })
      await rec.waitFor(page.getByText(/sample of what would be created/i))
      rec.hideCursor()
      await rec.hold(0.4)
      await rec.scrollTo(page.getByText(/sample of what would be created/i), 1.2, 0.15)
      await rec.hold(1.5)
    },
  },
  {
    // Every print logged, and the failures with what went wrong.
    name: 'prints-failures',
    viewport: { width: 1280, height: 960 },
    url: () => '/prints',
    script: async (rec, page) => {
      await rec.hold(0.6)
      await rec.mark('list', page.locator('main'))
      await rec.scroll(300, 1.5)
      await rec.hold(0.3)
      await rec.scroll(-300, 0.8)
      await rec.click(page.getByRole('link', { name: 'Failures', exact: true }), { move: 0.8 })
      rec.hideCursor()
      await rec.hold(2.2)
    },
  },
  {
    // Collections inside collections.
    name: 'collections-browse',
    viewport: { width: 1280, height: 960 },
    url: () => '/collections',
    script: async (rec, page) => {
      await rec.hold(0.6)
      await rec.mark('grid', page.locator('main'))
      const tabletop = page.getByRole('link', { name: /Tabletop gaming/ }).first()
      await rec.click(tabletop, { move: 0.9 })
      rec.hideCursor()
      await rec.waitFor(page.getByRole('heading', { name: 'Tabletop gaming' }))
      await rec.hold(0.4)
      await rec.mark('detail', page.locator('main'))
      await rec.scroll(260, 1.4)
      await rec.hold(1.4)
    },
  },
  {
    // The same library on a phone.
    name: 'mobile-browse',
    viewport: { width: 390, height: 844 },
    scale: 3,
    mobile: true,
    url: () => '/models',
    script: async (rec, page) => {
      await rec.hold(0.6)
      await rec.scroll(700, 2.2)
      await rec.hold(0.3)
      const card = page.getByRole('link', { name: /Spiral Vase/ }).first()
      await rec.scrollTo(card, 0.9, 0.45)
      await rec.hold(0.2)
      await rec.click(card, { move: 0.4 })
      rec.hideCursor()
      await rec.waitFor(page.getByRole('heading', { name: 'Spiral Vase' }))
      await rec.hold(0.5)
      await rec.scroll(380, 1.4)
      await rec.hold(1.2)
    },
  },
  {
    // The spool list, then the low one and what it was used for.
    name: 'filament-spools',
    viewport: { width: 1280, height: 960 },
    url: () => '/filaments',
    script: async (rec, page) => {
      await rec.hold(0.6)
      const low = page.getByRole('link', { name: /Shelf B2/ }).first()
      await rec.mark('spools', page.getByRole('link', { name: /Shelf A1/ }).first())
      await rec.mark('low', low)
      await rec.moveTo(low, 1.2)
      await rec.hold(0.8)
      await rec.click(low, { move: 0.1 })
      rec.hideCursor()
      await rec.waitFor(page.getByText(/Prints using this spool/))
      await rec.hold(0.5)
      await rec.mark('remaining', page.getByText(/g remaining/).first())
      await rec.scrollTo(page.getByText(/Prints using this spool/), 1.4, 0.2)
      await rec.mark('usage', page.getByText(/Prints using this spool/))
      await rec.hold(1.6)
    },
  },
  {
    // A printer partway through a job, on the dashboard.
    name: 'dashboard-printer',
    viewport: { width: 1280, height: 960 },
    url: () => '/',
    script: async (rec, page) => {
      await rec.hold(0.4)
      await rec.mark('printer', page.getByLabel('Print progress on Workshop printer'))
      await rec.mark('name', page.getByText('Workshop printer').first())
      await rec.hold(2.2)
      await rec.scrollTo(page.getByText(/^Latest prints$/).first(), 1.8, 0.25)
      await rec.mark('latest', page.getByText(/^Latest prints$/).first())
      await rec.hold(1.6)
    },
  },
  {
    // Spools on a phone.
    name: 'mobile-filament',
    viewport: { width: 390, height: 844 },
    scale: 3,
    mobile: true,
    url: () => '/filaments',
    script: async (rec) => {
      await rec.hold(0.8)
      await rec.scroll(520, 2.6)
      await rec.hold(1.2)
    },
  },
]
