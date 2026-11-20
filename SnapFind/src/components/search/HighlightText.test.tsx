import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HighlightText } from './HighlightText';

describe('HighlightText', () => {
  it('renders matched terms as <mark> elements', () => {
    render(<HighlightText snippet="the <mark>wifi</mark> password" />);
    const mark = screen.getByText('wifi');
    expect(mark.tagName).toBe('MARK');
    expect(screen.getByText(/password/)).toBeInTheDocument();
  });

  it('renders plain text without marks', () => {
    const { container } = render(<HighlightText snippet="plain" />);
    expect(container.querySelectorAll('mark')).toHaveLength(0);
  });

  it('never injects raw HTML from snippet content', () => {
    const { container } = render(<HighlightText snippet="<img src=x onerror=alert(1)>" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img');
  });
});
