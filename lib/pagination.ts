// Pagination par adresse (?page=2) : lecture du numéro et bornes pour .range().
export const pageNumber = (value?: string) => {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 10_000) : 1;
};

export const pageCount = (total: number, size: number) => Math.max(1, Math.ceil(total / size));

export const rangeOf = (page: number, size: number) => [(page - 1) * size, page * size - 1] as const;
