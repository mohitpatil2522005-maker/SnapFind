/**
 * GET /functions/v1/gallery?slug=<slug>
 *
 * Public gallery viewer. Uses the service role (bypasses RLS) to fetch the
 * active, unexpired gallery matching `slug` plus its photos, then renders a
 * self-contained mobile HTML page.
 *
 * The page:
 *   - shows the gallery title/description and a responsive thumbnail grid
 *   - uses public storage URLs for thumbs and full-size photos
 *   - enlarges a photo on tap (lightbox)
 *   - has a "Select" button per photo that POSTs to select-photo
 *   - generates a stable fingerprint (userAgent + screen + timezone) and
 *     calls track-visit on load
 *
 * If the gallery is missing, inactive, or expired a friendly "expired"
 * page is rendered instead. All dynamic text is HTML-escaped.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'

const GALLERY_PHOTOS_BUCKET = 'gallery-photos'
const GALLERY_THUMBS_BUCKET = 'gallery-thumbs'

/** Basic HTML escaping for any dynamic text rendered into the page. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Builds a public storage URL for an object. Each path segment is
 * percent-encoded individually so slashes (folder structure) survive.
 */
function publicStorageUrl(supabaseUrl: string, bucket: string, path: string): string {
  const encodedPath = path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${encodedPath}`
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  })
}

/** Friendly page shown when the gallery is missing, inactive, or expired. */
function renderExpiredPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>Gallery unavailable</title>
<style>
  :root { --ink: #1c1e26; --muted: #6b7280; --card: #ffffff; --bg: #f4f5f7; }
  @media (prefers-color-scheme: dark) {
    :root { --ink: #eceef2; --muted: #9aa3b2; --card: #23262e; --bg: #12141a; }
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--ink);
    min-height: 100dvh; display: flex; align-items: center; justify-content: center;
    padding: 24px;
  }
  .card {
    background: var(--card); border-radius: 16px; padding: 40px 32px;
    max-width: 360px; width: 100%; text-align: center; box-shadow: 0 10px 30px rgb(0 0 0 / .08);
  }
  .card .icon { font-size: 40px; line-height: 1; margin-bottom: 16px; }
  .card h1 { font-size: 20px; margin-bottom: 8px; }
  .card p { color: var(--muted); font-size: 14px; line-height: 1.5; }
</style>
</head>
<body>
  <div class="card">
    <div class="icon">🗂️</div>
    <h1>This gallery has expired</h1>
    <p>The gallery you are looking for is no longer available. It may have
       expired or been removed by its owner.</p>
  </div>
</body>
</html>`
}

interface GalleryPhoto {
  id: string
  thumbUrl: string | null
  fullUrl: string
  filename: string | null
}

function renderGalleryPage(opts: {
  supabaseUrl: string
  gallery: { id: string; slug: string; title: string; description: string | null }
  photos: GalleryPhoto[]
}): string {
  const { supabaseUrl, gallery, photos } = opts

  const description = gallery.description
    ? `<p class="description">${escapeHtml(gallery.description)}</p>`
    : ''

  const photoItems = photos
    .map((photo) => {
      const media = photo.thumbUrl
        ? `<img src="${photo.thumbUrl}" alt="${escapeHtml(photo.filename ?? 'Photo')}" loading="lazy" onclick="enlarge('${photo.fullUrl}')">`
        : `<div class="missing-thumb" onclick="enlarge('${photo.fullUrl}')">Full photo</div>`

      return `    <figure class="photo">
      ${media}
      <button type="button" class="select-btn" data-photo-id="${photo.id}" onclick="selectPhoto(this)">Select</button>
    </figure>`
    })
    .join('\n')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(gallery.title)}</title>
<style>
  :root {
    --ink: #1c1e26; --muted: #6b7280; --accent: #4f46e5;
    --card: #ffffff; --bg: #f4f5f7; --selected: #dcfce7;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --ink: #eceef2; --muted: #9aa3b2; --accent: #818cf8;
      --card: #23262e; --bg: #12141a; --selected: #14532d;
    }
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--ink);
    min-height: 100dvh; padding: 20px 16px 40px;
  }
  .page-header { max-width: 720px; margin: 0 auto 20px; }
  .page-header h1 { font-size: 24px; font-weight: 700; margin-bottom: 6px; }
  .page-header .description { color: var(--muted); font-size: 14px; line-height: 1.5; }

  .grid {
    max-width: 720px; margin: 0 auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(130px, 1fr));
    gap: 12px;
  }
  .photo {
    background: var(--card); border-radius: 12px; overflow: hidden;
    box-shadow: 0 2px 8px rgb(0 0 0 / .06); display: flex; flex-direction: column;
  }
  .photo img, .photo .missing-thumb {
    width: 100%; aspect-ratio: 1 / 1; object-fit: cover; display: block;
    cursor: zoom-in; background: var(--bg); border: 0;
  }
  .photo .missing-thumb {
    display: flex; align-items: center; justify-content: center;
    color: var(--muted); font-size: 13px; cursor: zoom-in;
  }
  .select-btn {
    margin: 8px; padding: 8px 10px; border: 0; border-radius: 8px;
    background: var(--accent); color: #fff; font-size: 14px; font-weight: 600;
    cursor: pointer; transition: opacity .15s ease;
  }
  .select-btn:hover { opacity: .88; }
  .select-btn.selected { background: #16a34a; }

  .lightbox {
    position: fixed; inset: 0; background: rgb(0 0 0 / .88);
    display: none; align-items: center; justify-content: center; z-index: 10;
    padding: 16px;
  }
  .lightbox.open { display: flex; }
  .lightbox img {
    max-width: 95vw; max-height: 92dvh; border-radius: 8px;
    box-shadow: 0 12px 40px rgb(0 0 0 / .5);
  }
</style>
</head>
<body>
  <header class="page-header">
    <h1>${escapeHtml(gallery.title)}</h1>
    ${description}
  </header>

  <main class="grid">
${photoItems}
  </main>

  <div id="lightbox" class="lightbox" onclick="closeLightbox(event)">
    <img id="lightbox-img" alt="Enlarged photo">
  </div>

<script>
  var SUPABASE_URL = ${JSON.stringify(supabaseUrl)};
  var GALLERY_ID = ${JSON.stringify(gallery.id)};
  var GALLERY_SLUG = ${JSON.stringify(gallery.slug)};

  // Stable, anonymous fingerprint: user agent + screen size + timezone.
  // "Stable" means it is identical across reloads on the same device; it
  // is not a tracking identifier and stores no personal data.
  function stableFingerprint() {
    var timezone = '';
    try {
      timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (e) { timezone = ''; }
    var seed = [navigator.userAgent, screen.width + 'x' + screen.height, timezone].join('|');
    var hash = 0;
    for (var i = 0; i < seed.length; i++) {
      hash = ((hash << 5) - hash + seed.charCodeAt(i)) | 0;
    }
    return 'fp_' + (hash >>> 0).toString(36);
  }

  var fingerprint = stableFingerprint();

  // Report the page load to track-visit (best effort, never blocks).
  fetch(SUPABASE_URL + '/functions/v1/track-visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fingerprint: fingerprint, gallery_slug: GALLERY_SLUG })
  }).catch(function () {});

  function enlarge(src) {
    document.getElementById('lightbox-img').src = src;
    document.getElementById('lightbox').classList.add('open');
  }

  function closeLightbox(event) {
    if (event.target.id === 'lightbox') {
      document.getElementById('lightbox').classList.remove('open');
    }
  }

  async function selectPhoto(button) {
    if (button.dataset.busy === '1') return;
    var photoId = button.dataset.photoId;
    button.dataset.busy = '1';
    button.textContent = 'Selecting…';
    try {
      var response = await fetch(SUPABASE_URL + '/functions/v1/select-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gallery_id: GALLERY_ID,
          photo_id: photoId,
          fingerprint: fingerprint
        })
      });
      if (response.ok) {
        button.textContent = 'Selected ✓';
        button.classList.add('selected');
        button.disabled = true;
      } else {
        button.textContent = 'Try again';
        button.dataset.busy = '0';
      }
    } catch (error) {
      button.textContent = 'Try again';
      button.dataset.busy = '0';
    }
  }
</script>
</body>
</html>`
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') {
    return htmlResponse(renderExpiredPage(), 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceRoleKey) {
    return htmlResponse(renderExpiredPage(), 500)
  }

  const slug = new URL(req.url).searchParams.get('slug')
  if (!slug) {
    return htmlResponse(renderExpiredPage(), 400)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const now = new Date().toISOString()

  // Active AND unexpired (expires_at null or in the future).
  const { data: gallery } = await supabase
    .from('galleries')
    .select('id, slug, title, description, expires_at, is_active')
    .eq('slug', slug)
    .eq('is_active', true)
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .maybeSingle()

  if (!gallery) {
    return htmlResponse(renderExpiredPage(), 404)
  }

  const { data: photos } = await supabase
    .from('photos')
    .select('id, thumb_path, storage_path, filename')
    .eq('gallery_id', gallery.id)
    .order('created_at', { ascending: true })

  const items: GalleryPhoto[] = (photos ?? []).map((photo) => ({
    id: photo.id,
    thumbUrl: photo.thumb_path
      ? publicStorageUrl(supabaseUrl, GALLERY_THUMBS_BUCKET, photo.thumb_path)
      : null,
    fullUrl: publicStorageUrl(supabaseUrl, GALLERY_PHOTOS_BUCKET, photo.storage_path),
    filename: photo.filename ?? null,
  }))

  return htmlResponse(
    renderGalleryPage({ supabaseUrl, gallery, photos: items }),
    200,
  )
})
