import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn(),
}));

import { listen } from '@tauri-apps/api/event';
import {
  listenCaptureError,
  listenFilenameSuggestions,
  listenSearchSummoned,
  listenSettingsSummoned,
  listenTrayCapture,
  listenTrayReindex,
} from './events';

const listenMock = vi.mocked(listen);

describe('desktop event wrappers', () => {
  beforeEach(() => {
    listenMock.mockReset();
    listenMock.mockResolvedValue(() => undefined);
  });

  it('registers typed tray and desktop-window listeners', async () => {
    await listenTrayCapture(() => undefined);
    await listenTrayReindex(() => undefined);
    await listenSearchSummoned(() => undefined);
    await listenSettingsSummoned(() => undefined);

    expect(listenMock).toHaveBeenCalledWith('tray-capture', expect.any(Function));
    expect(listenMock).toHaveBeenCalledWith('tray-reindex', expect.any(Function));
    expect(listenMock).toHaveBeenCalledWith('search-summoned', expect.any(Function));
    expect(listenMock).toHaveBeenCalledWith('settings-summoned', expect.any(Function));
  });

  it('registers capture listeners on the typed event names', async () => {
    await listenFilenameSuggestions(() => undefined);
    await listenCaptureError(() => undefined);

    expect(listenMock).toHaveBeenCalledWith('filename-suggestions', expect.any(Function));
    expect(listenMock).toHaveBeenCalledWith('capture-error', expect.any(Function));
  });

  it('delivers event payloads to the typed handler', async () => {
    let handler: ((event: { payload: unknown }) => void) | undefined;
    listenMock.mockImplementation((_name, fn) => {
      handler = fn as unknown as (event: { payload: unknown }) => void;
      return Promise.resolve(() => undefined);
    });

    const seen: unknown[] = [];
    await listenFilenameSuggestions((payload) => seen.push(payload));
    handler?.({ payload: { id: 'req-1' } });

    expect(seen).toEqual([{ id: 'req-1' }]);
  });
});
