//! Search by meaning settings: semantic search, EmbeddingGemma model.

import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { SettingsSection } from './SettingsSection';
import { updateSetting, settings } from '@/state/settings';
import type { AppSettings } from '@/state/settings';

interface MeaningSearchSettingsProps {
  settings: AppSettings;
}

export function MeaningSearchSettings({ settings }: MeaningSearchSettingsProps) {
  const s = settings.get();

  return (
    <SettingsSection
      title="Search by meaning"
      description="Search the text in images by what it means — 'invoice' also finds 'receipt' and 'factura'. Works across 100+ languages."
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
                d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
              />
            </svg>
            <div>
              <Label className="text-sm font-medium">
                Search the text in images by what it means
              </Label>
              <p className="text-xs text-slate-500">
                "invoice" also finds "receipt" and "factura"; "sign in" finds
                "log on". Works across 100+ languages. Uses the Jina AI index
                configured under AI ranking (OCR text is uploaded to Jina).
              </p>
            </div>
            <Switch
              checked={s.meaning_search_enabled === 'true'}
              onChange={(checked) => {
                void updateSetting('meaning_search_enabled', String(checked));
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
                d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
              />
            </svg>
            <div>
              <Label className="text-sm font-medium">Model: EmbeddingGemma 2 (text)</Label>
              <p className="text-xs text-slate-500">
                Not installed. One-time ~330 MB download from Hugging Face;
                nothing is uploaded.
              </p>
              <div className="mt-2 w-full bg-slate-200 rounded-full h-1.5 dark:bg-slate-700">
                <div className="bg-indigo-600 h-1.5 rounded-full" style={{ width: '0%' }} />
              </div>
              <p className="mt-1 text-xs text-slate-500">0 MB of 330 MB</p>
            </div>
          </div>
        </div>
      </div>
    </SettingsSection>
  );
}