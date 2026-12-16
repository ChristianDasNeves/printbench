/**
 * The sample instance that the documentation screenshots are taken of.
 *
 * Models, creators and tags come from scanning `demo-library`. This adds what a
 * scan cannot: collections, likes, print history and the queue.
 *
 * Everything a page can show is fixed here, including dates and public ids
 * (which pick each card's colour). Two runs of the same code must produce the
 * same pixels, or every pull request would report changed screenshots.
 */
import { createHash } from 'node:crypto'
import { asc, eq, sql } from 'drizzle-orm'
import { schema, type Database } from '@pb/db'

export const NOW = new Date('2026-12-01T12:00:00Z')

const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000)

/** Stable across runs, unlike the random ids a scan assigns. */
const stableId = (seed: string) => createHash('sha256').update(seed).digest('hex').slice(0, 12)

export async function seed(db: Database, userId: string) {
  const models = await db.select().from(schema.models).orderBy(asc(schema.models.path))

  for (const [index, model] of models.entries()) {
    const added = daysAgo(models.length - index)
    await db
      .update(schema.models)
      .set({ publicId: stableId(model.path), createdAt: added, updatedAt: added })
      .where(eq(schema.models.id, model.id))
  }

  const creators = await db.select().from(schema.creators)
  for (const creator of creators) {
    await db
      .update(schema.creators)
      .set({ publicId: stableId(creator.name) })
      .where(eq(schema.creators.id, creator.id))
  }

  await db.update(schema.scanRuns).set({
    createdAt: daysAgo(1),
    startedAt: daysAgo(1),
    finishedAt: daysAgo(1),
  })

  const byName = (name: string) => {
    const found = models.find((model) => model.name === name)
    if (!found) throw new Error(`demo-library no longer has a model called "${name}"`)
    return found
  }

  const collections: [string, string, string[]][] = [
    ['Desk setup', 'Things that live next to the keyboard', ['Cable Clips', 'Phone Stand']],
    ['Gridfinity', 'Bins for the workshop drawers', ['Gridfinity Bin 2x1', 'Gridfinity Bin 3x2']],
    ['Tabletop night', 'Terrain and pieces', ['Ruined Tower', 'Dice Tower', 'Chess Pawn']],
    ['Gifts', 'Small things to hand out', ['Heart Keychain', 'Torus Knot Pendant']],
  ]
  for (const [name, caption, members] of collections) {
    const slug = name.toLowerCase().replaceAll(' ', '-')
    const [collection] = await db
      .insert(schema.collections)
      .values({ name, caption, slug, publicId: stableId(name), createdAt: daysAgo(20) })
      .returning()
    await db.insert(schema.collectionModels).values(
      members.map((member, position) => ({
        collectionId: collection!.id,
        modelId: byName(member).id,
        position,
      })),
    )
  }

  const runs = [
    ['Spool Holder', 'success', 5, 'Prusa MK4S', 'PETG', 214, 96, null, 2],
    ['Phone Stand', 'success', 5, 'Bambu P1S', 'PLA', 145, 55, 'Great overhangs at 0.2 mm.', 4],
    ['Chess Pawn', 'success', 4, 'Ender 3 V3', 'PLA', 62, 18, null, 7],
    ['Cable Clips', 'success', 4, 'Prusa MK4S', 'PETG', 38, 12, null, 9],
    ['Spiral Vase', 'failed', 2, 'Bambu P1S', 'PLA', 90, 34, 'Lifted at one corner.', 12],
  ] as const
  for (const [name, status, rating, printerName, material, minutes, grams, notes, age] of runs) {
    await db.insert(schema.printRuns).values({
      modelId: byName(name).id,
      userId,
      status,
      rating,
      printerName,
      material,
      layerHeightMm: '0.2',
      nozzleMm: '0.4',
      durationMin: minutes,
      filamentUsedG: String(grams),
      notes,
      startedAt: daysAgo(age),
      finishedAt: daysAgo(age),
      createdAt: daysAgo(age),
    })
  }

  const requests = [
    ['Rocket', 'Rocket Shelf Ornament', 2, 'printing'],
    ['cable clips', 'Cable Clips', 4, 'requested'],
    ['gears for the fidget toy', 'Fidget Gear Set', 3, 'requested'],
    ['something to hold the kitchen roll', null, 1, 'requested'],
    ['Phone Stand', 'Phone Stand', 1, 'requested'],
  ] as const
  for (const [index, [title, name, quantity, status]] of requests.entries()) {
    await db.insert(schema.printRequests).values({
      title,
      modelId: name ? byName(name).id : null,
      quantity,
      status,
      requestedBy: 'Sam',
      createdBy: userId,
      createdAt: daysAgo(6 - index),
    })
  }

  const [liked] = await db
    .insert(schema.lists)
    .values({ userId, name: 'Liked', slug: 'liked', kind: 'liked' })
    .onConflictDoNothing()
    .returning()
  const likedId =
    liked?.id ??
    (
      await db
        .select()
        .from(schema.lists)
        .where(sql`user_id = ${userId} AND kind = 'liked'`)
    )[0]!.id
  await db.insert(schema.listItems).values({ listId: likedId, modelId: byName('Cable Clips').id })
}
