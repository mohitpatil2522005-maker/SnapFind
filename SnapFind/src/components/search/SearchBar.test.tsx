import { describe, expect, it, vi } from 'vitest';
import { createRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nProvider } from '@/lib/i18n';
import { SearchBar } from './SearchBar';

function renderBar(ui: React.ReactElement) {
  return render(<I18nProvider locale="en">{ui}</I18nProvider>);
}

describe('SearchBar', () => {
  it('Ctrl+K focuses the search box', () => {
    renderBar(
      <SearchBar
        value=""
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
      />,
    );
    fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('supports external focus for the global desktop shortcut', () => {
    const ref = createRef<HTMLInputElement>();
    renderBar(
      <SearchBar
        ref={ref}
        value="wifi"
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
      />,
    );
    ref.current?.focus();
    ref.current?.select();
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  it('shows recent searches on focus', () => {
    renderBar(
      <SearchBar
        value=""
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
        recent={['wifi', 'receipt']}
      />,
    );
    fireEvent.focus(screen.getByRole('searchbox'));
    expect(screen.getByText('wifi')).toBeInTheDocument();
    expect(screen.getByText('receipt')).toBeInTheDocument();
  });

  it('Enter triggers an immediate search', () => {
    const onSearchNow = vi.fn();
    renderBar(
      <SearchBar
        value="wifi"
        onChange={() => undefined}
        onSearchNow={onSearchNow}
        onClear={() => undefined}
      />,
    );
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });
    expect(onSearchNow).toHaveBeenCalledTimes(1);
  });

  it('Escape clears the query', () => {
    const onClear = vi.fn();
    renderBar(
      <SearchBar
        value="wifi"
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={onClear}
      />,
    );
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('switches the search channel', () => {
    const onChangeMode = vi.fn();
    renderBar(
      <SearchBar
        value="wifi"
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
        mode="all"
        onChangeMode={onChangeMode}
      />,
    );
    const group = screen.getByRole('radiogroup', { name: 'Search in' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Everything' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    fireEvent.click(screen.getByRole('radio', { name: 'File name' }));
    expect(onChangeMode).toHaveBeenCalledWith('filename');
  });

  // Each mode explains itself under the chips, so the meaning of "Visual" or
  // "Written text" is visible without hovering a tooltip (which does not exist
  // on touch). The caption follows the ACTIVE mode.
  it('captions the active mode under the chips', () => {
    renderBar(
      <SearchBar
        value=""
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
        mode="all"
      />,
    );
    expect(
      screen.getByText('Written text, file names and what the picture shows.'),
    ).toBeInTheDocument();
  });

  it('swaps the caption when the mode changes', () => {
    const { rerender } = renderBar(
      <SearchBar
        value=""
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
        mode="all"
      />,
    );
    rerender(
      <I18nProvider locale="en">
        <SearchBar
          value=""
          onChange={() => undefined}
          onSearchNow={() => undefined}
          onClear={() => undefined}
          mode="filename"
        />
      </I18nProvider>,
    );
    expect(
      screen.getByText('File and folder names — works before any text has been read.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('Written text, file names and what the picture shows.'),
    ).not.toBeInTheDocument();
  });

  it('has no trash/clear icon beyond the single clear button', () => {
    const { container } = renderBar(
      <SearchBar
        value="wifi"
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
      />,
    );
    // Exactly one clear affordance in the input, and it is the ✕ button.
    expect(screen.getAllByTestId('search-clear')).toHaveLength(1);
    expect(screen.getByTestId('search-clear')).toHaveTextContent('✕');
    expect(container.querySelector('svg[data-icon="trash"]')).toBeNull();
  });

  it('deletes a single recent search without running it', () => {
    const onRemoveRecent = vi.fn();
    const onSelectRecent = vi.fn();
    renderBar(
      <SearchBar
        value=""
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
        recent={['wifi', 'receipt']}
        onSelectRecent={onSelectRecent}
        onRemoveRecent={onRemoveRecent}
      />,
    );
    fireEvent.focus(screen.getByRole('searchbox'));
    fireEvent.click(screen.getByTestId('search-recent-remove-wifi'));
    expect(onRemoveRecent).toHaveBeenCalledWith('wifi');
    expect(onSelectRecent).not.toHaveBeenCalled();
  });

  it('clears the whole recent-search history', () => {
    const onClearRecent = vi.fn();
    renderBar(
      <SearchBar
        value=""
        onChange={() => undefined}
        onSearchNow={() => undefined}
        onClear={() => undefined}
        recent={['wifi', 'receipt']}
        onClearRecent={onClearRecent}
      />,
    );
    fireEvent.focus(screen.getByRole('searchbox'));
    fireEvent.click(screen.getByTestId('search-recent-clear'));
    expect(onClearRecent).toHaveBeenCalledTimes(1);
  });
});
