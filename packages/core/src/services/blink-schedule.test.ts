// @covers PRINTER-003
import { describe, expect, it } from 'vitest'
import { planCameraTick, type CameraMoment, type CameraPlanInput } from './blink-schedule'

const MIN = 60_000
const now = 1_000 * MIN

function input(
  overrides: Partial<CameraPlanInput> & { taken?: CameraMoment[]; lastTakenAgo?: number },
) {
  const { taken = [], lastTakenAgo, ...rest } = overrides
  return {
    now,
    state: 'printing',
    printingSince: now - 30 * MIN,
    intervalMin: 10,
    job: {
      startedAt: now - 30 * MIN,
      moments: new Set(taken),
      lastMoment: taken.at(-1) ?? null,
      lastTakenAt: lastTakenAgo === undefined ? null : now - lastTakenAgo,
    },
    lastAttemptAt: lastTakenAgo === undefined ? null : now - lastTakenAgo,
    failures: 0,
    requested: false,
    ...rest,
  } satisfies CameraPlanInput
}

describe('when a camera takes a picture', () => {
  it.each<[string, Parameters<typeof input>[0], ReturnType<typeof planCameraTick>]>([
    [
      'waits for the first layer before the start picture',
      { printingSince: now - 30_000 },
      { snap: null, close: null },
    ],
    [
      'takes the start picture a minute in',
      { printingSince: now - MIN },
      { snap: 'start', close: null },
    ],
    [
      'takes a progress picture once the interval has passed',
      { taken: ['start'], lastTakenAgo: 10 * MIN },
      { snap: 'progress', close: null },
    ],
    [
      'waits out the rest of the interval',
      { taken: ['start'], lastTakenAgo: 9 * MIN },
      { snap: null, close: null },
    ],
    [
      'takes one picture when a print pauses',
      { state: 'paused', taken: ['start'], lastTakenAgo: 2 * MIN },
      { snap: 'paused', close: null },
    ],
    [
      'takes no second picture during the same pause',
      { state: 'paused', taken: ['start', 'paused'], lastTakenAgo: 20 * MIN },
      { snap: null, close: null },
    ],
    [
      'takes an end picture when the print finishes',
      { state: 'finished', taken: ['start'], lastTakenAgo: 3 * MIN },
      { snap: 'end', close: null },
    ],
    [
      'closes a finished job once it has its end picture',
      { state: 'finished', taken: ['start', 'end'], lastTakenAgo: MIN },
      { snap: null, close: 'finished' },
    ],
    [
      'closes a failed job as failed',
      { state: 'failed', taken: ['start', 'end'], lastTakenAgo: MIN },
      { snap: null, close: 'failed' },
    ],
    [
      'closes a job whose printer went idle without finishing',
      { state: 'idle', taken: ['start'] },
      { snap: null, close: 'stopped' },
    ],
    [
      'keeps a job open while the printer is briefly out of touch',
      { state: null, taken: ['start'], lastTakenAgo: 30 * MIN },
      { snap: null, close: null },
    ],
    [
      'gives up on a job the printer has said nothing about for half a day',
      { state: null, taken: ['start'], lastTakenAgo: 13 * 60 * MIN },
      { snap: null, close: 'stopped' },
    ],
    [
      'takes a picture someone asked for',
      { taken: ['start'], lastTakenAgo: 2 * MIN, requested: true },
      { snap: 'manual', close: null },
    ],
    [
      'takes a picture asked for between jobs',
      { job: null, state: 'idle', requested: true },
      { snap: 'manual', close: null },
    ],
    [
      'takes nothing between jobs unless asked',
      { job: null, state: 'idle' },
      { snap: null, close: null },
    ],
  ])('%s', (_name, overrides, expected) => {
    expect(planCameraTick(input(overrides))).toEqual(expected)
  })

  it('never makes two attempts on one camera within a minute, whoever asks', () => {
    const recent = { lastAttemptAt: now - 30_000 }
    expect(planCameraTick(input({ ...recent, requested: true, taken: ['start'] }))).toEqual({
      snap: null,
      close: null,
    })
    expect(planCameraTick(input({ ...recent, state: 'finished', taken: ['start'] }))).toEqual({
      snap: null,
      close: null,
    })
    expect(planCameraTick(input({ ...recent, job: null, state: 'idle', requested: true }))).toEqual(
      { snap: null, close: null },
    )
  })

  it('retries a failed picture once, then waits a whole interval before waking the camera again', () => {
    const failedOnce = input({
      taken: ['start'],
      lastTakenAgo: 20 * MIN,
      lastAttemptAt: now - MIN,
      failures: 1,
    })
    expect(planCameraTick(failedOnce).snap).toBe('progress')

    const failedTwice = { ...failedOnce, failures: 2 }
    expect(planCameraTick(failedTwice).snap).toBeNull()
    expect(planCameraTick({ ...failedTwice, lastAttemptAt: now - 10 * MIN }).snap).toBe('progress')
  })

  it('still starts taking pictures when the start picture keeps failing', () => {
    const failing = input({
      printingSince: now - 20 * MIN,
      failures: 2,
      lastAttemptAt: now - 2 * MIN,
    })
    expect(planCameraTick(failing).snap).toBeNull()
    expect(planCameraTick({ ...failing, lastAttemptAt: now - 10 * MIN }).snap).toBe('start')
  })

  it('closes a finished job without an end picture after the retry also fails', () => {
    const plan = planCameraTick(
      input({ state: 'finished', taken: ['start'], failures: 2, lastAttemptAt: now - 2 * MIN }),
    )
    expect(plan).toEqual({ snap: null, close: 'finished' })
  })
})
