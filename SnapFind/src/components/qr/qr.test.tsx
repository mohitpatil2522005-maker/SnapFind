//! Component tests for the QR sharing panels: the sender hosting flow, the
//! receiver's join-code validation, and the download path (selection + folder
//! picker + per-file progress).

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

const qrShareHost = vi.fn();
const qrShareJoin = vi.fn();
const qrShareOffer = vi.fn();
const qrShareDownload = vi.fn();
const qrShareDisconnect = vi.fn();
const qrShareStatus = vi.fn();

vi.mock('@/tauri/commands', () => ({
  qrShareHost: (...args: unknown[]) => qrShareHost(...args),
  qrShareJoin: (...args: unknown[]) => qrShareJoin(...args),
  qrShareOffer: (...args: unknown[]) => qrShareOffer(...args),
  qrShareDownload: (...args: unknown[]) => qrShareDownload(...args),
  qrShareDisconnect: (...args: unknown[]) => qrShareDisconnect(...args),
  qrShareStatus: (...args: unknown[]) => qrShareStatus(...args),
}));

vi.mock('qr-scanner', () => ({
  default: class {
    start = vi.fn().mockResolvedValue(undefined);
    stop = vi.fn().mockResolvedValue(undefined);
    destroy = vi.fn();
  },
}));

// jsdom has no canvas 2D context, so the QR painter is a no-op in tests.
vi.mock('qrcode', () => ({
  default: { toCanvas: vi.fn() },
}));

const openDialog = vi.fn();

vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: (...args: unknown[]) => openDialog(...args),
}));

import { I18nProvider } from '@/lib/i18n';
import type { QrShareSession } from '@/lib/db/types';
import { applyShareEvent, qr$, resetQr } from '@/state/qr';
import { SendPanel } from './SendPanel';
import { ReceivePanel } from './ReceivePanel';

const VALID_TOPIC = 'a'.repeat(64);

const senderSession: QrShareSession = {
  topic: VALID_TOPIC,
  status: 'connected',
  role: 'sender',
  peers: [],
};

const receiverSession: QrShareSession = {
  topic: VALID_TOPIC,
  status: 'connected',
  role: 'receiver',
  peers: [],
};

function renderSend() {
  return render(
    <I18nProvider locale="en">
      <SendPanel />
    </I18nProvider>,
  );
}

function renderReceive() {
  return render(
    <I18nProvider locale="en">
      <ReceivePanel />
    </I18nProvider>,
  );
}

describe('QR sharing UI', () => {
  beforeEach(() => {
    qrShareHost.mockReset();
    qrShareJoin.mockReset();
    qrShareOffer.mockReset();
    qrShareDownload.mockReset();
    qrShareDisconnect.mockReset();
    qrShareStatus.mockReset();
    openDialog.mockReset();
    resetQr();
  });

  it('hosts a session from SendPanel and shows the QR panel', async () => {
    qrShareHost.mockResolvedValue(senderSession);
    renderSend();

    fireEvent.click(screen.getByRole('button', { name: 'Start sharing' }));

    await waitFor(() => expect(screen.getByLabelText('Join QR code')).toBeInTheDocument());
    expect(screen.getByText('Stop sharing')).toBeInTheDocument();
    const grouped = VALID_TOPIC.match(/.{1,8}/g)?.join('-') ?? '';
    expect(screen.getByText(grouped)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Share selected' })).toBeDisabled();
  });

  it('keeps Share disabled while no files are selected', () => {
    act(() => qr$.session.set(senderSession));
    renderSend();

    expect(screen.getByRole('button', { name: 'Share selected' })).toBeDisabled();
  });

  it('keeps Join disabled until the code is exactly 64 hex chars', () => {
    renderReceive();

    const input = screen.getByLabelText('Share code');
    const join = screen.getByRole('button', { name: 'Join' });

    expect(join).toBeDisabled();

    fireEvent.change(input, { target: { value: 'not-hex' } });
    expect(join).toBeDisabled();

    fireEvent.change(input, { target: { value: VALID_TOPIC } });
    expect(join).toBeEnabled();
  });

  it('downloads only the chosen offers into the picked folder', async () => {
    qrShareDownload.mockResolvedValue({ files: [] });
    openDialog.mockResolvedValue('/dst');
    act(() => {
      qr$.session.set(receiverSession);
      qr$.incoming.set([
        { id: 'a', transferId: 't-a', name: 'a.png', path: '/in/a.png', size: 10, kind: 'file' },
        { id: 'b', transferId: 't-b', name: 'b.png', path: '/in/b.png', size: 20, kind: 'file' },
      ]);
    });
    renderReceive();

    fireEvent.click(screen.getByRole('button', { name: 'Choose folder' }));
    await waitFor(() => expect(screen.getByText('/dst')).toBeInTheDocument());

    fireEvent.click(screen.getByLabelText('a.png'));

    const download = screen.getByRole('button', { name: 'Download selected (1)' });
    expect(download).toBeEnabled();
    fireEvent.click(download);

    await waitFor(() =>
      expect(qrShareDownload).toHaveBeenCalledWith(
        [
          {
            transferId: 't-a',
            fileId: 'a',
            path: '/in/a.png',
            name: 'a.png',
            size: 10,
            targetDir: '/dst',
          },
        ],
        '/dst',
      ),
    );
  });

  it('moves the progress bar on download-progress events', () => {
    act(() => {
      qr$.session.set(receiverSession);
      qr$.incoming.set([
        { id: 'a', transferId: 't-a', name: 'a.png', path: '/in/a.png', size: 100, kind: 'file' },
      ]);
    });
    renderReceive();

    act(() =>
      applyShareEvent({
        type: 'status',
        state: 'download-progress',
        fileId: 'a',
        totalBytes: 100,
        bytesTransferred: 50,
      }),
    );

    expect(screen.getByTestId('progress-a')).toHaveStyle({ width: '50%' });
  });

  it('accepts pasted deep links and hyphen-grouped join codes in ReceivePanel', () => {
    renderReceive();

    const input = screen.getByLabelText('Share code');
    const join = screen.getByRole('button', { name: 'Join' });
    const grouped = VALID_TOPIC.match(/.{1,8}/g)!.join('-');

    fireEvent.change(input, { target: { value: `snapfind://join/${VALID_TOPIC}\n${grouped}` } });
    expect(join).toBeEnabled();
  });

  it('copies the clean 64-hex code and deep link separately in QRCodePanel', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    act(() => qr$.session.set(senderSession));
    renderSend();

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(VALID_TOPIC));

    fireEvent.click(screen.getByRole('button', { name: 'Copy deep link' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`snapfind://join/${VALID_TOPIC}`));
  });

  it('shows Disconnect and Pause/Resume controls during active download', () => {
    act(() => {
      qr$.session.set(receiverSession);
      qr$.incoming.set([
        { id: 'a', transferId: 't-a', name: 'a.png', path: '/in/a.png', size: 100, kind: 'file' },
      ]);
      qr$.progress.set({ a: 0.4 });
    });
    renderReceive();

    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });
});
