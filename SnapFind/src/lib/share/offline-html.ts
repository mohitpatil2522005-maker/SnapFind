//! Pure client-side offline HTML gallery generator (for Pendrive / USB delivery
//! or local browser preview without internet).

export interface OfflineGalleryEntry {
  filename: string;
  relativePath: string;
  chapterName?: string | null;
}

export function escapeHtmlText(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOfflineGalleryHtml(
  title: string,
  studioName: string | null | undefined,
  entries: ReadonlyArray<OfflineGalleryEntry>,
): string {
  const studioBlock = studioName?.trim()
    ? `<div class="studio">${escapeHtmlText(studioName.trim())}</div>`
    : '';
  const chapters = [
    ...new Set(entries.map((e) => e.chapterName?.trim() ?? '').filter((c) => c.length > 0)),
  ];

  const chapterBar =
    chapters.length > 0
      ? `<nav class="chapters">
          <button type="button" class="ch active" data-ch="__all__">All (${entries.length})</button>
          ${chapters
            .map(
              (ch) =>
                `<button type="button" class="ch" data-ch="${escapeHtmlText(ch)}">${escapeHtmlText(ch)}</button>`,
            )
            .join('\n          ')}
        </nav>`
      : '';

  const cards = entries
    .map((entry) => {
      const src = escapeHtmlText(entry.relativePath);
      const name = escapeHtmlText(entry.filename);
      const ch = escapeHtmlText(entry.chapterName?.trim() ?? '');
      return `<figure class="card" data-ch="${ch}">
  <img src="${src}" alt="${name}" loading="lazy" onclick="openLb('${src}', '${name}')">
  <figcaption><span>${name}</span><a href="${src}" download="${name}">Download</a></figcaption>
</figure>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtmlText(title)}</title>
<style>
body{font-family:system-ui,-apple-system,sans-serif;background:#111827;color:#f9fafb;margin:0;padding:20px 16px 48px}
header{max-width:1000px;margin:0 auto 16px}
.studio{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#818cf8;font-weight:600}
h1{margin:6px 0;font-size:24px}
.sub{font-size:13px;color:#9ca3af}
.chapters{max-width:1000px;margin:0 auto 14px;display:flex;flex-wrap:wrap;gap:8px}
.ch{padding:6px 12px;border-radius:999px;border:1px solid #374151;background:#1f2937;color:#f9fafb;font-size:13px;cursor:pointer}
.ch.active{background:#4f46e5;border-color:#4f46e5}
.grid{max-width:1000px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.card{background:#1f2937;border-radius:12px;overflow:hidden;margin:0;display:flex;flex-direction:column}
.card img{width:100%;aspect-ratio:1/1;object-fit:cover;cursor:zoom-in;display:block}
figcaption{padding:8px;font-size:12px;display:flex;justify-content:space-between;gap:8px;color:#d1d5db}
figcaption a{color:#93c5fd;text-decoration:none;font-weight:600}
.lb{position:fixed;inset:0;background:rgba(0,0,0,.92);display:none;flex-direction:column;align-items:center;justify-content:center;padding:16px;gap:12px;z-index:20}
.lb.open{display:flex}
.lb img{max-width:95vw;max-height:82dvh;border-radius:8px}
</style>
</head>
<body>
<header>
  ${studioBlock}
  <h1>${escapeHtmlText(title)}</h1>
  <p class="sub">Offline Photo Gallery · ${entries.length} photos · Works on any phone, tablet, or PC without internet</p>
</header>
${chapterBar}
<main class="grid">
${cards}
</main>
<div id="lb" class="lb" onclick="if(event.target.id==='lb')this.classList.remove('open')">
  <img id="lbimg" alt="Full photo">
  <div>
    <a id="lbdl" href="#" download style="color:#93c5fd;font-weight:600;margin-right:16px">Download Original</a>
    <button type="button" onclick="document.getElementById('lb').classList.remove('open')">Close</button>
  </div>
</div>
<script>
function openLb(src, name) {
  document.getElementById('lbimg').src = src;
  var dl = document.getElementById('lbdl');
  dl.href = src;
  dl.setAttribute('download', name);
  document.getElementById('lb').classList.add('open');
}
var bar = document.querySelector('.chapters');
if (bar) {
  bar.addEventListener('click', function (e) {
    var b = e.target.closest('.ch');
    if (!b) return;
    var ch = b.dataset.ch;
    bar.querySelectorAll('.ch').forEach(function (x) { x.classList.remove('active'); });
    b.classList.add('active');
    document.querySelectorAll('.card').forEach(function (c) {
      c.style.display = (ch === '__all__' || c.dataset.ch === ch) ? '' : 'none';
    });
  });
}
</script>
</body>
</html>`;
}
