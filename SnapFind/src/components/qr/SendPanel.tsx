//! Sender half of QR sharing: host a session, print its join QR, then pick
//! local files and offer them to the connected receiver.

import { useState } from 'react';
import { useSelector } from '@legendapp/state/react';
import { open } from '@tauri-apps/plugin-dialog';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { toAppError } from '@/lib/errors';
import { endSession, qr$, shareFiles, startHost } from '@/state/qr';
import { QRCodePanel } from './QRCodePanel';

const IMAGE_FILTERS = {
  name: 'Images & RAW',
  extensions: [
    'jpg',
    'jpeg',
    'png',
    'webp',
    'gif',
    'bmp',
    'tif',
    'tiff',
    'heic',
    'heif',
    'cr2',
    'cr3',
    'nef',
    'arw',
    'dng',
    'raf',
    'orf',
    'rw2',
  ],
};

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function SendPanel() {
  const { t } = useI18n();
  const session = useSelector(() => qr$.session.get());
  const busy = useSelector(() => qr$.busy.get());
  const offers = useSelector(() => qr$.offers.get());
  const error = useSelector(() => qr$.error.get());
  const [selected, setSelected] = useState<string[]>([]);

  const pickFiles = async () => {
    try {
      const picked = await open({
        multiple: true,
        directory: false,
        title: t('qr.selectFiles'),
        filters: [IMAGE_FILTERS],
      });
      const paths = Array.isArray(picked) ? picked : typeof picked === 'string' ? [picked] : [];
      if (paths.length === 0) return;
      setSelected((current) => {
        const seen = new Set(current);
        for (const path of paths) seen.add(path);
        return [...seen];
      });
    } catch (err) {
      qr$.error.set(toAppError(err).userMessage);
    }
  };

  const handleEnd = async () => {
    setSelected([]);
    await endSession();
  };

  if (!session || session.role !== 'sender') {
    return (
      <section className="rounded-xl border border-sf-line bg-sf-card p-5 text-sf-text">
        <h2 className="text-sm font-semibold text-sf-text">{t('qr.title')}</h2>
        <p className="mt-1 text-sm text-sf-muted">{t('qr.intro')}</p>
        <Button className="mt-4" onClick={() => void startHost()} disabled={busy}>
          {t('qr.start')}
        </Button>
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

  return (
    <section className="rounded-xl border border-sf-line bg-sf-card p-5 text-sf-text">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-sf-text">{t('qr.title')}</h2>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => void handleEnd()} disabled={busy}>
            {t('qr.disconnect')}
          </Button>
          <Button variant="danger" size="sm" onClick={() => void handleEnd()} disabled={busy}>
            {t('qr.stop')}
          </Button>
        </div>
      </div>

      <QRCodePanel topic={session.topic} className="mt-4" />

      <div className="mt-5">
        <Button variant="secondary" size="sm" onClick={() => void pickFiles()} disabled={busy}>
          {t('qr.selectFiles')}
        </Button>
      </div>

      {selected.length > 0 ? (
        <ul className="mt-3 space-y-1">
          {selected.map((path) => (
            <li key={path} className="truncate text-sm text-sf-secondary">
              {basename(path)}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={() => void shareFiles(selected)} disabled={selected.length === 0 || busy}>
          {t('qr.shareSelected')}
        </Button>
        <span className="text-sm text-sf-muted">
          {t('qr.filesReady', { count: offers.length })}
        </span>
      </div>

      {offers.length > 0 ? (
        <div className="mt-3 rounded-lg border border-sf-line bg-sf-field p-3">
          <p className="text-xs font-medium text-sf-secondary">
            {t('qr.offeredFiles', { count: offers.length })}
          </p>
          <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto font-mono text-xs text-sf-muted">
            {offers.map((offer) => (
              <li key={offer.id} className="truncate">
                {offer.name}
              </li>
            ))}
          </ul>
        </div>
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
