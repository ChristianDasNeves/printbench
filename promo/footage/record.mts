/**
 * Records the interaction clips in clips.ts from a freshly seeded sample instance.
 *
 *   npm run build -w @pb/web
 *   DATABASE_URL=<empty, migrated database> npm run promo:footage [-- <clip> ...]
 *
 * Frames and clip.json land in promo/footage/out/<clip>/ (gitignored): they are
 * regenerated from the seed, not edited by hand.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NOW } from '../../scripts/screenshots/seed'
import { origin, startSampleInstance } from '../../scripts/screenshots/instance'
import { clips } from './clips'
import { Recorder } from './recorder'

const here = path.dirname(fileURLToPath(import.meta.url))
const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('-'))
const unknown = wanted.filter((name) => !clips.some((clip) => clip.name === name))
if (unknown.length > 0) {
  throw new Error(
    `No clip called ${unknown.join(', ')}. Known: ${clips.map((c) => c.name).join(', ')}`,
  )
}
const todo = wanted.length > 0 ? clips.filter((clip) => wanted.includes(clip.name)) : clips

// Notices from setting the instance up, and scrollbars, are not part of any take.
const quiet = `
  [aria-label="Background activity"] { display: none !important }
  ::-webkit-scrollbar { display: none }
  * { scrollbar-width: none }`

const instance = await startSampleInstance()
const failed: string[] = []
try {
  for (const clip of todo) {
    const scale = clip.scale ?? 2
    const context = await instance.browser.newContext({
      baseURL: origin,
      viewport: clip.viewport,
      deviceScaleFactor: scale,
      locale: 'en-GB',
      timezoneId: 'UTC',
      colorScheme: 'light',
      storageState: instance.storageState,
      isMobile: clip.mobile ?? false,
      hasTouch: clip.mobile ?? false,
    })
    await context.addInitScript((css) => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style')
        style.textContent = css
        document.head.append(style)
      })
    }, quiet)
    const page = await context.newPage()
    page.setDefaultTimeout(20_000)
    try {
      await page.clock.install({ time: NOW })
      const rec = new Recorder(
        page,
        path.join(here, 'out', clip.name),
        clip.viewport,
        scale,
        clip.mobile,
      )
      await page.goto(clip.url(instance.models))
      await page.waitForLoadState('networkidle')
      await page.evaluate(() => document.fonts.ready)
      await clip.prepare?.(page, rec)
      await rec.start()
      await clip.script(rec, page)
      const meta = await rec.finish(clip.name)
      console.log(`recorded ${clip.name}: ${meta.frames} frames`)
    } catch (error) {
      failed.push(clip.name)
      console.error(`FAILED ${clip.name}: ${String(error).split('\n').slice(0, 4).join(' ')}`)
    } finally {
      await context.close()
    }
  }
  if (failed.length > 0) throw new Error(`Could not record: ${failed.join(', ')}`)
} finally {
  await instance.close()
}
