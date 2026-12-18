import { NextResponse, type NextRequest } from 'next/server'

import { credentialsConfigured, fetchRecipePage, isAllowedApiUrl, RECIPES_URL } from '@/recipe/lib/recipes'
import { clientKey, rateLimit } from '@/recipe/lib/rateLimit'

/**
 * A production build replaces an error thrown inside a `'use cache'` scope with a
 * sanitised one (digest only), so the upstream status cannot be read here. The
 * specific cause is logged server-side by lib/recipes; the client gets one clear
 * message plus a status it can act on.
 */
function failure(error: unknown) {
  const digest = (error as { digest?: unknown } | null)?.digest
  console.error('Recipe search failed:', error, digest ? `digest=${String(digest)}` : '')

  return NextResponse.json(
    {
      success: false,
      message: 'The recipe service is busy or unavailable — wait a minute and try again.',
    },
    { status: 502 },
  )
}

export async function GET(request: NextRequest) {
  // Public deployment: one caller must not be able to spend the whole free tier.
  const budget = rateLimit(`search:${clientKey(request.headers)}`, 60, 60_000)
  if (!budget.ok) {
    return NextResponse.json(
      { success: false, message: 'Too many searches — wait a moment and try again.' },
      { status: 429, headers: { 'Retry-After': String(budget.retryAfter) } },
    )
  }

  if (!credentialsConfigured()) {
    return NextResponse.json(
      {
        success: false,
        message: 'Recipe API credentials are not configured (EDAMAM_APP_ID / EDAMAM_APP_KEY).',
      },
      { status: 503 },
    )
  }

  const params = request.nextUrl.searchParams

  // Page 2+ : the client hands back the credential-free href we gave it.
  const nextPage = params.get('nextPage')
  if (nextPage) {
    if (!isAllowedApiUrl(nextPage)) {
      return NextResponse.json({ success: false, message: 'Invalid page reference' }, { status: 400 })
    }
    try {
      return NextResponse.json({ success: true, data: await fetchRecipePage(nextPage) })
    } catch (error) {
      return failure(error)
    }
  }

  const query = params.get('q')?.trim()
  if (!query) {
    return NextResponse.json({ success: false, message: 'Missing search query' }, { status: 400 })
  }

  // Credential-free on purpose: lib/recipes adds them server-side.
  const url = new URL(RECIPES_URL)
  url.searchParams.set('q', query)
  url.searchParams.set('type', 'public')
  url.searchParams.set('from', '0')
  url.searchParams.set('to', '20')

  for (const health of params.getAll('health').flatMap((value) => value.split(','))) {
    const item = health.trim()
    if (item) url.searchParams.append('health', item)
  }

  for (const excluded of params.getAll('excluded').flatMap((value) => value.split(','))) {
    const item = excluded.trim()
    if (item) url.searchParams.append('excluded', item)
  }

  const mealType = params.get('mealType')
  if (mealType) url.searchParams.set('mealType', mealType)

  try {
    return NextResponse.json({ success: true, data: await fetchRecipePage(url.toString()) })
  } catch (error) {
    return failure(error)
  }
}
