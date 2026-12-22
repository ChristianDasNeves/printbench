import { getSessionUser } from '@pb/auth'
import { can, getSetting, listManagedPrinters } from '@pb/core'
import { readBambuMonitorSettings } from '@pb/core/bambu-monitor'
import { readBlinkSettings } from '@pb/core/blink-monitor'
import { getDb } from '@pb/db'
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
  const [bambu, blink, retentionDays, printers] = await Promise.all([
    readBambuMonitorSettings(db),
    readBlinkSettings(db),
    getSetting(db, 'cameraSnapshotRetentionDays'),
    listManagedPrinters(db),
  ])

  return (
    <>
      <PageHeader
        title="Printers"
        description="Every printer you own. Connecting one is optional, and lets PrintBench send it files or show what it is printing."
      />

      <PrinterList
        printers={printers.map((printer) => ({
          id: printer.id,
          name: printer.name,
          manufacturer: printer.manufacturer,
          model: printer.model,
          kind: printer.kind,
          monitored: printer.monitored,
          protocol: printer.protocol,
          endpoint: printer.endpoint,
          // Only whether a key exists ever reaches the browser, never the key.
          hasApiKey: printer.hasApiKey,
          lastSeenOk: printer.lastSeenOk?.toISOString() ?? null,
          openRequests: printer.openRequests,
          prints: printer.prints,
        }))}
      />

      <div className="mt-8">
        <BambuCloudSettings settings={bambu} />
      </div>

      <BlinkCameraSettings settings={blink} retentionDays={retentionDays} />
    </>
  )
}
