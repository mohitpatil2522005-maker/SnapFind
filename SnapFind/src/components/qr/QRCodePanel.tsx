//! Renders the join QR code for a sharing session. The topic is encoded as a
//! `snapfind://join/<topic>` deep link another SnapFind can scan, and the raw
//! code is shown in 8-char blocks underneath so it can also be read aloud or
//! typed by hand.

import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { useI18n } from '@/lib/i18n';

export interface QRCodePanelProps {
  /** 64-hex session topic. */
  topic: string;
  className?: string;
}

export function QRCodePanel({ topic, className }: QRCodePanelProps) {
  const { t } = useI18n();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [copied, setCopied] = useState(false);
  const url = `snapfind://join/${topic}`;
  const grouped = topic.match(/.{1,8}/g)?.join('-') ?? topic;

  useEffect(() => {
    if (canvasRef.current) {
      void QRCode.toCanvas(canvasRef.current, url, { width: 200 });
    }
  }, [url]);

  // "Copied" is transient; keep the timeout so it cannot fire after unmount.
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(id);
  }, [copied]);

  // Copy both the deep link and the raw code so either works in the receiver.
  const copy = async () => {
    if (!navigator.clipboard) return;
    await navigator.clipboard.writeText(`${url}\n${topic}`);
    setCopied(true);
  };

  return (
    <div className={cn('flex flex-col items-center gap-3', className)}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t('qr.codeAlt')}
        className="rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-700"
      />
      <code className="break-all text-center font-mono text-xs text-slate-600 dark:text-slate-300">
        {grouped}
      </code>
      <Button variant="secondary" size="sm" onClick={() => void copy()}>
        {copied ? t('qr.copied') : t('qr.copy')}
      </Button>
    </div>
  );
}
