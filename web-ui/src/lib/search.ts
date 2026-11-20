import type { ImageRecord, SearchFilters } from '@/lib/types'

const DAY_MS = 24 * 60 * 60 * 1000

/** Client-side stand-in for the SQLite/FTS5 search command. */
export function searchImages(
  images: ImageRecord[],
  query: string,
  filters: SearchFilters
): ImageRecord[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)

  const matched = images.filter((image) => {
    if (filters.folder && image.folder !== filters.folder) return false
    if (filters.source && image.source !== filters.source) return false
    if (image.confidence < filters.confidenceMin) return false
    if (filters.dateFrom !== null) {
      const days = (Date.now() - new Date(image.createdAt).getTime()) / DAY_MS
      if (days > filters.dateFrom) return false
    }

    if (terms.length === 0) return true
    const haystack = `${image.name} ${image.folder} ${image.fullText}`.toLowerCase()
    return terms.every((term) => haystack.includes(term))
  })

  if (terms.length === 0) {
    return [...matched].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  return matched
    .map((image) => {
      const haystack = `${image.name} ${image.fullText}`.toLowerCase()
      const phrase = query.toLowerCase().trim()
      let score = image.confidence * 5
      if (haystack.includes(phrase)) score += 50
      for (const term of terms) if (haystack.includes(term)) score += 5
      if (image.source === 'screenshot') score += 3
      return { image, score }
    })
    .sort((a, b) => b.score - a.score || b.image.createdAt.localeCompare(a.image.createdAt))
    .map((entry) => entry.image)
}
