import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { schema, type Database } from '@pb/db'
import { getPhotoStore, photoKey } from '../previews/photo-store'
import { MAX_PHOTOS_PER_MODEL, PhotoValidationError, photoKeyInUse } from './photo-service'
import type { CameraJobEnd, CameraMoment } from './blink-schedule'
import { MIN_ATTEMPT_GAP_MS } from './blink-schedule'

/*
 * Pictures a camera takes of a Bambu print, grouped by job.
 *
 * A running job knows its name but not which model it is printing, so the
 * pictures gather on a job until someone logs the print and attaches the job.
 * Jobs nobody attaches are deleted after the admin's retention period; those
 * attached stay with the print.
 *
 * The files live in the photo store beside uploaded photos, so backups carry
 * them and "Save to photos" can reuse a file without copying it.
 */

const {
  printCameraJobs: jobs,
  printCameraSnapshots: pictures,
  blinkCameras: cameras,
  bambuCloudPrinters: printers,
} = schema

/** Pictures kept per job. Past it, every other progress picture is thinned out. */
export const MAX_PICTURES_PER_JOB = 150

export interface CameraRendition {
  image: { data: Buffer; width: number; height: number }
  thumb: { data: Buffer }
}

export interface OpenCameraJob {
  id: string
  jobKey: string
  startedAt: Date
  moments: Set<CameraMoment>
  lastMoment: CameraMoment | null
  lastTakenAt: Date | null
}

/** Files nothing points at any more. A file that will not delete is waste, not an error. */
async function releaseKeys(db: Database, keys: Iterable<string>) {
  const store = getPhotoStore()
  for (const key of new Set(keys)) {
    if (!(await photoKeyInUse(db, key))) await store.delete(key).catch(() => undefined)
  }
}

export async function readOpenCameraJob(
  db: Database,
  printerId: string,
): Promise<OpenCameraJob | null> {
  const [job] = await db
    .select({ id: jobs.id, jobKey: jobs.jobKey, startedAt: jobs.startedAt })
    .from(jobs)
    .where(and(eq(jobs.bambuPrinterId, printerId), isNull(jobs.endedAt)))
  if (!job) return null
  const taken = await db
    .select({ moment: pictures.moment, takenAt: pictures.takenAt })
    .from(pictures)
    .where(eq(pictures.jobId, job.id))
    .orderBy(asc(pictures.takenAt))
  const last = taken.at(-1)
  return {
    ...job,
    moments: new Set(taken.map(({ moment }) => moment)),
    lastMoment: last?.moment ?? null,
    lastTakenAt: last?.takenAt ?? null,
  }
}

/**
 * The job a printer is running now, opened if new. A different job still open
 * on the printer is closed first: its end was missed.
 */
export async function openCameraJob(
  db: Database,
  job: { printerId: string; printerName: string; jobKey: string; jobName: string | null },
  now = new Date(),
): Promise<OpenCameraJob> {
  const open = await readOpenCameraJob(db, job.printerId)
  if (open?.jobKey === job.jobKey) return open
  await db.transaction(async (tx) => {
    if (open) {
      await tx
        .update(jobs)
        .set({ endedAt: now, endState: 'stopped' })
        .where(and(eq(jobs.id, open.id), isNull(jobs.endedAt)))
    }
    await tx
      .insert(jobs)
      .values({
        bambuPrinterId: job.printerId,
        printerName: job.printerName,
        jobKey: job.jobKey.slice(0, 512),
        jobName: job.jobName?.slice(0, 512) ?? null,
        startedAt: now,
      })
      .onConflictDoNothing()
  })
  return (await readOpenCameraJob(db, job.printerId))!
}

export async function closeCameraJob(
  db: Database,
  jobId: string,
  end: CameraJobEnd,
  now = new Date(),
) {
  await db
    .update(jobs)
    .set({ endedAt: now, endState: end })
    .where(and(eq(jobs.id, jobId), isNull(jobs.endedAt)))
}

/**
 * Stores a picture as the camera's latest, and on its job when one is running.
 * The renditions come from @pb/mesh's renderPhoto, as uploaded photos do.
 */
export async function storeCameraPicture(
  db: Database,
  input: {
    cameraId: string
    jobId: string | null
    moment: CameraMoment
    progress: number | null
    rendition: CameraRendition
    takenAt?: Date
  },
): Promise<string | null> {
  const { image, thumb } = input.rendition
  const imageKey = photoKey(image.data, 'image')
  const thumbKey = photoKey(thumb.data, 'thumb')
  const store = getPhotoStore()
  await store.write(imageKey, image.data)
  await store.write(thumbKey, thumb.data)

  const takenAt = input.takenAt ?? new Date()
  const progress =
    input.progress === null ? null : Math.max(0, Math.min(100, Math.round(input.progress)))
  const released: string[] = []
  const id = await db.transaction(async (tx) => {
    const [previous] = await tx
      .select({ image: cameras.latestImageKey, thumb: cameras.latestThumbKey })
      .from(cameras)
      .where(eq(cameras.id, input.cameraId))
      .for('update')
    // The picture it replaces may be on nothing else, such as a test picture from Admin.
    if (previous?.image) released.push(previous.image)
    if (previous?.thumb) released.push(previous.thumb)
    await tx
      .update(cameras)
      .set({
        latestImageKey: imageKey,
        latestThumbKey: thumbKey,
        latestWidth: image.width,
        latestHeight: image.height,
      })
      .where(eq(cameras.id, input.cameraId))
    if (!input.jobId) return null
    const [row] = await tx
      .insert(pictures)
      .values({
        jobId: input.jobId,
        moment: input.moment,
        progress,
        imageKey,
        thumbKey,
        width: image.width,
        height: image.height,
        byteSize: image.data.byteLength,
        takenAt,
      })
      .returning({ id: pictures.id })
    released.push(...(await thinJob(tx, input.jobId)))
    return row?.id ?? null
  })
  await releaseKeys(db, released)
  return id
}

/**
 * Keeps a long print's pictures under the cap by dropping every other progress
 * picture, oldest first. Start, pause, end and asked-for pictures always stay.
 */
async function thinJob(tx: Pick<Database, 'execute'>, jobId: string): Promise<string[]> {
  const removed = await tx.execute<{ image_key: string; thumb_key: string }>(sql`
    with counted as (select count(*) as total from print_camera_snapshots where job_id = ${jobId}),
    ranked as (
      select id, row_number() over (order by taken_at) as position
      from print_camera_snapshots
      where job_id = ${jobId} and moment = 'progress'
    )
    delete from print_camera_snapshots
    where id in (
      select id from ranked
      where (select total from counted) > ${MAX_PICTURES_PER_JOB} and position % 2 = 0
    )
    returning image_key, thumb_key
  `)
  return removed.rows.flatMap((row) => [row.image_key, row.thumb_key])
}

/**
 * Deletes jobs nobody attached to a print once they are older than the
 * retention period, with their pictures. Returns how many jobs went.
 */
export async function pruneCameraPictures(
  db: Database,
  retentionDays: number,
  now = new Date(),
): Promise<number> {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000)
  const { jobCount, keys } = await db.transaction(async (tx) => {
    const gone = await tx
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(isNull(jobs.printRunId), isNotNull(jobs.endedAt), lt(jobs.endedAt, cutoff)))
      .for('update', { skipLocked: true })
    if (!gone.length) return { jobCount: 0, keys: [] as string[] }
    const ids = gone.map(({ id }) => id)
    const files = await tx
      .select({ image: pictures.imageKey, thumb: pictures.thumbKey })
      .from(pictures)
      .where(inArray(pictures.jobId, ids))
    // Pictures go with their job (on delete cascade).
    await tx.delete(jobs).where(inArray(jobs.id, ids))
    return { jobCount: ids.length, keys: files.flatMap(({ image, thumb }) => [image, thumb]) }
  })
  await releaseKeys(db, keys)
  return jobCount
}

/* ------------------------------------------------------------------ *
 * Print history
 * ------------------------------------------------------------------ */

export interface AttachableCameraJob {
  id: string
  printerName: string
  jobName: string | null
  startedAt: string
  endedAt: string | null
  pictureCount: number
  /** A few pictures to recognise the job by. */
  previewIds: string[]
}

/**
 * Jobs with pictures that no print has claimed yet, newest first, for the
 * log-a-print form. The nightly prune keeps them within the retention period.
 */
export async function listAttachableCameraJobs(db: Database): Promise<AttachableCameraJob[]> {
  const rows = await db
    .select({
      id: jobs.id,
      printerName: jobs.printerName,
      jobName: jobs.jobName,
      startedAt: jobs.startedAt,
      endedAt: jobs.endedAt,
      pictureCount: sql<number>`count(${pictures.id})::int`,
    })
    .from(jobs)
    .innerJoin(pictures, eq(pictures.jobId, jobs.id))
    .where(isNull(jobs.printRunId))
    .groupBy(jobs.id)
    .orderBy(desc(jobs.startedAt))
    .limit(20)
  const previews = await previewIdsFor(
    db,
    rows.map(({ id }) => id),
  )
  return rows.map((row) => ({
    ...row,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt?.toISOString() ?? null,
    previewIds: previews.get(row.id) ?? [],
  }))
}

async function previewIdsFor(db: Database, jobIds: string[]) {
  const map = new Map<string, string[]>()
  if (!jobIds.length) return map
  // The last few, in order: the end of a job shows what it made.
  const ranked = await db
    .select({ id: pictures.id, jobId: pictures.jobId })
    .from(pictures)
    .where(inArray(pictures.jobId, jobIds))
    .orderBy(desc(pictures.takenAt))
  for (const row of ranked) {
    const list = map.get(row.jobId) ?? []
    if (list.length < 4) list.push(row.id)
    map.set(row.jobId, list)
  }
  for (const list of map.values()) list.reverse()
  return map
}

/**
 * The unclaimed job whose name matches one of the model's files, to suggest in
 * the form. Only a suggestion: the person logging the print confirms it.
 */
export function suggestCameraJob(
  jobsOffered: Pick<AttachableCameraJob, 'id' | 'jobName'>[],
  fileNames: string[],
): string | null {
  const stem = (name: string) =>
    name
      .toLowerCase()
      .replace(/\.(gcode\.)?3mf$|\.gcode$|\.stl$|\.obj$|\.ply$|\.step$/i, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  const wanted = new Set(fileNames.map(stem).filter(Boolean))
  const matches = jobsOffered.filter((job) => job.jobName && wanted.has(stem(job.jobName)))
  // Two jobs of the same file cannot be told apart by name, so neither is suggested.
  return matches.length === 1 ? matches[0]!.id : null
}

/** Claims a job's pictures for a print. Refuses a job another print has already claimed. */
export async function attachCameraJob(db: Database, jobId: string, printRunId: string) {
  if (!z.uuid().safeParse(jobId).success) throw new PhotoValidationError('Choose a camera job.')
  const rows = await db
    .update(jobs)
    .set({ printRunId })
    .where(and(eq(jobs.id, jobId), isNull(jobs.printRunId)))
    .returning({ id: jobs.id })
  if (!rows.length) {
    throw new PhotoValidationError('Those camera pictures are already attached to another print.')
  }
}

export interface PrintCameraPicture {
  id: string
  moment: CameraMoment
  progress: number | null
  takenAt: string
}

export async function listCameraPicturesForPrints(
  db: Database,
  printRunIds: string[],
): Promise<Map<string, PrintCameraPicture[]>> {
  const map = new Map<string, PrintCameraPicture[]>()
  if (!printRunIds.length) return map
  const rows = await db
    .select({
      printRunId: jobs.printRunId,
      id: pictures.id,
      moment: pictures.moment,
      progress: pictures.progress,
      takenAt: pictures.takenAt,
    })
    .from(pictures)
    .innerJoin(jobs, eq(jobs.id, pictures.jobId))
    .where(inArray(jobs.printRunId, printRunIds))
    .orderBy(asc(pictures.takenAt))
  for (const { printRunId, takenAt, ...picture } of rows) {
    if (!printRunId) continue
    const list = map.get(printRunId) ?? []
    list.push({ ...picture, takenAt: takenAt.toISOString() })
    map.set(printRunId, list)
  }
  return map
}

/** What the serving route needs: the keys, and who may see them. */
export async function readCameraPictureFile(
  db: Database,
  kind: 'picture' | 'camera',
  id: string,
): Promise<{ imageKey: string; thumbKey: string; printRunId: string | null } | null> {
  if (!z.uuid().safeParse(id).success) return null
  if (kind === 'camera') {
    const [row] = await db
      .select({ imageKey: cameras.latestImageKey, thumbKey: cameras.latestThumbKey })
      .from(cameras)
      .where(eq(cameras.id, id))
    return row?.imageKey && row.thumbKey
      ? { imageKey: row.imageKey, thumbKey: row.thumbKey, printRunId: null }
      : null
  }
  const [row] = await db
    .select({
      imageKey: pictures.imageKey,
      thumbKey: pictures.thumbKey,
      printRunId: jobs.printRunId,
    })
    .from(pictures)
    .innerJoin(jobs, eq(jobs.id, pictures.jobId))
    .where(eq(pictures.id, id))
  return row ?? null
}

/**
 * Makes a model photo of a camera picture, linked to the print. The file is
 * shared, not copied; deleting either leaves the other intact.
 */
export async function saveCameraPictureToPhotos(
  db: Database,
  pictureId: string,
  userId: string,
): Promise<string> {
  if (!z.uuid().safeParse(pictureId).success)
    throw new PhotoValidationError('Choose a camera picture.')
  const [picture] = await db
    .select({
      printRunId: jobs.printRunId,
      modelId: schema.printRuns.modelId,
      imageKey: pictures.imageKey,
      thumbKey: pictures.thumbKey,
      width: pictures.width,
      height: pictures.height,
      byteSize: pictures.byteSize,
      takenAt: pictures.takenAt,
    })
    .from(pictures)
    .innerJoin(jobs, eq(jobs.id, pictures.jobId))
    .innerJoin(schema.printRuns, eq(schema.printRuns.id, jobs.printRunId))
    .where(eq(pictures.id, pictureId))
  if (!picture) throw new PhotoValidationError('That camera picture is not attached to a print.')
  const [existing] = await db
    .select({ id: schema.modelPhotos.id })
    .from(schema.modelPhotos)
    .where(
      and(
        eq(schema.modelPhotos.modelId, picture.modelId),
        eq(schema.modelPhotos.imageKey, picture.imageKey),
      ),
    )
  if (existing) return existing.id
  const [{ total }] = (await db
    .select({ total: sql<number>`count(*)::int` })
    .from(schema.modelPhotos)
    .where(eq(schema.modelPhotos.modelId, picture.modelId))) as [{ total: number }]
  if (total >= MAX_PHOTOS_PER_MODEL) {
    throw new PhotoValidationError(
      `A model can hold ${MAX_PHOTOS_PER_MODEL} photos. Delete one to add another.`,
    )
  }
  const [photo] = await db
    .insert(schema.modelPhotos)
    .values({
      modelId: picture.modelId,
      printRunId: picture.printRunId,
      userId,
      caption: 'Camera picture',
      imageKey: picture.imageKey,
      thumbKey: picture.thumbKey,
      width: picture.width,
      height: picture.height,
      byteSize: picture.byteSize,
    })
    .returning({ id: schema.modelPhotos.id })
  return photo!.id
}

/** The model a camera picture's print belongs to, for permission checks and page refreshes. */
export async function cameraPictureModel(db: Database, pictureId: string) {
  if (!z.uuid().safeParse(pictureId).success) return null
  const [row] = await db
    .select({ modelId: schema.printRuns.modelId, publicId: schema.models.publicId })
    .from(pictures)
    .innerJoin(jobs, eq(jobs.id, pictures.jobId))
    .innerJoin(schema.printRuns, eq(schema.printRuns.id, jobs.printRunId))
    .innerJoin(schema.models, eq(schema.models.id, schema.printRuns.modelId))
    .where(eq(pictures.id, pictureId))
  return row ?? null
}

/* ------------------------------------------------------------------ *
 * Dashboard
 * ------------------------------------------------------------------ */

export interface CameraTile {
  cameraId: string
  cameraName: string
  onBattery: boolean | null
  /** The camera's latest picture; the URL changes when the picture does. */
  picture: {
    url: string
    fullUrl: string
    takenAt: string | null
    width: number
    height: number
  } | null
  pending: boolean
  /** Until when "Take one now" would be refused. */
  restingUntil: string | null
  problem: string | null
}

/** Camera tiles for the Dashboard, keyed by Bambu printer id. */
export async function readCameraDashboard(
  db: Database,
  now = new Date(),
): Promise<Record<string, CameraTile>> {
  const rows = await db
    .select({
      cameraId: cameras.id,
      cameraName: cameras.name,
      printerId: cameras.bambuPrinterId,
      onBattery: cameras.onBattery,
      thumbKey: cameras.latestThumbKey,
      width: cameras.latestWidth,
      height: cameras.latestHeight,
      lastSnapAt: cameras.lastSnapAt,
      lastAttemptAt: cameras.lastAttemptAt,
      pending: sql<boolean>`${cameras.snapRequestedAt} is not null`,
      lastError: cameras.lastError,
      status: schema.blinkConnection.status,
    })
    .from(cameras)
    .innerJoin(schema.blinkConnection, sql`true`)
    .innerJoin(printers, and(eq(printers.id, cameras.bambuPrinterId), eq(printers.selected, true)))
    .where(eq(cameras.missing, false))
  const tiles: Record<string, CameraTile> = {}
  for (const row of rows) {
    if (!row.printerId) continue
    const version = row.thumbKey ? row.thumbKey.slice(6, 18) : null
    const restingUntil = row.lastAttemptAt
      ? new Date(row.lastAttemptAt.getTime() + MIN_ATTEMPT_GAP_MS)
      : null
    tiles[row.printerId] = {
      cameraId: row.cameraId,
      cameraName: row.cameraName,
      onBattery: row.onBattery,
      picture:
        version && row.width && row.height
          ? {
              url: `/api/camera-pictures/camera/${row.cameraId}/thumb?v=${version}`,
              fullUrl: `/api/camera-pictures/camera/${row.cameraId}/image?v=${version}`,
              takenAt: row.lastSnapAt?.toISOString() ?? null,
              width: row.width,
              height: row.height,
            }
          : null,
      pending: row.pending,
      restingUntil: restingUntil && restingUntil > now ? restingUntil.toISOString() : null,
      problem:
        row.status === 'sign-in-required'
          ? 'The Blink sign-in needs renewing in Admin → Printers.'
          : row.lastError,
    }
  }
  return tiles
}

/** Jobs still open on printers that no camera watches any more, for the worker to close. */
export async function closeUnwatchedCameraJobs(db: Database, now = new Date()) {
  await db
    .update(jobs)
    .set({ endedAt: now, endState: 'stopped' })
    .where(
      and(
        isNull(jobs.endedAt),
        sql`not exists (select 1 from blink_cameras c where c.bambu_printer_id = ${jobs.bambuPrinterId})`,
      ),
    )
}

/** Only for the screenshot seed and tests: a finished job with pictures, as the worker would leave it. */
export async function seedCameraJob(
  db: Database,
  job: {
    printerName: string
    jobName: string
    startedAt: Date
    endedAt: Date
    pictures: {
      moment: CameraMoment
      progress: number | null
      takenAt: Date
      rendition: CameraRendition
    }[]
  },
): Promise<string> {
  const [row] = await db
    .insert(jobs)
    .values({
      printerName: job.printerName,
      jobKey: `seed:${job.jobName}:${job.startedAt.toISOString()}`,
      jobName: job.jobName,
      startedAt: job.startedAt,
      endedAt: job.endedAt,
      endState: 'finished',
    })
    .returning({ id: jobs.id })
  const store = getPhotoStore()
  for (const picture of job.pictures) {
    const imageKey = photoKey(picture.rendition.image.data, 'image')
    const thumbKey = photoKey(picture.rendition.thumb.data, 'thumb')
    await store.write(imageKey, picture.rendition.image.data)
    await store.write(thumbKey, picture.rendition.thumb.data)
    await db.insert(pictures).values({
      jobId: row!.id,
      moment: picture.moment,
      progress: picture.progress,
      imageKey,
      thumbKey,
      width: picture.rendition.image.width,
      height: picture.rendition.image.height,
      byteSize: picture.rendition.image.data.byteLength,
      takenAt: picture.takenAt,
    })
  }
  return row!.id
}
