'use server'

import { requireUser } from '@pb/auth'
import { PolicyError } from '@pb/core'
import { CameraSettingsError, requestBlinkSnapshot } from '@pb/core/blink-monitor'
import { getDb } from '@pb/db'

/** "Take one now" on the Dashboard. The worker takes the picture within a few seconds. */
export async function requestCameraPicture(
  cameraId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const user = await requireUser()
    await requestBlinkSnapshot(
      getDb(),
      { id: user.id, role: user.role ?? null, banned: user.banned ?? false },
      cameraId,
    )
    return { ok: true }
  } catch (error) {
    if (error instanceof CameraSettingsError) return { ok: false, error: error.message }
    if (error instanceof PolicyError) return { ok: false, error: 'Not permitted.' }
    return { ok: false, error: 'Could not ask the camera for a picture.' }
  }
}
