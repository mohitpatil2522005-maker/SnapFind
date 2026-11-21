import { beforeEach, describe, expect, it, vi } from 'vitest';

const { listen } = vi.hoisted(() => ({ listen: vi.fn() }));

vi.mock('@tauri-apps/api/event', () => ({
  listen,
}));

import {
  listenSearchSummoned,
  listenSettingsSummoned,
  listenTrayCapture,
  listenTrayReindex,
} from './events';

describe('desktop event wrappers', () => {
  beforeEach(() => listen.mockReset());

  it('registers typed tray and desktop-window listeners', async () => {
    listen.mockResolvedValue(() => undefined);
    await listenTrayCapture(() => undefined);
    await listenTrayReindex(() => undefined);
    await listenSearchSummoned(() => undefined);
    await listenSettingsSummoned(() => undefined);

    expect(listen).toHaveBeenCalledWith('tray-capture', expect.any(Function));
    expect(listen).toHaveBeenCalledWith('tray-reindex', expect.any(Function));
    expect(listen).toHaveBeenCalledWith('search-summoned', expect.any(Function));
    expect(listen).toHaveBeenCalledWith('settings-summoned', expect.any(Function));
  });
});
