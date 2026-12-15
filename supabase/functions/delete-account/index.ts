/**
 * POST /functions/v1/delete-account
 *
 * Deletes the caller's own account: verifies the user JWT, then removes
 * the auth user with the service role. public.profiles (and, cascading,
 * galleries/photos) are removed by FK on-delete-cascade. Storage objects
 * under user-prefixed paths are not swept here — they become unreachable
 * orphans owned by no account (documented in docs/security-plan.md as a
 * follow-up cleanup).
 *
 * Requires a valid Supabase user JWT (verify_jwt = true).
 * Secrets (Supabase function env, never in code):
 *   SUPABASE_SERVICE_ROLE_KEY (auto-provided), SUPABASE_URL/ANON_KEY (auto)
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'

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
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'delete_not_configured' }, 500)
  }

  const authHeader = req.headers.get('Authorization') ?? ''
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  })
  const { data: userData, error: userError } = await userClient.auth.getUser()
  if (userError || !userData.user) {
    return jsonResponse({ ok: false, error: 'unauthorized' }, 401)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await admin.auth.admin.deleteUser(userData.user.id)
  if (error) {
    console.error('delete-account failed', error)
    return jsonResponse({ ok: false, error: 'delete_failed' }, 500)
  }

  return jsonResponse({ ok: true })
})
