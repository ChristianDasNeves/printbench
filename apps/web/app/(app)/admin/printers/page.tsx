import { desc } from 'drizzle-orm'
import { getSessionUser } from '@pb/auth'
import { can, getSetting } from '@pb/core'
import { readBambuMonitorSettings } from '@pb/core/bambu-monitor'
import { readBlinkSettings } from '@pb/core/blink-monitor'
import { getDb, schema } from '@pb/db'
import { PageHeader } from '@/components/shell/page-header'
import { NotPermitted } from '@/components/shell/not-permitted'
import { PrinterList } from './printer-list'
import { BambuCloudSettings } from './bambu-cloud-settings'
import { BlinkCameraSettings } from './blink-camera-settings'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Printers' }

export default async function PrintersPage() {
  const user = await getSessionUser()
  if (
    !can({ id: user?.id ?? '', role: user?.role ?? null, banned: user?.banned }, 'printhost:manage')
  ) {
    return <NotPermitted what="printer management" />
  }

  const db = getDb()
  const [bambu, blink, retentionDays, hosts] = await Promise.all([
    readBambuMonitorSettings(db),
    readBlinkSettings(db),
    getSetting(db, 'cameraSnapshotRetentionDays'),
    db
      .select({
        id: schema.printHosts.id,
        name: schema.printHosts.name,
        protocol: schema.printHosts.protocol,
        endpoint: schema.printHosts.endpoint,
        credentials: schema.printHosts.credentials,
        lastSeenOk: schema.printHosts.lastSeenOk,
      })
      .from(schema.printHosts)
      .orderBy(desc(schema.printHosts.createdAt)),
  ])

  return (
    <>
      <PageHeader
        title="Printers"
        description="Manage networked printers, Bambu Cloud monitoring and Blink cameras. Send Bambu print jobs using Bambu Studio."
      />

      <BambuCloudSettings settings={bambu} />

      <BlinkCameraSettings settings={blink} retentionDays={retentionDays} />

      <PrinterList
        hosts={hosts.map((host) => ({
          id: host.id,
          name: host.name,
          protocol: host.protocol,
          endpoint: host.endpoint,
          // Only whether a key exists ever reaches the browser, never the key.
          hasApiKey: host.credentials != null,
          lastSeenOk: host.lastSeenOk?.toISOString() ?? null,
        }))}
      />
    </>
  )
}
