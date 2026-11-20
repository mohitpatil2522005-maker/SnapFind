export type Source = 'screenshot' | 'camera' | 'import' | 'share' | 'download'

export type OcrEngine = 'Windows OCR' | 'Apple Vision' | 'ML Kit' | 'Tesseract'

export interface ImageRecord {
  id: string
  name: string
  folder: string
  source: Source
  createdAt: string
  width: number
  height: number
  mimeType: string
  fileSize: number
  engine: OcrEngine
  confidence: number
  wordCount: number
  languages: string[]
  fullText: string
  /** Index into the static thumbnail gradient classes in image-card.tsx. */
  tone: number
  favorite: boolean
}

export interface SearchFilters {
  folder: string | null
  source: Source | null
  confidenceMin: number
  dateFrom: number | null
}

export const DEFAULT_FILTERS: SearchFilters = {
  folder: null,
  source: null,
  confidenceMin: 0,
  dateFrom: null
}
