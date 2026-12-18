import { loadFavorites } from './favorites'
import { imageCache } from './indexedDB'

const BYTES_PER_CHAR = 2 // localStorage and DOMString are UTF-16

export type StorageBreakdown = {
  /** `navigator.storage.estimate()` is missing (older Safari) — numbers below are then zero. */
  supported: boolean
  /** Bytes this origin is using, per the browser. */
  usage: number
  /** The ceiling the browser grants this origin. Not free disk space. */
  quota: number
  /** Per-bucket split; Chrome only. `null` where the browser does not report it. */
  indexedDB: number | null
  localStorage: number | null
  caches: number | null
  favourites: number
  cachedImages: number
  notepadBytes: number
}

/**
 * What this app is actually holding on the device.
 *
 * `usage`/`quota` are an *origin* figure the browser keeps, not a measurement of
 * our data — which is why the panel also reports our own counts, and why the bar
 * must say what the quota is rather than implying it is free disk space.
 */
export async function getStorageBreakdown(): Promise<StorageBreakdown> {
  const estimate = await navigator.storage?.estimate?.().catch(() => null)

  const details = (estimate as { usageDetails?: Record<string, number> } | null)?.usageDetails
  const [favourites, cachedImages] = await Promise.all([
    loadFavorites()
      .then((favorites) => Object.keys(favorites).length)
      .catch(() => 0),
    imageCache.count().catch(() => 0),
  ])

  return {
    supported: Boolean(estimate),
    usage: estimate?.usage ?? 0,
    quota: estimate?.quota ?? 0,
    indexedDB: details?.indexedDB ?? null,
    localStorage: details?.localStorage ?? null,
    caches: details?.caches ?? null,
    favourites,
    cachedImages,
    notepadBytes: (localStorage.getItem('notepad-text')?.length ?? 0) * BYTES_PER_CHAR,
  }
}

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 KB'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}
