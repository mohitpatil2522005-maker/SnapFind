//! Image detail dialog: full image, OCR text panel, metadata, actions.

import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useState } from 'react';
import { deleteImage, getImageDataUrl, getOcrResult } from '@/tauri/commands';
import type { ImageRecord, OcrRecord } from '@/lib/db/types';
import { formatBytes, formatConfidence, formatDate } from '@/lib/utils/format';
import { Button } from '@/components/ui/button';

export interface ImageDetailProps {
  image: ImageRecord | null;
  onClose: () => void;
  onDeleted: (id: string) => void;
}

export function ImageDetail({ image, onClose, onDeleted }: ImageDetailProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [ocr, setOcr] = useState<OcrRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const open = image !== null;

  useEffect(() => {
    if (!image) return;
    let cancelled = false;
    setDataUrl(null);
    setOcr(null);
    setError(null);
    void getImageDataUrl(image.id)
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load the original image.');
      });
    void getOcrResult(image.id)
      .then((record) => {
        if (!cancelled) setOcr(record);
      })
      .catch(() => {
        if (!cancelled) setOcr(null);
      });
    return () => {
      cancelled = true;
    };
  }, [image]);

  async function copyText() {
    if (!ocr?.fullText) return;
    try {
      await navigator.clipboard.writeText(ocr.fullText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable — ignore.
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-30 bg-slate-950/60" />
        <Dialog.Content
          data-testid="image-detail"
          aria-label="Image detail"
          className="fixed left-1/2 top-1/2 z-40 flex max-h-[88vh] w-full max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900"
        >
          <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3 dark:border-slate-800">
            <Dialog.Title className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
              {image?.filePath}
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close detail"
              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
            >
              ✕
            </Dialog.Close>
          </header>

          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[2fr_1fr]">
            <div className="flex items-center justify-center overflow-auto bg-slate-100 p-4 dark:bg-slate-950">
              {dataUrl ? (
                <img
                  src={dataUrl}
                  alt={`Full-size view of ${image?.filePath}`}
                  className="max-h-[60vh] w-auto max-w-full object-contain"
                />
              ) : (
                <p role="status" className="text-sm text-slate-500">
                  {error ?? 'Loading image…'}
                </p>
              )}
            </div>

            <aside className="flex min-h-0 flex-col gap-3 overflow-auto border-l border-slate-200 p-4 dark:border-slate-800">
              <section>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  OCR text
                </h3>
                {ocr?.error ? (
                  <p className="mt-1 text-sm text-rose-600 dark:text-rose-400">{ocr.error}</p>
                ) : ocr ? (
                  <p
                    data-testid="ocr-text"
                    className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-2 text-sm text-slate-700 dark:bg-slate-800/60 dark:text-slate-200"
                  >
                    {ocr.fullText || '(no text found)'}
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-slate-400">Not processed yet.</p>
                )}
              </section>

              {image ? (
                <section>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Details
                  </h3>
                  <dl className="mt-1 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                    <div className="flex justify-between gap-2">
                      <dt>Date</dt>
                      <dd>{formatDate(image.createdAt)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Size</dt>
                      <dd>
                        {image.width}×{image.height} · {formatBytes(image.fileSize)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Folder</dt>
                      <dd className="truncate">{image.folder ?? '(root)'}</dd>
                    </div>
                    {ocr ? (
                      <div className="flex justify-between gap-2">
                        <dt>OCR</dt>
                        <dd>
                          {ocr.engine} · {formatConfidence(ocr.confidenceAvg)}
                        </dd>
                      </div>
                    ) : null}
                  </dl>
                </section>
              ) : null}

              <div className="mt-auto flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void copyText()}
                  disabled={!ocr?.fullText}
                >
                  {copied ? 'Copied ✓' : 'Copy text'}
                </Button>
                {image ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      void deleteImage(image.id).then(() => {
                        onDeleted(image.id);
                        onClose();
                      });
                    }}
                  >
                    Delete
                  </Button>
                ) : null}
              </div>
            </aside>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
