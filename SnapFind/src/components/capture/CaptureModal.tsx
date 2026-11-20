//! CaptureModal — full dialog for smart-origin captures (hotkey / button).

import * as Dialog from '@radix-ui/react-dialog';
import { useCallback, useRef, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { capture$, acceptCustomName, acceptSuggestion, discardSmartCapture } from '@/state/capture';
import { SuggestionCard } from '@/components/capture/SuggestionCard';
import { Button } from '@/components/ui/button';

export interface CaptureModalProps {
  onClose: () => void;
}

export function CaptureModal({ onClose }: CaptureModalProps) {
  const request = useSelector(() => capture$.request.get());
  const [customName, setCustomName] = useState('');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visible = !!request && request.origin === 'smart';

  const handleSuggestion = useCallback(
    (index: number) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      capture$.request.set(null);
      capture$.showing.set(false);
      void acceptSuggestion(index).then(() => {
        onClose();
      });
    },
    [onClose],
  );

  const handleCustom = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const name = customName.trim() || request!.suggestions[0].name;
      capture$.request.set(null);
      capture$.showing.set(false);
      void acceptCustomName(name).then(() => {
        onClose();
      });
    },
    [customName, onClose, request],
  );

  const handleDiscard = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    void discardSmartCapture().then(() => {
      onClose();
    });
  }, [onClose]);

  if (!visible || !request) return null;

  return (
    <Dialog.Root open={visible} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-slate-950/60" />
        <Dialog.Content
          data-testid="capture-modal"
          aria-label="Name your screenshot"
          className="fixed left-1/2 top-1/2 z-40 flex max-h-[90vh] w-full max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
        >
          <header className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
            <Dialog.Title className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Name your screenshot
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              ✕
            </Dialog.Close>
          </header>

          <div className="flex-1 overflow-auto p-6">
            <div className="mb-6 flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-900/50">
              {request.previewDataUrl ? (
                <img
                  src={request.previewDataUrl}
                  alt="Captured screenshot preview"
                  className="max-h-64 max-w-full object-contain"
                />
              ) : (
                <div className="h-32 flex items-center justify-center text-slate-400">
                  Preview unavailable
                </div>
              )}
            </div>

            <div className="mb-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Suggested names
              </h3>
              <div className="mt-2 flex flex-col gap-2">
                {request.suggestions.map((s, i) => (
                  <SuggestionCard
                    key={i}
                    suggestion={s}
                    index={i}
                    onSelect={handleSuggestion}
                  />
                ))}
              </div>
            </div>

            <form onSubmit={handleCustom} className="mb-6 flex gap-2">
              <label
                className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400"
              >
                Custom name
              </label>
              <input
                autoFocus
                className="flex-1 min-w-0 rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm text-slate-900 placeholder-slate-400 focus:outline-indigo-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:placeholder-slate-500"
                placeholder="e.g. receipt-starbucks-2026-11-20"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
              <Button variant="secondary" size="sm" onClick={(e) => { e.preventDefault(); handleCustom(e as unknown as React.FormEvent); }}>
                Use this name
              </Button>
            </form>

            {request.ocrText && (
              <p className="mt-2 text-xs text-slate-400 dark:text-slate-500 italic">
                Detected text: “{request.ocrText.slice(0, 80)}{request.ocrText.length > 80 ? '…' : ''}”
              </p>
            )}

            <div className="mt-auto flex items-center justify-between gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleDiscard}
              >
                Discard capture
              </Button>
              <span className="text-xs text-slate-400 dark:text-slate-500">
                File is not saved until you choose a name
              </span>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}