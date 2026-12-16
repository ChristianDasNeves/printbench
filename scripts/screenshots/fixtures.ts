/**
 * Models the screenshots need and `demo-library` does not have. They are added
 * to the temporary copy only, because the demo library has other users.
 */
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

export async function addFixtures(library: string) {
  const at = (...parts: string[]) => path.join(library, ...parts)
  const rocket = at('Toys & Gifts', 'Rocket Shelf Ornament', 'rocket.stl')

  // A package: shared files at the top, a model in each folder below. Copying
  // files that exist elsewhere also gives Library health a duplicate to report.
  const sidecar = (name: string) =>
    JSON.stringify({ version: 1, name, creator: 'TitanPals', tags: ['kit', 'space'] })
  await mkdir(at('Cosmic Duo', 'Astro'), { recursive: true })
  await mkdir(at('Cosmic Duo', 'Lander'), { recursive: true })
  await writeFile(at('Cosmic Duo', '.printbench-package.json'), sidecar('Cosmic Duo'))
  await writeFile(at('Cosmic Duo', 'Assembly Instructions.pdf'), '%PDF-1.4\n%%EOF\n')
  await writeFile(at('Cosmic Duo', 'Astro', '.printbench.json'), sidecar('Astro'))
  await writeFile(at('Cosmic Duo', 'Lander', '.printbench.json'), sidecar('Lander'))
  await copyFile(at('Tabletop', 'Chess Pawn', 'pawn.stl'), at('Cosmic Duo', 'Astro', 'astro.stl'))
  await copyFile(rocket, at('Cosmic Duo', 'Lander', 'lander.stl'))
}
