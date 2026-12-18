/**
 * Favourites live on the device, in IndexedDB: structured records keyed by the
 * recipe's share URL, no localStorage 5 MB string cap and no serialisation churn.
 */
export type Favorite = { name: string; link: string; url: string }
export type Favorites = Record<string, Favorite>

const DB_NAME = 'RecipeFren'
const DB_VERSION = 1
const STORE = 'favorites'

let dbPromise: Promise<IDBDatabase> | null = null

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'link' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch((error) => {
    dbPromise = null
    throw error
  })

  return dbPromise
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  return new Promise<T>((resolve, reject) => {
    const transaction = db.transaction(STORE, mode)
    const request = run(transaction.objectStore(STORE))
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function loadFavorites(): Promise<Favorites> {
  if (typeof indexedDB === 'undefined') return {}
  try {
    const items = await withStore<Favorite[]>('readonly', (store) => store.getAll())
    return Object.fromEntries(items.map((item) => [item.link, item]))
  } catch {
    return {}
  }
}

export async function putFavorites(
  items: Favorite[],
): Promise<{ results: { success: boolean; link: string }[]; successCount: number }> {
  const results: { success: boolean; link: string }[] = []

  for (const { name, link, url } of items) {
    try {
      await withStore('readwrite', (store) => store.put({ name, link, url }))
      results.push({ success: true, link })
    } catch {
      results.push({ success: false, link })
    }
  }

  return { results, successCount: results.filter((result) => result.success).length }
}

export async function deleteFavorites(
  links: string[],
): Promise<{ results: { success: boolean }[]; successCount: number }> {
  const results: { success: boolean }[] = []

  for (const link of links) {
    try {
      await withStore('readwrite', (store) => store.delete(link))
      results.push({ success: true })
    } catch {
      results.push({ success: false })
    }
  }

  return { results, successCount: results.filter((result) => result.success).length }
}

export async function clearFavorites(): Promise<{ total: number }> {
  const total = await withStore<number>('readwrite', (store) => store.count())
  await withStore('readwrite', (store) => store.clear())
  return { total }
}
