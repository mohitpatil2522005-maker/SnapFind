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
});
