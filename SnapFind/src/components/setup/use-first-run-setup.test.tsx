//! The one-time model popup decision: open until dismissed, then stay closed
//! across launches because the choice is persisted in the settings table.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const commandsMock = vi.hoisted(() => ({
  getSettings: vi.fn(),
  setSetting: vi.fn(),
}));

vi.mock('@/tauri/commands', () => commandsMock);

import { MODEL_SETUP_SETTING, useFirstRunSetup } from './use-first-run-setup';

describe('useFirstRunSetup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    commandsMock.setSetting.mockResolvedValue(undefined);
  });

  it('opens the dialog when the decision was never saved', async () => {
    commandsMock.getSettings.mockResolvedValue({});
    const { result } = renderHook(() => useFirstRunSetup());
    await waitFor(() => expect(result.current.open).toBe(true));
  });

  it('stays closed when the decision was already saved', async () => {
    commandsMock.getSettings.mockResolvedValue({ [MODEL_SETUP_SETTING]: 'true' });
    const { result } = renderHook(() => useFirstRunSetup());
    await waitFor(() => expect(commandsMock.getSettings).toHaveBeenCalled());
    expect(result.current.open).toBe(false);
  });

  it('persists the decision when dismissed', async () => {
    commandsMock.getSettings.mockResolvedValue({});
    const { result } = renderHook(() => useFirstRunSetup());
    await waitFor(() => expect(result.current.open).toBe(true));

    act(() => result.current.dismiss());

    expect(result.current.open).toBe(false);
    expect(commandsMock.setSetting).toHaveBeenCalledWith(MODEL_SETUP_SETTING, 'true');
  });

  it('stays closed when settings cannot be read', async () => {
    commandsMock.getSettings.mockRejectedValue(new Error('no backend'));
    const { result } = renderHook(() => useFirstRunSetup());
    await waitFor(() => expect(commandsMock.getSettings).toHaveBeenCalled());
    expect(result.current.open).toBe(false);
  });
});
