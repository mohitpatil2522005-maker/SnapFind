//! App-lock settings: PIN length/confirmation validation happens before
//! any IPC, disabling requires the current PIN (backend decides), and the
//! timeout select persists through the settings store.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getAppLockStatus = vi.fn();
const setAppLockPin = vi.fn();
const clearAppLockPin = vi.fn();
const setSetting = vi.fn();

vi.mock('@/tauri/commands', () => ({
  getAppLockStatus: () => getAppLockStatus(),
  setAppLockPin: (pin: string) => setAppLockPin(pin),
  clearAppLockPin: (pin: string) => clearAppLockPin(pin),
  verifyAppLockPin: vi.fn(async () => true),
  getSettings: vi.fn(async () => ({})),
  setSetting: (key: string, value: string) => setSetting(key, value),
}));

import { I18nProvider } from '@/lib/i18n';
import { AppLockSettings } from './AppLockSettings';

function renderPanel(): void {
  render(
    <I18nProvider locale="en">
      <AppLockSettings />
    </I18nProvider>,
  );
}

async function fillNewPin(pin: string, confirm: string): Promise<void> {
  fireEvent.change(await screen.findByLabelText('New PIN'), { target: { value: pin } });
  fireEvent.change(screen.getByLabelText('Confirm new PIN'), { target: { value: confirm } });
}

describe('AppLockSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAppLockStatus.mockResolvedValue({ configured: false, timeoutMinutes: 5 });
    setAppLockPin.mockResolvedValue(undefined);
    clearAppLockPin.mockResolvedValue(undefined);
    setSetting.mockResolvedValue(undefined);
  });

  it('validates length and confirmation before calling the backend', async () => {
    renderPanel();
    await fillNewPin('ab', 'ab');
    fireEvent.click(screen.getByTestId('app-lock-save'));
    expect(await screen.findByTestId('app-lock-status')).toHaveTextContent(
      'PIN must be 4–64 characters.',
    );
    expect(setAppLockPin).not.toHaveBeenCalled();

    await fillNewPin('abcd', 'abce');
    fireEvent.click(screen.getByTestId('app-lock-save'));
    expect(await screen.findByTestId('app-lock-status')).toHaveTextContent('do not match');
    expect(setAppLockPin).not.toHaveBeenCalled();
  });

  it('sets the PIN and flips to the change/disable form', async () => {
    renderPanel();
    await fillNewPin('pin-1234', 'pin-1234');
    fireEvent.click(screen.getByTestId('app-lock-save'));

    await waitFor(() => expect(setAppLockPin).toHaveBeenCalledWith('pin-1234'));
    expect(await screen.findByTestId('app-lock-status')).toHaveTextContent('App lock updated.');
    expect(screen.getByTestId('app-lock-save')).toHaveTextContent('Change PIN');
    expect(screen.getByTestId('app-lock-disable')).toHaveTextContent('Disable app lock');
  });

  it('disables only after the two-step confirm and a correct current PIN', async () => {
    getAppLockStatus.mockResolvedValue({ configured: true, timeoutMinutes: 5 });
    clearAppLockPin.mockRejectedValueOnce(new Error('incorrect'));
    renderPanel();

    fireEvent.change(await screen.findByLabelText('Current PIN'), {
      target: { value: 'wrong-pin' },
    });
    fireEvent.click(screen.getByTestId('app-lock-disable'));
    expect(clearAppLockPin).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('app-lock-disable'));

    expect(await screen.findByTestId('app-lock-status')).toHaveTextContent(
      'Current PIN is incorrect.',
    );

    fireEvent.change(screen.getByLabelText('Current PIN'), { target: { value: 'pin-1234' } });
    fireEvent.click(screen.getByTestId('app-lock-disable'));
    await waitFor(() => expect(clearAppLockPin).toHaveBeenCalledWith('pin-1234'));
    expect(await screen.findByTestId('app-lock-status')).toHaveTextContent('App lock updated.');
  });

  it('persists the auto-lock timeout selection', async () => {
    getAppLockStatus.mockResolvedValue({ configured: true, timeoutMinutes: 5 });
    renderPanel();

    const select = await screen.findByTestId('app-lock-timeout');
    fireEvent.change(select, { target: { value: '15' } });
    await waitFor(() => expect(setSetting).toHaveBeenCalledWith('app_lock_timeout_minutes', '15'));
  });
});
