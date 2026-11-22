//! Indexing settings: OneDrive placeholders, parallel workers, cache, re-index.

import { useCallback, useEffect, useState } from 'react';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { SettingsSection } from './SettingsSection';
import {
  getThumbnailCacheStats,
  clearThumbnailCache,
  rebuildSearchIndex,
  getStats,
} from '@/tauri/commands';
import { updateSetting, settings } from '@/state/settings';
import type { AppSettings } from '@/state/settings';

interface IndexingSettingsProps {
  settings: AppSettings;
}

export function IndexingSettings({ settings }: IndexingSettingsProps) {
  const s = settings.get();
  const [cache, setCache] = useState<{ files: number; bytes: number } | null>(null);
  const [stats, setStats] = useState<{
    totalImages: number;
    ocrDone: number;
    ocrPending: number;
    ocrFailed: number;
  } | null>(null);

  const load = useCallback(async () => {
    try {
      const [c, st] = await Promise.all([
        getThumbnailCacheStats(),
        getStats(),
      ]);
      setCache(c);
      setStats(st);
    } catch {
      // Ignore load errors.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const clearCache = async () => {
    try {
      await clearThumbnailCache();
      void load();
    } catch {
      // Handled by command layer
    }
  };

  const reindex = async () => {
    try {
      await rebuildSearchIndex();
    } catch {
      // Handled by command layer
    }
  };

  return (
    <SettingsSection
      title="Indexing"
      description="Control how images are read, cached, and re-indexed."
    >
      <div className="space-y-5">
        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Include OneDrive online-only files</Label>
              <p className="text-xs text-slate-500">
                Downloads cloud-only images so they can be read. They then take
                space on this PC until OneDrive frees it.
              </p>
            </div>
            <Switch
              checked={s.one_drive_placeholders_enabled === 'true'}
              onChange={(checked) => {
                void updateSetting('one_drive_placeholders_enabled', String(checked));
              }}
            />
          </div>
        </div>

        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Parallel workers</Label>
              <p className="text-xs text-slate-500">
                How many images are read at once. More is faster but busier.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={16}
                defaultValue={s.parallel_workers}
                key={s.parallel_workers}
                onBlur={(e) => {
                  const raw = Number.parseInt(e.target.value, 10);
                  const workers = Number.isNaN(raw) ? 6 : Math.min(16, Math.max(1, raw));
                  e.target.value = String(workers);
                  void updateSetting('parallel_workers', String(workers));
                }}
                className="w-16 rounded border border-slate-300 bg-white px-2 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-800"
              />
              <span className="text-xs text-slate-500">workers</span>
            </div>
          </div>
        </div>

        {stats && (
          <div
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-xs text-slate-500">Total images</div>
                <div className="font-medium">{stats.totalImages.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">With text</div>
                <div className="font-medium">{stats.ocrDone.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Pending OCR</div>
                <div className="font-medium">{stats.ocrPending.toLocaleString()}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Failed OCR</div>
                <div className="font-medium">{stats.ocrFailed.toLocaleString()}</div>
              </div>
            </div>
          </div>
        )}

        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Thumbnail cache</Label>
              <p className="text-xs text-slate-500">
                Small previews are made as searches need them.
              </p>
              <div className="mt-1 text-xs text-slate-500">
                {cache ? `${cache.files.toLocaleString()} files · ${(cache.bytes / 1024 / 1024).toFixed(1)} MB` : '—'}
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={clearCache}
                disabled={!cache || cache.files === 0}
              >
                Clear
              </Button>
            </div>
          </div>
        </div>

        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={reindex}>
            Re-index now
          </Button>
          <Button size="sm" variant="outline">
            Rebuild…
          </Button>
        </div>
      </div>
    </SettingsSection>
  );
}