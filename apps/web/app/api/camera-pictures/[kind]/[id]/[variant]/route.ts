import { Readable } from 'node:stream'
import { getSessionUser } from '@pb/auth'
import { can, getPhotoStore } from '@pb/core'
import { readCameraPictureFile } from '@pb/core/camera-pictures'
import { getDb } from '@pb/db'

export const dynamic = 'force-dynamic'

/**
 * Serves a camera picture: one taken during a print job (`picture`), or a
 * camera's latest (`camera`).
 *
 * A picture attached to a logged print is part of that print's history, so
 * anyone who can see models can see it. Everything else shows what is on a
 * printer right now, which is for members, as Bambu status is. Delivery goes
 * through nginx in production, as photos do.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ kind: string; id: string; variant: string }> },
): Promise<Response> {
  const { kind, id, variant } = await params
  if ((kind !== 'picture' && kind !== 'camera') || (variant !== 'image' && variant !== 'thumb')) {
    return new Response('Not found', { status: 404 })
  }
  const user = await getSessionUser()
  const policyUser = { id: user?.id ?? '', role: user?.role ?? null, banned: user?.banned }
  if (!can(policyUser, 'model:view')) return new Response('Not permitted', { status: 403 })

  const file = await readCameraPictureFile(getDb(), kind, id)
  if (!file) return new Response('Not found', { status: 404 })
  if (!file.printRunId && !can(policyUser, 'printhost:view-status')) {
    return new Response('Not permitted', { status: 403 })
  }

  const key = variant === 'thumb' ? file.thumbKey : file.imageKey
  const store = getPhotoStore()
  const headers = {
    'content-type': 'image/webp',
    // A job's picture never changes. A camera's latest does, so it is only cached briefly;
    // the Dashboard asks for a new URL whenever the picture changes anyway.
    'cache-control':
      kind === 'picture' ? 'private, max-age=31536000, immutable' : 'private, max-age=30',
  }

  if (process.env.FILE_DELIVERY === 'xaccel') {
    return new Response(null, {
      status: 200,
      headers: { ...headers, 'x-accel-redirect': store.internalPath(key) },
    })
  }

  const data = await store.read(key)
  if (!data) return new Response('Not found', { status: 404 })
  return new Response(Readable.toWeb(Readable.from(data)) as ReadableStream, { headers })
}
