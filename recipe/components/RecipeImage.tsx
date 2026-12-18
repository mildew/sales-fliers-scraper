'use client'

import { useEffect, useRef, useState } from 'react'

import { cn } from '@/recipe/lib/utils'
import { imageCache, imageKey } from '@/recipe/utils/indexedDB'

interface RecipeImageProps {
  url?: string
  alt: string
  className?: string
  loading?: 'lazy' | 'eager'
}

/**
 * A recipe image that survives Edamam's expiring links.
 *
 * Edamam's S3 URLs carry a signature that expires after an hour, so a favourite
 * saved yesterday (or a search result cached for 30 days) has a dead `url`. The
 * bytes are cached in IndexedDB under the URL's path — which never changes — and
 * served from there once they have been seen once.
 *
 * A plain `<img>` rather than `next/image`: the optimizer keys on the full URL,
 * including the signature, so every search would re-fetch and a stale URL would
 * 403 inside the optimizer instead of falling back to what we already have.
 */
export default function RecipeImage({ url, alt, className, loading = 'lazy' }: RecipeImageProps) {
  const [src, setSrc] = useState<string | undefined>(url)
  const [failed, setFailed] = useState(false)
  const fromCache = useRef(false)

  useEffect(() => {
    let alive = true
    fromCache.current = false
    setFailed(false)
    setSrc(url)
    if (!url) return () => { alive = false }

    imageCache
      .get(imageKey(url))
      .then((cached) => {
        if (!alive || !cached) return
        fromCache.current = true
        // The network attempt may already have failed (expired signature); the
        // cached bytes take over and the fallback must step aside.
        setFailed(false)
        setSrc(cached)
      })
      .catch(() => {})

    return () => {
      alive = false
    }
  }, [url])

  // Store the bytes the first time an image actually loads, so the next view
  // (and the PDF) does not depend on the signature still being valid.
  const handleLoad = async () => {
    if (!url || fromCache.current) return
    fromCache.current = true
    try {
      const response = await fetch('/api/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls: [url] }),
      })
      if (!response.ok) return
      const images = await response.json()
      if (images[url]) await imageCache.set(imageKey(url), images[url])
    } catch {
      // A failed cache write is not worth surfacing; the image is already shown.
    }
  }

  if (!url || failed) {
    return <div aria-hidden className={cn('bg-muted', className)} />
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={loading}
      decoding="async"
      className={className}
      onLoad={handleLoad}
      onError={() => setFailed(true)}
    />
  )
}
