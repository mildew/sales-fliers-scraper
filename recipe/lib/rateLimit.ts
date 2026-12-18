/**
 * Per-instance, in-memory request budget.
 *
 * shortcut: serverless instances do not share memory, so this caps one warm
 * instance, not the deployment — it stops a single client (or a crawler) burning
 * the Edamam free tier (10 req/min) and our function minutes, and it is not a
 * defence against a distributed flood. Upgrade to Vercel WAF/Firewall rate rules
 * or Upstash when the app is busy enough for that to matter.
 */
type Bucket = { count: number; resetAt: number }

const buckets = new Map<string, Bucket>()

/** Keep the map from growing without bound on a long-lived instance. */
function sweep(now: number) {
  if (buckets.size < 1000) return
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key)
  }
}

export type RateLimitResult = { ok: true; remaining: number } | { ok: false; retryAfter: number }

export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now()
  sweep(now)

  const bucket = buckets.get(key)
  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    return { ok: true, remaining: limit - 1 }
  }

  if (bucket.count >= limit) {
    return { ok: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) }
  }

  bucket.count += 1
  return { ok: true, remaining: limit - bucket.count }
}

/** Best-effort caller identity: Vercel sets `x-forwarded-for`. */
export function clientKey(headers: Headers): string {
  const forwarded = headers.get('x-forwarded-for')
  return forwarded?.split(',')[0]?.trim() || headers.get('x-real-ip') || 'unknown'
}
