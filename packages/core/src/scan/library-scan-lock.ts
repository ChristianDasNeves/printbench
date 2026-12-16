import { setTimeout as delay } from 'node:timers/promises'
import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import { schema } from '@pb/db'
import type { Database } from '@pb/db'

/** A live lease is issued only while this process holds the database lock. */
export interface LibraryScanLock {
  readonly libraryId: string
}
export type ScanDb = Omit<Database, '$client'>
const leases = new WeakMap<LibraryScanLock, { owner: Database; session: ScanDb }>()

function libraryScanLockKey(libraryId: string): string {
  return 'printbench:library-scan:' + libraryId
}

export function assertLibraryScanLock(lease: LibraryScanLock, db: Database, libraryId: string) {
  const held = leases.get(lease)
  if (lease.libraryId !== libraryId || held?.owner !== db) {
    throw new Error('A live library scan lock is required')
  }
  return held.session
}

/**
 * A scan and publication of imported files share one library-wide mutex across
 * worker processes. Use a session lock so individual scan writes can commit
 * and expose progress, but can never outlive the connection owning the lock.
 * Try-lock retries release their connection while waiting, so competing scans
 * cannot consume the entire database pool.
 */
export async function withLibraryScanLock<T>(
  db: Database,
  libraryId: string,
  work: (lease: LibraryScanLock) => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (;;) {
    signal?.throwIfAborted()
    const client = await db.$client.connect()
    const lease = Object.freeze({ libraryId })
    // A checked-out client can emit errors even while we're waiting on storage.
    const invalidate = () => {
      leases.delete(lease)
    }
    client.on('error', invalidate)
    let reusable = false
    try {
      const session = drizzle(client, { schema })
      const key = libraryScanLockKey(libraryId)
      const locked = await session.execute<{ acquired: boolean }>(sql`
        SELECT pg_try_advisory_lock(hashtextextended(${key}, 0)) AS acquired
      `)
      if (locked.rows[0]?.acquired) {
        leases.set(lease, { owner: db, session })
        signal?.throwIfAborted()
        const result = await work(lease)
        invalidate()
        const unlocked = await session.execute<{ released: boolean }>(sql`
          SELECT pg_advisory_unlock(hashtextextended(${key}, 0)) AS released
        `)
        if (!unlocked.rows[0]?.released) throw new Error('Library scan lock lost')
        reusable = true
        return result
      }
      reusable = true
    } finally {
      invalidate()
      client.off('error', invalidate)
      // Never return a possibly locked connection to the pool.
      client.release(!reusable)
    }
    await delay(50, undefined, { signal })
  }
}

/** Hold both ends of a move so a scan queued by the preceding move cannot index half its files. */
export async function withLibraryScanLocks<T>(
  db: Database,
  libraryIds: string[],
  work: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  for (;;) {
    signal?.throwIfAborted()
    const result = await tryWithLibraryScanLocks(db, libraryIds, work, signal)
    if (result.acquired) return result.value
    await delay(50, undefined, { signal })
  }
}

/**
 * Recover scan history left running after an interrupted process.
 *
 * A running scan must hold the library lock. Only recover its records
 * while holding that same lock, and skip busy libraries without waiting.
 * The lock and history update share one database transaction.
 *
 * No filesystem access or inventory reconciliation is performed here.
 */
export async function recoverInterruptedScans(db: Database): Promise<number> {
  const candidates = await db
    .selectDistinct({ libraryId: schema.scanRuns.libraryId })
    .from(schema.scanRuns)
    .where(eq(schema.scanRuns.status, 'running'))

  let recovered = 0

  for (const { libraryId } of candidates) {
    recovered += await db.transaction(async (transaction) => {
      const locked = await transaction.execute<{ acquired: boolean }>(sql`
        SELECT pg_try_advisory_xact_lock(
          hashtextextended(${libraryScanLockKey(libraryId)}, 0)
        ) AS acquired
      `)

      if (!locked.rows[0]?.acquired) return 0

      const reason =
        'Scan interrupted before completion; recovered after its library lock was released.'

      const result = await transaction.execute(sql`
        UPDATE scan_runs
        SET status = 'failed',
            finished_at = clock_timestamp(),
            errors = (
              CASE
                WHEN errors IS NULL OR errors = 'null'::jsonb
                  THEN '[]'::jsonb
                WHEN jsonb_typeof(errors) = 'array'
                  THEN errors
                ELSE jsonb_build_array(errors)
              END
            ) || jsonb_build_array(jsonb_build_object('reason', ${reason}::text))
        WHERE library_id = ${libraryId}
          AND status = 'running'
      `)

      return result.rowCount ?? 0
    })
  }

  return recovered
}

/** A contended move gives the worker slot back to the queue after one attempt. */
export async function tryWithLibraryScanLocks<T>(
  db: Database,
  libraryIds: string[],
  work: () => Promise<T>,
  signal?: AbortSignal,
) {
  const ids = [...new Set(libraryIds)].sort()
  return db.transaction(async (transaction) => {
    for (const libraryId of ids) {
      const locked = await transaction.execute<{ acquired: boolean }>(sql`
          SELECT pg_try_advisory_xact_lock(hashtextextended(${libraryScanLockKey(libraryId)}, 0)) AS acquired
        `)
      if (!locked.rows[0]?.acquired) return { acquired: false as const }
    }
    signal?.throwIfAborted()
    return { acquired: true as const, value: await work() }
  })
}
