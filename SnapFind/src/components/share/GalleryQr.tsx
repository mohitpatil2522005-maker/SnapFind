import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { CheckIcon, CopyIcon, DownloadIcon } from '@/components/ui/icons';
import { useI18n } from '@/lib/i18n';
import { drawQr } from '@/lib/qr';
import { buildWhatsAppShareMessage } from '@/lib/share/gallery';

export interface GalleryQrProps {
  url: string;
  title: string;
  studioName?: string | null;
  pinHint?: string | null;
  expiresAt?: string | null;
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy fallback.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'sr-only';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function GalleryQr({ url, title, studioName, pinHint }: GalleryQrProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedWhatsApp, setCopiedWhatsApp] = useState(false);

  useEffect(() => {
    if (canvasRef.current && url) {
      void drawQr(canvasRef.current, url, { width: 176, margin: 2 }).catch(() => undefined);
    }
  }, [url]);

  const copyLink = async () => {
    const ok = await writeClipboard(url);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  const copyWhatsApp = async () => {
    const message = buildWhatsAppShareMessage(title, url, studioName, pinHint);
    const ok = await writeClipboard(message);
    if (ok) {
      setCopiedWhatsApp(true);
      setTimeout(() => setCopiedWhatsApp(false), 2000);
    }
  };

  const downloadQrPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const link = document.createElement('a');
    const safeTitle = (title || 'snapfind-gallery').replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase();
    link.href = dataUrl;
    link.download = `${safeTitle}-qr.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex flex-col gap-4 rounded-2xl border border-sf-line bg-sf-card p-5 text-sf-text">
      <h2 className="text-base font-semibold">{t('share.copyLink')}</h2>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="rounded-xl border border-sf-line bg-white p-2 shadow-xs">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={t('share.scanHint')}
            className="block rounded-lg"
          />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="break-all rounded-lg border border-sf-line bg-sf-field px-3 py-2 text-xs text-sf-secondary">
            {url}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => void copyLink()}>
              {copiedLink ? (
                <CheckIcon className="size-3.5 text-sf-positive" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
              {copiedLink ? t('share.copied') : t('share.copyLink')}
            </Button>
            <Button variant="secondary" size="sm" onClick={() => void copyWhatsApp()}>
              {copiedWhatsApp ? (
                <CheckIcon className="size-3.5 text-sf-positive" />
              ) : (
                <CopyIcon className="size-3.5" />
              )}
              {copiedWhatsApp ? t('share.whatsAppCopied') : t('share.copyWhatsApp')}
            </Button>
            <Button variant="outline" size="sm" onClick={downloadQrPng}>
              <DownloadIcon className="size-3.5" />
              {t('share.downloadQrPng')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
