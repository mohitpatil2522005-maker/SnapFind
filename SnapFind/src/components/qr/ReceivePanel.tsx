//! Receiver half of QR sharing: join a session with a code (typed or scanned),
//! then pick the offered files and download them into a chosen folder.

import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open } from '@tauri-apps/plugin-dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { toAppError } from '@/lib/errors';
import { downloadSelected, joinSession, qr$ } from '@/state/qr';
import { QRScannerDialog } from './QRScannerDialog';

export function ReceivePanel() {
  const { t, fmt } = useI18n();
  const session = useSelector(() => qr$.session.get());
  const incoming = useSelector(() => qr$.incoming.get());
  const progress = useSelector(() => qr$.progress.get());
  const downloaded = useSelector(() => qr$.downloaded.get());
  const busy = useSelector(() => qr$.busy.get());
  const error = useSelector(() => qr$.error.get());

  const [code, setCode] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [targetDir, setTargetDir] = useState('');
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());

  const validCode = /^[0-9a-f]{64}$/i.test(code.trim());
  const allSelected = incoming.length > 0 && selectedIds.size === incoming.length;

  const join = () => {
    if (!validCode) return;
    void joinSession(code.trim().toLowerCase());
  };

  const chooseFolder = async () => {
    try {
      const picked = await open({ directory: true, multiple: false, title: t('qr.chooseFolder') });
      if (typeof picked === 'string') setTargetDir(picked);
    } catch (err) {
      qr$.error.set(toAppError(err).userMessage);
    }
  };

  const toggleOffer = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setSelectedIds(allSelected ? new Set() : new Set(incoming.map((offer) => offer.id)));
  };

  const download = () => {
    const ids = [...selectedIds];
    if (ids.length === 0 || !targetDir) return;
    void downloadSelected(ids, targetDir);
  };

  if (!session) {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t('qr.title')}
        </h2>
        <label
          htmlFor="qr-join-code"
          className="mt-3 block text-xs font-medium uppercase tracking-wide text-slate-500"
        >
          {t('qr.codeLabel')}
        </label>
        <input
          id="qr-join-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder={t('qr.codePlaceholder')}
          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <div className="mt-3 flex gap-2">
          <Button onClick={join} disabled={!validCode || busy}>
            {t('qr.join')}
          </Button>
          <Button variant="secondary" onClick={() => setScannerOpen(true)}>
            {t('qr.scan')}
          </Button>
        </div>
        {error ? (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
          >
            {error}
          </div>
        ) : null}
        <QRScannerDialog
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onDetected={(value) => {
            setCode(value);
            setScannerOpen(false);
          }}
        />
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t('qr.incoming')}
        </h2>
        {incoming.length > 0 ? (
          <Button variant="ghost" size="sm" onClick={toggleAll}>
            {allSelected ? t('qr.clear') : t('qr.selectAll')}
          </Button>
        ) : null}
      </div>

      {incoming.length === 0 ? (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">{t('qr.noFiles')}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {incoming.map((offer) => {
            const pct = Math.round((progress[offer.id] ?? 0) * 100);
            return (
              <li
                key={offer.id}
                className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(offer.id)}
                    onChange={() => toggleOffer(offer.id)}
                    aria-label={offer.name}
                    className="size-4 accent-indigo-600"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {offer.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {fmt.bytes(offer.size)}
                    </p>
                  </div>
                </div>
                <div
                  className="mt-2 h-1 rounded bg-slate-200 dark:bg-slate-700"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={t('qr.progress')}
                >
                  <div
                    data-testid={`progress-${offer.id}`}
                    className="h-full rounded bg-indigo-600"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => void chooseFolder()}>
          {t('qr.chooseFolder')}
        </Button>
        {targetDir ? (
          <span className="max-w-[12rem] truncate text-xs text-slate-500 dark:text-slate-400">
            {targetDir}
          </span>
        ) : null}
        <Button onClick={download} disabled={selectedIds.size === 0 || !targetDir || busy}>
          {t('qr.downloadSelected', { count: selectedIds.size })}
        </Button>
      </div>

      {downloaded.length > 0 ? (
        <p className="mt-3 text-sm text-slate-600 dark:text-slate-300">
          {t('qr.downloaded', { count: downloaded.length })}
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
        >
          {error}
        </div>
      ) : null}
    </section>
  );
}
