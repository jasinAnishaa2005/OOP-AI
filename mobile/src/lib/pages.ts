import type { Paged } from '@/api/types';

/** The first `pages` pages of a list, fetched by offset so the server's per-request limit is never exceeded. */
export async function fetchPages<T>(
  pages: number,
  size: number,
  get: (limit: number, offset: number) => Promise<Paged<T>>,
): Promise<Paged<T>> {
  const all = await Promise.all(Array.from({ length: pages }, (_, i) => get(size, i * size)));
  return { total: all[0].total, items: all.flatMap((p) => p.items) };
}
