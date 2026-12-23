/**
 * Turns the Open 3D Printer Database into the list the printer form offers.
 *
 * The source is assembled from two other projects and names the same thing more
 * than one way: "Creality K1" is sometimes the manufacturer, a K1C has an empty
 * model, and twelve different Halots are all called "HALOT". Its `full_name` is
 * the reliable field, so manufacturer and model are worked out from that.
 */

export type PrinterTechnology = 'FDM' | 'SLA' | 'SLS'

export interface CatalogPrinter {
  manufacturer: string
  model: string
  technology: PrinterTechnology
  /** Width, depth and height, when the source has them. */
  buildVolumeMm?: [number, number, number]
}

/** The parts of a source record that are read. */
export interface SourcePrinter {
  manufacturer?: unknown
  model?: unknown
  full_name?: unknown
  technology?: unknown
  specs?: { build_volume_mm?: { x?: unknown; y?: unknown; z?: unknown } | null } | null
}

/**
 * Manufacturers the source spells more than one way, or confuses with a product
 * line or with the project a record was taken from. Keys are lower case.
 */
const MANUFACTURERS: Record<string, string> = {
  'creality k1': 'Creality',
  'elegoo neptune': 'Elegoo',
  epax: 'EPAX',
  flashforge: 'Flashforge',
  qidi: 'QIDI',
  uniformation: 'UniFormation',
  uvtools: 'Prusa',
  'voron design': 'Voron',
}

/** What `full_name` starts with where that is not the manufacturer as recorded. */
const NAME_PREFIXES: Record<string, string[]> = {
  'annex engineering': ['Annex'],
  'creality k1': ['Creality'],
  'elegoo neptune': ['Elegoo'],
  uvtools: ['UVtools Prusa'],
  'voron design': ['Voron'],
}

/** Resin printers the source files under FDM. */
const RESIN = new Set(
  [
    'Elegoo Jupiter SE',
    'Peopoly Phenom L',
    'Phrozen Sonic Mega 8K',
    'Phrozen Sonic XL 4K 2022',
    'UniFormation GKtwo',
  ].map(squash),
)

export class PrinterCatalogError extends Error {}

/** Letters, digits and "+" only: "Shadow6.0 Pro" and "Shadow 6.0 Pro" are one printer, MK3S+ is not MK3S. */
function squash(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N}+]/gu, '')
}

export function catalogKey(printer: { manufacturer: string; model: string }): string {
  return `${squash(printer.manufacturer)}/${squash(printer.model)}`
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

function modelFrom(fullName: string, manufacturer: string, fallback: string): string {
  const prefixes = [...(NAME_PREFIXES[manufacturer.toLowerCase()] ?? []), manufacturer]
  for (const prefix of prefixes) {
    if (fullName.toLowerCase().startsWith(`${prefix.toLowerCase()} `)) {
      return fullName.slice(prefix.length + 1).trim()
    }
  }
  return fallback
}

function volumeOf(source: SourcePrinter): CatalogPrinter['buildVolumeMm'] {
  const volume = source.specs?.build_volume_mm
  const sides = [volume?.x, volume?.y, volume?.z]
  return sides.every((side) => typeof side === 'number' && side > 0)
    ? (sides as [number, number, number])
    : undefined
}

/** Throws on a record it cannot name, so a refresh stops rather than dropping printers quietly. */
export function normalisePrinters(records: SourcePrinter[]): CatalogPrinter[] {
  const found = new Map<string, CatalogPrinter>()

  for (const record of records) {
    const recorded = text(record.manufacturer)
    const manufacturer = MANUFACTURERS[recorded.toLowerCase()] ?? recorded
    const model = modelFrom(text(record.full_name), recorded, text(record.model))
    if (!manufacturer || !model) {
      throw new PrinterCatalogError(`Unusable record: ${JSON.stringify(record)}`)
    }

    const technology: unknown = RESIN.has(squash(`${manufacturer} ${model}`))
      ? 'SLA'
      : record.technology === 'MSLA' || record.technology === 'DLP'
        ? 'SLA'
        : record.technology
    if (technology !== 'FDM' && technology !== 'SLA' && technology !== 'SLS') {
      throw new PrinterCatalogError(
        `${manufacturer} ${model}: unknown technology ${String(technology)}`,
      )
    }

    const buildVolumeMm = volumeOf(record)
    const printer: CatalogPrinter = {
      manufacturer,
      model,
      technology,
      ...(buildVolumeMm && { buildVolumeMm }),
    }
    const key = catalogKey(printer)
    const earlier = found.get(key)
    // The first record names it; a later duplicate can still fill in the size.
    if (!earlier) found.set(key, printer)
    else if (!earlier.buildVolumeMm && buildVolumeMm) earlier.buildVolumeMm = buildVolumeMm
  }

  const order = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
  return [...found.values()].sort(
    (a, b) => order.compare(a.manufacturer, b.manufacturer) || order.compare(a.model, b.model),
  )
}
