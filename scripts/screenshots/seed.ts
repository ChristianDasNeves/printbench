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
import sharp from 'sharp'
import { encryptSecret, getPreviewStore } from '@pb/core'
import { seedCameraJob, storeCameraPicture } from '@pb/core/camera-pictures'
import { schema, type Database } from '@pb/db'
import { renderPhoto } from '@pb/mesh'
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

/**
 * Bambu Cloud and a Blink camera, for the camera screenshots.
 *
 * Seeded last, after the worker has stopped: with it running, the Bambu and
 * Blink monitors would try to sign in with these placeholder credentials.
 * Status rows are stamped with the real clock (`live`), because the server
 * judges freshness by it; everything the page prints is dated from NOW.
 *
 * The "camera pictures" are the sample models' own thumbnails on a plain
 * backdrop, revealed from the bottom up as the print progresses, so they are
 * the same on every run.
 */
export async function seedCameras(db: Database, live: Date) {
  async function thumbnailOf(model: string) {
    const [row] = await db
      .execute<{ thumb_key: string }>(
        sql`
      SELECT f.thumb_key FROM model_files f JOIN models m ON m.id = f.model_id
      WHERE m.name = ${model} AND f.thumb_key IS NOT NULL ORDER BY f.filename LIMIT 1`,
      )
      .then((r) => r.rows)
    const data = row && (await getPreviewStore().read(row.thumb_key))
    if (!data) throw new Error(`No thumbnail for "${model}" to make camera pictures from`)
    return data
  }

  const backdrop = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720">
    <defs><linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3b4048"/><stop offset="1" stop-color="#22262c"/></linearGradient></defs>
    <rect width="1280" height="720" fill="url(#wall)"/>
    <polygon points="250,640 1030,640 1160,720 120,720" fill="#1a1c20"/>
    <rect x="250" y="632" width="780" height="10" fill="#4a4f58"/></svg>`)

  async function frame(thumb: Buffer, progress: number) {
    const size = 520
    const model = await sharp(thumb)
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer()
    const keep = Math.max(1, Math.round((size * progress) / 100))
    const layers = await sharp(model)
      .extract({ left: 0, top: size - keep, width: size, height: keep })
      .toBuffer()
    const jpeg = await sharp(backdrop)
      .composite([{ input: layers, left: 380, top: 120 + size - keep }])
      .jpeg({ quality: 82 })
      .toBuffer()
    const rendition = await renderPhoto(jpeg)
    if (!rendition) throw new Error('Could not render a sample camera picture')
    return rendition
  }

  await db.insert(schema.bambuCloudConnection).values({
    id: 'instance',
    mqttUsername: 'u_1000001',
    credentials: encryptSecret('placeholder'),
  })
  const [printer] = await db
    .insert(schema.bambuCloudPrinters)
    .values({ serial: 'SAMPLEP1S0001', name: 'Bambu P1S', model: 'P1S', selected: true })
    .returning()
  const [connection] = await db.select().from(schema.bambuCloudConnection)
  await db.insert(schema.bambuCloudStatus).values({
    printerId: printer!.id,
    connectionGeneration: connection!.generation,
    availability: 'online',
    snapshot: {
      state: 'printing',
      jobName: 'Rocket Shelf Ornament',
      jobId: 'sample-rocket',
      progress: 62,
      minutesRemaining: 48,
    },
    reportAt: live,
    offline: false,
    updatedAt: live,
  })
  // Admin → Printers says the worker has stopped unless it has been seen lately.
  await db
    .insert(schema.processStatus)
    .values({ source: 'worker', startedAt: live, seenAt: live, info: {} })
    .onConflictDoUpdate({ target: schema.processStatus.source, set: { seenAt: live, info: {} } })

  await db.insert(schema.blinkConnection).values({
    id: 'instance',
    hardwareId: '6F1B2C3D-4E5F-4A6B-8C7D-9E0F1A2B3C4D',
    accountId: 1000001,
    tier: 'prod',
    credentials: encryptSecret(
      JSON.stringify({ accessToken: 'placeholder', refreshToken: 'placeholder', expiresAt: 0 }),
    ),
  })
  const taken = new Date(NOW.getTime() - 4 * 60_000)
  const [camera] = await db
    .insert(schema.blinkCameras)
    .values([
      {
        blinkId: 1001,
        networkId: 2001,
        kind: 'default',
        productType: 'catalina_indoor',
        name: 'Printer cam',
        bambuPrinterId: printer!.id,
        intervalMin: 10,
        onBattery: false,
        battery: 'ok',
        lastAttemptAt: taken,
        lastSnapAt: taken,
      },
      {
        blinkId: 1002,
        networkId: 2001,
        kind: 'default',
        productType: 'catalina',
        name: 'Garage',
        onBattery: true,
        battery: 'ok',
      },
    ])
    .returning()

  const rocket = await thumbnailOf('Rocket Shelf Ornament')
  const [rocketJob] = await db
    .insert(schema.printCameraJobs)
    .values({
      bambuPrinterId: printer!.id,
      printerName: 'Bambu P1S',
      jobKey: 'bambu:sample-rocket',
      jobName: 'Rocket Shelf Ornament',
      startedAt: new Date(NOW.getTime() - 80 * 60_000),
    })
    .returning()
  for (const [moment, progress, minutesAgo] of [
    ['start', 4, 78],
    ['progress', 33, 40],
    ['progress', 62, 4],
  ] as const) {
    await storeCameraPicture(db, {
      cameraId: camera!.id,
      jobId: rocketJob!.id,
      moment,
      progress,
      rendition: await frame(rocket, progress),
      takenAt: new Date(NOW.getTime() - minutesAgo * 60_000),
    })
  }

  const pictures = async (thumb: Buffer, start: Date, steps: number[]) =>
    Promise.all(
      steps.map(async (progress, index) => ({
        moment:
          index === 0
            ? ('start' as const)
            : index === steps.length - 1
              ? ('end' as const)
              : ('progress' as const),
        progress,
        takenAt: new Date(start.getTime() + index * 20 * 60_000),
        rendition: await frame(thumb, progress),
      })),
    )

  // Attached to the logged Torus Knot Pendant print, so its history shows the pictures.
  const pendantStart = daysAgo(5)
  const pendantJob = await seedCameraJob(db, {
    printerName: 'Bambu P1S',
    jobName: 'Torus Knot Pendant',
    startedAt: pendantStart,
    endedAt: new Date(pendantStart.getTime() + 145 * 60_000),
    pictures: await pictures(
      await thumbnailOf('Torus Knot Pendant'),
      pendantStart,
      [3, 20, 38, 55, 72, 88, 100],
    ),
  })
  const [pendantRun] = await db
    .execute<{ id: string }>(
      sql`
    SELECT r.id FROM print_runs r JOIN models m ON m.id = r.model_id
    WHERE m.name = 'Torus Knot Pendant' LIMIT 1`,
    )
    .then((r) => r.rows)
  await db
    .update(schema.printCameraJobs)
    .set({ printRunId: pendantRun!.id })
    .where(eq(schema.printCameraJobs.id, pendantJob))

  // Not logged yet, so the Cable Clips page offers it when logging a print.
  const clipsStart = daysAgo(1)
  await seedCameraJob(db, {
    printerName: 'Bambu P1S',
    jobName: 'cable_clip_8mm',
    startedAt: clipsStart,
    endedAt: new Date(clipsStart.getTime() + 38 * 60_000),
    pictures: await pictures(await thumbnailOf('Cable Clips'), clipsStart, [5, 50, 100]),
  })
}
