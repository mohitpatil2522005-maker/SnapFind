//! Top-level QR sharing view: hosts the sender and receiver panels side by
//! side and keeps the store in sync with the sidecar's event stream. The
//! subscription only starts once the sidecar has announced itself (`ready`),
//! so a late-starting sidecar cannot miss events.

import { useEffect } from 'react';
import { useSelector } from '@legendapp/state/react';
import type { UnlistenFn } from '@tauri-apps/api/event';
import { listenQrShare } from '@/tauri/events';
import { useI18n } from '@/lib/i18n';
import { applyShareEvent, qr$ } from '@/state/qr';
import { SendPanel } from './SendPanel';
import { ReceivePanel } from './ReceivePanel';

export function QrSharingView() {
  const { t } = useI18n();
  const ready = useSelector(() => qr$.ready.get());

  useEffect(() => {
    if (!ready) return;
    let unlisten: UnlistenFn | undefined;
    let cancelled = false;
    void listenQrShare((event) => applyShareEvent(event)).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [ready]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-slate-600 dark:text-slate-300">{t('qr.intro')}</p>
      <div className="grid gap-6 md:grid-cols-2">
        <SendPanel />
        <ReceivePanel />
      </div>
    </div>
  );
}
