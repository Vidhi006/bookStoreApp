import { DEFAULT_FILTER_STATE, type FilterState } from '@/types';
import { GENRE_LIST } from '@/data/initialBooks';

export interface CatalogUrlState {
  filters: FilterState;
  page: number;
}

const SORT_OPTIONS: FilterState['sortBy'][] = [
  'none',
  'price-asc',
  'price-desc',
  'rating-desc',
  'newest',
];

const RATING_OPTIONS = [0, 3, 4, 5];
const CATALOG_QUERY_KEYS = [
  'search',
  'genre',
  'maxPrice',
  'minRating',
  'sort',
  'page',
];

export function parseCatalogUrlState(search: string): CatalogUrlState {
  const params = new URLSearchParams(search);
  const rawGenre = params.get('genre');
  const rawSort = params.get('sort');
  const rawMaxPrice = params.get('maxPrice');
  const rawMinRating = params.get('minRating');
  const rawPage = params.get('page');
  const maxPrice = rawMaxPrice === null ? NaN : Number(rawMaxPrice);
  const minRating = rawMinRating === null ? NaN : Number(rawMinRating);
  const parsedPage = rawPage === null ? 1 : Number(rawPage);

  return {
    filters: {
      searchQuery: params.get('search')?.trim() || '',
      selectedGenre:
        GENRE_LIST.find((genre) => genre === rawGenre) ||
        DEFAULT_FILTER_STATE.selectedGenre,
      maxPrice:
        rawMaxPrice !== null &&
        rawMaxPrice.trim() !== '' &&
        Number.isFinite(maxPrice) &&
        maxPrice >= 0 &&
        maxPrice <= DEFAULT_FILTER_STATE.maxPrice
          ? maxPrice
          : DEFAULT_FILTER_STATE.maxPrice,
      minRating:
        rawMinRating !== null &&
        rawMinRating.trim() !== '' &&
        RATING_OPTIONS.includes(minRating)
          ? minRating
          : DEFAULT_FILTER_STATE.minRating,
      sortBy:
        SORT_OPTIONS.find((sort) => sort === rawSort) ||
        DEFAULT_FILTER_STATE.sortBy,
    },
    page:
      rawPage !== null &&
      /^\d+$/.test(rawPage) &&
      Number.isSafeInteger(parsedPage) &&
      parsedPage > 0
        ? parsedPage
        : 1,
  };
}

export function serializeCatalogUrlState(
  filters: FilterState,
  page: number,
  existingSearch = ''
): string {
  const params = new URLSearchParams(existingSearch);
  for (const key of CATALOG_QUERY_KEYS) params.delete(key);

  const search = filters.searchQuery.trim();
  if (search) params.set('search', search);
  if (
    GENRE_LIST.some((genre) => genre === filters.selectedGenre) &&
    filters.selectedGenre !== 'All'
  ) {
    params.set('genre', filters.selectedGenre);
  }
  if (
    Number.isFinite(filters.maxPrice) &&
    filters.maxPrice >= 0 &&
    filters.maxPrice < DEFAULT_FILTER_STATE.maxPrice
  ) {
    params.set('maxPrice', String(filters.maxPrice));
  }
  if (RATING_OPTIONS.includes(filters.minRating) && filters.minRating > 0) {
    params.set('minRating', String(filters.minRating));
  }
  if (SORT_OPTIONS.includes(filters.sortBy) && filters.sortBy !== 'none') {
    params.set('sort', filters.sortBy);
  }

  const safePage = Number.isSafeInteger(page) && page > 0 ? page : 1;
  params.set('page', String(safePage));

  const query = params.toString();
  return query ? `?${query}` : '';
}
