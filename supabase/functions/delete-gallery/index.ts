/**
 * POST /functions/v1/delete-gallery
 *
 * Authenticated gallery deletion with complete storage cleanup.
 *
 * Why this exists: deleting a gallery directly via PostgREST cascades the
 * `photos` rows, but leaves orphaned image objects inside `gallery-photos`
 * and `gallery-thumbs` buckets. This function verifies owner JWT, removes
 * every storage object belonging to the gallery, then deletes the gallery row.
 *
 * Request: body { gallery_id: string }
 * Response: { ok: true, deleted_objects: number }
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders, handleOptionsRequest } from '../_shared/cors.ts'

const PHOTOS_BUCKET = 'gallery-photos'
const THUMBS_BUCKET = 'gallery-thumbs'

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
    return jsonResponse({ ok: false, error: 'server_misconfigured' }, 500)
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

  let body: Record<string, unknown> = {}
  try {
    body = await req.json()
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400)
  }

  const galleryId = typeof body.gallery_id === 'string' ? body.gallery_id.trim() : ''
  if (!galleryId) {
    return jsonResponse({ ok: false, error: 'missing_gallery_id' }, 400)
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const { data: gallery } = await admin
    .from('galleries')
    .select('id, owner_id')
    .eq('id', galleryId)
    .maybeSingle()

  if (!gallery) {
    return jsonResponse({ ok: false, error: 'not_found' }, 404)
  }
  if (gallery.owner_id !== userData.user.id) {
    return jsonResponse({ ok: false, error: 'forbidden' }, 403)
  }

  const { data: photos } = await admin
    .from('photos')
    .select('storage_path, thumb_path')
    .eq('gallery_id', galleryId)

  const photoPaths = (photos ?? [])
    .map((p) => p.storage_path)
    .filter((p): p is string => typeof p === 'string' && p.length > 0)
  const thumbPaths = (photos ?? [])
    .map((p) => p.thumb_path)
    .filter((p): p is string => typeof p === 'string' && p.length > 0)

  let deletedObjects = 0
  if (photoPaths.length > 0) {
    const { error } = await admin.storage.from(PHOTOS_BUCKET).remove(photoPaths)
    if (!error) deletedObjects += photoPaths.length
  }
  if (thumbPaths.length > 0) {
    const { error } = await admin.storage.from(THUMBS_BUCKET).remove(thumbPaths)
    if (!error) deletedObjects += thumbPaths.length
  }

  const { error: delError } = await admin.from('galleries').delete().eq('id', galleryId)
  if (delError) {
    console.error('delete-gallery: delete failed', delError)
    return jsonResponse({ ok: false, error: 'delete_failed' }, 500)
  }

  return jsonResponse({ ok: true, deleted_objects: deletedObjects })
})
