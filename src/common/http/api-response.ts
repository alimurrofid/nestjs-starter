export interface PaginationMeta {
  current_page: number;
  last_page: number;
  per_page: number;
  total: number;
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
