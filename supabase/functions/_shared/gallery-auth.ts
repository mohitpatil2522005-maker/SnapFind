/**
 * Shared crypto, PIN verification, HMAC token signing, and escaping helpers
 * for SnapFind photographer gallery Edge Functions.
 *
 * Uses Web Crypto API only (standard in Deno / Supabase Edge Functions).
 */

const DEFAULT_TOKEN_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours
export const PIN_TOKEN_TTL_MS = DEFAULT_TOKEN_TTL_MS

const encoder = new TextEncoder()

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function sanitizeFilename(name: string): string {
  const clean = name.replace(/[^a-zA-Z0-9._ -]/g, '_').trim()
  return clean.length > 0 ? clean : 'photo.jpg'
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function hashGalleryPin(pin: string, salt: string): Promise<string> {
  return sha256Hex(`${salt}:${pin}`)
}

export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  }
  return diff === 0
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function pinSecret(): string {
  return (
    Deno.env.get('GALLERY_PIN_SECRET') ??
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ??
    ''
  )
}

/**
 * Issues a short-lived HMAC-signed PIN access token scoped to `galleryId`.
 * Format: `<expMs>.<sigHex>`
 */
export async function createPinToken(
  galleryId: string,
  ttlMs = PIN_TOKEN_TTL_MS,
): Promise<{ token: string; expiresAt: string }> {
  const exp = Date.now() + ttlMs
  const payload = `${galleryId}.${exp}`
  const sig = await hmacHex(pinSecret(), payload)
  return {
    token: `${exp}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  }
}

/**
 * Verifies a PIN access token for `galleryId`. Returns true only when the
 * signature matches and the token has not expired.
 */
export async function verifyPinToken(
  token: string | null | undefined,
  galleryId: string,
): Promise<boolean> {
  if (!token || !galleryId) return false
  const dot = token.indexOf('.')
  if (dot <= 0) return false
  const expStr = token.slice(0, dot)
  const sig = token.slice(dot + 1)
  if (!/^\d+$/.test(expStr) || !/^[0-9a-f]{64}$/i.test(sig)) return false
  const exp = Number(expStr)
  if (!Number.isFinite(exp) || exp < Date.now()) return false
  const expected = await hmacHex(pinSecret(), `${galleryId}.${exp}`)
  return constantTimeEqual(sig.toLowerCase(), expected.toLowerCase())
}

export interface GalleryAccessRow {
  id: string
  slug: string
  title: string
  description: string | null
  studio_name?: string | null
  custom_message?: string | null
  expires_at: string | null
  is_active: boolean
  password_hash?: string | null
  password_salt?: string | null
  download_allowed?: boolean
  selection_enabled?: boolean
  selection_limit?: number | null
  watermark_enabled?: boolean
  cover_photo_id?: string | null
}

export function isGalleryLive(gallery: GalleryAccessRow | null, nowMs = Date.now()): boolean {
  if (!gallery || gallery.is_active !== true) return false
  if (gallery.expires_at && new Date(gallery.expires_at).getTime() <= nowMs) return false
  return true
}

export async function verifyGalleryPinAccess(
  gallery: GalleryAccessRow,
  token: string | null | undefined,
): Promise<boolean> {
  if (!gallery.password_hash) return true
  return verifyPinToken(token, gallery.id)
}
