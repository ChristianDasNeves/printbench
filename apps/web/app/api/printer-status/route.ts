import { getSessionUser } from '@pb/auth'
import { can } from '@pb/core'
import { readBambuDashboard } from '@pb/core/bambu-monitor'
import { readCameraDashboard } from '@pb/core/camera-pictures'
import { getDb } from '@pb/db'

const headers = { 'cache-control': 'private, no-store' }

export async function GET(): Promise<Response> {
  const user = await getSessionUser()
  if (!user) return Response.json({ error: 'Sign-in required' }, { status: 401, headers })
  if (!can({ id: user.id, role: user.role, banned: user.banned }, 'printhost:view-status')) {
    return Response.json({ error: 'Not permitted' }, { status: 403, headers })
  }
  try {
    const db = getDb()
    const [printers, cameras] = await Promise.all([readBambuDashboard(db), readCameraDashboard(db)])
    return Response.json({ printers, cameras }, { headers })
  } catch {
    return Response.json({ error: 'Printer status is unavailable' }, { status: 503, headers })
  }
}
