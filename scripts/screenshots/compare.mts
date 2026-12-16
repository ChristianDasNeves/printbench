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

// Rounded corners and scaled images are not drawn identically every time. Between
// runs of the same code that has moved a couple of dozen pixels at most, so fewer
// than this many is noise. Changing one word of text moves far more.
const NOISE_PIXELS = 40
// A difference this faint in one colour channel is not counted at all.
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
  let pixels = 0
  for (let start = 0; start < x!.data.length; start += 4) {
    const moved = [0, 1, 2, 3].some(
      (channel) => Math.abs(x!.data[start + channel]! - y!.data[start + channel]!) > TOLERANCE,
    )
    if (moved && ++pixels > NOISE_PIXELS) return true
  }
  return false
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
