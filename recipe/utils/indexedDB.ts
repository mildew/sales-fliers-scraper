/**
 * Cache key for an image: the URL's PATH, not the whole URL.
 *
 * Edamam serves images from S3 with a signed query string that expires after an
 * hour (`X-Amz-Expires=3600`, verified). Keying on the full URL would therefore
 * mean a new cache entry per search and a dead entry per favourite; the path is
 * stable for the life of the recipe.
 */
export const imageKey = (url: string): string => {
  try {
    return new URL(url, 'https://edamam.invalid').pathname
  } catch {
    return url
  }
}

const DB_NAME = 'RecipeFrenCache'
const STORE_NAME = 'imageCache'
const DB_VERSION = 1

export interface CachedImage {
  url: string
  base64: string
  timestamp: number
}

export class ImageCache {
  private db: IDBDatabase | null = null
  private readonly CLEANUP_INTERVAL = 7 * 24 * 60 * 60 * 1000 // 1 week in milliseconds
  // Favourites keep pointing at cached bytes, so this must outlive them.
  private readonly CACHE_MAX_AGE = 30 * 24 * 60 * 60 * 1000 // 30 days

  async init(): Promise<void> {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION)

      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        this.db = request.result
        this.setupAutoCleanup()
        resolve()
      }

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'url' })
          store.createIndex('timestamp', 'timestamp')
        }
      }
    })
  }

  private setupAutoCleanup(): void {
    // Check last cleanup timestamp from localStorage
    const lastCleanup = localStorage.getItem('lastCacheCleanup')
    const now = Date.now()

    if (!lastCleanup || now - Number(lastCleanup) > this.CLEANUP_INTERVAL) {
      // Run cleanup if it's been more than a week
      this.cleanup(this.CACHE_MAX_AGE)
        .then(() => {
          localStorage.setItem('lastCacheCleanup', now.toString())
        })
        .catch(console.error)
    }

    // Setup interval for future cleanups
    setInterval(() => {
      this.cleanup(this.CACHE_MAX_AGE)
        .then(() => {
          localStorage.setItem('lastCacheCleanup', Date.now().toString())
        })
        .catch(console.error)
    }, this.CLEANUP_INTERVAL)
  }

  async set(url: string, base64: string): Promise<void> {
    if (!this.db) await this.init()

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)

      const request = store.put({
        url,
        base64,
        timestamp: Date.now()
      })

      request.onerror = () => reject(request.error)
      request.onsuccess = () => resolve()
    })
  }

  async get(url: string): Promise<string | null> {
    if (!this.db) await this.init()

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(STORE_NAME, 'readonly')
      const store = transaction.objectStore(STORE_NAME)
      const request = store.get(url)

      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const result = request.result as CachedImage | undefined
        resolve(result?.base64 ?? null)
      }
    })
  }

  /** How many images are cached — used by the storage panel. */
  async count(): Promise<number> {
    try {
      if (!this.db) await this.init()
      return await new Promise<number>((resolve, reject) => {
        const transaction = this.db!.transaction(STORE_NAME, 'readonly')
        const request = transaction.objectStore(STORE_NAME).count()
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    } catch {
      return 0
    }
  }

  /** Drop every cached image. Favourites live in their own database and stay. */
  async clear(): Promise<void> {
    try {
      if (!this.db) await this.init()
      await new Promise<void>((resolve, reject) => {
        const transaction = this.db!.transaction(STORE_NAME, 'readwrite')
        const request = transaction.objectStore(STORE_NAME).clear()
        request.onsuccess = () => resolve()
        request.onerror = () => reject(request.error)
      })
    } catch (error) {
      console.error('Failed to clear the image cache:', error)
    }
  }

  async cleanup(maxAgeMs: number = 24 * 60 * 60 * 1000): Promise<void> {
    if (!this.db) await this.init()

    return new Promise((resolve, reject) => {
      const transaction = this.db!.transaction(STORE_NAME, 'readwrite')
      const store = transaction.objectStore(STORE_NAME)
      const index = store.index('timestamp')
      const cutoff = Date.now() - maxAgeMs

      const request = index.openCursor()

      request.onerror = () => reject(request.error)
      request.onsuccess = (event) => {
        const cursor = (event.target as IDBRequest).result
        if (cursor) {
          if (cursor.value.timestamp < cutoff) {
            cursor.delete()
          }
          cursor.continue()
        } else {
          resolve()
        }
      }
    })
  }
}

export const imageCache = new ImageCache() 