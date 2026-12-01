//! Camera scanner modal for reading a friend's join code. The `qr-scanner`
//! bundle is imported lazily so the main app never pays for it, and when no
//! camera (or permission) is available the dialog degrades to a manual paste
//! field instead of dead-ending the user.

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';

export interface QRScannerDialogProps {
  open: boolean;
  onClose: () => void;
  /** Called with the detected 64-hex topic, lowercased. */
  onDetected: (value: string) => void;
}

interface QrScannerHandle {
  start(): Promise<void>;
  stop(): void;
  destroy(): void;
}

export function QRScannerDialog({ open, onClose, onDetected }: QRScannerDialogProps) {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement>(null);
  const scannerRef = useRef<QrScannerHandle | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [cameraUnavailable, setCameraUnavailable] = useState(false);
  const [manual, setManual] = useState('');
  const [manualError, setManualError] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setHint(null);
    setCameraUnavailable(false);

    const start = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices) {
        setCameraUnavailable(true);
        return;
      }
      try {
        const { default: QrScanner } = await import('qr-scanner');
        if (cancelled || !videoRef.current) return;
        const scanner = new QrScanner(
          videoRef.current,
          (result) => {
            if (cancelled) return;
            const match = result?.data?.match(/[a-fA-F0-9]{64}/i);
            if (match) {
              onDetected(match[0].toLowerCase());
              onClose();
            } else {
              setHint(t('qr.scanHint'));
            }
          },
          { onDecodeError: () => undefined },
        );
        scannerRef.current = scanner;
        await scanner.start();
      } catch {
        if (!cancelled) setCameraUnavailable(true);
      }
    };
    void start();

    return () => {
      cancelled = true;
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (scanner) {
        // stop() releases the camera stream; destroy() tears down the worker.
        try {
          scanner.stop();
        } catch {
          // The stream may already be gone (e.g. camera unplugged).
        }
        scanner.destroy();
      }
    };
  }, [open, onClose, onDetected, t]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const submitManual = () => {
    const trimmed = manual.trim();
    if (/^[0-9a-f]{64}$/i.test(trimmed)) {
      onDetected(trimmed.toLowerCase());
      onClose();
    } else {
      setManualError(true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-scanner-title"
        data-testid="qr-scanner-dialog"
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"
      >
        <h2
          id="qr-scanner-title"
          className="text-base font-semibold text-slate-900 dark:text-slate-100"
        >
          {t('qr.scan')}
        </h2>

        {cameraUnavailable || typeof navigator === 'undefined' || !navigator.mediaDevices ? (
          <p className="mt-2 text-sm text-rose-600 dark:text-rose-400">
            {t('qr.cameraUnavailable')}
          </p>
        ) : (
          <>
            <video
              ref={videoRef}
              muted
              playsInline
              className="mt-3 aspect-square w-full rounded-xl bg-slate-950"
            />
            {hint ? (
              <p className="mt-2 text-sm text-amber-600 dark:text-amber-400">{hint}</p>
            ) : null}
          </>
        )}

        <div className="mt-4">
          <label
            htmlFor="qr-manual-code"
            className="block text-xs font-medium uppercase tracking-wide text-slate-500"
          >
            {t('qr.codeLabel')}
          </label>
          <input
            id="qr-manual-code"
            value={manual}
            onChange={(event) => {
              setManual(event.target.value);
              setManualError(false);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submitManual();
            }}
            placeholder={t('qr.codePlaceholder')}
            aria-invalid={manualError}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          {manualError ? (
            <p role="alert" className="mt-1 text-xs text-rose-600 dark:text-rose-400">
              {t('qr.invalidCode')}
            </p>
          ) : null}
          <Button className="mt-3 w-full" onClick={submitManual}>
            {t('qr.join')}
          </Button>
        </div>

        <div className="mt-4 flex justify-end">
          <Button variant="ghost" size="sm" onClick={onClose}>
            {t('common.close')}
          </Button>
        </div>
      </div>
    </div>
  );
}
