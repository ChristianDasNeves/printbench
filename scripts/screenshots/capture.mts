/// <reference lib="dom" />
/**
 * Takes the documentation screenshots from a freshly seeded instance.
 *
 *   npm run build -w @pb/web
 *   DATABASE_URL=<empty, migrated database> npm run screenshots
 *
 * Images are written under the same paths the docs site uses in
 * `docs/public/images`. To add a screen, add an entry to SHOTS.
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cp, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium, type Page } from '@playwright/test'
import { sql } from 'drizzle-orm'
import { createDb, schema } from '@pb/db'
import { updateSettings } from '@pb/core'
import { createThrowawayAccount } from '../lib/throwaway-account'
import { NOW, seed } from './seed'

interface Shot {
  file: string
  url: string
  /** Something only the finished page has. */
  ready: (page: Page) => Promise<unknown>
}

const heading = (name: string) => (page: Page) =>
  page.getByRole('heading', { level: 1, name }).waitFor()

const SHOTS: Shot[] = [
  { file: 'guide/models-grid.png', url: '/models', ready: heading('Models') },
  { file: 'guide/model-page.png', url: '/models/:cableClips', ready: heading('Cable Clips') },
  { file: 'guide/search.png', url: '/search?q=vase', ready: heading('Search') },
  { file: 'guide/queue.png', url: '/queue', ready: heading('Print queue') },
  { file: 'guide/prints.png', url: '/prints', ready: heading('Print history') },
  { file: 'guide/collections.png', url: '/collections', ready: heading('Collections') },
  { file: 'admin/libraries.png', url: '/admin/libraries', ready: heading('Libraries') },
  { file: 'admin/settings.png', url: '/admin/settings', ready: heading('System settings') },
]

const { values } = parseArgs({ options: { out: { type: 'string', default: 'docs-screenshots' } } })
const out = path.resolve(values.out)

if (!process.env.DATABASE_URL?.trim()) {
  throw new Error('Set DATABASE_URL to an empty, migrated database.')
}
// Refuses an existing instance, before anything is started or written.
execFileSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/smoke/preflight.mts'], {
  stdio: 'inherit',
})

// A fixed path, because the Libraries page prints it.
const root = '/tmp/printbench-screenshots'
const origin = 'http://localhost:3000'
const env = {
  ...process.env,
  TZ: 'UTC',
  DATA_DIR: path.join(root, 'data'),
  LIBRARY_ROOTS: root,
  MANAGED_LIBRARY_ROOT: path.join(root, 'uploads'),
  BETTER_AUTH_SECRET: 'screenshot-only-secret-at-least-32-characters',
  BETTER_AUTH_URL: origin,
  APP_URL: origin,
  WORKER_URL: 'http://localhost:3001',
  WORKER_PORT: '3001',
  FILE_DELIVERY: 'node',
  NEXT_TELEMETRY_DISABLED: '1',
}
Object.assign(process.env, env)

const servers: ChildProcess[] = []
function start(args: string[], cwd = '.') {
  // Each in its own process group, so stopping it also stops what it spawned.
  servers.push(spawn(args[0]!, args.slice(1), { cwd, env, stdio: 'inherit', detached: true }))
}

async function stop(server: ChildProcess) {
  if (server.exitCode !== null || server.signalCode !== null) return
  const exited = new Promise((resolve) => server.once('exit', resolve))
  try {
    process.kill(-server.pid!, 'SIGTERM')
  } catch {
    return
  }
  await exited
}

async function healthy(url: string) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (
      await fetch(url).then(
        (response) => response.ok,
        () => false,
      )
    )
      return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Nothing answered at ${url}`)
}

async function until(what: string, check: () => Promise<boolean>) {
  for (let attempt = 0; attempt < 240; attempt++) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Timed out waiting for ${what}`)
}

const { db, pool } = createDb()
const browser = await chromium.launch()
try {
  // Something already listening would be photographed instead of this build.
  for (const url of [origin, env.WORKER_URL]) {
    if (
      await fetch(url).then(
        () => true,
        () => false,
      )
    )
      throw new Error(`${url} is already in use`)
  }

  await rm(root, { recursive: true, force: true })
  const library = path.join(root, 'library')
  await cp('demo-library', library, { recursive: true })
  await mkdir(env.MANAGED_LIBRARY_ROOT, { recursive: true })

  start(['node', 'node_modules/next/dist/bin/next', 'start', 'apps/web', '--port', '3000'])
  start(['npm', 'run', 'start', '-w', '@pb/worker'])
  await healthy(`${origin}/api/health`)
  await healthy(`${env.WORKER_URL}/health`)

  const email = 'alex@example.test'
  const password = `throwaway-${randomUUID()}`
  const userId = await createThrowawayAccount(db, { name: 'Alex Morgan', email, password })
  await db.execute(sql`UPDATE "user" SET role = 'admin' WHERE id = ${userId}`)
  // The update check asks GitHub, so its answer changes with every release.
  await updateSettings(db, { updateChecks: false })
  await db
    .insert(schema.libraries)
    .values({ name: 'Print Library', path: library, writeSidecar: false, createdAt: NOW })

  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1280, height: 800 },
    locale: 'en-GB',
    timezoneId: 'UTC',
    colorScheme: 'light',
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  await page.clock.setFixedTime(NOW)
  await page.goto('/login')
  await page.locator('input[name="email"]').fill(email)
  await page.locator('input[name="password"]').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.waitForURL(`${origin}/`)

  await page.goto('/admin/libraries')
  await page.getByRole('button', { name: 'Deep scan', exact: true }).click()
  await until('the scan and its thumbnails', async () => {
    const result = await db.execute<{ done: boolean }>(sql`
      SELECT EXISTS (SELECT 1 FROM scan_runs WHERE status = 'succeeded')
        AND NOT EXISTS (SELECT 1 FROM model_files
                        WHERE previewable AND 'pending' IN (thumb_state, analysis_state)) AS done`)
    return result.rows[0]!.done
  })
  await seed(db, userId)

  const cableClips = await db.execute<{ public_id: string }>(
    sql`SELECT public_id FROM models WHERE name = 'Cable Clips'`,
  )

  for (const shot of SHOTS) {
    await page.goto(shot.url.replace(':cableClips', cableClips.rows[0]!.public_id))
    await shot.ready(page)
    await page.waitForLoadState('networkidle')
    await page.evaluate(async () => {
      await document.fonts.ready
      const visible = Array.from(document.images).filter(
        (image) => image.getBoundingClientRect().top < window.innerHeight,
      )
      await Promise.all(visible.map((image) => image.decode().catch(() => {})))
    })
    await page.screenshot({
      path: path.join(out, shot.file),
      animations: 'disabled',
      caret: 'hide',
      // "Scan finished" notices from setting the instance up are not part of any screen.
      style: '[aria-label="Background activity"] { display: none }',
    })
    console.log(`captured ${shot.file}`)
  }
} finally {
  await browser.close()
  await pool.end()
  // Wait for them: the next capture needs the ports, and the worker is still using the files.
  await Promise.all(servers.map(stop))
  await rm(root, { recursive: true, force: true })
}
