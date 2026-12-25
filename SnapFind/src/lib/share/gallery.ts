//! Pure helpers for photographer gallery creation, share URLs, client picks
//! CSV/filename export, WhatsApp delivery messages, and QR join-code parsing.
//!
//! Kept pure of Tauri/Supabase globals so every rule is directly unit-tested.

export interface GalleryRecord {
  id: string;
  title: string;
  slug: string;
  description?: string | null;
  studioName?: string | null;
  customMessage?: string | null;
  expiresAt?: string | null;
  isActive?: boolean;
  downloadAllowed?: boolean;
  selectionEnabled?: boolean;
  selectionLimit?: number | null;
  watermarkEnabled?: boolean;
  hasPin?: boolean;
  createdAt?: string | null;
}

export type ExpiryPreset = '7d' | '15d' | '30d' | 'never' | 'custom';
export type GalleryLifecycleStatus = 'active' | 'inactive' | 'expired';

export interface GallerySelectionItem {
  photoId: string;
  filename: string;
  storagePath: string;
  chapterName?: string | null;
  updatedAt?: string | null;
}

export interface GallerySelectionGroup {
  visitorFingerprint: string;
  clientName?: string | null;
  selectedAt?: string | null;
  photos: GallerySelectionItem[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Generate a unique, URL-safe slug for a new gallery (fixes the old bug where
 * two galleries named "Wedding Shoot" collided on UNIQUE(slug)).
 */
export function generateUniqueSlug(title: string, randomSuffix?: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const cleanBase = base.length > 0 ? base : 'gallery';
  const suffix =
    randomSuffix ??
    Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return `${cleanBase}-${suffix}`;
}

/** Build the public gallery viewer URL with safely encoded slug. */
export function buildGalleryShareUrl(supabaseUrl: string, slug: string): string {
  const base = supabaseUrl.replace(/\/+$/, '');
  return `${base}/functions/v1/gallery?slug=${encodeURIComponent(slug)}`;
}

/** Classify a gallery's current lifecycle state. */
export function galleryStatus(
  gallery: Pick<GalleryRecord, 'isActive' | 'expiresAt'>,
  nowMs: number = Date.now(),
): GalleryLifecycleStatus {
  if (gallery.isActive === false) return 'inactive';
  if (gallery.expiresAt) {
    const exp = Date.parse(gallery.expiresAt);
    if (Number.isFinite(exp) && exp <= nowMs) return 'expired';
  }
  return 'active';
}

/** Convert an expiry preset (or custom YYYY-MM-DD date) to ISO timestamp or null. */
export function computeExpiryIso(
  preset: ExpiryPreset,
  customDate?: string,
  nowMs: number = Date.now(),
): string | null {
  switch (preset) {
    case '7d':
      return new Date(nowMs + 7 * DAY_MS).toISOString();
    case '15d':
      return new Date(nowMs + 15 * DAY_MS).toISOString();
    case '30d':
      return new Date(nowMs + 30 * DAY_MS).toISOString();
    case 'never':
      return null;
    case 'custom': {
      if (!customDate || !customDate.trim()) return null;
      const parsed = Date.parse(`${customDate.trim()}T23:59:59Z`);
      return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
    }
  }
}

/** Escape one RFC 4180 CSV cell. */
function csvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Build a clean CSV report of all active client selections. */
export function buildSelectionsCsv(groups: ReadonlyArray<GallerySelectionGroup>): string {
  const lines: string[] = ['client_name,visitor_fingerprint,filename,chapter,selected_at'];
  for (const group of groups) {
    const client = csvCell(group.clientName?.trim() || 'Anonymous');
    const fp = csvCell(group.visitorFingerprint);
    for (const photo of group.photos) {
      const fname = csvCell(photo.filename);
      const chap = csvCell(photo.chapterName?.trim() || '');
      const dt = csvCell(photo.updatedAt ?? group.selectedAt ?? '');
      lines.push(`${client},${fp},${fname},${chap},${dt}`);
    }
  }
  return lines.join('\n') + '\n';
}

/** Unique newline-separated filenames selected across all clients. */
export function buildSelectedFilenamesList(groups: ReadonlyArray<GallerySelectionGroup>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const group of groups) {
    for (const photo of group.photos) {
      const key = photo.filename.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(photo.filename);
      }
    }
  }
  return result;
}

/** Count total unique photos selected across all clients. */
export function countUniqueSelectedPhotos(groups: ReadonlyArray<GallerySelectionGroup>): number {
  return buildSelectedFilenamesList(groups).length;
}

/** Ready-to-paste WhatsApp / SMS delivery message for photographers. */
export function buildWhatsAppShareMessage(
  title: string,
  url: string,
  studioName?: string | null,
  pin?: string | null,
): string {
  const header = studioName?.trim() ? `*${studioName.trim()}*` : `*${title.trim()}*`;
  const lines = [
    header,
    studioName?.trim() ? `Gallery: ${title.trim()}` : 'Your photos are ready!',
    '',
    `View & download: ${url}`,
  ];
  if (pin && pin.trim().length > 0) {
    lines.push(`PIN: ${pin.trim()}`);
  }
  lines.push('', 'Thank you!');
  return lines.join('\n');
}

/**
 * Extract a raw 64-hex QR session topic from user input. Accepts:
 *   - raw 64-hex string
 *   - `snapfind://join/<64hex>`
 *   - multi-line paste from the old QRCodePanel (`<url>\n<64hex>`)
 *   - hyphen-grouped 8-char blocks (`a1b2c3d4-...`)
 */
export function parseQrJoinInput(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Check snapfind://join/<64hex> anywhere in pasted text.
  const deepLinkMatch = trimmed.match(/snapfind:\/\/join\/([0-9a-f]{64})/i);
  if (deepLinkMatch) return deepLinkMatch[1].toLowerCase();

  // Check each line for a raw or hyphen-grouped 64-hex code.
  for (const line of trimmed.split(/\r?\n/)) {
    const compact = line.trim().replace(/-/g, '');
    if (/^[0-9a-f]{64}$/i.test(compact)) {
      return compact.toLowerCase();
    }
  }
  return null;
}

const GALLERY_IMAGE_AND_RAW_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'tif',
  'tiff',
  'heic',
  'heif',
  'cr2',
  'cr3',
  'nef',
  'arw',
  'dng',
  'raf',
  'orf',
  'rw2',
]);

/** Whether a file path is supported for photographer gallery sharing (incl. RAW). */
export function isSupportedGalleryFile(filePath: string): boolean {
  const base = filePath.split(/[\\/]/).pop() ?? filePath;
  const dot = base.lastIndexOf('.');
  if (dot < 0) return false;
  const ext = base.slice(dot + 1).toLowerCase();
  return GALLERY_IMAGE_AND_RAW_EXTENSIONS.has(ext);
}

/** Extract display filename from a path. */
export function filenameFromPath(filePath: string): string {
  return filePath.split(/[\\/]/).pop() || filePath;
}
