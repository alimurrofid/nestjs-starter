import type { PipeTransform } from '@nestjs/common';
import { createZodValidationPipe } from 'nestjs-zod';
import { ZodError, type z } from 'zod';
import { BusinessException } from '../errors/business.exception.js';

function addFieldError(
  result: Record<string, string[]>,
  key: string,
  message: string,
): void {
  const list = result[key] ?? [];
  if (!list.includes(message)) {
    list.push(message);
  }
  result[key] = list;
}

export function flattenZodIssues(
  issues: readonly z.core.$ZodIssue[],
): Record<string, string[]> {
  const result: Record<string, string[]> = {};

  for (const issue of issues) {
    if (issue.code === 'unrecognized_keys') {
      const prefix = issue.path.length > 0 ? `${issue.path.join('.')}.` : '';
      if (issue.keys.length > 0) {
        for (const key of issue.keys) {
          addFieldError(
            result,
            `${prefix}${key}`,
            `Properti ${key} tidak diizinkan.`,
          );
        }
        continue;
      }
    }

    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : 'body';
    addFieldError(result, key, issue.message);
  }

  return result;
}

function extractIssues(error: unknown): readonly z.core.$ZodIssue[] | null {
  if (error instanceof ZodError) {
    return error.issues;
  }
  if (
    error &&
    typeof error === 'object' &&
    'issues' in error &&
    Array.isArray((error as { issues?: unknown }).issues)
  ) {
    return (error as { issues: readonly z.core.$ZodIssue[] }).issues;
  }
  return null;
}

const AppZodValidationPipe = createZodValidationPipe({
  createValidationException: (error: unknown) => {
    const issues = extractIssues(error);
    return new BusinessException({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Validasi gagal.',
      errors: issues
        ? flattenZodIssues(issues)
        : { body: ['Input tidak valid.'] },
    });
  },
});

export function createValidationPipe(): PipeTransform {
  return new AppZodValidationPipe();
}
