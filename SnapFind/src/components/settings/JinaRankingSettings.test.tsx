import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { JinaRankingSettings } from './JinaRankingSettings';
import { I18nProvider } from '@/lib/i18n';
import type { SemanticStatus } from '@/lib/db/types';

const getSemanticStatus = vi.fn();
const setSetting = vi.fn();
const setJinaApiKey = vi.fn();
const clearJinaApiKey = vi.fn();
const testJinaConnection = vi.fn();
const startSemanticIndex = vi.fn();
const pauseSemanticIndex = vi.fn();
const resumeSemanticIndex = vi.fn();
const rebuildSemanticIndex = vi.fn();

vi.mock('@/tauri/commands', () => ({
  getSemanticStatus: () => getSemanticStatus(),
  setSetting: (key: string, value: string) => setSetting(key, value),
  setJinaApiKey: (key: string) => setJinaApiKey(key),
  clearJinaApiKey: () => clearJinaApiKey(),
  testJinaConnection: () => testJinaConnection(),
  startSemanticIndex: () => startSemanticIndex(),
  pauseSemanticIndex: () => pauseSemanticIndex(),
  resumeSemanticIndex: () => resumeSemanticIndex(),
  rebuildSemanticIndex: () => rebuildSemanticIndex(),
}));

vi.mock('@/tauri/events', () => ({
  listenEmbeddingProgress: () => Promise.resolve(() => undefined),
}));

const status: SemanticStatus = {
  enabled: true,
  keyConfigured: true,
  meaningEnabled: false,
  visualEnabled: false,
  rerankEnabled: true,
  textModel: 'jina-embeddings-v5-text-small',
  imageModel: 'jina-embeddings-v5-omni-nano',
  rerankerModel: 'jina-reranker-v3.5',
  textIndexed: 120,
  imageIndexed: 0,
  pending: 3,
  failed: 1,
  isRunning: false,
  isPaused: false,
  lastError: null,
};

function renderPanel(): void {
  render(
    <I18nProvider locale="en">
      <JinaRankingSettings />
    </I18nProvider>,
  );
}

describe('JinaRankingSettings', () => {
  it('shows the key as a password field and never renders the key value', async () => {
    getSemanticStatus.mockResolvedValue(status);
    renderPanel();

    const input = screen.getByLabelText('Jina API key') as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input.value).toBe('');
    await waitFor(() => expect(getSemanticStatus).toHaveBeenCalled());
  });

  it('saves a key through the write-only command', async () => {
    getSemanticStatus.mockResolvedValue(status);
    setJinaApiKey.mockResolvedValue(status);
    renderPanel();

    const input = screen.getByLabelText('Jina API key');
    fireEvent.change(input, { target: { value: 'jina_secret_key' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Replace key' }));

    await waitFor(() => expect(setJinaApiKey).toHaveBeenCalledWith('jina_secret_key'));
  });

  it('writes the meaning toggle through the shared settings table', async () => {
    getSemanticStatus.mockResolvedValue(status);
    setSetting.mockResolvedValue(undefined);
    renderPanel();

    const toggle = await screen.findByRole('switch', {
      name: 'Search the text in images by what it means',
    });
    // The cloud switches stay disabled until a key is configured; wait for the
    // fetched status instead of clicking a disabled control.
    await waitFor(() => expect(toggle).toBeEnabled());
    fireEvent.click(toggle);

    await waitFor(() => expect(setSetting).toHaveBeenCalledWith('meaning_search_enabled', 'true'));
  });

  it('keeps the shared switch inside the row instead of sliding the track out', async () => {
    getSemanticStatus.mockResolvedValue({ ...status, meaningEnabled: true });
    renderPanel();

    const toggle = await screen.findByRole('switch', {
      name: 'Search the text in images by what it means',
    });
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));

    // The regression: the "on" pill used to be the track itself with
    // `translate-x-full`, which pushed it out of the card and past the window
    // edge. The track must stay a fixed 44 px and only the knob may move.
    expect(toggle.className).toContain('w-11');
    expect(toggle.className).not.toContain('translate-x-full');
    const knob = toggle.querySelector('[aria-hidden="true"]');
    expect(knob?.className).toContain('translate-x-5');
    expect(toggle.closest('[data-testid]')).toBeNull();
    // Visible state word, never colour-only.
    expect(screen.getAllByText('On').length).toBeGreaterThan(0);
  });

  it('surfaces a rejected key from the connection test', async () => {
    getSemanticStatus.mockResolvedValue(status);
    testJinaConnection.mockResolvedValue({
      ok: false,
      latencyMs: 120,
      textDim: 256,
      imageDim: 256,
      message: 'AUTH_INVALID_API_KEY',
    });
    renderPanel();

    fireEvent.click(await screen.findByRole('button', { name: 'Test connection' }));

    await waitFor(() =>
      expect(screen.getByText(/Key rejected: AUTH_INVALID_API_KEY/)).toBeInTheDocument(),
    );
  });

  it('reports the index state', async () => {
    getSemanticStatus.mockResolvedValue(status);
    renderPanel();

    expect(await screen.findByText(/120 text and 0 image vectors/)).toBeInTheDocument();
  });

  it('keeps the model pickers behind a collapsed Advanced section', async () => {
    getSemanticStatus.mockResolvedValue(status);
    renderPanel();

    const advanced = await screen.findByTestId('jina-advanced-models');
    expect(advanced.tagName).toBe('DETAILS');
    // Collapsed by default: the dropdowns are inside, not on the main surface.
    expect(advanced).not.toHaveAttribute('open');
    expect(advanced.querySelector('select')).not.toBeNull();
  });
});
