// Renders reels frame by frame (deterministic, not real time) and encodes them for
// TikTok, Instagram Reels, Facebook Reels and YouTube Shorts.
//
//   npm run promo -- <reel> [<reel> ...]   or   npm run promo -- --all
//     --stills   two stills per scene and a contact sheet, instead of the video
//     --at=6.4,7  stills at those times instead
//     --safe     draw the areas the platforms cover with their own buttons
//     --serve    serve the engine and print a URL to watch a reel in a browser
//
// Writes promo/out/<reel>/: <reel>.mp4 (with music), <reel>-no-music.mp4 (to add a
// trending sound in the app), <reel>-cover.jpg and <reel>-post.txt.
// Needs ffmpeg with libx264 on PATH (or FFMPEG=/path/to/ffmpeg).

import { spawn, execFileSync } from 'node:child_process'
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { compose } from './music.mjs'
import { timeline, plain } from './engine/core.js'

const FPS = 30
const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '..')
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const reelsDir = join(here, 'reels')
const known = readdirSync(reelsDir)
  .filter((f) => f.endsWith('.js'))
  .map((f) => f.slice(0, -3))
const ids = flag('all') ? known : args.filter((a) => !a.startsWith('--'))
if (!flag('serve') && ids.length === 0)
  throw new Error(`Name a reel (${known.join(', ')}) or pass --all`)
for (const id of ids)
  if (!known.includes(id)) throw new Error(`No reel called ${id}. Known: ${known.join(', ')}`)

// ---------------- a static server for the engine, footage and screenshots ----------------
// Module scripts and fetch() do not work from file://, so the page is served. Only
// promo/ and screenshots/ are reachable.
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname))
  const file = join(repo, path)
  if (
    !/^\/(promo|screenshots)\//.test(path) ||
    !file.startsWith(repo) ||
    !existsSync(file) ||
    statSync(file).isDirectory()
  ) {
    res.writeHead(404).end()
    return
  }
  res.writeHead(200, {
    'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
    'cache-control': 'no-store',
  })
  createReadStream(file).pipe(res)
})
await new Promise((ok) => server.listen(flag('serve') ? 4173 : 0, '127.0.0.1', ok))
const base = `http://127.0.0.1:${server.address().port}/promo/engine/reel.html`

if (flag('serve')) {
  console.log(
    `Watch a reel at ${base}?reel=${ids[0] ?? known[0]}  (add &safe, or &t=<seconds> to hold a moment)`,
  )
  await new Promise(() => {})
}

const ffmpeg = process.env.FFMPEG ?? 'ffmpeg'
try {
  execFileSync(ffmpeg, ['-hide_banner', '-version'], { stdio: 'ignore' })
} catch {
  throw new Error('ffmpeg with libx264 is needed: brew install ffmpeg (or set FFMPEG)')
}
const ff = (a) =>
  execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...a], { stdio: 'inherit' })

const browser = await chromium.launch()
try {
  for (const id of ids) await renderReel(id)
} finally {
  await browser.close()
  server.close()
}

async function renderReel(id) {
  const reel = (await import(pathToFileURL(join(reelsDir, `${id}.js`)).href)).default
  const out = join(here, 'out', id)
  mkdirSync(out, { recursive: true })
  const page = await browser.newPage({
    viewport: { width: 1080, height: 1920 },
    deviceScaleFactor: 1,
  })
  const errors = []
  page.on('pageerror', (e) => errors.push(e))
  await page.goto(`${base}?reel=${id}${flag('safe') ? '&safe' : ''}`)
  await page
    .waitForFunction(() => window.render && window.ready, null, { timeout: 30_000 })
    .catch(() => {})
  if (errors.length > 0) throw errors[0]
  await page.evaluate(() => window.ready)
  const tl = timeline(reel)
  const shot = async (t, options = {}) => {
    await page.evaluate((t) => window.render(t), t)
    return page.screenshot({ type: 'jpeg', quality: 92, ...options })
  }

  const at = args.find((a) => a.startsWith('--at='))
  if (flag('stills') || at) {
    const dir = join(out, 'stills')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    const times = at
      ? at.slice(5).split(',').map(Number)
      : tl.scenes.flatMap((s) => [0.35, 0.8].map((k) => s.start + (s.end - s.start) * k))
    const files = []
    for (const t of times) {
      const file = join(dir, `${t.toFixed(2).padStart(6, '0')}.jpg`)
      await shot(t, { path: file })
      files.push(file)
    }
    await page.close()
    // One contact sheet, so a whole reel can be checked at a glance.
    const cols = Math.min(6, files.length)
    ff([
      ...files.flatMap((f) => ['-i', f]),
      '-filter_complex',
      `${files.map((_, i) => `[${i}]scale=360:640[v${i}]`).join(';')};${files.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${files.length}:layout=${files.map((_, i) => `${(i % cols) * 360}_${Math.floor(i / cols) * 640}`).join('|')}:fill=black`,
      '-frames:v',
      '1',
      join(out, 'sheet.jpg'),
    ])
    console.log(`stills in ${dir}, contact sheet ${join(out, 'sheet.jpg')}`)
    return
  }

  const work = join(out, '.work')
  mkdirSync(work, { recursive: true })
  const video = join(work, 'video.mp4')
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
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '17',
      '-profile:v',
      'high',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(FPS),
      video,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const done = new Promise((ok, fail) =>
    enc.on('close', (c) => (c === 0 ? ok() : fail(new Error(`ffmpeg exit ${c}`)))),
  )
  const frames = Math.round(tl.duration * FPS)
  for (let f = 0; f < frames; f++) {
    const buf = await shot(f / FPS)
    if (!enc.stdin.write(buf)) await new Promise((ok) => enc.stdin.once('drain', ok))
    if (f % 90 === 0) process.stdout.write(`\r${id}: frame ${f}/${frames}`)
  }
  enc.stdin.end()
  await done
  process.stdout.write(`\r${id}: ${frames} frames            \n`)

  await shot(reel.cover ?? 1, { path: join(out, `${id}-cover.jpg`), quality: 95 })
  await page.close()

  const wav = join(work, 'music.wav')
  compose(reel, wav)
  // -14 LUFS is where TikTok and Instagram normalise to, so nothing gets turned down.
  const audio = [
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-movflags',
    '+faststart',
    '-shortest',
  ]
  ff([
    '-i',
    video,
    '-i',
    wav,
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'copy',
    '-af',
    'loudnorm=I=-14:TP=-1.5:LRA=11',
    ...audio,
    join(out, `${id}.mp4`),
  ])
  // A silent track rather than none: some uploaders reject a video with no audio stream.
  ff([
    '-i',
    video,
    '-f',
    'lavfi',
    '-t',
    String(tl.duration),
    '-i',
    'anullsrc=r=48000:cl=stereo',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'copy',
    ...audio,
    join(out, `${id}-no-music.mp4`),
  ])

  const post = reel.post ?? {}
  writeFileSync(
    join(out, `${id}-post.txt`),
    [
      reel.title,
      '',
      post.caption ?? '',
      '',
      (post.hashtags ?? []).map((h) => `#${h}`).join(' '),
      '',
      `On screen: ${reel.scenes
        .map((s) => plain(s.head ?? (s.lines ?? []).join(' ') ?? ''))
        .filter(Boolean)
        .join(' / ')}`,
      `Length: ${tl.duration.toFixed(1)} s`,
    ].join('\n'),
  )
  console.log(`wrote ${out}`)
}
