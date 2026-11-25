import { invoke } from '@tauri-apps/api/core';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

let cached: Promise<SupabaseClient> | null = null;

export function getSupabaseConfig(): Promise<SupabaseConfig> {
  return invoke<SupabaseConfig>('get_supabase_config');
}

export function getSupabase(): Promise<SupabaseClient> {
  if (!cached) {
    cached = getSupabaseConfig().then((cfg) =>
      createClient(cfg.url, cfg.anonKey),
    );
  }
  return cached;
}
