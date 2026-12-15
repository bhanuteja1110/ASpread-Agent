export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  defaultPageSize = 50
): { page: number; pageSize: number; hasExplicitPagination: boolean } {
  const rawPage = searchParams.get("page");
  const rawPageSize = searchParams.get("pageSize");
  const hasExplicitPagination = Boolean(rawPage || rawPageSize);

  const parsedPage = Number(rawPage ?? 1);
  const parsedSize = Number(rawPageSize ?? defaultPageSize);

  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.floor(parsedPage) : 1;
  const pageSize =
    Number.isFinite(parsedSize) && parsedSize >= 1 && parsedSize <= 200
      ? Math.floor(parsedSize)
      : defaultPageSize;

  return { page, pageSize, hasExplicitPagination };
}

export function paginateRows<T>(
  rows: T[],
  page: number,
  pageSize: number
): { items: T[]; pagination: PaginationMeta } {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: rows.slice(start, start + pageSize),
    pagination: {
      page: safePage,
      pageSize,
      total,
      totalPages,
    },
  };
}
