/**
 * POST /functions/v1/gallery-verify-pin
 *
 * Verifies a client-supplied gallery PIN against the stored salted SHA-256
 * hash and issues a 24-hour HMAC-signed access token for password-protected
 * galleries.
 *
 * Request: body { slug: string, pin: string }
 * Response: { ok: true, token: string, expires_at: string }
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'
import {
  constantTimeEqual,
  createPinToken,
  hashGalleryPin,
  isGalleryLive,
  type GalleryAccessRow,
} from '../_shared/gallery-auth.ts'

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

  const slug = typeof body.slug === 'string' ? body.slug.trim() : ''
  const pin = typeof body.pin === 'string' ? body.pin.trim() : ''
  if (!slug || !pin) {
    return jsonResponse({ ok: false, error: 'missing_fields' }, 400)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const { data } = await supabase
    .from('galleries')
    .select(
      'id, slug, title, description, expires_at, is_active, password_hash, password_salt',
    )
    .eq('slug', slug)
    .maybeSingle<GalleryAccessRow>()

  if (!isGalleryLive(data)) {
    return jsonResponse({ ok: false, error: 'gallery_unavailable' }, 404)
  }

  if (!data.password_hash) {
    return jsonResponse({ ok: true, token: null, expires_at: null })
  }

  const salt = data.password_salt ?? ''
  const candidateHash = await hashGalleryPin(pin, salt)
  if (!constantTimeEqual(candidateHash, data.password_hash)) {
    return jsonResponse({ ok: false, error: 'invalid_pin' }, 401)
  }

  const issued = await createPinToken(data.id)
  return jsonResponse({
    ok: true,
    token: issued.token,
    expires_at: issued.expiresAt,
  })
})
