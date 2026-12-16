import { ApiError, moveModel } from '@pb/api'
import { MoveError } from '@pb/core'
import { apiRoute } from '@/lib/api/handler'
import { prepareModelMove, reserveModelMove } from '@/lib/model-move'

export const POST = apiRoute(moveModel, async ({ db, params, body, user, audit, setLocation }) => {
  try {
    const { model, source, destination, path } = await prepareModelMove(
      db,
      params.publicId,
      body.destinationLibraryId,
      body.destinationPath,
    )
    const result = await reserveModelMove(db, model, source, destination, path, user?.id)
    if (!result.ok) throw new ApiError('conflict', result.error)
    await audit(
      'model.moved',
      { type: 'model', id: params.publicId, label: model.name },
      { from: source.name, to: destination.name },
    )
    setLocation(`/models/${params.publicId}`)
    return { queued: true }
  } catch (error) {
    if (error instanceof MoveError) throw new ApiError('conflict', error.message)
    throw error
  }
})
