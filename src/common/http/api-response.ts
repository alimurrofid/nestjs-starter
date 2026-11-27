export interface PaginationMeta {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
}

export interface ApiSuccess<T> {
  success: true;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export function apiSuccess<T>(
  data: T,
  message = 'OK',
  meta?: PaginationMeta,
): ApiSuccess<T> {
  return {
    success: true,
    message,
    data,
    ...(meta ? { meta } : {}),
  };
}

export function paginationMeta(
  total: number,
  page: number,
  perPage: number,
): PaginationMeta {
  return {
    current_page: page,
    last_page: Math.ceil(total / perPage),
    per_page: perPage,
    total,
  };
}
