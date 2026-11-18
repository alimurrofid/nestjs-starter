export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'UNAUTHENTICATED'
  | 'TOKEN_EXPIRED'
  | 'TOKEN_REVOKED'
  | 'FORBIDDEN'
  | 'CSRF_INVALID'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR'
  | 'SERVICE_UNAVAILABLE';

export interface BusinessExceptionOptions {
  status: number;
  code: ErrorCode;
  message: string;
  errors?: Record<string, string[]>;
  headers?: Record<string, string>;
}

export class BusinessException extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly errors?: Record<string, string[]>;
  readonly headers?: Record<string, string>;

  constructor(options: BusinessExceptionOptions) {
    super(options.message);
    this.name = 'BusinessException';
    this.status = options.status;
    this.code = options.code;
    this.errors = options.errors;
    this.headers = options.headers;
  }
}
