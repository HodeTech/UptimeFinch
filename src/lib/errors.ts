import { randomBytes } from 'node:crypto';

export type ErrorCode =
  | 'invalid'
  | 'version'
  | 'conflict'
  | 'predecessor'
  | 'scope'
  | 'auth'
  | 'missing'
  | 'expired'
  | 'map'
  | 'throttled'
  | 'unavailable'
  | 'size';

export interface AppErrorOptions {
  reference?: string;
  retryAfterSeconds?: number;
  detail?: Record<string, unknown>;
}

export class AppError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly reference: string;
  readonly retryAfterSeconds?: number;
  readonly detail?: Record<string, unknown>;

  constructor(status: number, code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.reference = options.reference ?? newReference();
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.detail = options.detail;
  }
}

export function newReference(): string {
  return `ref-${randomBytes(5).toString('hex')}`;
}

export function errorResponseBody(error: AppError): { error: ErrorCode; reference: string } {
  return { error: error.code, reference: error.reference };
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}
