import { ApiError, moveModel } from '@pb/api'
import { MoveError } from '@pb/core'
import { apiRoute } from '@/lib/api/handler'
import { enqueueModelMove } from '@/lib/model-move'

export const POST = apiRoute(moveModel, async ({ db, params, body, audit, setLocation }) => {
  try {
    const { name, from, to } = await enqueueModelMove(
      db,
      params.publicId,
      body.destinationLibraryId,
      body.destinationPath,
    )
    await audit('model.moved', { type: 'model', id: params.publicId, label: name }, { from, to })
    setLocation(`/models/${params.publicId}`)
    return { queued: true }
  } catch (error) {
    if (error instanceof MoveError) throw new ApiError('conflict', error.message)
    throw error
  }
})
