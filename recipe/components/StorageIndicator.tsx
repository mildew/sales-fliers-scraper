'use client'

import { Database, Loader2, Settings, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from '@/recipe/lib/toast'

import { Button } from './ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog'
import { clearFavorites } from '@/recipe/utils/favorites'
import { imageCache } from '@/recipe/utils/indexedDB'
import { formatBytes, getStorageBreakdown, type StorageBreakdown } from '@/recipe/utils/storage'

/**
 * What this app holds on the device.
 *
 * The bar is `estimate().usage / estimate().quota`, which is an *origin* figure
 * the browser keeps — it is not our data and the quota is not free disk space, so
 * the panel says so and also reports our own counts. The old version showed that
 * bar as "Storage usage" with one destructive button labelled "Clear browser
 * cache" that also deleted the favourites and the notepad; the two actions here
 * are separated and named for what they actually delete.
 */
const StorageIndicator = () => {
  const [open, setOpen] = useState(false)
  const [storage, setStorage] = useState<StorageBreakdown | null>(null)
  const [isBusy, setIsBusy] = useState<'images' | 'favorites' | null>(null)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)

  const refresh = useCallback(async () => {
    setStorage(await getStorageBreakdown())
  }, [])

  useEffect(() => {
    if (!open) return
    setConfirmDeleteAll(false)
    void refresh()
  }, [open, refresh])

  const clearImages = async () => {
    setIsBusy('images')
    try {
      await imageCache.clear()
      localStorage.removeItem('lastCacheCleanup')
      await refresh()
      toast.success('Cached images cleared. Favourites were kept.')
    } catch {
      toast.error('Failed to clear the image cache')
    } finally {
      setIsBusy(null)
    }
  }

  const deleteAllFavorites = async () => {
    setIsBusy('favorites')
    try {
      await clearFavorites()
      await refresh()
      toast.success('All favourites deleted from this device.')
      // The list is held in the page's state; a reload is the cheapest way to
      // make every view agree without threading a callback through four
      // components.
      setTimeout(() => window.location.reload(), 600)
    } catch {
      toast.error('Failed to delete favourites')
    } finally {
      setIsBusy(null)
    }
  }

  const percentUsed = storage?.quota ? Math.min(100, (storage.usage / storage.quota) * 100) : 0

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="size-10 rounded-full border-border/60 bg-background/70 text-muted-foreground shadow-xs hover:bg-muted hover:text-foreground"
          aria-label="Storage and settings"
          title="Storage and settings"
        >
          <Settings className="size-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Storage on this device</DialogTitle>
        </DialogHeader>

        {!storage ? (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Measuring…
          </div>
        ) : !storage.supported ? (
          <p className="py-4 text-sm text-muted-foreground">
            This browser does not let a site measure its own storage. Your favourites are still
            saved on the device.
          </p>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.max(percentUsed, 1)}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">{formatBytes(storage.usage)}</span> used
                of {formatBytes(storage.quota)} available to this site.
              </p>
              <p className="flex items-start gap-1.5 text-[0.7rem] leading-snug text-muted-foreground/80">
                <Database className="mt-0.5 size-3 shrink-0" />
                That ceiling is what the browser grants a website, not free disk space — so a small
                bar here is normal, not a problem.
              </p>
            </div>

            <ul className="divide-y divide-border rounded-md border border-border text-sm">
              <Row label="Favourites" value={`${storage.favourites} on this device`} />
              <Row label="Cached recipe images" value={String(storage.cachedImages)} />
              <Row label="Notepad" value={formatBytes(storage.notepadBytes)} />
              {storage.indexedDB !== null && (
                <Row label="IndexedDB (browser figure)" value={formatBytes(storage.indexedDB)} />
              )}
            </ul>

            <div className="space-y-2">
              <Button
                variant="secondary"
                className="w-full"
                onClick={clearImages}
                disabled={isBusy !== null}
              >
                {isBusy === 'images' ? (
                  <Loader2 className="mr-2 size-4 animate-spin" />
                ) : (
                  <Trash2 className="mr-2 size-4" />
                )}
                Clear cached images
              </Button>

              {confirmDeleteAll ? (
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => setConfirmDeleteAll(false)}
                    disabled={isBusy !== null}
                  >
                    Keep them
                  </Button>
                  <Button
                    variant="destructive"
                    className="flex-1"
                    onClick={deleteAllFavorites}
                    disabled={isBusy !== null}
                  >
                    {isBusy === 'favorites' && <Loader2 className="mr-2 size-4 animate-spin" />}
                    Yes, delete {storage.favourites}
                  </Button>
                </div>
              ) : (
                <Button
                  variant="destructive"
                  className="w-full"
                  onClick={() => setConfirmDeleteAll(true)}
                  disabled={isBusy !== null || storage.favourites === 0}
                >
                  <Trash2 className="mr-2 size-4" />
                  Delete all favourites
                </Button>
              )}
              <p className="text-[0.7rem] leading-snug text-muted-foreground">
                Clearing images only drops the copies kept for the PDF. Everything else here lives on
                this device — there is no account and no server copy.
              </p>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

const Row = ({ label, value }: { label: string; value: string }) => (
  <li className="flex items-center justify-between gap-3 px-3 py-2">
    <span className="text-muted-foreground">{label}</span>
    <span className="shrink-0 font-medium tabular-nums">{value}</span>
  </li>
)

export default StorageIndicator
