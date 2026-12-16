import { revalidatePath } from 'next/cache'
import { getDb } from '@pb/db'
import { audit } from '@/lib/audit'
import { reserveModelMove } from '@/lib/model-move'

export async function queueModelMove(
  user: Parameters<typeof audit>[0],
  model: { id: string; publicId: string; name: string; path: string },
  source: { id: string; name: string },
  destination: { id: string; name: string },
  destinationPath: string,
) {
  const result = await reserveModelMove(
    getDb(),
    model,
    source,
    destination,
    destinationPath,
    user.id,
  )
  if (!result.ok) return result
  await audit(
    user,
    'model.moved',
    { type: 'model', id: model.publicId, label: model.name },
    {
      from: source.name,
      to: destination.name,
    },
  )
  revalidatePath(`/models/${model.publicId}`)
  revalidatePath('/models')
  return { ok: true as const }
}
