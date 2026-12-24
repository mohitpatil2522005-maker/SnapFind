//! App-lock gate: library content must not render while locked or while
//! the startup status is still unknown; wrong PIN shows an error and
//! stays locked; correct PIN reveals the children.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const getAppLockStatus = vi.fn();
const verifyAppLockPin = vi.fn();

vi.mock('@/tauri/commands', () => ({
  getAppLockStatus: () => getAppLockStatus(),
  verifyAppLockPin: (pin: string) => verifyAppLockPin(pin),
}));

import { I18nProvider } from '@/lib/i18n';
import { appLock$ } from '@/state/app-lock';
import { AppLockGate } from './AppLockGate';

function renderGate(): void {
  render(
    <I18nProvider locale="en">
      <AppLockGate enabled>
        <div>Library content</div>
      </AppLockGate>
    </I18nProvider>,
  );
}

async function submitPin(container: HTMLElement, pin: string): Promise<void> {
  fireEvent.change(screen.getByLabelText('App lock PIN'), { target: { value: pin } });
  const form = container.querySelector('form');
  expect(form).not.toBeNull();
  fireEvent.submit(form as HTMLFormElement);
}

describe('AppLockGate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    appLock$.set({
      checked: false,
      configured: false,
      locked: false,
      timeoutMinutes: 5,
      lastActivityAt: 0,
    });
  });

  it('keeps the library hidden until the correct PIN is entered', async () => {
    getAppLockStatus.mockResolvedValue({ configured: true, timeoutMinutes: 5 });
    verifyAppLockPin.mockResolvedValueOnce(false).mockResolvedValue(true);
    const { container } = render(
      <I18nProvider locale="en">
        <AppLockGate enabled>
          <div>Library content</div>
        </AppLockGate>
      </I18nProvider>,
    );

    expect(await screen.findByText('SnapFind is locked')).toBeTruthy();
    expect(screen.queryByText('Library content')).toBeNull();

    await submitPin(container, '0000');
    expect(await screen.findByTestId('app-lock-error')).toHaveTextContent('Incorrect PIN');
    expect(screen.queryByText('Library content')).toBeNull();

    await submitPin(container, '1234');
    await waitFor(() => expect(screen.getByText('Library content')).toBeTruthy());
  });

  it('renders children immediately when no PIN is configured', async () => {
    getAppLockStatus.mockResolvedValue({ configured: false, timeoutMinutes: 5 });
    renderGate();
    expect(await screen.findByText('Library content')).toBeTruthy();
    expect(screen.queryByLabelText('App lock PIN')).toBeNull();
  });

  it('fails open to the children when the backend is unavailable', async () => {
    getAppLockStatus.mockRejectedValue(new Error('no backend'));
    renderGate();
    expect(await screen.findByText('Library content')).toBeTruthy();
  });
});
