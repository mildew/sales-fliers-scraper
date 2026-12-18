import { cacheLife, cacheTag } from 'next/cache'

const RECIPES_URL = 'https://api.edamam.com/api/recipes/v2'
const AUTOCOMPLETE_URL = 'https://api.edamam.com/auto-complete'

const THIRTY_DAYS = 60 * 60 * 24 * 30
const SIXTY_DAYS = THIRTY_DAYS * 2

/** Failures are thrown, never returned: a cached function caches whatever it returns. */
export class RecipeApiError extends Error {
  status: number

  constructor(message: string, status = 502) {
    super(message)
    this.status = status
  }
}

export function credentialsConfigured(): boolean {
  return Boolean(process.env.EDAMAM_APP_ID && process.env.EDAMAM_APP_KEY)
}

/**
 * Edamam splits its APIs across separate registered "apps", and a key only works
 * on its own endpoint — verified live 2026-11-27:
 *   Recipes API app     -> /api/recipes/v2  (403 on auto-complete)
 *   Food Database app   -> /auto-complete   (403 on recipes)
 * Using one pair for both silently kills the search suggestions.
 */
const CREDENTIALS = {
  recipes: () => ({ id: process.env.EDAMAM_APP_ID, key: process.env.EDAMAM_APP_KEY }),
  autocomplete: () => ({ id: process.env.FOOD_API_APP_ID, key: process.env.FOOD_API_APP_KEY }),
} as const

type EdamamApi = keyof typeof CREDENTIALS

/**
 * Edamam pages are only reachable by following `_links.next.href`, whose URL
 * carries the app credentials. Callers pass a credential-free URL and we add
 * them here, so credentials never reach the browser nor the cache key.
 */
function withCredentials(cleanUrl: string, api: EdamamApi): string {
  const { id, key } = CREDENTIALS[api]()
  if (!id || !key) {
    throw new RecipeApiError(`Recipe API credentials are not configured for ${api}`, 503)
  }

  const url = new URL(cleanUrl)
  url.searchParams.set('app_id', id)
  url.searchParams.set('app_key', key)
  return url.toString()
}

function stripCredentials(url: string): string {
  const clean = new URL(url)
  clean.searchParams.delete('app_id')
  clean.searchParams.delete('app_key')
  return clean.toString()
}

/** Only our own Edamam endpoint may be requested through the proxy. */
export function isAllowedApiUrl(url: string): boolean {
  try {
    const { origin, pathname } = new URL(url)
    return origin === 'https://api.edamam.com' && pathname.startsWith('/api/recipes/')
  } catch {
    return false
  }
}

/**
 * One Edamam page, cached for 30 days (Cache Components, on disk in .next/cache,
 * so it survives restarts). A repeat query costs no upstream call.
 */
export async function fetchRecipePage(cleanUrl: string): Promise<any> {
  'use cache'
  cacheLife({ stale: 60, revalidate: THIRTY_DAYS, expire: SIXTY_DAYS })
  cacheTag('recipes')

  const response = await fetch(withCredentials(cleanUrl, 'recipes'), {
    headers: { Accept: 'application/json' },
  })

  if (response.status === 429) {
    console.error('Edamam rate limit hit for', cleanUrl)
    throw new RecipeApiError('API free tier usage limit reached: try again in a few minutes', 429)
  }
  if (!response.ok) {
    // Logged server-side: a production build sanitises the thrown message.
    console.error('Edamam responded', response.status, 'for', cleanUrl)
    throw new RecipeApiError(`Recipe API returned ${response.status}`, response.status)
  }

  const data = await response.json()
  const next = data?._links?.next?.href
  if (next) data._links.next.href = stripCredentials(next)

  return data
}

/** Same Edamam account; cached for a day per prefix. */
export async function fetchAutocomplete(query: string): Promise<string[]> {
  'use cache'
  cacheLife({ stale: 60, revalidate: 60 * 60 * 24, expire: 60 * 60 * 24 * 7 })

  const response = await fetch(
    withCredentials(`${AUTOCOMPLETE_URL}?q=${encodeURIComponent(query)}`, 'autocomplete'),
  )
  if (!response.ok) throw new RecipeApiError(`Recipe API returned ${response.status}`, response.status)

  return await response.json()
}

export { RECIPES_URL }
