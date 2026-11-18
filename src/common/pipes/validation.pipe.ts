import { ValidationPipe, type ValidationError } from '@nestjs/common';
import { BusinessException } from '../errors/business.exception.js';

function flattenValidationErrors(
  errors: ValidationError[],
  parent = '',
): Record<string, string[]> {
  const result: Record<string, string[]> = {};

  for (const error of errors) {
    const key = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) {
      result[key] = Object.values(error.constraints);
    }
    if (error.children?.length) {
      Object.assign(result, flattenValidationErrors(error.children, key));
    }
  }

  return result;
}

export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    exceptionFactory: (errors: ValidationError[]) =>
      new BusinessException({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'Validasi gagal.',
        errors: flattenValidationErrors(errors),
      }),
  });
}
