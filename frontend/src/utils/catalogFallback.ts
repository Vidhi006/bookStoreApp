import { INITIAL_BOOKS } from '@/data/initialBooks';
import { CATALOG_PAGE_SIZE } from '@/config/catalog';
import type { BookListResponse } from '@/services/bookService';
import type { FilterState } from '@/types';

export function getLocalFallbackPage(
  filters: FilterState,
  requestedPage: number,
  error = 'The catalog API is unavailable. Showing built-in sample books.'
): BookListResponse {
  const search = filters.searchQuery.trim().toLowerCase();
  let matches = INITIAL_BOOKS.filter((book) => {
    const matchesSearch =
      !search ||
      book.title.toLowerCase().includes(search) ||
      book.author.toLowerCase().includes(search) ||
      book.isbn.toLowerCase().includes(search);
    const matchesGenre =
      filters.selectedGenre === 'All' || book.genre === filters.selectedGenre;
    return (
      matchesSearch &&
      matchesGenre &&
      book.price <= filters.maxPrice &&
      book.rating >= filters.minRating
    );
  });

  if (filters.sortBy === 'price-asc') {
    matches = [...matches].sort((a, b) => a.price - b.price);
  } else if (filters.sortBy === 'price-desc') {
    matches = [...matches].sort((a, b) => b.price - a.price);
  } else if (filters.sortBy === 'rating-desc') {
    matches = [...matches].sort((a, b) => b.rating - a.rating);
  } else if (filters.sortBy === 'newest') {
    matches = [...matches].sort((a, b) => b.publishedYear - a.publishedYear);
  }

  const total = matches.length;
  const totalPages = Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
  const page = Math.min(Math.max(1, requestedPage), totalPages);
  const books = matches.slice(
    (page - 1) * CATALOG_PAGE_SIZE,
    page * CATALOG_PAGE_SIZE
  );

  return {
    books,
    count: books.length,
    total,
    page,
    limit: CATALOG_PAGE_SIZE,
    totalPages,
    fallback: true,
    error,
  };
}
