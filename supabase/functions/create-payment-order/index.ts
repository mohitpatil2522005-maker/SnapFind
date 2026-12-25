/**
 * POST /functions/v1/create-payment-order
 *
 * Creates a Razorpay order for a SnapFind subscription plan. Requires a
 * valid Supabase user JWT (verify_jwt = true). The plan/amount mapping is
 * server-side only — the client sends just the plan key, never an amount.
 *
 * Request:  body { plan: 'plus_monthly' | 'plus_yearly' | 'pro_monthly' }
 * Response: { order_id, amount (paise), currency: 'INR', key_id, plan }
 *
 * Secrets (Supabase function env, never in code):
 *   RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET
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

Deno.serve(async (req) => {
  const options = handleOptionsRequest(req)
  if (options) return options

  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const keyId = Deno.env.get('RAZORPAY_KEY_ID')
  const keySecret = Deno.env.get('RAZORPAY_KEY_SECRET')
  if (!supabaseUrl || !anonKey || !keyId || !keySecret) {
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

  const planKey = body.plan as PlanKey
  const plan = PLANS[planKey]
  if (!plan) {
    return jsonResponse({ ok: false, error: 'unknown_plan' }, 400)
  }

  const receipt = `snapfind_${user.id.slice(0, 8)}_${Date.now()}`
  const orderResponse = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Basic ' + btoa(`${keyId}:${keySecret}`),
    },
    body: JSON.stringify({
      amount: plan.amount,
      currency: 'INR',
      receipt,
      notes: { user_id: user.id, plan: planKey },
    }),
  })

  if (!orderResponse.ok) {
    const detail = await orderResponse.text()
    console.error('create-payment-order: Razorpay order failed', orderResponse.status, detail.slice(0, 200))
    return jsonResponse({ ok: false, error: 'order_failed' }, 502)
  }

  const order = await orderResponse.json()
  return jsonResponse({
    ok: true,
    order_id: order.id,
    amount: plan.amount,
    currency: 'INR',
    key_id: keyId,
    plan: planKey,
  })
})
