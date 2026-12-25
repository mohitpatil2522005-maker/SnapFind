//! Receiver half of QR sharing: join a session with a code (typed, pasted deep
//! link, grouped blocks, or scanned), then pick the offered files and download
//! them into a chosen folder, with per-file Pause/Resume and Disconnect.

import { useEffect, useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open } from '@tauri-apps/plugin-dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { toAppError } from '@/lib/errors';
import { parseQrJoinInput } from '@/lib/share/gallery';
import {
  clearPendingJoinTopic,
  downloadSelected,
  endSession,
  joinSession,
  pauseTransfer,
  qr$,
} from '@/state/qr';
import { QRScannerDialog } from './QRScannerDialog';

export function ReceivePanel() {
  const { t, fmt } = useI18n();
  const session = useSelector(() => qr$.session.get());
  const incoming = useSelector(() => qr$.incoming.get());
  const progress = useSelector(() => qr$.progress.get());
  const paused = useSelector(() => qr$.paused.get());
  const downloaded = useSelector(() => qr$.downloaded.get());
  const pendingJoinTopic = useSelector(() => qr$.pendingJoinTopic.get());
  const busy = useSelector(() => qr$.busy.get());
  const error = useSelector(() => qr$.error.get());

  const [code, setCode] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [targetDir, setTargetDir] = useState('');
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    if (pendingJoinTopic && !session) {
      setCode(pendingJoinTopic);
      clearPendingJoinTopic();
    }
  }, [pendingJoinTopic, session]);

  const parsedTopic = parseQrJoinInput(code);
  const validCode = parsedTopic !== null;
  const allSelected = incoming.length > 0 && selectedIds.size === incoming.length;

  const join = () => {
    if (!parsedTopic) return;
    void joinSession(parsedTopic);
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
      <section className="rounded-xl border border-sf-line bg-sf-card p-5 text-sf-text">
        <h2 className="text-sm font-semibold text-sf-text">{t('qr.title')}</h2>
        <label
          htmlFor="qr-join-code"
          className="mt-3 block text-xs font-medium uppercase tracking-wide text-sf-muted"
        >
          {t('qr.codeLabel')}
        </label>
        <input
          id="qr-join-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          placeholder={t('qr.codePlaceholder')}
          className="mt-1 w-full rounded-lg border border-sf-line bg-sf-field px-3 py-2 font-mono text-sm text-sf-text placeholder:text-sf-muted focus:border-sf-accent focus:outline-none focus:ring-2 focus:ring-sf-accent/40"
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
            className="mt-3 rounded-lg border border-sf-danger/40 bg-sf-danger/15 p-2 text-sm text-sf-danger"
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
    <section className="rounded-xl border border-sf-line bg-sf-card p-5 text-sf-text">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-sf-text">{t('qr.incoming')}</h2>
        <div className="flex items-center gap-2">
          {incoming.length > 0 ? (
            <Button variant="ghost" size="sm" onClick={toggleAll}>
              {allSelected ? t('qr.clear') : t('qr.selectAll')}
            </Button>
          ) : null}
          <Button variant="danger" size="sm" disabled={busy} onClick={() => void endSession()}>
            {t('qr.disconnect')}
          </Button>
        </div>
      </div>

      {incoming.length === 0 ? (
        <p className="mt-3 text-sm text-sf-muted">{t('qr.noFiles')}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {incoming.map((offer) => {
            const pct = Math.round((progress[offer.id] ?? 0) * 100);
            const isPaused = Boolean(paused[offer.id]);
            return (
              <li
                key={offer.id}
                className="rounded-lg border border-sf-line bg-sf-field/60 p-3"
              >
                <div className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(offer.id)}
                    onChange={() => toggleOffer(offer.id)}
                    aria-label={offer.name}
                    className="size-4 accent-sf-accent"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-sf-text">{offer.name}</p>
                    <p className="text-xs text-sf-muted">{fmt.bytes(offer.size)}</p>
                  </div>
                  {pct > 0 && pct < 100 ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void pauseTransfer(offer.id)}
                    >
                      {isPaused ? t('qr.resume') : t('qr.pause')}
                    </Button>
                  ) : null}
                </div>
                <div
                  className="mt-2 h-1 rounded bg-sf-line"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={t('qr.progress')}
                >
                  <div
                    data-testid={`progress-${offer.id}`}
                    className="h-full rounded bg-sf-accent"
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
          <span className="max-w-[12rem] truncate text-xs text-sf-muted">{targetDir}</span>
        ) : null}
        <Button onClick={download} disabled={selectedIds.size === 0 || !targetDir || busy}>
          {t('qr.downloadSelected', { count: selectedIds.size })}
        </Button>
      </div>

      {downloaded.length > 0 ? (
        <p className="mt-3 text-sm text-sf-secondary">
          {t('qr.downloaded', { count: downloaded.length })}
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-sf-danger/40 bg-sf-danger/15 p-2 text-sm text-sf-danger"
        >
          {error}
        </div>
      ) : null}
    </section>
  );
}
