/**
 * When a camera watching a Bambu printer should take a picture.
 *
 * Pure, so every rule can be checked without Blink, Postgres or a clock. The
 * worker gathers the inputs, asks, and does what it is told.
 *
 * Each picture wakes a battery camera and is a call to an API Blink never
 * published, so the rules lean towards fewer pictures: a minimum gap between
 * any two attempts, one retry after a failure and no more, and nothing at all
 * while the printer is idle or out of touch.
 */

export type CameraMoment = 'start' | 'progress' | 'paused' | 'end' | 'manual'
export type CameraJobEnd = 'finished' | 'failed' | 'stopped'

/** The printer as the Bambu monitor last reported it; null when it cannot say. */
export type CameraPrinterState =
  'idle' | 'preparing' | 'printing' | 'paused' | 'finished' | 'failed' | 'unknown' | null

export interface CameraPlanInput {
  now: number
  state: CameraPrinterState
  /** Since when the printer has been seen printing, by this worker. */
  printingSince: number | null
  /** Minutes between progress pictures. */
  intervalMin: number
  /** The job open for this printer, if any. */
  job: {
    startedAt: number
    moments: ReadonlySet<CameraMoment>
    lastMoment: CameraMoment | null
    lastTakenAt: number | null
  } | null
  lastAttemptAt: number | null
  /** Failed attempts since the last picture that worked. */
  failures: number
  /** Someone pressed "Take one now". */
  requested: boolean
}

export interface CameraPlan {
  snap: CameraMoment | null
  close: CameraJobEnd | null
}

/** No two attempts on one camera closer than this, whoever asks. */
export const MIN_ATTEMPT_GAP_MS = 60_000
/** Lets the first layer go down before the start picture. */
export const START_DELAY_MS = 60_000
/** A job whose printer has said nothing for this long is over. */
export const SILENT_JOB_MS = 12 * 60 * 60_000
/** One retry after a failure; then the camera waits for its next due picture. */
const MAX_RETRIES = 1

const ACTIVE = new Set<CameraPrinterState>(['preparing', 'printing', 'paused'])

export function isActivePrinterState(state: CameraPrinterState): boolean {
  return ACTIVE.has(state)
}

export function planCameraTick(input: CameraPlanInput): CameraPlan {
  const { now, state, job, intervalMin, lastAttemptAt, failures } = input
  const rested = lastAttemptAt === null || now - lastAttemptAt >= MIN_ATTEMPT_GAP_MS
  const gaveUp = failures > MAX_RETRIES
  const none: CameraPlan = { snap: null, close: null }

  if (!job) {
    // A picture asked for between jobs still updates the camera's latest picture.
    return input.requested && rested ? { snap: 'manual', close: null } : none
  }

  if (state === 'finished' || state === 'failed') {
    if (job.moments.has('end') || gaveUp) return { snap: null, close: state }
    return { snap: rested ? 'end' : null, close: null }
  }

  if (state === 'idle') return { snap: null, close: 'stopped' }

  if (!isActivePrinterState(state)) {
    // Out of touch. The job may well still be running, so wait, but not for ever.
    const heard = job.lastTakenAt ?? job.startedAt
    return now - heard > SILENT_JOB_MS ? { snap: null, close: 'stopped' } : none
  }

  if (!rested) return none
  if (input.requested) return { snap: 'manual', close: null }

  if (state === 'paused') {
    // One picture per pause: it is usually the moment someone wants to look.
    return job.lastMoment === 'paused' || gaveUp ? none : { snap: 'paused', close: null }
  }

  if (state !== 'printing') return none

  const first = !job.moments.has('start')
  if (first) {
    const since = input.printingSince ?? now
    if (now - since < START_DELAY_MS) return none
    if (!gaveUp) return { snap: 'start', close: null }
  }

  // After two failures the camera waits a whole interval from the last attempt,
  // so a camera that cannot take pictures is not woken every minute.
  const from = gaveUp ? (lastAttemptAt ?? now) : (job.lastTakenAt ?? job.startedAt)
  return now - from >= intervalMin * 60_000
    ? { snap: first ? 'start' : 'progress', close: null }
    : none
}
