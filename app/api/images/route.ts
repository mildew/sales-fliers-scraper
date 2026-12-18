import { NextResponse, type NextRequest } from 'next/server'

import { clientKey, rateLimit } from '@/recipe/lib/rateLimit'

const MAX_URLS = 100

/** Only Edamam's own image hosts may be fetched on a client's behalf (no SSRF). */
function isAllowedImageHost(raw: string): boolean {
  try {
    const { protocol, hostname } = new URL(raw)
    return (
      protocol === 'https:' &&
      (hostname === 'edamam-product-images.s3.amazonaws.com' || hostname.endsWith('.edamam.com'))
    )
  } catch {
    return false
  }
}

export async function POST(request: NextRequest) {
  const budget = rateLimit(`images:${clientKey(request.headers)}`, 120, 60_000)
  if (!budget.ok) {
    return NextResponse.json(
      { error: 'Too many image requests — wait a moment.' },
      { status: 429, headers: { 'Retry-After': String(budget.retryAfter) } },
    )
  }

  const body = await request.json().catch(() => null)
  const urls: unknown = body?.urls
  if (!Array.isArray(urls)) {
    return NextResponse.json({ error: 'Expected { urls: string[] }' }, { status: 400 })
  }

  const allowed = urls
    .filter((url): url is string => typeof url === 'string' && isAllowedImageHost(url))
    .slice(0, MAX_URLS)

  const entries = await Promise.all(
    allowed.map(async (url) => {
      try {
        const response = await fetch(url, {
          headers: { Accept: 'image/webp,image/jpeg,image/png,image/*' },
          cache: 'force-cache',
        })
        if (!response.ok) return null
        const contentType = response.headers.get('content-type') ?? 'image/jpeg'
        const buffer = Buffer.from(await response.arrayBuffer())
        return [url, `data:${contentType};base64,${buffer.toString('base64')}`] as const
      } catch {
        return null
      }
    }),
  )

  return NextResponse.json(Object.fromEntries(entries.filter((entry) => entry !== null)))
}
