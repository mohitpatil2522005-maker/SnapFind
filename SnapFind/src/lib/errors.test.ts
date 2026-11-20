import { describe, expect, it } from 'vitest';
import { AppError, runCatching, toAppError } from './errors';

describe('toAppError', () => {
  it('passes through AppError', () => {
    const err = new AppError('not_found', 'missing');
    expect(toAppError(err)).toBe(err);
  });

  it('parses Rust command error payloads', () => {
    const err = toAppError({ code: 'invalid_input', message: 'query too long' });
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('invalid_input');
    expect(err.message).toBe('query too long');
  });

  it('normalizes strings and Error instances', () => {
    expect(toAppError('boom').message).toBe('boom');
    expect(toAppError(new Error('boom')).message).toBe('boom');
    expect(toAppError(undefined).code).toBe('internal');
  });
});

describe('AppError.userMessage', () => {
  it('maps codes to friendly messages', () => {
    expect(new AppError('not_found', 'x').userMessage).toBe('Not found.');
    expect(new AppError('ocr', 'engine down').userMessage).toBe('OCR failed: engine down');
    expect(new AppError('database', 'x').userMessage).toMatch(/database error/i);
  });
});

describe('runCatching', () => {
  it('returns ok on success', async () => {
    const result = await runCatching(async () => 42);
    expect(result).toEqual({ ok: true, value: 42 });
  });

  it('captures errors as AppError', async () => {
    const result = await runCatching(async () => {
      throw { code: 'io', message: 'disk gone' };
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('io');
    }
  });
});
