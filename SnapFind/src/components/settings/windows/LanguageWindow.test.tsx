//! Language & region: OCR chips show the backend's suggestions for the UI
//! locale, and toggling a chip persists the selection as the JSON array the
//! OCR orchestrator reads from the `ocr_languages` setting.

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/tauri/settings-windows', () => ({
  openSettingsWindow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/tauri/commands', () => ({
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  getOcrLanguageSuggestions: vi.fn(async () => ['en', 'hi']),
}));

import { setSetting } from '@/tauri/commands';
import { I18nProvider } from '@/lib/i18n';
import { LanguageWindow } from './LanguageWindow';

const setSettingMock = vi.mocked(setSetting);

function renderLanguage(): void {
  render(
    <I18nProvider locale="en">
      <LanguageWindow />
    </I18nProvider>,
  );
}

describe('LanguageWindow OCR languages', () => {
  beforeEach(() => {
    setSettingMock.mockClear();
  });

  it('shows suggested OCR languages as pressed chips', async () => {
    renderLanguage();
    const chip = await screen.findByRole('button', { name: 'hi' });
    expect(chip).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'en' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('persists the confirmed selection as a JSON array', async () => {
    renderLanguage();
    fireEvent.click(await screen.findByRole('button', { name: 'en' }));
    expect(setSettingMock).toHaveBeenCalledWith('ocr_languages', JSON.stringify(['hi']));
  });
});
