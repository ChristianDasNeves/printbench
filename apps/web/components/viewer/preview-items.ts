import type { ModelFileRow } from '@pb/core'
import type { MeshFormat } from '@/workers/mesh-loader.worker'

export type PreviewItem = {
  id: string
  label: string
  thumbnail: string | null
  image: string | null
  mesh: { url: string; format: MeshFormat; fileSize: number } | null
}

type PreviewFile = Pick<
  ModelFileRow,
  'id' | 'filename' | 'extension' | 'category' | 'size' | 'thumb_state' | 'thumb_key'
>

export function previewItems(files: PreviewFile[], coverId?: string | null, token?: string) {
  const items: PreviewItem[] = []
  for (const file of files) {
    const { id, filename: label } = file
    const base = token ? `/api/share/${token}/files/${id}` : `/api/files/${id}`
    const url = token ? `${base}?inline=1` : `${base}/raw?inline=1`
    const thumb =
      file.thumb_state === 'ok' && file.thumb_key
        ? `${base}${token ? '?thumb=1&' : '/thumb?'}v=${encodeURIComponent(file.thumb_key)}`
        : null
    const format = file.extension.toLowerCase()
    const mesh =
      format === 'stl' || format === 'obj' || format === '3mf' || format === 'ply'
        ? ({ url, format, fileSize: Number(file.size) } as const)
        : null
    const image = file.category === 'image' ? url : thumb
    if (mesh || image) items.push({ id, label, image, thumbnail: thumb ?? image, mesh })
  }

  // Keep the library cover first, then favour rendered parts over pending ones.
  // Within each group the largest part is usually more useful than its supports.
  return items.sort(
    (a, b) =>
      Number(b.id === coverId) - Number(a.id === coverId) ||
      Number(!!b.image) - Number(!!a.image) ||
      (b.mesh?.fileSize ?? 0) - (a.mesh?.fileSize ?? 0),
  )
}
