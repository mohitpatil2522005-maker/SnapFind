/**
 * POST /functions/v1/select-photo
 *
 * Records a visitor's photo selection. Uses the service role so inserts
 * succeed regardless of RLS (the anon insert policy is a fallback only).
 *
 * Request:
 *   body: { gallery_id: string, photo_id: string, fingerprint: string }
 *   header x-forwarded-for: "client-ip, proxy-ip, ..." (first IP is used)
 *
 * Behaviour:
 *   - Verifies the gallery exists, is active, and is unexpired.
 *   - Inserts a row into `selections` (fingerprint + IP).
 *   - Returns `{ ok: true }` on success.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'

/** Returns the first IP from the x-forwarded-for header, or null. */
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

  const galleryId = typeof body.gallery_id === 'string' ? body.gallery_id : ''
  const photoId = typeof body.photo_id === 'string' ? body.photo_id : ''
  const fingerprint =
    typeof body.fingerprint === 'string' ? body.fingerprint.trim() : ''

  if (!galleryId || !photoId) {
    return jsonResponse({ ok: false, error: 'missing_fields' }, 400)
  }

  const ip = getClientIp(req)
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  // Verify the gallery is active and unexpired.
  const { data: gallery } = await supabase
    .from('galleries')
    .select('id, is_active, expires_at')
    .eq('id', galleryId)
    .maybeSingle()

  const isActive =
    !!gallery &&
    gallery.is_active === true &&
    (!gallery.expires_at || new Date(gallery.expires_at) > new Date())

  if (!isActive) {
    return jsonResponse({ ok: false, error: 'gallery_not_active' }, 403)
  }

  // visitor_fingerprint is NOT NULL — fall back to IP / 'unknown' when the
  // client did not send a fingerprint so inserts never fail.
  const { error: insertError } = await supabase.from('selections').insert({
    gallery_id: galleryId,
    photo_id: photoId,
    visitor_fingerprint: fingerprint || ip || 'unknown',
    ip: ip ?? undefined,
  })

  if (insertError) {
    console.error('select-photo: insert failed', insertError)
    return jsonResponse({ ok: false, error: 'insert_failed' }, 500)
  }

  return jsonResponse({ ok: true })
})
