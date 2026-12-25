/**
 * POST /functions/v1/select-photo
 *
 * Records or toggles a visitor's photo selection (select OR unselect).
 * Uses the service role so upserts work cleanly regardless of RLS.
 *
 * Request:
 *   body: {
 *     gallery_id: string,
 *     photo_id: string,
 *     fingerprint: string,
 *     selected?: boolean (default true),
 *     client_name?: string,
 *     pin_token?: string
 *   }
 *
 * Behaviour:
 *   - Verifies the gallery exists, is active, and is unexpired.
 *   - Verifies `selection_enabled !== false`.
 *   - If `password_hash` is set, verifies `pin_token`.
 *   - Enforces `selection_limit` when selecting a new photo.
 *   - Upserts into `selections` on `(gallery_id, photo_id, visitor_fingerprint)`.
 *   - Returns `{ ok: true, selected: boolean, selected_count: number }`.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'
import {
  isGalleryLive,
  verifyGalleryPinAccess,
  type GalleryAccessRow,
} from '../_shared/gallery-auth.ts'

function getClientIp(request: Request): string | null {
  const forwarded = request.headers.get('x-forwarded-for')
  if (!forwarded) return null
  const first = forwarded.split(',')[0]?.trim()
  return first || null
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

Deno.serve(async (req) => {
  const options = handleOptionsRequest(req)
  if (options) return options

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'server_misconfigured' }, 500)
  }

  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400)
  }

  const galleryId = typeof body.gallery_id === 'string' ? body.gallery_id.trim() : ''
  const photoId = typeof body.photo_id === 'string' ? body.photo_id.trim() : ''
  const fingerprint =
    typeof body.fingerprint === 'string' ? body.fingerprint.trim() : ''
  const selected = body.selected === undefined ? true : Boolean(body.selected)
  const clientNameRaw = typeof body.client_name === 'string' ? body.client_name.trim() : ''
  const clientName = clientNameRaw ? clientNameRaw.slice(0, 120) : null
  const pinToken = typeof body.pin_token === 'string' ? body.pin_token.trim() : ''

  if (!galleryId || !photoId) {
    return jsonResponse({ ok: false, error: 'missing_fields' }, 400)
  }

  const ip = getClientIp(req)
  const visitorFp = fingerprint || ip || 'unknown'
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const { data: gallery } = await supabase
    .from('galleries')
    .select(
      'id, slug, title, description, expires_at, is_active, password_hash, password_salt, selection_enabled, selection_limit',
    )
    .eq('id', galleryId)
    .maybeSingle<GalleryAccessRow>()

  if (!isGalleryLive(gallery)) {
    return jsonResponse({ ok: false, error: 'gallery_not_active' }, 403)
  }

  const pinOk = await verifyGalleryPinAccess(gallery, pinToken)
  if (!pinOk) {
    return jsonResponse({ ok: false, error: 'pin_required' }, 401)
  }

  if (gallery.selection_enabled === false) {
    return jsonResponse({ ok: false, error: 'selection_disabled' }, 403)
  }

  // Confirm the photo belongs to this gallery.
  const { data: photo } = await supabase
    .from('photos')
    .select('id')
    .eq('id', photoId)
    .eq('gallery_id', galleryId)
    .maybeSingle()

  if (!photo) {
    return jsonResponse({ ok: false, error: 'photo_not_found' }, 404)
  }

  // Enforce selection_limit when adding a new selection.
  const limit = gallery.selection_limit ?? null
  let selectedCount = 0
  if (selected && limit && limit > 0) {
    const { data: existingRows } = await supabase
      .from('selections')
      .select('photo_id, is_selected')
      .eq('gallery_id', galleryId)
      .eq('visitor_fingerprint', visitorFp)

    const activeIds = new Set(
      (existingRows ?? [])
        .filter((r) => r.is_selected !== false)
        .map((r) => r.photo_id as string),
    )
    selectedCount = activeIds.size
    if (!activeIds.has(photoId) && activeIds.size >= limit) {
      return jsonResponse(
        { ok: false, error: 'selection_limit_reached', limit, selected_count: activeIds.size },
        409,
      )
    }
  }

  // Check if a row already exists so we can update in place (works even if the
  // unique index from 0007 hasn't been applied yet).
  const { data: existing } = await supabase
    .from('selections')
    .select('id')
    .eq('gallery_id', galleryId)
    .eq('photo_id', photoId)
    .eq('visitor_fingerprint', visitorFp)
    .maybeSingle()

  const nowIso = new Date().toISOString()
  let writeError: unknown = null
  if (existing?.id) {
    const updatePayload: Record<string, unknown> = {
      is_selected: selected,
      updated_at: nowIso,
    }
    if (clientName) updatePayload.client_name = clientName
    const { error } = await supabase
      .from('selections')
      .update(updatePayload)
      .eq('id', existing.id)
    writeError = error
  } else {
    const { error } = await supabase.from('selections').insert({
      gallery_id: galleryId,
      photo_id: photoId,
      visitor_fingerprint: visitorFp,
      client_name: clientName,
      is_selected: selected,
      ip: ip ?? undefined,
      updated_at: nowIso,
    })
    writeError = error
  }

  if (writeError) {
    console.error('select-photo: write failed', writeError)
    return jsonResponse({ ok: false, error: 'write_failed' }, 500)
  }

  const { count } = await supabase
    .from('selections')
    .select('id', { count: 'exact', head: true })
    .eq('gallery_id', galleryId)
    .eq('visitor_fingerprint', visitorFp)
    .eq('is_selected', true)

  return jsonResponse({
    ok: true,
    selected,
    selected_count: count ?? selectedCount,
  })
})
