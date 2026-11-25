import { invoke } from '@tauri-apps/api/core';
import type { SupabaseConfig } from '@/lib/supabase';

export type { SupabaseConfig };

export interface UploadedPhoto {
  url: string;
  path: string;
  width?: number;
  height?: number;
  bytes?: number;
}

export interface UploadReport {
  uploaded: UploadedPhoto[];
  failed: { file: string; error: string }[];
  total: number;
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
