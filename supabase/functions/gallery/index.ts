/**
 * GET /functions/v1/gallery?slug=<slug>&token=<optional-pin-token>&format=html|json
 *
 * Professional photographer client gallery portal.
 *
 * Features:
 *   - Optional PIN gate for password-protected galleries
 *   - Studio branding (`studio_name`), welcome note (`custom_message`), expiry notice
 *   - Chapter / section filter tabs (`chapter_name`)
 *   - Optional diagonal watermark overlay on previews (`watermark_enabled`)
 *   - Private, expiring asset delivery via `gallery-asset` Edge Function (no permanent public URLs)
 *   - Persistent Select / Unselect across page reloads via `select-photo` + `gallery-selections`
 *   - Optional `selection_limit` counter (e.g. `12 / 30 selected`) + optional client name
 *   - Per-photo "Download Original" and "Download All (ZIP)" via `download-zip` (when `download_allowed`)
 *   - Optional `?format=json` response for programmatic/inspection access
 */

import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import {
  escapeHtml,
  isGalleryLive,
  verifyGalleryPinAccess,
  type GalleryAccessRow,
} from '../_shared/gallery-auth.ts'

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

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
    max-width: 380px; width: 100%; text-align: center; box-shadow: 0 10px 30px rgb(0 0 0 / .08);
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
       expired or been removed by the photographer.</p>
  </div>
</body>
</html>`
}

function renderPinPromptPage(opts: {
  supabaseUrl: string
  slug: string
  title: string
  studioName: string | null
}): string {
  const { supabaseUrl, slug, title, studioName } = opts
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(title)} — Enter PIN</title>
<style>
  :root { --ink: #1c1e26; --muted: #6b7280; --card: #ffffff; --bg: #f4f5f7; --accent: #4f46e5; }
  @media (prefers-color-scheme: dark) {
    :root { --ink: #eceef2; --muted: #9aa3b2; --card: #23262e; --bg: #12141a; --accent: #818cf8; }
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--ink);
    min-height: 100dvh; display: flex; align-items: center; justify-content: center; padding: 24px;
  }
  .card {
    background: var(--card); border-radius: 18px; padding: 36px 28px;
    max-width: 380px; width: 100%; text-align: center; box-shadow: 0 10px 30px rgb(0 0 0 / .08);
  }
  .studio { font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: var(--muted); margin-bottom: 6px; }
  h1 { font-size: 20px; margin-bottom: 8px; }
  p { color: var(--muted); font-size: 14px; margin-bottom: 18px; }
  input {
    width: 100%; padding: 12px 14px; font-size: 18px; letter-spacing: .2em; text-align: center;
    border: 1px solid rgb(128 128 128 / .35); border-radius: 10px; background: transparent; color: var(--ink);
    margin-bottom: 12px;
  }
  button {
    width: 100%; padding: 12px; border: 0; border-radius: 10px;
    background: var(--accent); color: #fff; font-size: 15px; font-weight: 600; cursor: pointer;
  }
  button:disabled { opacity: .6; cursor: default; }
  .err { color: #dc2626; font-size: 13px; margin-top: 10px; min-height: 18px; }
</style>
</head>
<body>
  <div class="card">
    ${studioName ? `<div class="studio">${escapeHtml(studioName)}</div>` : ''}
    <h1>${escapeHtml(title)}</h1>
    <p>This private gallery is protected with a PIN. Enter the PIN shared by your photographer.</p>
    <form id="pin-form">
      <input id="pin-input" type="password" inputmode="numeric" autocomplete="one-time-code" placeholder="Enter PIN" required autofocus>
      <button type="submit" id="pin-submit">Unlock Gallery</button>
      <div id="pin-err" class="err"></div>
    </form>
  </div>
<script>
  var SUPABASE_URL = ${JSON.stringify(supabaseUrl)};
  var SLUG = ${JSON.stringify(slug)};
  try {
    var saved = sessionStorage.getItem('snapfind_pin_' + SLUG);
    if (saved) {
      window.location.replace(SUPABASE_URL + '/functions/v1/gallery?slug=' + encodeURIComponent(SLUG) + '&token=' + encodeURIComponent(saved));
    }
  } catch (e) {}

  document.getElementById('pin-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var pin = document.getElementById('pin-input').value.trim();
    var btn = document.getElementById('pin-submit');
    var errEl = document.getElementById('pin-err');
    errEl.textContent = '';
    if (!pin) return;
    btn.disabled = true;
    btn.textContent = 'Verifying…';
    try {
      var res = await fetch(SUPABASE_URL + '/functions/v1/gallery-verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: SLUG, pin: pin })
      });
      var data = await res.json();
      if (res.ok && data.ok && data.token) {
        try { sessionStorage.setItem('snapfind_pin_' + SLUG, data.token); } catch (e2) {}
        window.location.replace(SUPABASE_URL + '/functions/v1/gallery?slug=' + encodeURIComponent(SLUG) + '&token=' + encodeURIComponent(data.token));
      } else {
        errEl.textContent = 'Incorrect PIN. Please check and try again.';
        btn.disabled = false;
        btn.textContent = 'Unlock Gallery';
      }
    } catch (err) {
      errEl.textContent = 'Network error. Please try again.';
      btn.disabled = false;
      btn.textContent = 'Unlock Gallery';
    }
  });
</script>
</body>
</html>`
}

interface GalleryPhotoItem {
  id: string
  thumbUrl: string
  fullUrl: string
  downloadUrl: string | null
  filename: string | null
  chapter: string | null
}

function assetUrl(
  supabaseUrl: string,
  slug: string,
  photoId: string,
  size: 'thumb' | 'full',
  token: string,
  dl = false,
): string {
  const params = new URLSearchParams({
    slug,
    photo_id: photoId,
    size,
  })
  if (token) params.set('token', token)
  if (dl) params.set('dl', '1')
  return `${supabaseUrl}/functions/v1/gallery-asset?${params.toString()}`
}

function renderGalleryPage(opts: {
  supabaseUrl: string
  token: string
  gallery: GalleryAccessRow
  photos: GalleryPhotoItem[]
  chapters: string[]
}): string {
  const { supabaseUrl, token, gallery, photos, chapters } = opts
  const studioName = gallery.studio_name?.trim() || ''
  const customMessage = gallery.custom_message?.trim() || ''
  const downloadAllowed = gallery.download_allowed !== false
  const selectionEnabled = gallery.selection_enabled !== false
  const selectionLimit = gallery.selection_limit ?? null
  const watermarkEnabled = gallery.watermark_enabled === true
  const watermarkText = studioName || gallery.title
  const expiresLabel = gallery.expires_at
    ? `Available until ${new Date(gallery.expires_at).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' })}`
    : ''

  const tokenQuery = token ? `&token=${encodeURIComponent(token)}` : ''
  const zipAllUrl = `${supabaseUrl}/functions/v1/download-zip?slug=${encodeURIComponent(gallery.slug)}${tokenQuery}`

  const chapterTabs =
    chapters.length > 0
      ? `<nav class="chapters" id="chapter-tabs" aria-label="Gallery chapters">
          <button type="button" class="chapter-btn active" data-chapter="__all__">All (${photos.length})</button>
          ${chapters
            .map((ch) => {
              const count = photos.filter((p) => (p.chapter ?? '') === ch).length
              return `<button type="button" class="chapter-btn" data-chapter="${escapeHtml(ch)}">${escapeHtml(ch)} (${count})</button>`
            })
            .join('\n          ')}
        </nav>`
      : ''

  const watermarkOverlay = watermarkEnabled
    ? `<span class="wm-overlay" aria-hidden="true">${escapeHtml(watermarkText)}</span>`
    : ''

  const photoItems = photos
    .map((photo) => {
      const chapterAttr = escapeHtml(photo.chapter ?? '')
      const media = `<div class="thumb-wrap" onclick="enlarge('${photo.fullUrl}', '${photo.id}', '${escapeHtml(photo.filename ?? 'photo')}')">
        <img src="${photo.thumbUrl}" alt="${escapeHtml(photo.filename ?? 'Photo')}" loading="lazy">
        ${watermarkOverlay}
      </div>`

      const selectControl = selectionEnabled
        ? `<button type="button" class="select-btn" data-photo-id="${photo.id}" onclick="toggleSelect(this)">Select</button>`
        : ''

      const downloadControl =
        downloadAllowed && photo.downloadUrl
          ? `<a class="dl-btn" href="${photo.downloadUrl}" download="${escapeHtml(photo.filename ?? 'photo.jpg')}">Download</a>`
          : ''

      return `    <figure class="photo" data-photo-id="${photo.id}" data-chapter="${chapterAttr}">
      ${media}
      <div class="photo-actions">
        ${selectControl}
        ${downloadControl}
      </div>
    </figure>`
    })
    .join('\n')

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(gallery.title)}${studioName ? ` · ${escapeHtml(studioName)}` : ''}</title>
<style>
  :root {
    --ink: #1c1e26; --muted: #6b7280; --accent: #4f46e5;
    --card: #ffffff; --bg: #f4f5f7; --border: rgb(128 128 128 / .22);
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --ink: #eceef2; --muted: #9aa3b2; --accent: #818cf8;
      --card: #23262e; --bg: #12141a; --border: rgb(255 255 255 / .12);
    }
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--ink);
    min-height: 100dvh; padding: 20px 16px 56px;
  }
  .page-header { max-width: 960px; margin: 0 auto 18px; }
  .studio { font-size: 12px; font-weight: 600; text-transform: uppercase; letter-spacing: .09em; color: var(--accent); margin-bottom: 4px; }
  .page-header h1 { font-size: 26px; font-weight: 700; margin-bottom: 6px; }
  .page-header .description { color: var(--muted); font-size: 14px; line-height: 1.5; margin-bottom: 6px; }
  .meta-row { display: flex; flex-wrap: wrap; gap: 10px; font-size: 13px; color: var(--muted); margin-top: 8px; }
  .toolbar {
    max-width: 960px; margin: 0 auto 16px; padding: 12px 14px;
    background: var(--card); border: 1px solid var(--border); border-radius: 14px;
    display: flex; flex-wrap: wrap; align-items: center; gap: 10px;
  }
  .toolbar input {
    padding: 7px 10px; border-radius: 8px; border: 1px solid var(--border);
    background: transparent; color: var(--ink); font-size: 13px; min-width: 150px;
  }
  .pill { font-size: 13px; font-weight: 600; color: var(--ink); margin-right: auto; }
  .btn {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 8px 12px; border-radius: 9px; border: 1px solid var(--border);
    background: transparent; color: var(--ink); font-size: 13px; font-weight: 600;
    text-decoration: none; cursor: pointer;
  }
  .btn-primary { background: var(--accent); color: #fff; border-color: transparent; }
  .btn-green { background: #16a34a; color: #fff; border-color: transparent; }
  .chapters {
    max-width: 960px; margin: 0 auto 16px; display: flex; flex-wrap: wrap; gap: 8px;
  }
  .chapter-btn {
    padding: 7px 13px; border-radius: 999px; border: 1px solid var(--border);
    background: var(--card); color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer;
  }
  .chapter-btn.active { background: var(--accent); color: #fff; border-color: transparent; }
  .grid {
    max-width: 960px; margin: 0 auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));
    gap: 14px;
  }
  .photo {
    background: var(--card); border-radius: 12px; overflow: hidden;
    box-shadow: 0 2px 8px rgb(0 0 0 / .06); border: 2px solid transparent;
    display: flex; flex-direction: column; transition: border-color .15s ease;
  }
  .photo.is-selected { border-color: #16a34a; }
  .thumb-wrap { position: relative; width: 100%; aspect-ratio: 1 / 1; overflow: hidden; cursor: zoom-in; background: var(--bg); }
  .photo img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .wm-overlay {
    position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
    pointer-events: none; font-size: 13px; font-weight: 700; letter-spacing: .08em;
    color: rgb(255 255 255 / .55); text-shadow: 0 1px 4px rgb(0 0 0 / .65);
    transform: rotate(-22deg); padding: 8px; text-align: center;
  }
  .photo-actions { display: flex; gap: 6px; padding: 8px; }
  .select-btn, .dl-btn {
    flex: 1; padding: 7px 8px; border-radius: 8px; font-size: 13px; font-weight: 600;
    text-align: center; cursor: pointer; text-decoration: none;
  }
  .select-btn { border: 0; background: var(--accent); color: #fff; }
  .select-btn.selected { background: #16a34a; }
  .dl-btn { border: 1px solid var(--border); background: transparent; color: var(--ink); }
  .lightbox {
    position: fixed; inset: 0; background: rgb(0 0 0 / .9);
    display: none; align-items: center; justify-content: center; flex-direction: column;
    z-index: 20; padding: 16px; gap: 12px;
  }
  .lightbox.open { display: flex; }
  .lightbox img { max-width: 95vw; max-height: 80dvh; border-radius: 10px; object-fit: contain; }
  .lb-actions { display: flex; gap: 10px; flex-wrap: wrap; justify-content: center; }
  .lb-actions .btn { background: rgb(255 255 255 / .16); color: #fff; border-color: rgb(255 255 255 / .25); }
</style>
</head>
<body>
  <header class="page-header">
    ${studioName ? `<div class="studio">${escapeHtml(studioName)}</div>` : ''}
    <h1>${escapeHtml(gallery.title)}</h1>
    ${customMessage ? `<p class="description">${escapeHtml(customMessage)}</p>` : gallery.description ? `<p class="description">${escapeHtml(gallery.description)}</p>` : ''}
    <div class="meta-row">
      <span>${photos.length} photos</span>
      ${expiresLabel ? `<span>· ${escapeHtml(expiresLabel)}</span>` : ''}
    </div>
  </header>

  <section class="toolbar">
    ${
      selectionEnabled
        ? `<span class="pill" id="selection-counter">0${selectionLimit ? ` / ${selectionLimit}` : ''} selected</span>
           <input id="client-name" type="text" placeholder="Your name (optional)" aria-label="Your name">`
        : `<span class="pill">${photos.length} photos</span>`
    }
    ${
      downloadAllowed
        ? `<a class="btn btn-primary" href="${zipAllUrl}">Download All (ZIP)</a>
           <button type="button" class="btn btn-green" id="dl-selected-btn" style="display:none" onclick="downloadSelectedZip()">Download Selected (ZIP)</button>`
        : ''
    }
  </section>

  ${chapterTabs}

  <main class="grid" id="photo-grid">
${photoItems}
  </main>

  <div id="lightbox" class="lightbox" onclick="closeLightbox(event)">
    <img id="lightbox-img" alt="Enlarged photo">
    <div class="lb-actions">
      <button type="button" class="btn" onclick="closeLightbox(event)">Close</button>
      ${selectionEnabled ? `<button type="button" class="btn" id="lb-select-btn" onclick="toggleCurrentLightbox()">Select Photo</button>` : ''}
      ${downloadAllowed ? `<a class="btn" id="lb-download-link" href="#" download>Download Original</a>` : ''}
    </div>
  </div>

<script>
  var SUPABASE_URL = ${JSON.stringify(supabaseUrl)};
  var GALLERY_ID = ${JSON.stringify(gallery.id)};
  var GALLERY_SLUG = ${JSON.stringify(gallery.slug)};
  var PIN_TOKEN = ${JSON.stringify(token)};
  var DOWNLOAD_ALLOWED = ${JSON.stringify(downloadAllowed)};
  var SELECTION_ENABLED = ${JSON.stringify(selectionEnabled)};
  var SELECTION_LIMIT = ${JSON.stringify(selectionLimit)};
  var SELECTED = new Set();
  var CURRENT_LB_PHOTO = null;

  function stableFingerprint() {
    var timezone = '';
    try { timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) {}
    var key = 'snapfind_fp_' + GALLERY_SLUG;
    try {
      var saved = localStorage.getItem(key);
      if (saved) return saved;
    } catch (e) {}
    var rand = '';
    try {
      var arr = new Uint32Array(2);
      crypto.getRandomValues(arr);
      rand = arr[0].toString(36) + arr[1].toString(36);
    } catch (e) {
      rand = Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
    var fp = 'fp_' + rand;
    try { localStorage.setItem(key, fp); } catch (e) {}
    return fp;
  }

  var fingerprint = stableFingerprint();

  // Track visit (best effort).
  fetch(SUPABASE_URL + '/functions/v1/track-visit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fingerprint: fingerprint, gallery_slug: GALLERY_SLUG })
  }).catch(function () {});

  function updateCounter() {
    var el = document.getElementById('selection-counter');
    if (el) {
      el.textContent = SELECTED.size + (SELECTION_LIMIT ? ' / ' + SELECTION_LIMIT : '') + ' selected';
    }
    var dlSel = document.getElementById('dl-selected-btn');
    if (dlSel) {
      dlSel.style.display = SELECTED.size > 0 ? 'inline-flex' : 'none';
    }
  }

  function applySelectedState(photoId, isSelected) {
    var card = document.querySelector('figure.photo[data-photo-id="' + photoId + '"]');
    var btn = card ? card.querySelector('.select-btn') : null;
    if (isSelected) {
      SELECTED.add(photoId);
      if (card) card.classList.add('is-selected');
      if (btn) { btn.textContent = 'Selected ✓'; btn.classList.add('selected'); }
    } else {
      SELECTED.delete(photoId);
      if (card) card.classList.remove('is-selected');
      if (btn) { btn.textContent = 'Select'; btn.classList.remove('selected'); }
    }
    if (CURRENT_LB_PHOTO === photoId) {
      var lbBtn = document.getElementById('lb-select-btn');
      if (lbBtn) lbBtn.textContent = isSelected ? 'Selected ✓ (click to unselect)' : 'Select Photo';
    }
    updateCounter();
  }

  // Restore persisted selections from server on load.
  if (SELECTION_ENABLED) {
    var qs = new URLSearchParams({ gallery_id: GALLERY_ID, fingerprint: fingerprint });
    if (PIN_TOKEN) qs.set('token', PIN_TOKEN);
    fetch(SUPABASE_URL + '/functions/v1/gallery-selections?' + qs.toString())
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (!data || !data.ok) return;
        var nameInput = document.getElementById('client-name');
        if (nameInput && data.client_name) nameInput.value = data.client_name;
        (data.selected_photo_ids || []).forEach(function (pid) {
          applySelectedState(pid, true);
        });
      })
      .catch(function () {});
  }

  async function toggleSelect(button) {
    if (!SELECTION_ENABLED || button.dataset.busy === '1') return;
    var photoId = button.dataset.photoId;
    var nextSelected = !SELECTED.has(photoId);
    if (nextSelected && SELECTION_LIMIT && SELECTED.size >= SELECTION_LIMIT) {
      alert('You can select up to ' + SELECTION_LIMIT + ' photos.');
      return;
    }
    button.dataset.busy = '1';
    var clientNameInput = document.getElementById('client-name');
    var clientName = clientNameInput ? clientNameInput.value.trim() : '';
    try {
      var response = await fetch(SUPABASE_URL + '/functions/v1/select-photo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          gallery_id: GALLERY_ID,
          photo_id: photoId,
          fingerprint: fingerprint,
          selected: nextSelected,
          client_name: clientName || undefined,
          pin_token: PIN_TOKEN || undefined
        })
      });
      var data = await response.json().catch(function () { return {}; });
      if (response.ok && data.ok) {
        applySelectedState(photoId, nextSelected);
      } else if (data.error === 'selection_limit_reached') {
        alert('Selection limit reached (' + data.limit + ' photos). Unselect a photo first.');
      }
    } catch (err) {
      // Ignore transient network failure.
    } finally {
      button.dataset.busy = '0';
    }
  }

  function toggleCurrentLightbox() {
    if (!CURRENT_LB_PHOTO) return;
    var card = document.querySelector('figure.photo[data-photo-id="' + CURRENT_LB_PHOTO + '"]');
    var btn = card ? card.querySelector('.select-btn') : null;
    if (btn) toggleSelect(btn);
  }

  function enlarge(src, photoId, filename) {
    CURRENT_LB_PHOTO = photoId;
    document.getElementById('lightbox-img').src = src;
    var lbBtn = document.getElementById('lb-select-btn');
    if (lbBtn) {
      lbBtn.textContent = SELECTED.has(photoId) ? 'Selected ✓ (click to unselect)' : 'Select Photo';
    }
    var lbDl = document.getElementById('lb-download-link');
    if (lbDl && DOWNLOAD_ALLOWED) {
      var dlUrl = SUPABASE_URL + '/functions/v1/gallery-asset?slug=' + encodeURIComponent(GALLERY_SLUG) +
        '&photo_id=' + encodeURIComponent(photoId) + '&size=full&dl=1' +
        (PIN_TOKEN ? '&token=' + encodeURIComponent(PIN_TOKEN) : '');
      lbDl.href = dlUrl;
      lbDl.setAttribute('download', filename || 'photo.jpg');
    }
    document.getElementById('lightbox').classList.add('open');
  }

  function closeLightbox(event) {
    if (!event || event.target.id === 'lightbox' || event.target.tagName === 'BUTTON') {
      document.getElementById('lightbox').classList.remove('open');
    }
  }

  function downloadSelectedZip() {
    if (SELECTED.size === 0) return;
    var ids = Array.from(SELECTED).join(',');
    var url = SUPABASE_URL + '/functions/v1/download-zip?slug=' + encodeURIComponent(GALLERY_SLUG) +
      '&photo_ids=' + encodeURIComponent(ids) +
      (PIN_TOKEN ? '&token=' + encodeURIComponent(PIN_TOKEN) : '');
    window.location.href = url;
  }

  var chapterBar = document.getElementById('chapter-tabs');
  if (chapterBar) {
    chapterBar.addEventListener('click', function (e) {
      var btn = e.target.closest('.chapter-btn');
      if (!btn) return;
      var chapter = btn.dataset.chapter;
      chapterBar.querySelectorAll('.chapter-btn').forEach(function (b) { b.classList.remove('active'); });
      btn.classList.add('active');
      document.querySelectorAll('figure.photo').forEach(function (fig) {
        if (chapter === '__all__' || fig.dataset.chapter === chapter) {
          fig.style.display = '';
        } else {
          fig.style.display = 'none';
        }
      });
    });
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

  const url = new URL(req.url)
  const slug = url.searchParams.get('slug')?.trim() ?? ''
  const token = url.searchParams.get('token')?.trim() ?? ''
  const format = url.searchParams.get('format') ?? 'html'

  if (!slug) {
    return format === 'json'
      ? jsonResponse({ ok: false, error: 'missing_slug' }, 400)
      : htmlResponse(renderExpiredPage(), 400)
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  })

  const { data: gallery } = await supabase
    .from('galleries')
    .select(
      'id, slug, title, description, studio_name, custom_message, expires_at, is_active, password_hash, password_salt, download_allowed, selection_enabled, selection_limit, watermark_enabled, cover_photo_id',
    )
    .eq('slug', slug)
    .maybeSingle<GalleryAccessRow>()

  if (!isGalleryLive(gallery)) {
    return format === 'json'
      ? jsonResponse({ ok: false, error: 'gallery_unavailable' }, 404)
      : htmlResponse(renderExpiredPage(), 404)
  }

  const pinOk = await verifyGalleryPinAccess(gallery, token)
  if (!pinOk) {
    return format === 'json'
      ? jsonResponse({
          ok: false,
          error: 'pin_required',
          title: gallery.title,
          studio_name: gallery.studio_name ?? null,
        }, 401)
      : htmlResponse(
          renderPinPromptPage({
            supabaseUrl,
            slug: gallery.slug,
            title: gallery.title,
            studioName: gallery.studio_name ?? null,
          }),
          401,
        )
  }

  const { data: photos } = await supabase
    .from('photos')
    .select('id, thumb_path, storage_path, filename, chapter_name, sort_order')
    .eq('gallery_id', gallery.id)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  const downloadAllowed = gallery.download_allowed !== false
  const items: GalleryPhotoItem[] = (photos ?? []).map((photo) => ({
    id: photo.id,
    thumbUrl: assetUrl(supabaseUrl, gallery.slug, photo.id, 'thumb', token, false),
    fullUrl: assetUrl(supabaseUrl, gallery.slug, photo.id, 'full', token, false),
    downloadUrl: downloadAllowed
      ? assetUrl(supabaseUrl, gallery.slug, photo.id, 'full', token, true)
      : null,
    filename: photo.filename ?? null,
    chapter: photo.chapter_name ?? null,
  }))

  const chapters = [
    ...new Set(
      items
        .map((p) => p.chapter?.trim() ?? '')
        .filter((ch) => ch.length > 0),
    ),
  ]

  if (format === 'json') {
    return jsonResponse({
      ok: true,
      gallery: {
        id: gallery.id,
        slug: gallery.slug,
        title: gallery.title,
        description: gallery.description ?? null,
        studio_name: gallery.studio_name ?? null,
        custom_message: gallery.custom_message ?? null,
        expires_at: gallery.expires_at,
        download_allowed: downloadAllowed,
        selection_enabled: gallery.selection_enabled !== false,
        selection_limit: gallery.selection_limit ?? null,
        watermark_enabled: gallery.watermark_enabled === true,
      },
      chapters,
      photos: items,
    })
  }

  return htmlResponse(
    renderGalleryPage({ supabaseUrl, token, gallery, photos: items, chapters }),
    200,
  )
})
