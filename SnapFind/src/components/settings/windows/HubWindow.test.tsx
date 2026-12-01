//! Settings hub behavior: every option row routes the settings window to its
//! section. This is the core interaction of the settings design — clicking any
//! option must route to the matching section (`#/settings/<section>`), inside
//! the one settings window.

import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/tauri/settings-windows', () => ({
  openSettingsWindow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/tauri/commands', () => ({
  getStats: vi.fn(async () => {
    throw new Error('no backend');
  }),
  getThumbnailCacheStats: vi.fn(async () => {
    throw new Error('no backend');
  }),
  listSearchFolders: vi.fn(async () => {
    throw new Error('no backend');
  }),
  getSettings: vi.fn(async () => ({})),
  setSetting: vi.fn(async () => undefined),
  getModelStatus: vi.fn(async () => {
    throw new Error('no backend');
  }),
  saveModelChunk: vi.fn(async () => 0),
}));

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: vi.fn(async () => {
    throw new Error('no backend');
  }),
}));

import { openSettingsWindow } from '@/tauri/settings-windows';
import { I18nProvider } from '@/lib/i18n';
import { HubWindow } from './HubWindow';

const openMock = vi.mocked(openSettingsWindow);

const OPTION_ROWS: ReadonlyArray<[label: string, section: string]> = [
  ['General', 'general'],
  ['Folders', 'folders'],
  ['Visual search', 'visual'],
  ['Search by meaning', 'meaning'],
  ['Face search', 'faces'],
  ['Indexing', 'indexing'],
  ['Language & region', 'language'],
  ['Account', 'account'],
  ['Advanced', 'advanced'],
  ['About', 'about'],
];

function renderHub(): void {
  render(
    <I18nProvider locale="en">
      <HubWindow />
    </I18nProvider>,
  );
}

describe('settings hub', () => {
  beforeEach(() => {
    openMock.mockClear();
  });

  it('renders one option row per settings section', () => {
    renderHub();
    for (const [label] of OPTION_ROWS) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it('routes to a section for every clicked option', () => {
    renderHub();
    for (const [label, section] of OPTION_ROWS) {
      openMock.mockClear();
      const row = screen.getByText(label).closest('button');
      expect(row).not.toBeNull();
      fireEvent.click(row as HTMLElement);
      expect(openMock).toHaveBeenCalledWith(section, expect.anything());
    }
  });

  it('shows the live folder summary in the footer', () => {
    renderHub();
    // Backend unavailable → zeroed summary, still localized and complete.
    expect(screen.getByText(/0 folders/)).toBeInTheDocument();
  });

  it('marks which options use the cloud and which stay on this PC', () => {
    renderHub();
    expect(screen.getByTestId('badge-advanced')).toHaveTextContent('Optional');
    expect(screen.getByTestId('badge-visual')).toHaveTextContent('On this PC');
    expect(screen.getByTestId('badge-meaning')).toHaveTextContent('On this PC');
    // Face templates are biometric data and must never leave the machine.
    expect(screen.getByTestId('badge-faces')).toHaveTextContent('On this PC');
    expect(screen.queryByTestId('badge-folders')).not.toBeInTheDocument();
    expect(screen.queryByTestId('badge-account')).not.toBeInTheDocument();
  });
});
