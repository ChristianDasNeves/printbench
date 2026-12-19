/// <reference lib="dom" />
/**
 * Records a clip of the real app one frame at a time.
 *
 * The page runs on Playwright's fake clock and only moves forward when a frame is
 * taken, so timers, debounces and requestAnimationFrame (the 3D viewer) advance
 * exactly 1/FPS per frame however long the screenshot took. That keeps a clip
 * smooth and the same on every run, which a real-time screen recording is not.
 *
 * The browser draws no pointer in a screenshot, so the recorder writes where the
 * pointer was on every frame to clip.json and the reel draws it.
 */
import { mkdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Locator, Page, Request } from '@playwright/test'

export const FPS = 30

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

type Target = Locator | { x: number; y: number }

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export class Recorder {
  private frames = 0
  private x: number
  private y: number
  private down = false
  private shown = false
  private readonly cursor: number[][] = []
  private readonly marks: Record<string, Box & { frame: number }> = {}
  private readonly events: { type: string; frame: number; [key: string]: unknown }[] = []
  private readonly pending = new Set<Request>()

  constructor(
    readonly page: Page,
    private readonly dir: string,
    private readonly viewport: { width: number; height: number },
    private readonly scale: number,
    private readonly touch = false,
  ) {
    this.x = viewport.width * 0.7
    this.y = viewport.height * 0.75
    // Server-sent events never finish, so they cannot hold a frame back.
    const tracked = (request: Request) => request.resourceType() !== 'eventsource'
    page.on('request', (request) => tracked(request) && this.pending.add(request))
    page.on('requestfinished', (request) => this.pending.delete(request))
    page.on('requestfailed', (request) => this.pending.delete(request))
  }

  async start() {
    await rm(this.dir, { recursive: true, force: true })
    await mkdir(path.join(this.dir, 'frames'), { recursive: true })
  }

  /** Lets in-flight requests land and React commit before a frame is taken. */
  private async settle() {
    const deadline = Date.now() + 3_000
    while (this.pending.size > 0 && Date.now() < deadline) await sleep(15)
    await sleep(25)
  }

  /** Advances the page one frame and photographs it. */
  async frame() {
    await this.page.clock.runFor(1000 / FPS)
    await this.settle()
    this.frames += 1
    await this.page.screenshot({
      path: path.join(this.dir, 'frames', `${String(this.frames).padStart(5, '0')}.jpg`),
      type: 'jpeg',
      quality: 90,
      animations: 'disabled',
      caret: 'hide',
    })
    this.cursor.push([round(this.x), round(this.y), this.down ? 1 : 0, this.shown ? 1 : 0])
  }

  async hold(seconds: number) {
    for (let i = 0; i < Math.round(seconds * FPS); i++) await this.frame()
  }

  /** Waits for something to appear, recording the wait (a spinner is part of the story). */
  async waitFor(locator: Locator, { record = true, max = 8 } = {}) {
    for (let i = 0; i < max * FPS; i++) {
      if (await locator.first().isVisible()) return
      if (record) await this.frame()
      else {
        await this.page.clock.runFor(1000 / FPS)
        await this.settle()
      }
    }
    throw new Error(`Never appeared: ${locator}`)
  }

  /** Remembers where something is, so a reel's camera can frame it by name. */
  async mark(name: string, locator: Locator) {
    const box = await locator.first().boundingBox()
    if (!box) throw new Error(`Cannot mark ${name}: ${locator} has no box`)
    this.marks[name] = { ...roundBox(box), frame: this.frames }
  }

  private async point(target: Target) {
    if (!('boundingBox' in target)) return target
    const box = await target.first().boundingBox()
    if (!box) throw new Error(`No box for ${target}`)
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }

  async moveTo(target: Target, seconds = 0.6) {
    const to = await this.point(target)
    const from = { x: this.x, y: this.y }
    this.shown = true
    const steps = Math.max(1, Math.round(seconds * FPS))
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps)
      // A slight arc reads as a hand, a straight line as a robot.
      const lift =
        Math.sin(k * Math.PI) * Math.min(60, Math.hypot(to.x - from.x, to.y - from.y) * 0.12)
      this.x = from.x + (to.x - from.x) * k
      this.y = from.y + (to.y - from.y) * k - lift
      await this.page.mouse.move(this.x, this.y)
      await this.frame()
    }
  }

  async click(target: Target, { move = 0.6 } = {}) {
    await this.moveTo(target, move)
    await this.page.mouse.down()
    this.down = true
    this.events.push({ type: 'click', frame: this.frames + 1, x: round(this.x), y: round(this.y) })
    await this.frame()
    await this.frame()
    await this.page.mouse.up()
    this.down = false
    await this.frame()
  }

  /** Types at a human pace: `cps` characters a second. */
  async type(text: string, cps = 8) {
    for (const char of text) {
      await this.page.keyboard.type(char)
      await this.hold(1 / cps)
    }
  }

  async press(key: string) {
    this.events.push({ type: 'key', key, frame: this.frames + 1 })
    await this.page.keyboard.press(key)
    await this.frame()
  }

  async drag(from: Target, to: { dx: number; dy: number }, seconds = 2) {
    await this.moveTo(from, 0.5)
    const start = { x: this.x, y: this.y }
    await this.page.mouse.down()
    this.down = true
    const steps = Math.round(seconds * FPS)
    for (let i = 1; i <= steps; i++) {
      const k = ease(i / steps)
      this.x = start.x + to.dx * k
      this.y = start.y + to.dy * k
      await this.page.mouse.move(this.x, this.y)
      await this.frame()
    }
    await this.page.mouse.up()
    this.down = false
  }

  /** Scrolls the page by `dy` CSS pixels, eased, as a wheel or a swipe would. */
  async scroll(dy: number, seconds = 1.2) {
    const steps = Math.max(1, Math.round(seconds * FPS))
    let done = 0
    for (let i = 1; i <= steps; i++) {
      const target = Math.round(dy * ease(i / steps))
      await this.page.mouse.wheel(0, target - done)
      done = target
      await this.frame()
    }
  }

  /** Scrolls until `locator` sits at `at` (0 top, 1 bottom) of the viewport. */
  async scrollTo(locator: Locator, seconds = 1.2, at = 0.4) {
    const box = await locator.first().boundingBox()
    if (!box) throw new Error(`No box for ${locator}`)
    await this.scroll(box.y + box.height / 2 - this.viewport.height * at, seconds)
  }

  hideCursor() {
    this.shown = false
  }

  async finish(name: string) {
    const meta = {
      name,
      fps: FPS,
      frames: this.frames,
      width: this.viewport.width,
      height: this.viewport.height,
      scale: this.scale,
      // Drawn as a fingertip rather than a pointer.
      touch: this.touch,
      // [x, y, pressed, visible] per frame, in CSS pixels of the viewport.
      cursor: this.cursor,
      marks: this.marks,
      events: this.events,
    }
    await writeFile(path.join(this.dir, 'clip.json'), JSON.stringify(meta))
    return meta
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const round = (n: number) => Math.round(n * 10) / 10
const roundBox = (b: Box) => ({
  x: round(b.x),
  y: round(b.y),
  width: round(b.width),
  height: round(b.height),
})
