import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';

export function GalleryQr({ slug, supabaseUrl }: { slug: string; supabaseUrl: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const url = `${supabaseUrl}/functions/v1/gallery?slug=${encodeURIComponent(slug)}`;
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (canvasRef.current) {
      QRCode.toCanvas(canvasRef.current, url, { width: 200 });
    }
  }, [url]);

  const copy = async () => {
    await navigator.clipboard.writeText(url);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="flex flex-col items-center gap-2 p-4">
      <canvas ref={canvasRef} />
      <button className="rounded bg-gray-200 px-3 py-1" onClick={() => void copy()}>
        {copied ? 'Copied' : 'Copy link'}
      </button>
    </div>
  );
}
