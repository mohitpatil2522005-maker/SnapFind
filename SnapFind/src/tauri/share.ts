import { invoke } from '@tauri-apps/api/core';
import type { SupabaseConfig } from '@/lib/supabase';
import type { GalleryRecord } from '@/lib/share/gallery';

export type { SupabaseConfig };

export interface CameraExif {
  make: string | null;
  model: string | null;
  lens: string | null;
  focalLength: string | null;
  aperture: number | null;
  shutterSpeed: string | null;
  iso: number | null;
  takenAt: string | null;
  hasGps: boolean;
}

export interface UploadedPhoto {
  storage_path: string;
  thumb_path: string;
  filename: string;
  width: number;
  height: number;
  size_bytes: number;
  mime: string;
  chapterName?: string | null;
  exifCamera?: CameraExif | null;
}

export interface FailedUpload {
  path: string;
  reason: string;
}

export interface UploadReport {
  uploaded: number;
  failed: FailedUpload[];
  photos: UploadedPhoto[];
}

export interface GalleryUploadProgress {
  galleryId: string;
  uploadedCount: number;
  totalCount: number;
  failedCount: number;
  currentFile: string | null;
  percent: number;
}

export interface GalleryPhotoDetail {
  id: string;
  galleryId: string;
  storagePath: string;
  thumbPath: string | null;
  filename: string | null;
  width: number | null;
  height: number | null;
  sizeBytes: number | null;
  mime: string | null;
  chapterName: string | null;
  sortOrder: number | null;
  createdAt: string | null;
}

export interface GallerySelectionDetail {
  photoId: string;
  filename: string;
  storagePath: string;
  chapterName: string | null;
  updatedAt: string | null;
}

export interface GallerySelectionGroupDetail {
  visitorFingerprint: string;
  clientName: string | null;
  selectedAt: string | null;
  photos: GallerySelectionDetail[];
}

export interface GalleryDetails {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  studioName: string | null;
  customMessage: string | null;
  expiresAt: string | null;
  isActive: boolean;
  downloadAllowed: boolean;
  selectionEnabled: boolean;
  selectionLimit: number | null;
  watermarkEnabled: boolean;
  hasPin: boolean;
  photos: GalleryPhotoDetail[];
  selections: GallerySelectionGroupDetail[];
}

export interface GallerySettingsInput {
  title?: string;
  description?: string;
  studioName?: string;
  customMessage?: string;
  expiresAt?: string;
  isActive?: boolean;
  downloadAllowed?: boolean;
  selectionEnabled?: boolean;
  selectionLimit?: number;
  watermarkEnabled?: boolean;
  pin?: string;
}

export interface CopySelectedReport {
  destinationDir: string;
  copied: number;
  missing: string[];
}

export interface GallerySourceFile {
  path: string;
  filename: string;
  chapterName: string | null;
}

export interface OfflineExportReport {
  htmlPath: string;
  photosDir: string;
  exported: number;
  failed: string[];
}

export interface LanClientSelection {
  clientName: string;
  selectedFilenames: string[];
  updatedAtMs: number;
}

export interface LanShareStatus {
  running: boolean;
  url: string | null;
  lanIp: string | null;
  port: number | null;
  title: string;
  studioName: string | null;
  pinRequired: boolean;
  fileCount: number;
  expiresAtMs: number | null;
  selections: LanClientSelection[];
}

export interface UploadGalleryOptions {
  stripGps?: boolean;
  chapterName?: string;
}

export async function getSupabaseConfig(): Promise<SupabaseConfig> {
  return invoke<SupabaseConfig>('get_supabase_config');
}

export async function uploadGalleryPhotos(
  galleryId: string,
  accessToken: string,
  files: string[],
  options?: UploadGalleryOptions,
): Promise<UploadReport> {
  return invoke<UploadReport>('upload_gallery_photos', {
    galleryId,
    accessToken,
    files,
    stripGps: options?.stripGps ?? true,
    chapterName: options?.chapterName,
  });
}

export async function getGalleryDetails(
  galleryId: string,
  accessToken: string,
): Promise<GalleryDetails> {
  return invoke<GalleryDetails>('get_gallery_details', {
    galleryId,
    accessToken,
  });
}

export async function updateGallerySettings(
  galleryId: string,
  accessToken: string,
  settings: GallerySettingsInput,
): Promise<GalleryDetails> {
  return invoke<GalleryDetails>('update_gallery_settings', {
    galleryId,
    accessToken,
    settings,
  });
}

export async function deleteGalleryPhoto(
  galleryId: string,
  photoId: string,
  storagePath: string,
  thumbPath: string | null,
  accessToken: string,
): Promise<void> {
  return invoke<void>('delete_gallery_photo', {
    galleryId,
    photoId,
    storagePath,
    thumbPath,
    accessToken,
  });
}

export async function exportSelectionsCsv(
  galleryId: string,
  accessToken: string,
  destPath: string,
): Promise<number> {
  return invoke<number>('export_selections_csv', {
    galleryId,
    accessToken,
    destPath,
  });
}

export async function copyClientSelectedOriginals(
  galleryId: string,
  accessToken: string,
  destDir: string,
): Promise<CopySelectedReport> {
  return invoke<CopySelectedReport>('copy_client_selected_originals', {
    galleryId,
    accessToken,
    destDir,
  });
}

export async function collectFolderForGallery(
  folder: string,
  recursive = true,
  splitSubfoldersAsChapters = true,
): Promise<GallerySourceFile[]> {
  return invoke<GallerySourceFile[]>('collect_folder_for_gallery', {
    folder,
    recursive,
    splitSubfoldersAsChapters,
  });
}

export async function exportOfflineHtmlGallery(
  title: string,
  studioName: string | null,
  paths: string[],
  destDir: string,
  stripGps = true,
): Promise<OfflineExportReport> {
  return invoke<OfflineExportReport>('export_offline_html_gallery', {
    title,
    studioName,
    paths,
    destDir,
    stripGps,
  });
}

export async function readImageCameraExif(path: string): Promise<CameraExif> {
  return invoke<CameraExif>('read_image_camera_exif', { path });
}

// ---------------------------------------------------------------------------
// Studio Local Wi-Fi Browser Share (Pure Rust — zero Node.js / zero cloud)
// ---------------------------------------------------------------------------

export async function startLanShare(params: {
  paths: string[];
  title: string;
  studioName?: string;
  pin?: string;
  ttlMinutes?: number;
}): Promise<LanShareStatus> {
  return invoke<LanShareStatus>('start_lan_share', {
    paths: params.paths,
    title: params.title,
    studioName: params.studioName ?? null,
    pin: params.pin ?? null,
    ttlMinutes: params.ttlMinutes ?? null,
  });
}

export async function stopLanShare(): Promise<void> {
  return invoke<void>('stop_lan_share');
}

export async function getLanShareStatus(): Promise<LanShareStatus> {
  return invoke<LanShareStatus>('get_lan_share_status');
}

/** Delete a gallery and cascade-remove its storage objects via Edge Function. */
export async function deleteGalleryWithStorage(galleryId: string): Promise<boolean> {
  try {
    const { getSupabase } = await import('@/lib/supabase');
    const sb = await getSupabase();
    const { data, error } = await sb.functions.invoke<{ ok?: boolean }>('delete-gallery', {
      body: { gallery_id: galleryId },
    });
    if (!error && data?.ok) return true;
  } catch {
    // Fallback to direct table delete if Edge Function is not deployed yet.
  }
  const { getSupabase } = await import('@/lib/supabase');
  const sb = await getSupabase();
  const { error } = await sb.from('galleries').delete().eq('id', galleryId);
  return !error;
}

export type { GalleryRecord };
