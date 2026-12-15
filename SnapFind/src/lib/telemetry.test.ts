import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.hoisted(() => vi.fn());

vi.mock('@tauri-apps/api/core', () => ({
  invoke: invokeMock,
}));

import { initCrashReporting, track } from './telemetry';

describe('telemetry', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(true);
  });

  it('records allow-listed events through the telemetry command', () => {
    track('search_performed');
    expect(invokeMock).toHaveBeenCalledWith('record_telemetry_event', {
      event: 'search_performed',
    });
  });

  it('reports window errors to the crash command', () => {
    initCrashReporting();
    window.dispatchEvent(new ErrorEvent('error', { message: 'boom went the render' }));
    expect(invokeMock).toHaveBeenCalledWith('record_crash_report', {
      message: 'boom went the render',
    });
  });

  it('reports unhandled rejections', () => {
    initCrashReporting();
    const event = new Event('unhandledrejection');
    Object.defineProperty(event, 'reason', { value: new Error('async boom') });
    window.dispatchEvent(event);
    expect(invokeMock).toHaveBeenCalledWith('record_crash_report', { message: 'async boom' });
  });
});
