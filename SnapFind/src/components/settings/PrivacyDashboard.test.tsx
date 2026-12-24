//! Privacy dashboard: badges must reflect real status commands, not
//! guesses — sending only when Jina has a key AND a channel on, and the
//! plain-build encryption copy when SQLCipher is unavailable.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

const getSemanticStatus = vi.fn();
const dbEncryptionAvailable = vi.fn();
const dbPassphraseConfigured = vi.fn();
const getAppLockStatus = vi.fn();
const getAuthConfig = vi.fn();

vi.mock('@/tauri/commands', () => ({
  getSemanticStatus: () => getSemanticStatus(),
  dbEncryptionAvailable: () => dbEncryptionAvailable(),
  dbPassphraseConfigured: () => dbPassphraseConfigured(),
  getAppLockStatus: () => getAppLockStatus(),
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  verifyAppLockPin: vi.fn(async () => true),
}));

vi.mock('@/lib/supabase', () => ({
  getAuthConfig: () => getAuthConfig(),
}));

import { I18nProvider } from '@/lib/i18n';
import { PrivacyDashboard } from './PrivacyDashboard';

function renderDashboard(): void {
  render(
    <I18nProvider locale="en">
      <PrivacyDashboard />
    </I18nProvider>,
  );
}

describe('PrivacyDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSemanticStatus.mockResolvedValue({
      keyConfigured: false,
      meaningEnabled: false,
      visualEnabled: false,
    });
    getAuthConfig.mockResolvedValue({ configured: false, url: null, anonKey: null });
    dbEncryptionAvailable.mockResolvedValue(false);
    dbPassphraseConfigured.mockResolvedValue(false);
    getAppLockStatus.mockResolvedValue({ configured: false, timeoutMinutes: 5 });
  });

  it('shows not-sending and plain-database states when nothing is configured', async () => {
    renderDashboard();
    expect(await screen.findByText('Not sending')).toBeTruthy();
    expect(screen.getByText(/stores the library database unencrypted/)).toBeTruthy();
    expect(screen.getAllByText('Not configured').length).toBeGreaterThan(0);
    expect(screen.getByText('On this PC')).toBeTruthy();
  });

  it('shows sending when Jina has a key and a channel is on', async () => {
    getSemanticStatus.mockResolvedValue({
      keyConfigured: true,
      meaningEnabled: true,
      visualEnabled: false,
    });
    renderDashboard();
    expect(await screen.findByText('Sending when on')).toBeTruthy();
  });
});
