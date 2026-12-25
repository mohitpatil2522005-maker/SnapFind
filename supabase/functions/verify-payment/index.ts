/**
 * POST /functions/v1/verify-payment
 *
 * Verifies a Razorpay checkout callback and activates the subscription:
 *   1. HMAC-SHA256 signature check over `order_id|payment_id`.
 *   2. Re-fetch the order from Razorpay: must be paid, amount must match
 *      the plan, and the order notes must name this user.
 *   3. Service-role update of public.profiles: tier, subscription_status
 *      = 'active', current_period_end extended by the plan duration.
 *
 * Request: body { razorpay_order_id, razorpay_payment_id,
 *                 razorpay_signature, plan }
 * Requires a valid Supabase user JWT (verify_jwt = true).
 *
 * Secrets (Supabase function env, never in code):
 *   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, SUPABASE_SERVICE_ROLE_KEY (auto)
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'

const PLANS = {
  plus_monthly: { amount: 29900, tier: 'plus', days: 30 },
  plus_yearly: { amount: 249900, tier: 'plus', days: 365 },
  pro_monthly: { amount: 89900, tier: 'pro', days: 30 },
  studio_monthly: { amount: 129900, tier: 'studio', days: 30 },
  studio_yearly: { amount: 1199900, tier: 'studio', days: 365 },
} as const

type PlanKey = keyof typeof PLANS

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message))
  return Array.from(new Uint8Array(signature))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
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
  const keyId = Deno.env.get('RAZORPAY_KEY_ID')
  const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET')
  if (!supabaseUrl || !anonKey || !serviceRoleKey || !keyId || !keySecret) {
    return jsonResponse({ ok: false, error: 'payments_not_configured' }, 500)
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
  const user = userData.user

  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400)
  }

  const orderId = typeof body.razorpay_order_id === 'string' ? body.razorpay_order_id : ''
  const paymentId = typeof body.razorpay_payment_id === 'string' ? body.razorpay_payment_id : ''
  const signature = typeof body.razorpay_signature === 'string' ? body.razorpay_signature : ''
  const planKey = body.plan as PlanKey
  const plan = PLANS[planKey]
  if (!orderId || !paymentId || !signature || !plan) {
    return jsonResponse({ ok: false, error: 'missing_fields' }, 400)
  }

  const expected = await hmacHex(keySecret, `${orderId}|${paymentId}`)
  if (expected !== signature.toLowerCase()) {
    return jsonResponse({ ok: false, error: 'bad_signature' }, 400)
  }

  const orderResponse = await fetch(`https://api.razorpay.com/v1/orders/${orderId}`, {
    headers: { Authorization: 'Basic ' + btoa(`${keyId}:${keySecret}`) },
  })
  if (!orderResponse.ok) {
    return jsonResponse({ ok: false, error: 'order_lookup_failed' }, 502)
  }
  const order = await orderResponse.json()
  const notes = (order.notes ?? {}) as Record<string, unknown>
  if (
    order.status !== 'paid' ||
    Number(order.amount) !== plan.amount ||
    notes.user_id !== user.id ||
    notes.plan !== planKey
  ) {
    return jsonResponse({ ok: false, error: 'order_mismatch' }, 400)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })
  const { data: profile } = await admin
    .from('profiles')
    .select('current_period_end')
    .eq('id', user.id)
    .maybeSingle()

  const now = Date.now()
  const existingEnd = profile?.current_period_end
    ? new Date(profile.current_period_end).getTime()
    : 0
  const base = existingEnd > now ? existingEnd : now
  const newEnd = new Date(base + plan.days * 24 * 60 * 60 * 1000).toISOString()

  const { error: updateError } = await admin
    .from('profiles')
    .update({
      tier: plan.tier,
      subscription_status: 'active',
      current_period_end: newEnd,
      last_payment_id: paymentId,
    })
    .eq('id', user.id)

  if (updateError) {
    console.error('verify-payment: profile update failed', updateError)
    return jsonResponse({ ok: false, error: 'persist_failed' }, 500)
  }

  return jsonResponse({ ok: true, tier: plan.tier, current_period_end: newEnd })
})
