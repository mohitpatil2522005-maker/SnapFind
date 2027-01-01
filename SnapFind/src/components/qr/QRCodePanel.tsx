//! Renders the join QR code for a sharing session. The topic is encoded as a
//! `snapfind://join/<topic>` deep link another SnapFind can scan, and the raw
//! code is shown in 8-char blocks underneath so it can also be read aloud or
//! typed by hand.

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { drawQr } from '@/lib/qr';
import { useI18n } from '@/lib/i18n';

export interface QRCodePanelProps {
  /** 64-hex session topic. */
  topic: string;
  className?: string;
}

export function QRCodePanel({ topic, className }: QRCodePanelProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copiedKind, setCopiedKind] = useState<'code' | 'link' | null>(null);
  const url = `snapfind://join/${topic}`;
  const grouped = topic.match(/.{1,8}/g)?.join('-') ?? topic;

  useEffect(() => {
    if (canvasRef.current) {
      void drawQr(canvasRef.current, url, { width: 200 }).catch(() => undefined);
    }
  }, [url]);

  // "Copied" is transient; keep the timeout so it cannot fire after unmount.
  useEffect(() => {
    if (!copiedKind) return;
    const id = window.setTimeout(() => setCopiedKind(null), 1500);
    return () => window.clearTimeout(id);
  }, [copiedKind]);

  // Copy the clean 64-hex code by default (so pasting directly into Receive works
  // without needing manual editing) and also offer a dedicated deep-link copy.
  const copyCode = async () => {
    if (!navigator.clipboard) return;
    await navigator.clipboard.writeText(topic);
    setCopiedKind('code');
  };

  const copyDeepLink = async () => {
    if (!navigator.clipboard) return;
    await navigator.clipboard.writeText(url);
    setCopiedKind('link');
  };

  return (
    <div className={cn('flex flex-col items-center gap-3', className)}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t('qr.codeAlt')}
        className="rounded-xl border border-sf-line bg-white p-2"
      />
      <code className="break-all text-center font-mono text-xs text-sf-secondary">{grouped}</code>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button variant="secondary" size="sm" onClick={() => void copyCode()}>
          {copiedKind === 'code' ? t('qr.copied') : t('qr.copy')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => void copyDeepLink()}>
          {copiedKind === 'link' ? t('qr.copied') : t('qr.copyLinkOnly')}
        </Button>
      </div>
    </div>
  );
}
