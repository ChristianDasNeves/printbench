// @covers PRINTER-003 HISTORY-002
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { eq, inArray, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDb, schema } from '@pb/db'
import { getPhotoStore } from '../previews/photo-store'
import { BlinkCloudError, type BlinkCamera } from './blink-cloud'
import {
  disconnectBlink,
  linkBlinkCamera,
  readBlinkSettings,
  readBlinkWorkerConfig,
  recordBlinkAttempt,
  requestBlinkSnapshot,
} from './blink-monitor'
import { cancelBlinkSignIn, startBlinkSignIn, verifyBlinkSignIn } from './blink-monitor-sign-in'
import {
  attachCameraJob,
  closeCameraJob,
  listAttachableCameraJobs,
  listCameraPicturesForPrints,
  openCameraJob,
  pruneCameraPictures,
  readCameraDashboard,
  readCameraPictureFile,
  saveCameraPictureToPhotos,
  storeCameraPicture,
  suggestCameraJob,
} from './camera-pictures'
import { deletePhoto } from './photo-service'
import { logPrint } from './print-service'

const DAY = 86_400_000

function rendition(seed: string) {
  return {
    image: { data: Buffer.from(`camera image ${seed}`), width: 1280, height: 720 },
    thumb: { data: Buffer.from(`camera thumb ${seed}`) },
  }
}

const printerCam: BlinkCamera = {
  blinkId: 453379,
  networkId: 150360,
  kind: 'default',
  productType: 'catalina_indoor',
  name: '3D Printer Monitor',
  thumbnail: null,
  battery: 'ok',
}
const spareCam: BlinkCamera = {
  ...printerCam,
  blinkId: 99,
  name: 'Spare Mini',
  kind: 'mini',
  productType: 'owl',
}

describe('Blink cameras and their pictures', { tags: ['integration'] }, () => {
  let db: ReturnType<typeof createDb>['db']
  let pool: ReturnType<typeof createDb>['pool']
  let dataDir: string
  let fixturesCreated = false
  const admin = randomUUID()
  const member = randomUUID()
  const library = randomUUID()
  const model = randomUUID()
  const printerA = randomUUID()
  const printerB = randomUUID()
  const hardwareIds: string[] = []

  const provider = {
    beginBlinkSignIn: async (_email: string, _password: string, hardwareId: string) => {
      hardwareIds.push(hardwareId)
      return {
        state: 'verification',
        channel: 'sms',
        destination: '+44xxxxxxxx07',
        pending: { hardwareId, cookies: { session: 's' }, csrf: 'c', verifier: 'v' },
      } as const
    },
    finishBlinkSignIn: async (_pending: unknown, code: string) => {
      if (code !== '123456')
        throw new BlinkCloudError('rejected', 'Blink did not accept that code.')
      return {
        accessToken: 'access',
        refreshToken: 'refresh',
        expiresAt: Date.now() + 4 * 60 * 60_000,
      }
    },
    readBlinkAccount: async () => ({ accountId: 177035, tier: 'e011' }),
    listBlinkCameras: async () => [printerCam, spareCam],
    readBlinkCameraOnBattery: async (_session: unknown, camera: Pick<BlinkCamera, 'kind'>) =>
      camera.kind === 'default' ? true : null,
  }

  const forgetAttempts = () =>
    db
      .delete(schema.verification)
      .where(eq(schema.verification.identifier, `printbench:blink:attempts:${admin}`))

  async function connect() {
    const challenge = await startBlinkSignIn(db, admin, 'camera-owner@example.test', 'pw', provider)
    if (challenge.state !== 'verification') throw new Error('Expected a code step')
    await verifyBlinkSignIn(db, admin, challenge.challengeId, '123456', provider)
  }

  async function cameraIds() {
    const settings = await readBlinkSettings(db)
    const byName = new Map(settings.cameras.map((camera) => [camera.name, camera.id]))
    return { printer: byName.get(printerCam.name)!, spare: byName.get(spareCam.name)! }
  }

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(tmpdir(), 'pb-camera-'))
    process.env.DATA_DIR = dataDir
    ;({ db, pool } = createDb())
    const configured = await db
      .select({ id: schema.blinkConnection.id })
      .from(schema.blinkConnection)
      .limit(1)
    if (configured.length) throw new Error('Use a disposable database without a Blink account.')
    vi.stubEnv('BETTER_AUTH_SECRET', 'blink-camera-only-test-secret')
    await db.insert(schema.user).values([
      { id: admin, name: 'Camera admin', email: `${admin}@example.test`, role: 'admin' },
      { id: member, name: 'Camera member', email: `${member}@example.test`, role: 'member' },
    ])
    await db.insert(schema.bambuCloudPrinters).values([
      {
        id: printerA,
        serial: `CAMTEST${printerA.slice(0, 8)}`,
        name: 'Fixture A1 mini',
        selected: true,
      },
      {
        id: printerB,
        serial: `CAMTEST${printerB.slice(0, 8)}`,
        name: 'Fixture P1S',
        selected: false,
      },
    ])
    await db.execute(sql`
      INSERT INTO libraries (id, name, kind, backend, path)
      VALUES (${library}, 'Camera fixture', 'in_place', 'local', '/fixtures/camera')`)
    await db.execute(sql`
      INSERT INTO models (id, library_id, path, name, slug, public_id, file_count, total_size)
      VALUES (${model}, ${library}, 'camera/benchy', 'Camera Benchy', 'camera-benchy',
              ${'mdcam' + model.slice(0, 8)}, 1, 1000)`)
    fixturesCreated = true
  })

  beforeEach(async () => {
    await forgetAttempts()
  })

  afterAll(async () => {
    if (fixturesCreated) {
      await db
        .delete(schema.printCameraJobs)
        .where(inArray(schema.printCameraJobs.bambuPrinterId, [printerA, printerB]))
      await db.execute(sql`DELETE FROM print_camera_jobs WHERE printer_name = 'Fixture A1 mini'`)
      await disconnectBlink(db, admin)
      await db.execute(sql`DELETE FROM model_photos WHERE model_id = ${model}`)
      await db.execute(sql`DELETE FROM print_runs WHERE model_id = ${model}`)
      await db.execute(sql`DELETE FROM models WHERE id = ${model}`)
      await db.execute(sql`DELETE FROM libraries WHERE id = ${library}`)
      await db
        .delete(schema.bambuCloudPrinters)
        .where(inArray(schema.bambuCloudPrinters.id, [printerA, printerB]))
      await db.delete(schema.user).where(inArray(schema.user.id, [admin, member]))
      await forgetAttempts()
    }
    await pool?.end()
    await rm(dataDir, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })

  it('connects with the code Blink texted, never stores the password, and lists no doorbells', async () => {
    await expect(
      startBlinkSignIn(db, member, 'camera-owner@example.test', 'pw', provider),
    ).rejects.toThrow()

    const challenge = await startBlinkSignIn(db, admin, 'camera-owner@example.test', 'pw', provider)
    expect(challenge).toMatchObject({
      state: 'verification',
      channel: 'sms',
      destination: '+44xxxxxxxx07',
    })
    if (challenge.state !== 'verification') return
    await expect(
      verifyBlinkSignIn(db, admin, challenge.challengeId, '999999', provider),
    ).rejects.toThrow()
    await verifyBlinkSignIn(db, admin, challenge.challengeId, '123456', provider)

    const settings = await readBlinkSettings(db)
    expect(settings.connected).toBe(true)
    expect(settings.cameras.map(({ name, onBattery }) => [name, onBattery])).toEqual([
      ['3D Printer Monitor', true],
      ['Spare Mini', null],
    ])
    const [stored] = await db.select().from(schema.blinkConnection)
    expect(JSON.stringify(stored)).not.toMatch(/"pw"|access|refresh/)
    expect(JSON.stringify(settings)).not.toMatch(/access|refresh|hardware/i)
    const worker = await readBlinkWorkerConfig(db)
    expect(worker?.tokens).toMatchObject({ accessToken: 'access', refreshToken: 'refresh' })
  })

  it('signs in again as the same device, so Blink does not see a new phone', async () => {
    await connect()
    expect(new Set(hardwareIds).size).toBe(1)
    const challenge = await startBlinkSignIn(db, admin, 'camera-owner@example.test', 'pw', provider)
    if (challenge.state === 'verification')
      await cancelBlinkSignIn(db, admin, challenge.challengeId)
    expect(new Set(hardwareIds).size).toBe(1)
  })

  it('links one camera to one monitored printer', async () => {
    const { printer, spare } = await cameraIds()
    await expect(linkBlinkCamera(db, member, printer, printerA)).rejects.toThrow()
    await expect(linkBlinkCamera(db, admin, printer, printerB)).rejects.toThrow(
      /shown on the Dashboard/,
    )
    await linkBlinkCamera(db, admin, printer, printerA)
    await expect(linkBlinkCamera(db, admin, spare, printerA)).rejects.toThrow(/already watches/)
    expect((await readBlinkSettings(db)).cameras.find((c) => c.id === printer)?.printerId).toBe(
      printerA,
    )
  })

  it('lets members ask for a picture of a printer, but not keep waking the camera', async () => {
    const { printer, spare } = await cameraIds()
    const asMember = { id: member, role: 'member' as const }
    await expect(requestBlinkSnapshot(db, asMember, spare)).rejects.toThrow()
    await recordBlinkAttempt(db, printer, { at: new Date(), error: null, answeredRequest: false })
    await expect(requestBlinkSnapshot(db, asMember, printer)).rejects.toThrow(/moments ago/)

    await recordBlinkAttempt(db, printer, {
      at: new Date(Date.now() - 2 * 60_000),
      error: null,
      answeredRequest: false,
    })
    await requestBlinkSnapshot(db, asMember, printer)
    expect((await readBlinkSettings(db)).cameras.find((c) => c.id === printer)?.snapPending).toBe(
      true,
    )

    // Answering the request clears it; one made after the attempt began would stay.
    await recordBlinkAttempt(db, printer, { at: new Date(), error: null, answeredRequest: true })
    expect((await readBlinkSettings(db)).cameras.find((c) => c.id === printer)?.snapPending).toBe(
      false,
    )
  })

  it('shows the latest picture beside the printer on the Dashboard', async () => {
    const { printer } = await cameraIds()
    await storeCameraPicture(db, {
      cameraId: printer,
      jobId: null,
      moment: 'manual',
      progress: null,
      rendition: rendition('test'),
    })
    const tiles = await readCameraDashboard(db)
    expect(tiles[printerA]).toMatchObject({ cameraName: '3D Printer Monitor', onBattery: true })
    expect(tiles[printerA]?.picture?.url).toMatch(
      new RegExp(`^/api/camera-pictures/camera/${printer}/thumb\\?v=`),
    )
    expect(await readCameraPictureFile(db, 'camera', printer)).not.toBeNull()
    expect(tiles[printerB]).toBeUndefined()
  })

  it('keeps a job’s pictures with the print it is attached to, and prunes jobs nobody claimed', async () => {
    const { printer } = await cameraIds()
    const store = getPhotoStore()

    const kept = await openCameraJob(db, {
      printerId: printerA,
      printerName: 'Fixture A1 mini',
      jobKey: 'bambu:1',
      jobName: 'Camera Benchy.gcode.3mf',
    })
    const keptPicture = await storeCameraPicture(db, {
      cameraId: printer,
      jobId: kept.id,
      moment: 'start',
      progress: 3,
      rendition: rendition('kept'),
    })
    await storeCameraPicture(db, {
      cameraId: printer,
      jobId: kept.id,
      moment: 'end',
      progress: 100,
      rendition: rendition('kept-end'),
    })
    // A new job on the same printer closes the one before.
    const dropped = await openCameraJob(db, {
      printerId: printerA,
      printerName: 'Fixture A1 mini',
      jobKey: 'bambu:2',
      jobName: 'Calibration cube',
    })
    expect(dropped.id).not.toBe(kept.id)
    const droppedPicture = await storeCameraPicture(db, {
      cameraId: printer,
      jobId: dropped.id,
      moment: 'start',
      progress: 5,
      rendition: rendition('dropped'),
    })
    await closeCameraJob(db, dropped.id, 'finished')
    // A later picture takes over as the camera's latest, which would otherwise keep the file.
    await storeCameraPicture(db, {
      cameraId: printer,
      jobId: null,
      moment: 'manual',
      progress: null,
      rendition: rendition('later'),
    })

    const offered = await listAttachableCameraJobs(db)
    expect(offered.map((job) => job.jobName)).toEqual(
      expect.arrayContaining(['Camera Benchy.gcode.3mf', 'Calibration cube']),
    )
    expect(suggestCameraJob(offered, ['Camera Benchy.3mf'])).toBe(kept.id)
    expect(suggestCameraJob(offered, ['Something else.stl'])).toBeNull()

    const { id: printRunId } = await logPrint(db, {
      modelId: model,
      userId: member,
      status: 'success',
    })
    await attachCameraJob(db, kept.id, printRunId)
    const { id: otherRun } = await logPrint(db, {
      modelId: model,
      userId: member,
      status: 'success',
    })
    await expect(attachCameraJob(db, kept.id, otherRun)).rejects.toThrow(/already attached/)
    expect(
      (await listCameraPicturesForPrints(db, [printRunId])).get(printRunId)?.map((p) => p.moment),
    ).toEqual(['start', 'end'])

    // A saved photo shares the picture's file: deleting the photo must leave the picture.
    const photoId = await saveCameraPictureToPhotos(db, keptPicture!, member)
    expect(await saveCameraPictureToPhotos(db, keptPicture!, member)).toBe(photoId)
    const keptFile = await readCameraPictureFile(db, 'picture', keptPicture!)
    await deletePhoto(db, photoId)
    expect(await store.has(keptFile!.imageKey)).toBe(true)

    const droppedFile = await readCameraPictureFile(db, 'picture', droppedPicture!)
    expect(
      await pruneCameraPictures(db, 14, new Date(Date.now() + 15 * DAY)),
    ).toBeGreaterThanOrEqual(1)
    expect(await readCameraPictureFile(db, 'picture', droppedPicture!)).toBeNull()
    expect(await store.has(droppedFile!.imageKey)).toBe(false)
    expect(await readCameraPictureFile(db, 'picture', keptPicture!)).not.toBeNull()
    expect(await store.has(keptFile!.imageKey)).toBe(true)
  })

  it('keeps the pictures when Blink is disconnected', async () => {
    const before = await db
      .select({ id: schema.printCameraSnapshots.id })
      .from(schema.printCameraSnapshots)
    await disconnectBlink(db, admin)
    const after = await db
      .select({ id: schema.printCameraSnapshots.id })
      .from(schema.printCameraSnapshots)
    expect(after.length).toBe(before.length)
    expect((await readBlinkSettings(db)).connected).toBe(false)
  })
})
