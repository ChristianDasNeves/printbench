/**
 * The sample instance that the documentation screenshots are taken of.
 *
 * Models, creators and tags come from scanning `demo-library`. This adds what a
 * scan cannot: people, collections, likes, notes, print history, the queue and
 * printers.
 *
 * Everything a page can show is fixed here, including dates and public ids
 * (which pick each card's colour). Two runs of the same code must produce the
 * same pixels, or every pull request would report changed screenshots.
 */
import { createHash } from 'node:crypto'
import { asc, eq, sql } from 'drizzle-orm'
import { schema, type Database } from '@pb/db'
import { createThrowawayAccount } from '../lib/throwaway-account'

export const NOW = new Date('2026-12-01T12:00:00Z')

export const daysAgo = (days: number) => new Date(NOW.getTime() - days * 86_400_000)

/** Stable across runs, unlike the random ids a scan assigns. */
const stableId = (seed: string) => createHash('sha256').update(seed).digest('hex').slice(0, 12)

export async function seedPeople(db: Database, password: string) {
  const people = [
    ['Alex Morgan', 'alex@example.test', 'admin', 40],
    ['Jordan Lee', 'jordan@example.test', 'member', 30],
    ['Sam Taylor', 'sam@example.test', 'viewer', 20],
  ] as const
  const ids: string[] = []
  for (const [name, email, role, age] of people) {
    const id = await createThrowawayAccount(db, { name, email, password })
    await db
      .update(schema.user)
      .set({ role, createdAt: daysAgo(age) })
      .where(eq(schema.user.id, id))
    ids.push(id)
  }
  return { adminId: ids[0]!, email: people[0][1] }
}

export async function seed(db: Database, userId: string) {
  const models = await db.select().from(schema.models).orderBy(asc(schema.models.path))

  for (const [index, model] of models.entries()) {
    const added = daysAgo(models.length - index)
    await db
      .update(schema.models)
      .set({ publicId: stableId(model.path), createdAt: added, updatedAt: added })
      .where(eq(schema.models.id, model.id))
  }

  await db
    .update(schema.models)
    .set({ shareToken: '2x6z_XakJd', sharedAt: daysAgo(2), sharedBy: userId })
    .where(eq(schema.models.name, 'Spiral Vase'))

  for (const creator of await db.select().from(schema.creators)) {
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
    if (!found) throw new Error(`The sample library has no model called "${name}"`)
    return found
  }

  async function collection(name: string, members: string[], parentId: string | null = null) {
    const [row] = await db
      .insert(schema.collections)
      .values({
        name,
        parentId,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        publicId: stableId(name),
        createdAt: daysAgo(20),
      })
      .returning()
    if (members.length > 0) {
      await db.insert(schema.collectionModels).values(
        members.map((member, position) => ({
          collectionId: row!.id,
          modelId: byName(member).id,
          position,
        })),
      )
    }
    return row!.id
  }

  await collection('Desk setup', ['Cable Clips', 'Phone Stand', 'Hex Pencil Cup'])
  await collection('Print next', ['Bud Vase', 'Spool Holder'])
  const tabletop = await collection('Tabletop gaming', ['Dice Tower'])
  await collection('Terrain', ['Ruined Tower', 'Hill Terrain Tile'], tabletop)
  await collection('Chess', ['Chess Pawn'], tabletop)

  const runs = [
    ['Spool Holder', 'success', 5, 'Prusa MK4S', 'PETG', 214, 96, null, 2],
    ['Torus Knot Pendant', 'success', 5, 'Bambu P1S', 'PLA', 145, 55, 'Great overhangs.', 4],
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

  const notes = [
    ['Print the clips on their side so the layers run around the curve.', 6],
    ['The 8 mm clip is snug on braided cable. Scale it to 105% for those.', 3],
  ] as const
  // The later note is about a print, as the docs describe.
  const [printed] = await db
    .select()
    .from(schema.printRuns)
    .where(eq(schema.printRuns.modelId, byName('Cable Clips').id))
  for (const [body, age] of notes) {
    await db.insert(schema.modelNotes).values({
      modelId: byName('Cable Clips').id,
      printRunId: age === 3 ? printed!.id : null,
      userId,
      body,
      createdAt: daysAgo(age),
      updatedAt: daysAgo(age),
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

  const [created] = await db
    .insert(schema.lists)
    .values({ userId, name: 'Liked', slug: 'liked', kind: 'liked' })
    .onConflictDoNothing()
    .returning()
  const likedId =
    created?.id ??
    (
      await db
        .select()
        .from(schema.lists)
        .where(sql`user_id = ${userId} AND kind = 'liked'`)
    )[0]!.id
  const liked = ['Cable Clips', 'Spiral Vase', 'Torus Knot Pendant', 'Ruined Tower']
  for (const [index, name] of liked.entries()) {
    await db.insert(schema.listItems).values({
      listId: likedId,
      modelId: byName(name).id,
      position: index,
      createdAt: daysAgo(index + 1),
    })
  }

  await db.insert(schema.printHosts).values([
    { name: 'Voron 2.4', protocol: 'moonraker', endpoint: 'http://voron.local:7125' },
    {
      name: 'Workshop MK4S',
      protocol: 'prusalink',
      endpoint: 'http://192.168.1.42',
      // Never read: the page only says that a key is stored.
      credentials: 'placeholder',
    },
  ])

  /** The address of each model's page, by name. */
  return Object.fromEntries(models.map((model) => [model.name, `/models/${stableId(model.path)}`]))
}
