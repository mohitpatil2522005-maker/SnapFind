import { describe, expect, it } from 'vitest';
import { clamp, formatBytes, formatConfidence, formatDate, formatRelativeDate } from './format';

describe('formatBytes', () => {
  it('formats bytes and larger units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1024 * 1024 * 1.4)).toBe('1.4 MB');
    expect(formatBytes(1024 * 1024 * 300)).toBe('300 MB');
  });
});

describe('formatConfidence', () => {
  it('renders percentages and clamps out-of-range values', () => {
    expect(formatConfidence(0.951)).toBe('95%');
    expect(formatConfidence(0)).toBe('0%');
    expect(formatConfidence(1)).toBe('100%');
    expect(formatConfidence(2)).toBe('100%');
    expect(formatConfidence(-1)).toBe('0%');
  });
});

describe('formatDate', () => {
  it('renders a locale date', () => {
    const label = formatDate(Date.UTC(2026, 0, 5));
    expect(label).toMatch(/2026/);
  });
});

describe('formatRelativeDate', () => {
  const now = Date.UTC(2026, 5, 15, 12, 0, 0);

  it('labels recent times', () => {
    expect(formatRelativeDate(now - 30 * 60 * 1000, now)).toBe('30m ago');
    expect(formatRelativeDate(now - 3 * 60 * 60 * 1000, now)).toBe('3h ago');
    expect(formatRelativeDate(now - 3 * 24 * 60 * 60 * 1000, now)).toBe('3d ago');
  });

  it('falls back to a date beyond a month', () => {
    expect(formatRelativeDate(now - 90 * 24 * 60 * 60 * 1000, now)).toMatch(/2026/);
  });
});

describe('clamp', () => {
  it('bounds values', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(50, 0, 10)).toBe(10);
  });
});
