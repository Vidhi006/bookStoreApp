
import { DEFAULT_FILTER_STATE, type FilterState } from '@/types';
import { GENRE_LIST } from '@/data/initialBooks';

// This interface defines what we get from the catalogue URL.
// It contains all filter values and the current page number.
export interface CatalogUrlState {
  filters: FilterState;
  page: number;
}

// These are the sorting options allowed in the catalogue URL.
const SORT_OPTIONS: FilterState['sortBy'][] = [
  'none',
  'price-asc',
  'price-desc',
  'rating-desc',
  'newest',
];

// Only these rating values are allowed in the URL.
const RATING_OPTIONS = [0, 3, 4, 5];

// These are the URL parameters managed by the catalogue.
const CATALOG_QUERY_KEYS = [
  'search',
  'genre',
  'maxPrice',
  'minRating',
  'sort',
  'page',
];

// This function reads URL parameters and converts them into filter values.
export function parseCatalogUrlState(search: string): CatalogUrlState {

  // URLSearchParams helps us read values from the URL.
  const params = new URLSearchParams(search);

  // Read each filter value from the URL.
  const rawGenre = params.get('genre');
  const rawSort = params.get('sort');
  const rawMaxPrice = params.get('maxPrice');
  const rawMinRating = params.get('minRating');
  const rawPage = params.get('page');

  // Convert URL values from strings into numbers.
  // If a value is missing, use NaN so it can be validated later.
  const maxPrice = rawMaxPrice === null ? NaN : Number(rawMaxPrice);
  const minRating = rawMinRating === null ? NaN : Number(rawMinRating);
  const parsedPage = rawPage === null ? 1 : Number(rawPage);

  return {
    filters: {

      // Read the search text and remove extra spaces.
      // Use an empty string if search is missing.
      searchQuery: params.get('search')?.trim() || '',

      // Check whether the genre exists in our allowed genre list.
      // If it is invalid, use the default genre.
      selectedGenre:
        GENRE_LIST.find((genre) => genre === rawGenre) ||
        DEFAULT_FILTER_STATE.selectedGenre,

      // Accept only valid price values within the allowed range.
      // Otherwise, use the default maximum price.
      maxPrice:
        rawMaxPrice !== null &&
        rawMaxPrice.trim() !== '' &&
        Number.isFinite(maxPrice) &&
        maxPrice >= 0 &&
        maxPrice <= DEFAULT_FILTER_STATE.maxPrice
          ? maxPrice
          : DEFAULT_FILTER_STATE.maxPrice,

      // Accept only ratings available in our allowed rating list.
      // Otherwise, use the default rating.
      minRating:
        rawMinRating !== null &&
        rawMinRating.trim() !== '' &&
        RATING_OPTIONS.includes(minRating)
          ? minRating
          : DEFAULT_FILTER_STATE.minRating,

      // Check whether the sorting option is valid.
      // If not, use the default sorting option.
      sortBy:
        SORT_OPTIONS.find((sort) => sort === rawSort) ||
        DEFAULT_FILTER_STATE.sortBy,
    },

    // Page must be a positive whole number.
    // If the URL contains an invalid page, start from page 1.
    page:
      rawPage !== null &&
      /^\d+$/.test(rawPage) &&
      Number.isSafeInteger(parsedPage) &&
      parsedPage > 0
        ? parsedPage
        : 1,
  };
}

// This function converts filter values into URL query parameters.
export function serializeCatalogUrlState(
  filters: FilterState,
  page: number,
  existingSearch = ''
): string {

  // Read existing URL parameters so unrelated parameters can be preserved.
  const params = new URLSearchParams(existingSearch);

  // Remove old catalogue parameters before adding updated values.
  for (const key of CATALOG_QUERY_KEYS) params.delete(key);

  // Add search text only if the user has entered something.
  const search = filters.searchQuery.trim();
  if (search) params.set('search', search);

  // Add genre only if it is valid and not the default 'All' option.
  if (
    GENRE_LIST.some((genre) => genre === filters.selectedGenre) &&
    filters.selectedGenre !== 'All'
  ) {
    params.set('genre', filters.selectedGenre);
  }

  // Add maximum price only if it is valid and different from the default.
  if (
    Number.isFinite(filters.maxPrice) &&
    filters.maxPrice >= 0 &&
    filters.maxPrice < DEFAULT_FILTER_STATE.maxPrice
  ) {
    params.set('maxPrice', String(filters.maxPrice));
  }

  // Add minimum rating only if it is valid and greater than zero.
  if (RATING_OPTIONS.includes(filters.minRating) && filters.minRating > 0) {
    params.set('minRating', String(filters.minRating));
  }

  // Add sorting only if it is valid and not the default 'none' option.
  if (SORT_OPTIONS.includes(filters.sortBy) && filters.sortBy !== 'none') {
    params.set('sort', filters.sortBy);
  }

  // Make sure the page number is a valid positive whole number.
  // If not, use page 1.
  const safePage = Number.isSafeInteger(page) && page > 0 ? page : 1;

  // Always add the current page number to the URL.
  params.set('page', String(safePage));

  // Convert all parameters into a URL query string.
  const query = params.toString();

  // Return the query string with '?'.
  // If there are no parameters, return an empty string.
  return query ? `?${query}` : '';
}
