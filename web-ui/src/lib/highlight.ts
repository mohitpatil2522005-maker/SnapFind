export interface HighlightPart {
  text: string
  match: boolean
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Split text into matched/unmatched parts for the first query term. */
export function highlightParts(text: string, query: string): HighlightPart[] {
  const term = query.trim().split(/\s+/).find(Boolean)
  if (!term) return [{ text, match: false }]

  const expression = new RegExp(`(${escapeRegExp(term)})`, 'ig')
  const parts: HighlightPart[] = []
  let lastIndex = 0

  for (const match of text.matchAll(expression)) {
    const index = match.index ?? 0
    if (index > lastIndex) parts.push({ text: text.slice(lastIndex, index), match: false })
    parts.push({ text: match[0], match: true })
    lastIndex = index + match[0].length
  }

  if (lastIndex < text.length) parts.push({ text: text.slice(lastIndex), match: false })
  return parts
}

/** Build a short snippet centered on the first match. */
export function makeSnippet(text: string, query: string, radius = 72): string {
  const term = query.trim().split(/\s+/).find(Boolean)
  if (!term) return text.slice(0, radius * 2)

  const index = text.toLowerCase().indexOf(term.toLowerCase())
  if (index < 0) return text.slice(0, radius * 2)

  const start = Math.max(0, index - radius)
  const end = Math.min(text.length, index + term.length + radius)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}
