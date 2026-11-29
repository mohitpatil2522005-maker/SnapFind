//! `Result<T, AppError>` pattern for user-facing errors (AGENTS.md
//! conventions). Rust serializes command errors as `{ code, message }`.

export type ErrorCode =
  'database' | 'io' | 'image' | 'ocr' | 'invalid_input' | 'not_found' | 'internal';

export interface AppErrorPayload {
  code: ErrorCode;
  message: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'AppError';
    this.code = code;
  }

  /** Stable, human-readable message for toasts and empty states. */
  get userMessage(): string {
    switch (this.code) {
      case 'not_found':
        return 'Not found.';
      case 'invalid_input':
        return this.message;
      case 'ocr':
        return `OCR failed: ${this.message}`;
      case 'database':
        return 'A database error occurred. Please restart the app.';
      case 'io':
        return 'A file could not be read.';
      case 'image':
        return 'This image could not be processed.';
      default:
        // A stable code without a known translation still carries the engine's
        // real message — a bare "Something went wrong." cannot be diagnosed.
        return this.message ? `Something went wrong: ${this.message}` : 'Something went wrong.';
    }
  }
}

function isAppErrorPayload(value: unknown): value is AppErrorPayload {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    'message' in value &&
    typeof (value as AppErrorPayload).message === 'string'
  );
}

/** Normalize anything thrown by `invoke()` into an `AppError`. */
export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  if (isAppErrorPayload(err)) return new AppError(err.code, err.message);
  if (typeof err === 'string') return new AppError('internal', err);
  if (err instanceof Error) return new AppError('internal', err.message);
  return new AppError('internal', String(err));
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: AppError };

/** Run an async operation and capture failures as `Result`. */
export async function runCatching<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (err) {
    return { ok: false, error: toAppError(err) };
  }
}
