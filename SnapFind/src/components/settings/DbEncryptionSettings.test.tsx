//! Database encryption panel: plain builds must honestly say the database is
//! unencrypted and offer no passphrase field; encrypted builds must validate
//! (length, confirmation) before calling the backend and require a two-step
//! confirm before decrypting.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const dbEncryptionAvailable = vi.fn();
const dbPassphraseConfigured = vi.fn();
const setDbPassphrase = vi.fn();
const removeDbPassphrase = vi.fn();

vi.mock('@/tauri/commands', () => ({
  dbEncryptionAvailable: () => dbEncryptionAvailable(),
  dbPassphraseConfigured: () => dbPassphraseConfigured(),
  setDbPassphrase: (passphrase: string) => setDbPassphrase(passphrase),
  removeDbPassphrase: () => removeDbPassphrase(),
}));

import { I18nProvider } from '@/lib/i18n';
import { DbEncryptionSettings } from './DbEncryptionSettings';

function renderPanel(): void {
  render(
    <I18nProvider locale="en">
      <DbEncryptionSettings />
    </I18nProvider>,
  );
}

async function fillPassphrase(passphrase: string, confirm: string): Promise<void> {
  fireEvent.change(await screen.findByLabelText('Database passphrase'), {
    target: { value: passphrase },
  });
  fireEvent.change(screen.getByLabelText('Confirm passphrase'), {
    target: { value: confirm },
  });
}

describe('DbEncryptionSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dbEncryptionAvailable.mockResolvedValue(true);
    dbPassphraseConfigured.mockResolvedValue(false);
    setDbPassphrase.mockResolvedValue(undefined);
    removeDbPassphrase.mockResolvedValue(undefined);
  });

  it('says the database is unencrypted on plain builds and offers no field', async () => {
    dbEncryptionAvailable.mockResolvedValue(false);
    dbPassphraseConfigured.mockResolvedValue(false);
    renderPanel();

    expect(await screen.findByText(/stores the library database unencrypted/)).toBeTruthy();
    expect(screen.queryByLabelText('Database passphrase')).toBeNull();
    expect(screen.queryByTestId('db-enc-set')).toBeNull();
  });

  it('rejects a short passphrase without calling the backend', async () => {
    renderPanel();
    await fillPassphrase('short', 'short');
    fireEvent.click(screen.getByTestId('db-enc-set'));

    expect(await screen.findByTestId('db-enc-status')).toHaveTextContent(
      'Use at least 8 characters.',
    );
    expect(setDbPassphrase).not.toHaveBeenCalled();
  });

  it('rejects a mismatched confirmation without calling the backend', async () => {
    renderPanel();
    await fillPassphrase('long-enough-1', 'long-enough-2');
    fireEvent.click(screen.getByTestId('db-enc-set'));

    expect(await screen.findByTestId('db-enc-status')).toHaveTextContent(
      'The two passphrases do not match.',
    );
    expect(setDbPassphrase).not.toHaveBeenCalled();
  });

  it('sets the passphrase and then offers change + two-step remove', async () => {
    renderPanel();
    await fillPassphrase('correct horse battery', 'correct horse battery');
    fireEvent.click(screen.getByTestId('db-enc-set'));

    await waitFor(() => expect(setDbPassphrase).toHaveBeenCalledWith('correct horse battery'));
    expect(await screen.findByTestId('db-enc-status')).toHaveTextContent(
      'Database encryption updated.',
    );
    expect(screen.getByText('A passphrase is configured for this database.')).toBeTruthy();

    fireEvent.click(screen.getByTestId('db-enc-remove'));
    expect(removeDbPassphrase).not.toHaveBeenCalled();
    expect(screen.getByTestId('db-enc-remove')).toHaveTextContent('Confirm: decrypt database');

    fireEvent.click(screen.getByTestId('db-enc-remove'));
    await waitFor(() => expect(removeDbPassphrase).toHaveBeenCalledTimes(1));
  });
});
