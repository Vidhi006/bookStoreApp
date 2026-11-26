import { cache } from 'react';
import { headers } from 'next/headers';
import { bookService } from '@/services/bookService';
import type { BookListResponse } from '@/services/bookService';
import type { BookListQuery } from '@/config/apiEndpoints';
import type { Book } from '@/types';
import { CATALOG_PAGE_SIZE } from '@/config/catalog';
import { getLocalFallbackPage } from '@/utils/catalogFallback';
import {
  parseCatalogUrlState,
  type CatalogUrlState,
} from '@/utils/catalogUrlState';

export interface ServerCatalogData {
  state: CatalogUrlState;
  response: BookListResponse;
}

export interface ServerBookData {
  book: Book | null;
  notFound: boolean;
  error: string | null;
}

function makeSearchString(
  searchParams: Record<string, string | string[] | undefined>
): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) {
      value.forEach((item) => params.append(key, item));
    } else if (value !== undefined) {
      params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export const getServerCatalog = cache(
  async (
    searchParams: Record<string, string | string[] | undefined>
  ): Promise<ServerCatalogData> => {
    const state = parseCatalogUrlState(makeSearchString(searchParams));
    const query: BookListQuery = {
      search: state.filters.searchQuery,
      genre: state.filters.selectedGenre,
      maxPrice: state.filters.maxPrice,
      minRating: state.filters.minRating,
      sort: state.filters.sortBy,
      page: state.page,
      limit: CATALOG_PAGE_SIZE,
    };

    try {
      const result = await bookService.list(query);
      if (Array.isArray(result.data.books) && (result.ok || result.data.fallback)) {
        return { state, response: result.data };
      }

      const error =
        result.data.error || `Catalog request failed (${result.status}).`;
      return {
        state,
        response: getLocalFallbackPage(
          state.filters,
          state.page,
          `${error} Showing built-in sample books.`
        ),
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not load the book catalog.';
      return {
        state,
        response: getLocalFallbackPage(
          state.filters,
          state.page,
          `${message} Showing built-in sample books.`
        ),
      };
    }
  }
);

export const getServerBook = cache(
  async (id: string): Promise<ServerBookData> => {
    try {
      const result = await bookService.getById(id);
      if (result.status === 404) {
        return { book: null, notFound: true, error: null };
      }
      if (!result.ok || !result.data.book) {
        return {
          book: null,
          notFound: false,
          error: result.data.error || `Could not load book ${id}.`,
        };
      }
      return { book: result.data.book, notFound: false, error: null };
    } catch (error) {
      return {
        book: null,
        notFound: false,
        error: error instanceof Error ? error.message : 'Could not load this book.',
      };
    }
  }
);

export async function getPublicSiteOrigin(): Promise<string | null> {
  const configuredOrigin = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configuredOrigin) {
    try {
      return new URL(configuredOrigin).origin;
    } catch {
      return null;
    }
  }

  const requestHeaders = await headers();
  const forwardedHost = requestHeaders.get('x-forwarded-host')?.split(',')[0].trim();
  const host = forwardedHost || requestHeaders.get('host');
  if (!host) return null;

  const forwardedProtocol = requestHeaders.get('x-forwarded-proto')?.split(',')[0].trim();
  const protocol = forwardedProtocol === 'https' ? 'https' : 'http';
  try {
    return new URL(`${protocol}://${host}`).origin;
  } catch {
    return null;
  }
}
