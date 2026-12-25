/**
 * GET /functions/v1/gallery-asset?slug=<slug>&photo_id=<id>&size=thumb|full&token=<optional>&dl=0|1
 *
 * Private, expiring asset delivery for SnapFind client galleries.
 *
 * Replaces permanent public storage URLs (0003_storage.sql made buckets public,
 * so deleted/expired gallery URLs stayed accessible forever). Every request here
 * verifies:
 *   1. Gallery exists, `is_active = true`, and is not expired.
 *   2. If `password_hash` is set, a valid HMAC `token` is supplied.
 *   3. If `dl=1` (force attachment download) or `size=full` download, `download_allowed = true`.
 *   4. The requested photo belongs to that gallery.
 *
 * Then generates a 60-second signed URL from the private storage bucket and
 * redirects with `Cache-Control: private, no-store`.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'
import {
  isGalleryLive,
  verifyGalleryPinAccess,
  type GalleryAccessRow,
} from '../_shared/gallery-auth.ts'

const PHOTOS_BUCKET = 'gallery-photos'
const THUMBS_BUCKET = 'gallery-thumbs'
const SIGNED_URL_TTL_SECONDS = 60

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
  const photoId = url.searchParams.get('photo_id')?.trim() ?? ''
  const size = url.searchParams.get('size') === 'thumb' ? 'thumb' : 'full'
  const token = url.searchParams.get('token')?.trim() ?? ''
  const forceDownload = url.searchParams.get('dl') === '1'

  if (!slug || !photoId) {
    return new Response('Missing parameters', { status: 400, headers: corsHeaders })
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
    return new Response('Gallery unavailable', {
      status: 404,
      headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
    })
  }

  const pinOk = await verifyGalleryPinAccess(gallery, token)
  if (!pinOk) {
    return new Response('PIN required', {
      status: 401,
      headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
    })
  }

  if (forceDownload && gallery.download_allowed === false) {
    return new Response('Downloads disabled for this gallery', {
      status: 403,
      headers: { ...corsHeaders, 'Cache-Control': 'no-store' },
    })
  }

  const { data: photo } = await supabase
    .from('photos')
    .select('id, storage_path, thumb_path, filename')
    .eq('id', photoId)
    .eq('gallery_id', gallery.id)
    .maybeSingle()

  if (!photo) {
    return new Response('Photo not found', { status: 404, headers: corsHeaders })
  }

  const useThumb = size === 'thumb' && Boolean(photo.thumb_path)
  const bucket = useThumb ? THUMBS_BUCKET : PHOTOS_BUCKET
  const objectPath = useThumb ? photo.thumb_path : photo.storage_path
  const downloadName = forceDownload ? (photo.filename ?? undefined) : undefined

  const { data: signed, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, SIGNED_URL_TTL_SECONDS, downloadName ? { download: downloadName } : undefined)

  if (error || !signed?.signedUrl) {
    console.error('gallery-asset: createSignedUrl failed', error)
    return new Response('Asset unavailable', { status: 404, headers: corsHeaders })
  }

  return new Response(null, {
    status: 302,
    headers: {
      ...corsHeaders,
      Location: signed.signedUrl,
      'Cache-Control': 'private, no-store, max-age=0',
    },
  })
})
