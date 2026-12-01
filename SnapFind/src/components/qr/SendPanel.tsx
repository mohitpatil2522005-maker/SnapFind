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
  name: 'Images',
  extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'],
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

  if (!session || session.role !== 'sender') {
    return (
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t('qr.title')}
        </h2>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{t('qr.intro')}</p>
        <Button className="mt-4" onClick={() => void startHost()} disabled={busy}>
          {t('qr.start')}
        </Button>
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

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          {t('qr.title')}
        </h2>
        <Button variant="ghost" size="sm" onClick={() => void endSession()} disabled={busy}>
          {t('qr.stop')}
        </Button>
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
            <li key={path} className="truncate text-sm text-slate-600 dark:text-slate-300">
              {basename(path)}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <Button onClick={() => void shareFiles(selected)} disabled={selected.length === 0 || busy}>
          {t('qr.shareSelected')}
        </Button>
        <span className="text-sm text-slate-500 dark:text-slate-400">
          {t('qr.filesReady', { count: offers.length })}
        </span>
      </div>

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
