/**
 * POST /functions/v1/track-visit
 *
 * Records a visitor event for a gallery page load. Uses the service role
 * so it can read/write `abuse_events` (which has no RLS policies).
 *
 * Request:
 *   body: { fingerprint: string, gallery_slug?: string, user_id?: string }
 *   header x-forwarded-for: "client-ip, proxy-ip, ..." (first IP is used)
 *
 * Behaviour:
 *   - Counts this fingerprint's activity in the last hour across
 *     `selections` and `abuse_events` (the two tables that record visitor
 *     activity for a fingerprint).
 *   - If that count exceeds 50, inserts a rate-limit abuse event.
 *   - Always answers `{ ok: true, ip }` — the client never learns whether
 *     it was flagged, and the service role key is never returned.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'

const RATE_LIMIT_VISITS = 50
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000 // 1 hour

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

  const ip = getClientIp(req)

  // Body is optional and may be malformed; we degrade gracefully either way.
  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch {
    // ignore malformed body
  }

  const fingerprint =
    typeof body.fingerprint === 'string' ? body.fingerprint.trim() : ''
  const gallerySlug =
    typeof body.gallery_slug === 'string' ? body.gallery_slug.trim() : null
  const userId =
    typeof body.user_id === 'string' && UUID_RE.test(body.user_id)
      ? body.user_id
      : null

  if (fingerprint) {
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    })

    const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString()

    // Count recent selections made by this fingerprint.
    const { count: selectionCount } = await supabase
      .from('selections')
      .select('id', { count: 'exact', head: true })
      .eq('visitor_fingerprint', fingerprint)
      .gte('created_at', since)

    // Count recent abuse events already recorded for this fingerprint.
    const { count: abuseCount } = await supabase
      .from('abuse_events')
      .select('id', { count: 'exact', head: true })
      .eq('fingerprint', fingerprint)
      .gte('created_at', since)

    const visits = (selectionCount ?? 0) + (abuseCount ?? 0)

    if (visits > RATE_LIMIT_VISITS) {
      // Best-effort abuse insert; failures must never break the page load.
      const { error: insertError } = await supabase
        .from('abuse_events')
        .insert({
          ip: ip ?? undefined,
          fingerprint,
          user_id: userId ?? undefined,
          reason: 'rate_limit',
        })

      if (insertError) {
        // Internal diagnostics only — never exposed to the client.
        console.error('track-visit: failed to record abuse event', insertError)
      }
    }

    // gallerySlug is intentionally not persisted today (no column on
    // abuse_events); it is accepted for future use and API compatibility.
    void gallerySlug
  }

  return jsonResponse({ ok: true, ip })
})
