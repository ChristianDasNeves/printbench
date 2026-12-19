// Renders index.html frame by frame (deterministic, not real-time) and encodes it to WebM (VP9)
// with Playwright's bundled ffmpeg. Usage: node render.mjs [out.webm] [--stills]
import { spawn } from 'node:child_process'
import { readdirSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../..')
const { chromium } = await import(pathToFileURL(join(repo, 'node_modules/playwright/index.mjs')))

const FPS = 30
const out = resolve(
  process.argv[2] && !process.argv[2].startsWith('--')
    ? process.argv[2]
    : join(here, '../printbench-intro.webm'),
)
const stills = process.argv.includes('--stills')

const cache = join(homedir(), 'Library/Caches/ms-playwright')
const ffDir = readdirSync(cache).find((d) => d.startsWith('ffmpeg'))
const ffmpeg = process.env.FFMPEG ?? join(cache, ffDir, 'ffmpeg-mac')

const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: 1920, height: 1080 },
  deviceScaleFactor: 1,
})
await page.goto(pathToFileURL(join(here, 'index.html')).href)
await page.evaluate(() => window.ready)
const duration = await page.evaluate(() => window.DURATION)

if (stills) {
  const dir = join(here, 'stills')
  mkdirSync(dir, { recursive: true })
  for (const t of [0.6, 1.4, 3.0, 4.5, 8.0, 10.5, 15.5, 21, 26, 29.5, 31]) {
    await page.evaluate((t) => window.render(t), t)
    await page.screenshot({ path: join(dir, `t${t}.jpg`), type: 'jpeg', quality: 80 })
  }
  await browser.close()
  console.log('stills in', dir)
  process.exit(0)
}

// Playwright's ffmpeg build only reads image sequences through image2pipe on the pipe: protocol.
const enc = spawn(
  ffmpeg,
  [
    '-y',
    '-loglevel',
    'error',
    '-f',
    'image2pipe',
    '-c:v',
    'mjpeg',
    '-framerate',
    String(FPS),
    '-i',
    'pipe:0',
    '-c:v',
    'libvpx-vp9',
    '-b:v',
    '0',
    '-crf',
    '22',
    '-row-mt',
    '1',
    '-deadline',
    'good',
    '-cpu-used',
    '2',
    '-pix_fmt',
    'yuv420p',
    out,
  ],
  { stdio: ['pipe', 'inherit', 'inherit'] },
)
const done = new Promise((res, rej) =>
  enc.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))),
)

const frames = Math.round(duration * FPS)
for (let f = 0; f < frames; f++) {
  await page.evaluate((t) => window.render(t), f / FPS)
  const buf = await page.screenshot({ type: 'jpeg', quality: 95 })
  if (!enc.stdin.write(buf)) await new Promise((r) => enc.stdin.once('drain', r))
  if (f % 150 === 0) console.log(`frame ${f}/${frames}`)
}
enc.stdin.end()
await done
await browser.close()
console.log('wrote', out)
