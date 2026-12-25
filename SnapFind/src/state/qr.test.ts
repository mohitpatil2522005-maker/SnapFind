import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import {
  applyShareEvent,
  downloadSelected,
  endSession,
  joinSession,
  qr$,
  resetQr,
  shareFiles,
  startHost,
} from './qr';
import type { QrShareEvent, QrShareSession } from '@/lib/db/types';

const VALID_TOPIC = 'a'.repeat(64);

const session: QrShareSession = {
  topic: VALID_TOPIC,
  status: 'connected',
  role: 'sender',
  peers: [{ id: 'peer-1', connectedAt: 123, relayed: false }],
};

describe('qr share state', () => {
  beforeEach(() => {
    qrShareHost.mockReset();
    qrShareJoin.mockReset();
    qrShareOffer.mockReset();
    qrShareDownload.mockReset();
    qrShareDisconnect.mockReset();
    resetQr();
  });

  it('rejects a malformed join code without calling the backend', async () => {
    await joinSession('short');

    expect(qrShareJoin).not.toHaveBeenCalled();
    expect(qr$.error.get()).toBe('Invalid join code.');
  });

  it('joins with a valid 64-hex topic, deep link, or grouped blocks and stores the session', async () => {
    qrShareJoin.mockResolvedValue(session);

    await joinSession(VALID_TOPIC);
    expect(qrShareJoin).toHaveBeenCalledWith(VALID_TOPIC);
    expect(qr$.session.get()).toEqual(session);

    const grouped = VALID_TOPIC.match(/.{1,8}/g)!.join('-');
    await joinSession(`snapfind://join/${grouped}`);
    expect(qrShareJoin).toHaveBeenLastCalledWith(VALID_TOPIC);
  });

  it('populates qr$.offers when accepted paths are shared', async () => {
    qrShareOffer.mockResolvedValue({ accepted: 2, rejected: ['/bad.txt'] });

    await shareFiles(['/a.jpg', '/b.cr2', '/bad.txt']);

    expect(qr$.offers.get().map((o) => o.path)).toEqual(['/a.jpg', '/b.cr2']);
    expect(qr$.error.get()).toBe('/bad.txt');
  });

  it('hosts a session and clears a previous error', async () => {
    qrShareHost.mockResolvedValue(session);
    qr$.error.set('old error');

    await startHost();

    expect(qrShareHost).toHaveBeenCalledTimes(1);
    expect(qr$.session.get()).toEqual(session);
    expect(qr$.error.get()).toBeNull();
    expect(qr$.busy.get()).toBe(false);
  });

  it('surfaces rejected offer paths in error', async () => {
    qrShareOffer.mockResolvedValue({ accepted: 1, rejected: ['/a.txt', '/b.pdf'] });

    await shareFiles(['/a.txt', '/b.pdf']);

    expect(qrShareOffer).toHaveBeenCalledWith(['/a.txt', '/b.pdf']);
    expect(qr$.error.get()).toBe('/a.txt, /b.pdf');
  });

  it('downloads only the selected ids and records savedTo paths', async () => {
    qr$.incoming.set([
      { id: 'a', transferId: 't-a', name: 'a.png', path: '/in/a.png', size: 10, kind: 'file' },
      { id: 'b', transferId: 't-b', name: 'b.png', path: '/in/b.png', size: 20, kind: 'file' },
    ]);
    qrShareDownload.mockResolvedValue({
      files: [
        { fileId: 'a', fileName: 'a.png', ok: true, savedTo: '/dst/a.png' },
        { fileId: 'b', fileName: 'b.png', ok: false, message: 'rejected by sender' },
      ],
    });

    await downloadSelected(['a'], '/dst');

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
    );
    expect(qr$.downloaded.get()).toEqual(['/dst/a.png']);
    expect(qr$.error.get()).toBe('rejected by sender');
  });

  it('updates progress from bytesTransferred/totalBytes and ignores other states', () => {
    applyShareEvent({
      type: 'status',
      state: 'download-progress',
      fileId: 'a',
      totalBytes: 100,
      bytesTransferred: 25,
    });
    expect(qr$.progress.a.get()).toBeCloseTo(0.25);

    applyShareEvent({ type: 'status', state: 'connected' });
    expect(qr$.progress.a.get()).toBeCloseTo(0.25);
  });

  it('fills incoming offers from transfer-ready events with their transferId', () => {
    applyShareEvent({
      type: 'transfer-ready',
      transferId: 'tx-1',
      files: [
        { id: 'a', transferId: 'tx-1', name: 'a.png', path: '/in/a.png', size: 10, kind: 'file' },
        { id: 'b', transferId: 'tx-1', name: 'b.png', path: '/in/b.png', size: 20, kind: 'file' },
      ],
    } as unknown as QrShareEvent);

    expect(qr$.incoming.get()).toEqual([
      { id: 'a', transferId: 'tx-1', name: 'a.png', path: '/in/a.png', size: 10, kind: 'file' },
      { id: 'b', transferId: 'tx-1', name: 'b.png', path: '/in/b.png', size: 20, kind: 'file' },
    ]);
  });

  it('applies role, error and ready events', () => {
    qr$.session.set(session);

    applyShareEvent({ type: 'role', role: 'receiver' });
    expect(qr$.session.role.get()).toBe('receiver');

    applyShareEvent({ type: 'error', message: 'boom', code: 'x' });
    expect(qr$.error.get()).toBe('boom');

    applyShareEvent({ type: 'ready' });
    expect(qr$.ready.get()).toBe(true);
  });

  it('endSession disconnects and resets to defaults', async () => {
    qr$.session.set(session);
    qr$.offers.set([
      { id: 'o', transferId: 't-o', name: 'o.png', path: '/o.png', size: 1, kind: 'file' },
    ]);
    qr$.downloaded.set(['/dst/a.png']);
    qr$.busy.set(true);
    qr$.ready.set(true);

    await endSession();

    expect(qrShareDisconnect).toHaveBeenCalledTimes(1);
    expect(qr$.session.get()).toBeNull();
    expect(qr$.offers.get()).toEqual([]);
    expect(qr$.downloaded.get()).toEqual([]);
    expect(qr$.busy.get()).toBe(false);
    expect(qr$.error.get()).toBeNull();
    expect(qr$.ready.get()).toBe(false);
  });
});
