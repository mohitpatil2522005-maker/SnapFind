//! Onboarding walkthrough: welcome → privacy → real folder import →
//! example search → done persists completion for the gate.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const commandsMock = vi.hoisted(() => ({
  getSettings: vi.fn(),
  setSetting: vi.fn(),
  importFolder: vi.fn(),
}));
const dialogMock = vi.hoisted(() => ({ open: vi.fn() }));
const searchMock = vi.hoisted(() => ({
  setQuery: vi.fn(),
  runSearch: vi.fn(),
}));

vi.mock('@/tauri/commands', () => commandsMock);
vi.mock('@tauri-apps/plugin-dialog', () => dialogMock);
vi.mock('@/state/search', () => searchMock);

import { I18nProvider } from '@/lib/i18n';
import { OnboardingFlow } from './OnboardingFlow';

function renderFlow(onCompleted = vi.fn()) {
  return {
    onCompleted,
    ...render(
      <I18nProvider locale="en">
        <OnboardingFlow onCompleted={onCompleted} />
      </I18nProvider>,
    ),
  };
}

describe('OnboardingFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    commandsMock.getSettings.mockResolvedValue({});
    commandsMock.setSetting.mockResolvedValue(undefined);
    searchMock.runSearch.mockResolvedValue(undefined);
  });

  it('walks welcome → privacy → folders (real import) → search → done', async () => {
    dialogMock.open.mockResolvedValue('/photos');
    commandsMock.importFolder.mockResolvedValue({
      added: 3,
      duplicates: 0,
      skipped: 0,
      errors: [],
    });
    const { onCompleted } = renderFlow();

    expect(await screen.findByText('Welcome to SnapFind')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('onboarding-next'));
    expect(await screen.findByText('Private by default')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('onboarding-next'));
    expect(await screen.findByText('Add your photos')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('onboarding-add-folder'));
    expect(await screen.findByText('3 photos indexed')).toBeInTheDocument();
    expect(commandsMock.importFolder).toHaveBeenCalledWith('/photos');

    fireEvent.click(screen.getByTestId('onboarding-next'));
    expect(await screen.findByText('Try your first search')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('onboarding-example-search'));
    expect(searchMock.setQuery).toHaveBeenCalledWith('password');

    expect(await screen.findByText('You are all set')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('onboarding-finish'));
    await waitFor(() =>
      expect(commandsMock.setSetting).toHaveBeenCalledWith('onboarding_completed', 'true'),
    );
    expect(onCompleted).toHaveBeenCalled();
  });

  it('skip finishes immediately without importing', async () => {
    const { onCompleted } = renderFlow();
    expect(await screen.findByText('Welcome to SnapFind')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip setup' }));
    await waitFor(() =>
      expect(commandsMock.setSetting).toHaveBeenCalledWith('onboarding_completed', 'true'),
    );
    expect(commandsMock.importFolder).not.toHaveBeenCalled();
    expect(onCompleted).toHaveBeenCalled();
  });
});
