/**
 * Batch image fetch for PDF export, through the local /api/images proxy so the
 * Edamam credentials stay server-side. Returns { [url]: dataUrl }.
 *
 * Chunked: the route caps a request at 100 URLs, and with MAX_FAVORITES in the
 * thousands a single batch would silently drop everything past the cap.
 */
const CHUNK_SIZE = 100

async function fetchChunk(urls: string[]): Promise<Record<string, string>> {
  try {
    const response = await fetch('/api/images', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls }),
    })
    if (!response.ok) return {}
    return await response.json()
  } catch {
    return {}
  }
}

export async function getImagesBase64(
  urls: string[],
  onChunk?: (done: number, total: number) => void,
): Promise<Record<string, string>> {
  if (urls.length === 0) return {}

  const merged: Record<string, string> = {}

  for (let start = 0; start < urls.length; start += CHUNK_SIZE) {
    const chunk = urls.slice(start, start + CHUNK_SIZE)
    Object.assign(merged, await fetchChunk(chunk))
    onChunk?.(Math.min(start + CHUNK_SIZE, urls.length), urls.length)
  }

  return merged
}
