import { eq } from 'drizzle-orm'
import {
  MoveError,
  assertIndexedPathFree,
  assertMoveAllowed,
  assertMoveLibraries,
  createStorageAdapter,
  resolveLibraryLocation,
} from '@pb/core'
import { schema, type Database } from '@pb/db'
import { MOVE_PATH_LIMIT, getStartedQueue } from '@pb/jobs'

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
export async function prepareModelMove(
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

  assertMoveLibraries(found.library, destinationRow)
  if (destinationPath && destinationPath.length > MOVE_PATH_LIMIT) {
    throw new MoveError('That destination path is too long.')
  }
  const checked = await assertMoveAllowed(
    db,
    createStorageAdapter(await resolveLibraryLocation(db, found.library)),
    createStorageAdapter(await resolveLibraryLocation(db, destinationRow)),
    found.model.id,
    { destinationPath },
  )

  return {
    model: found.model,
    source: found.library,
    destination: destinationRow,
    path: checked.destinationPath,
  }
}

export async function reserveModelMove(
  db: Database,
  model: { id: string; name: string; path: string },
  source: { id: string },
  destination: { id: string },
  destinationPath: string,
  requestedBy?: string,
) {
  const queue = await getStartedQueue()
  const queued = await queue.sendModelMove(
    {
      modelId: model.id,
      sourceLibraryId: source.id,
      destinationLibraryId: destination.id,
      ...(destinationPath === model.path ? { indexedPath: destinationPath } : { destinationPath }),
      requestedBy,
      modelName: model.name,
    },
    () => assertIndexedPathFree(db, destination.id, destinationPath),
  )
  if (queued === 'model_busy')
    return { ok: false as const, error: 'A move is already queued for this model.' }
  if (queued === 'path_busy')
    return {
      ok: false as const,
      error: 'Another move is already queued for this destination path.',
    }
  return { ok: true as const }
}
