//! Lazily loaded QR renderer. `qrcode` is ~49 kB of JS only needed when a
//! share/join dialog actually shows a code, so it is imported on demand instead
//! of sitting in the entry chunk.

export interface QrDrawOptions {
  width?: number;
  margin?: number;
}

/** Draw `text` as a QR code into `canvas`, loading the encoder on first use. */
export async function drawQr(
  canvas: HTMLCanvasElement,
  text: string,
  options?: QrDrawOptions,
): Promise<void> {
  const { default: QRCode } = await import('qrcode');
  await QRCode.toCanvas(canvas, text, options);
}
