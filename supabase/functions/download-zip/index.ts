/**
 * GET /functions/v1/download-zip?slug=<slug>&token=<optional>&photo_ids=<optional-comma-list>
 *
 * Streams a valid uncompressed (Store) ZIP archive of a gallery's original
 * photos (or a specific subset, such as the client's selected picks).
 *
 * Zero external npm packages needed — uses a tiny pure-TS ZIP32 encoder with
 * standard IEEE CRC32. Enforces `is_active`, `expires_at`, optional PIN token,
 * and `download_allowed = true`.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'
import {
  isGalleryLive,
  sanitizeFilename,
  verifyGalleryPinAccess,
  type GalleryAccessRow,
} from '../_shared/gallery-auth.ts'

const PHOTOS_BUCKET = 'gallery-photos'
const MAX_ZIP_PHOTOS = 250
const MAX_ZIP_BYTES = 180 * 1024 * 1024 // 180 MB safety ceiling per Edge invocation

// Standard IEEE 802.3 CRC32 table.
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

interface ZipEntry {
  name: string
  data: Uint8Array
}

/** Build a spec-compliant ZIP32 (method 0 = store, UTF-8 filenames). */
function buildStoreZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const localParts: Uint8Array[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0

  // DOS timestamp for 2026-01-01 00:00:00 (deterministic)
  const dosTime = 0
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name)
    const data = entry.data
    const crc = crc32(data)
    const size = data.byteLength

    const local = new Uint8Array(30 + nameBytes.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true) // local file header sig
    lv.setUint16(4, 20, true) // version needed 2.0
    lv.setUint16(6, 0x0800, true) // UTF-8 flag
    lv.setUint16(8, 0, true) // store (no compression)
    lv.setUint16(10, dosTime, true)
    lv.setUint16(12, dosDate, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, 0, true)
    local.set(nameBytes, 30)

    localParts.push(local, data)

    const central = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(central.buffer)
    cv.setUint32(0, 0x02014b50, true) // central dir sig
    cv.setUint16(4, 20, true) // version made by
    cv.setUint16(6, 20, true) // version needed
    cv.setUint16(8, 0x0800, true) // UTF-8 flag
    cv.setUint16(10, 0, true) // store
    cv.setUint16(12, dosTime, true)
    cv.setUint16(14, dosDate, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint16(30, 0, true) // extra len
    cv.setUint16(32, 0, true) // comment len
    cv.setUint16(34, 0, true) // disk number
    cv.setUint16(36, 0, true) // internal attrs
    cv.setUint32(38, 0, true) // external attrs
    cv.setUint32(42, offset, true)
    central.set(nameBytes, 46)
    centralParts.push(central)

    offset += local.length + data.length
  }

  const centralSize = centralParts.reduce((acc, part) => acc + part.byteLength, 0)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true) // EOCD sig
  ev.setUint16(4, 0, true) // disk num
  ev.setUint16(6, 0, true) // start disk
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, centralSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true) // comment len

  const totalLength = offset + centralSize + eocd.byteLength
  const out = new Uint8Array(totalLength)
  let cursor = 0
  for (const part of localParts) {
    out.set(part, cursor)
    cursor += part.byteLength
  }
  for (const part of centralParts) {
    out.set(part, cursor)
    cursor += part.byteLength
  }
  out.set(eocd, cursor)
  return out
}

Deno.serve(async (req) => {
  const options = handleOptionsRequest(req)
  if (options) return options

  if (req.method !== 'GET') {
    return new Response('Method not allowed', { status: 405, headers: corsHeaders })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response('Server misconfigured', { status: 500, headers: corsHeaders })
  }

  const url = new URL(req.url)
  const slug = url.searchParams.get('slug')?.trim() ?? ''
  const token = url.searchParams.get('token')?.trim() ?? ''
  const photoIdsParam = url.searchParams.get('photo_ids')?.trim() ?? ''
  const wantedIds = new Set(
    photoIdsParam ? photoIdsParam.split(',').map((s) => s.trim()).filter(Boolean) : [],
  )

  if (!slug) {
    return new Response('Missing slug', { status: 400, headers: corsHeaders })
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const { data: gallery } = await supabase
    .from('galleries')
    .select(
      'id, slug, title, description, expires_at, is_active, password_hash, password_salt, download_allowed',
    )
    .eq('slug', slug)
    .maybeSingle<GalleryAccessRow>()

  if (!isGalleryLive(gallery)) {
    return new Response('Gallery unavailable', { status: 404, headers: corsHeaders })
  }

  const pinOk = await verifyGalleryPinAccess(gallery, token)
  if (!pinOk) {
    return new Response('PIN required', { status: 401, headers: corsHeaders })
  }

  if (gallery.download_allowed === false) {
    return new Response('Downloads disabled for this gallery', { status: 403, headers: corsHeaders })
  }

  let query = supabase
    .from('photos')
    .select('id, storage_path, filename, size_bytes')
    .eq('gallery_id', gallery.id)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(MAX_ZIP_PHOTOS)

  if (wantedIds.size > 0) {
    query = query.in('id', [...wantedIds])
  }

  const { data: photos, error: listErr } = await query
  if (listErr || !photos || photos.length === 0) {
    return new Response('No photos available to download', {
      status: 404,
      headers: corsHeaders,
    })
  }

  const entries: ZipEntry[] = []
  const usedNames = new Set<string>()
  let totalBytes = 0

  for (const photo of photos) {
    const { data: blob, error: dlErr } = await supabase.storage
      .from(PHOTOS_BUCKET)
      .download(photo.storage_path)
    if (dlErr || !blob) continue

    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (totalBytes + bytes.byteLength > MAX_ZIP_BYTES && entries.length > 0) {
      break
    }
    totalBytes += bytes.byteLength

    let name = sanitizeFilename(photo.filename || photo.storage_path.split('/').pop() || `${photo.id}.jpg`)
    if (usedNames.has(name)) {
      const dot = name.lastIndexOf('.')
      const base = dot > 0 ? name.slice(0, dot) : name
      const ext = dot > 0 ? name.slice(dot) : ''
      name = `${base}_${entries.length + 1}${ext}`
    }
    usedNames.add(name)
    entries.push({ name, data: bytes })
  }

  if (entries.length === 0) {
    return new Response('Could not read gallery photos', { status: 502, headers: corsHeaders })
  }

  const zipBytes = buildStoreZip(entries)
  const zipName = `${sanitizeFilename(gallery.title || gallery.slug)}.zip`

  return new Response(zipBytes, {
    status: 200,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${zipName}"`,
      'Cache-Control': 'private, no-store',
    },
  })
})
