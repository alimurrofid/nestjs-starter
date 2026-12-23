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
  | 'PAYLOAD_TOO_LARGE'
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

  static notFound(message: string): BusinessException {
    return new BusinessException({
      status: 404,
      code: 'NOT_FOUND',
      message,
    });
  }

  static conflict(message: string, field?: string): BusinessException {
    return new BusinessException({
      status: 409,
      code: 'CONFLICT',
      message,
      ...(field ? { errors: { [field]: [message] } } : {}),
    });
  }

  static validation(field: string, message: string): BusinessException {
    return new BusinessException({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Validation failed.',
      errors: { [field]: [message] },
    });
  }

  static forbidden(message: string): BusinessException {
    return new BusinessException({
      status: 403,
      code: 'FORBIDDEN',
      message,
    });
  }

  static unauthenticated(
    message: string,
    code:
      'UNAUTHENTICATED' | 'TOKEN_EXPIRED' | 'TOKEN_REVOKED' = 'UNAUTHENTICATED',
  ): BusinessException {
    return new BusinessException({
      status: 401,
      code,
      message,
    });
  }
}
