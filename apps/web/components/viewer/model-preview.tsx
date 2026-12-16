'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, ChevronLeft, ChevronRight, ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/cn'
import { ModelViewer } from './model-viewer'
import type { PreviewItem } from './preview-items'

interface ModelPreviewProps {
  name: string
  items: PreviewItem[]
  maxBytes?: number
}

/** Keep one viewer alive while inspecting artwork, even on a many-part print. */
export function ModelPreview({ name, items, maxBytes }: ModelPreviewProps) {
  const [selectedId, setSelectedId] = useState(items[0]?.id)
  const [loadedId, setLoadedId] = useState(items[0]?.image ? null : items[0]?.id)
  const [interactive, setInteractive] = useState(!items[0]?.image)
  const selected = items.find((item) => item.id === selectedId) ?? items[0]
  if (!selected) return null

  const loaded = items.find((item) => item.id === loadedId)
  const part = selected.mesh ? selected : (loaded ?? items.find((item) => item.mesh))
  const showingModel = !!selected.mesh && (interactive || !selected.image)
  const viewer = showingModel ? selected : loaded

  function select(item: PreviewItem, openModel: boolean) {
    setSelectedId(item.id)
    setInteractive(openModel)
    if (openModel) setLoadedId(item.id)
  }

  return (
    <section aria-label={`Preview of ${name}`} className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {selected.image && part && (
          <div role="group" aria-label="Preview mode" className="flex gap-2">
            <Button
              type="button"
              variant={!showingModel ? 'primary' : 'secondary'}
              aria-pressed={!showingModel}
              onClick={() => select(selected, false)}
            >
              <ImageIcon />
              {selected.mesh ? 'Thumbnail' : 'Image'}
            </Button>
            <Button
              type="button"
              variant={showingModel ? 'primary' : 'secondary'}
              aria-pressed={showingModel}
              onClick={() => select(part, true)}
            >
              <Box />
              3D model
            </Button>
          </div>
        )}
        {items.length > 1 && (
          <p
            aria-live="polite"
            className="min-w-0 flex-1 basis-40 text-sm font-medium [overflow-wrap:anywhere]"
          >
            {selected.label}
          </p>
        )}
      </div>
      {!showingModel && selected.image && (
        <Card className="overflow-hidden">
          <div className="flex aspect-[16/10] items-center justify-center bg-[var(--color-surface-2)]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={selected.image} alt={selected.label} className="size-full object-contain" />
          </div>
        </Card>
      )}
      {viewer?.mesh && (
        <div hidden={!showingModel}>
          <ModelViewer
            key={viewer.id}
            {...viewer.mesh}
            filename={viewer.label}
            thumbnail={viewer.thumbnail}
            maxBytes={maxBytes}
            active={showingModel}
            className="aspect-[16/10]"
          />
        </div>
      )}
      {items.length > 1 && (
        <ThumbnailStrip count={items.length}>
          {items.map((item) => {
            const Icon = item.mesh ? Box : ImageIcon
            return (
              <button
                key={item.id}
                type="button"
                title={item.label}
                aria-label={`Preview ${item.label}`}
                aria-pressed={item.id === selected.id}
                onClick={() => select(item, !!item.mesh)}
                className={cn(
                  'w-32 shrink-0 snap-start overflow-hidden rounded-[var(--radius-control)] border bg-[var(--color-surface)] text-xs',
                  item.id === selected.id
                    ? 'border-[var(--color-accent)] ring-1 ring-[var(--color-accent)]'
                    : 'border-[var(--color-border)] hover:border-[var(--color-accent)]',
                )}
              >
                <span className="flex h-20 items-center justify-center bg-[var(--color-surface-2)]">
                  {item.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.thumbnail}
                      loading="lazy"
                      alt=""
                      className="size-full object-contain"
                    />
                  ) : (
                    <Icon className="size-6 text-[var(--color-ink-faint)]" />
                  )}
                </span>
                <span className="flex items-center gap-1.5 p-2">
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{item.label.split('/').pop()}</span>
                </span>
              </button>
            )
          })}
        </ThumbnailStrip>
      )}
      {showingModel && (
        <p className="text-xs text-[var(--color-ink-faint)]">Drag to rotate, scroll to zoom.</p>
      )}
    </section>
  )
}

function ThumbnailStrip({ count, children }: { count: number; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState({ first: 1, last: count, stride: 0, page: count })

  useEffect(() => {
    const row = strip.current!
    const first = row.children[0] as HTMLElement
    const second = row.children[1] as HTMLElement

    function measure() {
      // All cards have equal width. Measure the gap too, without scanning the whole gallery.
      const stride = second.offsetLeft - first.offsetLeft
      if (!stride) return
      const gap = stride - first.offsetWidth
      const width = row.clientWidth - 2 * first.offsetLeft
      const page = Math.max(1, Math.floor((width + gap) / stride))
      const end = row.scrollWidth - row.clientWidth
      // The last page can stop between snap points when a partial card fits.
      const index =
        row.scrollLeft >= end - 0.5
          ? Math.max(0, count - page)
          : Math.max(0, Math.round(row.scrollLeft / stride))
      setRange({ first: index + 1, last: Math.min(count, index + page), stride, page })
    }

    const observer = new ResizeObserver(measure)
    observer.observe(row)
    observer.observe(first)
    row.addEventListener('scroll', measure)
    return () => {
      observer.disconnect()
      row.removeEventListener('scroll', measure)
    }
  }, [count, children])

  return (
    <div role="group" aria-label="Preview files">
      <div
        ref={strip}
        className="relative flex snap-x snap-mandatory scroll-px-1 gap-2 overflow-x-auto p-1 motion-safe:scroll-smooth"
      >
        {children}
      </div>
      {range.page < count && (
        <div className="mt-2 flex items-center justify-center gap-3">
          <Button
            type="button"
            variant="secondary"
            size="icon"
            aria-label="Previous thumbnails"
            disabled={range.first === 1}
            onClick={() =>
              strip.current?.scrollTo({ left: (range.first - 1 - range.page) * range.stride })
            }
          >
            <ChevronLeft />
          </Button>
          <span className="text-sm tabular-nums" aria-live="polite">
            {range.first === range.last ? range.first : `${range.first}–${range.last}`} of {count}
          </span>
          <Button
            type="button"
            variant="secondary"
            size="icon"
            aria-label="Next thumbnails"
            disabled={range.last === count}
            onClick={() => strip.current?.scrollTo({ left: range.last * range.stride })}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  )
}
