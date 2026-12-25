/**
 * GET /functions/v1/gallery-selections?gallery_id=<id>&fingerprint=<fp>&token=<optional-pin-token>
 *
 * Returns the currently selected photo IDs for a visitor fingerprint on an
 * active gallery so the client gallery page restores persistent selections
 * across page reloads.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'
import {
  isGalleryLive,
  verifyGalleryPinAccess,
  type GalleryAccessRow,
} from '../_shared/gallery-auth.ts'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

Deno.serve(async (req) => {
  const options = handleOptionsRequest(req)
  if (options) return options

  if (req.method !== 'GET') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'server_misconfigured' }, 500)
  }

  const url = new URL(req.url)
  const galleryId = url.searchParams.get('gallery_id')?.trim() ?? ''
  const fingerprint = url.searchParams.get('fingerprint')?.trim() ?? ''
  const token = url.searchParams.get('token')?.trim() ?? ''

  if (!galleryId || !fingerprint) {
    return jsonResponse({ ok: false, error: 'missing_fields' }, 400)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const { data: gallery } = await supabase
    .from('galleries')
    .select(
      'id, slug, title, description, expires_at, is_active, password_hash, password_salt',
    )
    .eq('id', galleryId)
    .maybeSingle<GalleryAccessRow>()

  if (!isGalleryLive(gallery)) {
    return jsonResponse({ ok: false, error: 'gallery_not_active' }, 403)
  }

  const allowed = await verifyGalleryPinAccess(gallery, token)
  if (!allowed) {
    return jsonResponse({ ok: false, error: 'pin_required' }, 401)
  }

  const { data: rows, error } = await supabase
    .from('selections')
    .select('photo_id, is_selected, client_name')
    .eq('gallery_id', galleryId)
    .eq('visitor_fingerprint', fingerprint)

  if (error) {
    console.error('gallery-selections: query failed', error)
    return jsonResponse({ ok: false, error: 'query_failed' }, 500)
  }

  const selectedIds = (rows ?? [])
    .filter((row) => row.is_selected !== false)
    .map((row) => row.photo_id as string)
  const clientName =
    (rows ?? []).map((r) => r.client_name).find((n) => typeof n === 'string' && n.trim().length > 0) ??
    null

  return jsonResponse({
    ok: true,
    selected_photo_ids: selectedIds,
    client_name: clientName,
  })
})
