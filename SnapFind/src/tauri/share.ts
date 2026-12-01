import { invoke } from '@tauri-apps/api/core';
import type { SupabaseConfig } from '@/lib/supabase';

export type { SupabaseConfig };

export interface UploadedPhoto {
  storage_path: string;
  thumb_path: string;
  filename: string;
  width: number;
  height: number;
  size_bytes: number;
  mime: string;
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

export async function getSupabaseConfig(): Promise<SupabaseConfig> {
  return invoke<SupabaseConfig>('get_supabase_config');
}

export async function uploadGalleryPhotos(
  galleryId: string,
  accessToken: string,
  files: string[],
): Promise<UploadReport> {
  return invoke<UploadReport>('upload_gallery_photos', {
    galleryId,
    accessToken,
    files,
  });
}
