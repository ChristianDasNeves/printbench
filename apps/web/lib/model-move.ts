import { eq } from 'drizzle-orm'
import {
  MoveError,
  assertMoveAllowed,
  createStorageAdapter,
  resolveLibraryLocation,
} from '@pb/core'
import { schema, type Database } from '@pb/db'
import { JOB, getStartedQueue } from '@pb/jobs'

export async function locateForMove(db: Database, publicId: string) {
  const rows = await db
    .select({ model: schema.models, library: schema.libraries })
    .from(schema.models)
    .innerJoin(schema.libraries, eq(schema.libraries.id, schema.models.libraryId))
    .where(eq(schema.models.publicId, publicId))
    .limit(1)

  return rows[0]
}

// Both callers authorise model:edit before starting the same worker job.
export async function enqueueModelMove(
  db: Database,
  publicId: string,
  destinationLibraryId: string,
  destinationPath?: string,
) {
  const found = await locateForMove(db, publicId)
  if (!found) throw new MoveError('That model no longer exists.')

  const destinationRows = await db
    .select()
    .from(schema.libraries)
    .where(eq(schema.libraries.id, destinationLibraryId))
    .limit(1)

  const destinationRow = destinationRows[0]
  if (!destinationRow) throw new MoveError('That library no longer exists.')

  if (destinationRow.removalMode || found.library.removalMode) {
    throw new MoveError('A library being removed cannot take part in a move.')
  }
  await assertMoveAllowed(
    db,
    createStorageAdapter(await resolveLibraryLocation(db, found.library)),
    createStorageAdapter(await resolveLibraryLocation(db, destinationRow)),
    found.model.id,
    { destinationPath },
  )

  // The web process only sends jobs; start its queue before the first move.
  const queue = await getStartedQueue()
  const job = await queue.send(
    JOB.modelMove,
    {
      modelId: found.model.id,
      destinationLibraryId,
      destinationPath,
    },
    { singletonKey: `move:${found.model.id}` },
  )

  if (!job) throw new MoveError('A move for this model is already queued.')
  return { name: found.model.name, from: found.library.name, to: destinationRow.name }
}
