'use client'

import { DownloadIcon, X } from 'lucide-react'
import { useEffect } from 'react'

import { Button } from './ui/button'
import RecipeImage from './RecipeImage'

type Favorite = { name: string; link: string; url?: string }

interface PdfPreviewProps {
  favorites: Record<string, Favorite>
  onClose: () => void
  onDownload: () => void
  isDownloading?: boolean
}

/**
 * Preview of what the PDF export contains.
 *
 * It renders the same two-column layout as the generated PDF *as HTML* instead
 * of embedding the PDF file: Chrome on Android does not render a PDF inside an
 * <iframe> (blank frame, or it downloads it), and shipping pdf.js to work around
 * that costs ~300 KB and a worker for a view that is only ever glanced at.
 */
const PdfPreview = ({ favorites, onClose, onDownload, isDownloading }: PdfPreviewProps) => {
  const entries = Object.entries(favorites)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Favourites PDF preview"
      className="fixed inset-0 z-50 flex flex-col bg-background"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5 sm:px-4">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold sm:text-lg">Favourites PDF</h2>
          <p className="truncate text-xs text-muted-foreground">
            {entries.length} {entries.length === 1 ? 'recipe' : 'recipes'} · what the exported file
            contains
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button size="sm" onClick={onDownload} disabled={isDownloading} className="gap-1.5">
            <DownloadIcon className="size-4" />
            <span className="hidden sm:inline">{isDownloading ? 'Building…' : 'Download'}</span>
          </Button>
          <Button size="sm" variant="outline" onClick={onClose} aria-label="Close preview">
            <X className="size-4" />
          </Button>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain p-3 sm:p-6">
        {/* A white sheet, because the exported pages are white: the preview should
            not lie about what you are about to print. */}
        <div className="mx-auto w-full max-w-5xl rounded-lg bg-white p-3 text-neutral-900 shadow-xl sm:p-6">
          {entries.length === 0 ? (
            <p className="py-16 text-center text-sm text-neutral-500">
              No favourites yet — tap the star on a recipe first.
            </p>
          ) : (
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4">
              {entries.map(([link, { name, url }]) => (
                <li
                  key={link}
                  className="flex items-center gap-3 rounded-md border border-neutral-200 p-2 sm:p-3"
                >
                  <RecipeImage
                    url={url}
                    alt={name}
                    className="size-16 shrink-0 rounded bg-neutral-100 object-cover"
                  />
                  <div className="min-w-0">
                    <p className="line-clamp-2 text-sm font-semibold leading-snug">{name}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <p className="mt-4 border-t border-neutral-200 pt-2 text-right text-[0.6rem] uppercase tracking-wide text-neutral-400 sm:text-[0.65rem]">
            Recipe Fren — favourites
          </p>
        </div>
      </div>
    </div>
  )
}

export default PdfPreview
