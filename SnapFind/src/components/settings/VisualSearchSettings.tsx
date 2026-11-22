//! Visual search settings: CLIP model, GPU acceleration toggle.

import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { SettingsSection } from './SettingsSection';
import { updateSetting, settings } from '@/state/settings';
import type { AppSettings } from '@/state/settings';

interface VisualSearchSettingsProps {
  settings: AppSettings;
}

export function VisualSearchSettings({ settings }: VisualSearchSettingsProps) {
  const s = settings.get();

  return (
    <SettingsSection
      title="Visual search"
      description="Search by what images look like instead of only text."
    >
      <div className="space-y-5">
        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start gap-3">
            <svg
              className="w-5 h-5 text-slate-400 flex-shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M2.458 12C3.482 7.225 7.164 5.002 12 5c4.837 0 8.519 2.224 9.542 6.999M12 15c-3.869 0-7.21 2.546-8.291 5.998C4.59 19.546 7.931 22 12 22c4.069 0 7.41-2.454 8.291-5.998C19.21 17.546 15.869 15 12 15z"
              />
            </svg>
            <div>
              <Label className="text-sm font-medium">Search by what images look like</Label>
              <p className="text-xs text-slate-500">
                Finds "network diagram" or "bar chart" even when the image
                contains no such words. Uses the Jina AI index configured
                under AI ranking (thumbnails are uploaded to Jina).
              </p>
            </div>
            <Switch
              checked={s.visual_search_enabled === 'true'}
              onChange={(checked) => {
                void updateSetting('visual_search_enabled', String(checked));
              }}
            />
          </div>
        </div>

        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-start gap-3">
            <svg
              className="w-5 h-5 text-slate-400 flex-shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
              />
            </svg>
            <div>
              <Label className="text-sm font-medium">Model: CLIP ViT-B/16</Label>
              <p className="text-xs text-slate-500">
                Not installed. One-time ~391 MB download from Hugging Face;
                nothing is uploaded.
              </p>
              <div className="mt-2 w-full bg-slate-200 rounded-full h-1.5 dark:bg-slate-700">
                <div className="bg-indigo-600 h-1.5 rounded-full" style={{ width: '0%' }} />
              </div>
              <p className="mt-1 text-xs text-slate-500">0 MB of 391 MB</p>
            </div>
          </div>
        </div>

        <div
          className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex items-center justify-between">
            <div>
              <Label className="text-sm font-medium">Use the graphics card</Label>
              <p className="text-xs text-slate-500">
                Much faster visual indexing through DirectX 12. Falls back to
                the processor when no suitable GPU is found.
              </p>
            </div>
            <Switch
              checked={s.gpu_acceleration_enabled === 'true'}
              onChange={(checked) => {
                void updateSetting('gpu_acceleration_enabled', String(checked));
              }}
            />
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}