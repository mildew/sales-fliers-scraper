import { NextResponse, type NextRequest } from 'next/server'

import { fetchAutocomplete } from '@/recipe/lib/recipes'
import { clientKey, rateLimit } from '@/recipe/lib/rateLimit'

export async function GET(request: NextRequest) {
  const budget = rateLimit(`suggest:${clientKey(request.headers)}`, 120, 60_000)
  if (!budget.ok) {
    // Suggestions are optional; never block the search box on them.
    return NextResponse.json({ status: 200, data: [] })
  }

  const query = request.nextUrl.searchParams.get('q')?.trim()
  if (!query) return NextResponse.json({ status: 200, data: [] })

  try {
    return NextResponse.json({ status: 200, data: await fetchAutocomplete(query) })
  } catch {
    // Suggestions are a nicety; the search box keeps working without them.
    return NextResponse.json({ status: 200, data: [] })
  }
}
