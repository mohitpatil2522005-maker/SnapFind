/**
 * Shared CORS helpers for SnapFind Edge Functions.
 *
 * All functions in this directory are public (verify_jwt = false) and are
 * called from arbitrary origins (the mobile gallery page, sharing links,
 * etc.), so we allow every origin. Only the methods and headers the
 * functions actually use are permitted.
 */

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info',
}

/**
 * Answers a CORS preflight request (OPTIONS) with a 204 and the shared
 * headers. Returns `null` for real GET/POST requests so the caller can
 * continue with its handler.
 */
export function handleOptionsRequest(request: Request): Response | null {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }
  return null
}
