/**
 * Says which screenshots differ between two captures.
 *
 *   tsx scripts/screenshots/compare.mts <before dir> <after dir> <report dir>
 *
 * The report holds `changes.txt`, one "changed|added|removed <file>" per line,
 * with the images concerned under `before/` and `after/`.
 */
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

// Anti-aliasing moves a few pixels by one level between runs of the same code.
const TOLERANCE = 2

const [before, after, report] = process.argv.slice(2)
if (!before || !after || !report) {
  throw new Error('Usage: compare.mts <before dir> <after dir> <report dir>')
}

async function images(dir: string): Promise<Set<string>> {
  const files = await readdir(dir, { recursive: true })
  return new Set(
    files.map((file) => file.split(path.sep).join('/')).filter((file) => file.endsWith('.png')),
  )
}

async function differs(a: string, b: string) {
  const [x, y] = await Promise.all(
    [a, b].map((file) => sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })),
  )
  if (x!.info.width !== y!.info.width || x!.info.height !== y!.info.height) return true
  return x!.data.some((value, index) => Math.abs(value - y!.data[index]!) > TOLERANCE)
}

const [old, current] = await Promise.all([images(before), images(after)])
// An empty capture means something went wrong, not that every screen was removed.
if (old.size === 0 || current.size === 0) throw new Error('One of the captures has no images.')

await mkdir(report, { recursive: true })
const lines: string[] = []
for (const file of [...new Set([...old, ...current])].sort()) {
  const status = !old.has(file)
    ? 'added'
    : !current.has(file)
      ? 'removed'
      : (await differs(path.join(before, file), path.join(after, file)))
        ? 'changed'
        : null
  if (!status) continue
  lines.push(`${status} ${file}`)
  for (const [side, dir, present] of [
    ['before', before, old],
    ['after', after, current],
  ] as const) {
    if (!present.has(file)) continue
    const target = path.join(report, side, file)
    await mkdir(path.dirname(target), { recursive: true })
    await copyFile(path.join(dir, file), target)
  }
}
await writeFile(path.join(report, 'changes.txt'), lines.map((line) => `${line}\n`).join(''))
console.log(lines.length ? lines.join('\n') : 'No screenshots differ.')
