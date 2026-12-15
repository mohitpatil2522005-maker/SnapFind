//! CaptureModal — smart-origin (hotkey/button) name-before-save dialog.

import * as Dialog from '@radix-ui/react-dialog';
import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { useI18n } from '@/lib/i18n';
import { capture$, discardSmart, saveSmart } from '@/state/capture';
import { SuggestionCard } from '@/components/capture/SuggestionCard';
import { Button } from '@/components/ui/button';

export function CaptureModal() {
  const { t } = useI18n();
  const smart = useSelector(() => capture$.smart.get());
  const [customName, setCustomName] = useState('');

  if (!smart) return null;

  const choose = (name: string) => {
    void saveSmart(smart.id, name).catch(() => undefined);
  };
  const discard = () => {
    void discardSmart(smart.id);
  };

  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next) discard();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-slate-950/60" />
        <Dialog.Content
          aria-label={t('capture.nameTitle')}
          className="fixed left-1/2 top-1/2 z-40 flex max-h-[90vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
        >
          <header className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <Dialog.Title className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t('capture.nameTitle')}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t('common.close')}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              ✕
            </Dialog.Close>
          </header>

          <div className="flex-1 overflow-auto p-6">
            <div className="mb-6 flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50">
              {smart.previewDataUrl ? (
                <img
                  src={smart.previewDataUrl}
                  alt={t('capture.previewAlt')}
                  className="max-h-64 max-w-full object-contain"
                />
              ) : (
                <div className="flex h-32 items-center justify-center text-slate-400">
                  {t('capture.previewUnavailable')}
                </div>
              )}
            </div>

            <div className="mb-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('capture.suggestedNames')}
              </h3>
              <div className="mt-2 flex flex-col gap-2">
                {smart.suggestions.slice(0, 3).map((suggestion, index) => (
                  <SuggestionCard
                    key={`${smart.id}-${index}`}
                    suggestion={suggestion}
                    index={index}
                    onSelect={choose}
                  />
                ))}
              </div>
              {smart.analysisStatus === 'pending' ? (
                <p role="status" className="mt-2 text-xs text-indigo-500 dark:text-indigo-400">
                  {t('capture.analysingInPlace')}
                </p>
              ) : smart.analysisStatus === 'failed' ? (
                <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                  {t('capture.analysisUnavailable')}
                </p>
              ) : null}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const name = customName.trim() || smart.suggestions[0]?.name;
                if (name) choose(name);
              }}
              className="mb-6 flex flex-col gap-2"
            >
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('capture.customName')}
              </label>
              <div className="flex gap-2">
                <input
                  autoFocus
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-500"
                  placeholder={t('capture.customPlaceholder')}
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                />
                <Button type="submit" variant="secondary" size="sm">
                  {t('capture.useThisName')}
                </Button>
              </div>
            </form>

            {smart.ocrText ? (
              <p className="mb-4 text-xs italic text-slate-400 dark:text-slate-500">
                {t('capture.detectedText', {
                  text: `${smart.ocrText.slice(0, 80)}${smart.ocrText.length > 80 ? '…' : ''}`,
                })}
              </p>
            ) : null}

            <div className="mt-auto flex items-center justify-between gap-2">
              <Button variant="secondary" size="sm" onClick={discard}>
                {t('capture.discard')}
              </Button>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                {t('capture.notSavedYet')}
              </span>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
