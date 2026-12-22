/**
 * Printers a request can be assigned to.
 *
 * PrintBench knows printers from two places: networked ones it can send files
 * to, and Bambu ones it watches through the cloud. For the queue the
 * difference does not matter, because assigning only records where a job is
 * going, so both are offered as one list.
 */

import { sql } from 'drizzle-orm'
import type { Database } from '@pb/db'

export interface QueuePrinter {
  id: string
  name: string
  kind: 'network' | 'bambu'
}

/** By name. A Bambu printer counts once an admin has chosen to show it. */
export async function listQueuePrinters(db: Database): Promise<QueuePrinter[]> {
  const rows = await db.execute<{ id: string; name: string; kind: QueuePrinter['kind'] }>(sql`
    SELECT id, name, 'network' AS kind FROM print_hosts
    UNION ALL
    SELECT id, name, 'bambu' AS kind FROM bambu_cloud_printers WHERE selected
    ORDER BY name, id`)
  return rows.rows
}

export async function resolveQueuePrinter(db: Database, id: string): Promise<QueuePrinter | null> {
  return (await listQueuePrinters(db)).find((printer) => printer.id === id) ?? null
}
