import { bookEndpoints } from '@/config/apiEndpoints';
import type { BookListQuery } from '@/config/apiEndpoints';
import { apiRequest, JSON_HEADERS } from '@/services/http';
import type { ApiResult } from '@/services/http';
import type { Book } from '@/types';

export interface BookListResponse {
  books?: Book[];
  count?: number;
  total?: number;
  page?: number;
  limit?: number;
  totalPages?: number;
  error?: string;
  fallback?: boolean;
}

export interface BookResponse {
  book?: Book;
  error?: string;
}

interface PendingBookListRequest {
  controller: AbortController;
  promise: Promise<ApiResult<BookListResponse>>;
  subscribers: number;
  abortTimer: ReturnType<typeof setTimeout> | null;
  settled: boolean;
}

const pendingBookListRequests = new Map<string, PendingBookListRequest>();

function createAbortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

function subscribeToBookListRequest(
  url: string,
  pending: PendingBookListRequest,
  signal?: AbortSignal
): Promise<ApiResult<BookListResponse>> {
  if (signal?.aborted) return Promise.reject(createAbortError());

  if (pending.abortTimer !== null) {
    clearTimeout(pending.abortTimer);
    pending.abortTimer = null;
  }
  pending.subscribers += 1;

  return new Promise((resolve, reject) => {
    let active = true;
    const unsubscribe = () => {
      if (!active) return;
      active = false;
      signal?.removeEventListener('abort', handleAbort);
      pending.subscribers -= 1;

      if (
        pending.subscribers === 0 &&
        !pending.settled &&
        pendingBookListRequests.get(url) === pending
      ) {
        pending.abortTimer = setTimeout(() => {
          pending.abortTimer = null;
          if (pending.subscribers === 0 && !pending.settled) {
            pending.controller.abort();
            if (pendingBookListRequests.get(url) === pending) {
              pendingBookListRequests.delete(url);
            }
          }
        }, 0);
      }
    };
    const handleAbort = () => {
      unsubscribe();
      reject(createAbortError());
    };

    signal?.addEventListener('abort', handleAbort, { once: true });
    if (signal?.aborted) {
      handleAbort();
      return;
    }

    pending.promise.then(
      (result) => {
        if (!active) return;
        unsubscribe();
        resolve(result);
      },
      (error: unknown) => {
        if (!active) return;
        unsubscribe();
        reject(error);
      }
    );
  });
}

export const bookService = {
  /** Catalogue query (`GET /api/books`). */
  list: (
    params: BookListQuery = {},
    signal?: AbortSignal
  ): Promise<ApiResult<BookListResponse>> => {
    const url = bookEndpoints.list(params);
    let pending = pendingBookListRequests.get(url);

    if (!pending || pending.controller.signal.aborted) {
      const controller = new AbortController();
      const promise = apiRequest<BookListResponse>(url, { signal: controller.signal });
      const request: PendingBookListRequest = {
        controller,
        promise,
        subscribers: 0,
        abortTimer: null,
        settled: false,
      };
      void promise.then(
        () => {
          request.settled = true;
          if (pendingBookListRequests.get(url) === request) {
            pendingBookListRequests.delete(url);
          }
        },
        () => {
          request.settled = true;
          if (pendingBookListRequests.get(url) === request) {
            pendingBookListRequests.delete(url);
          }
        }
      );
      pending = request;
      pendingBookListRequests.set(url, request);
    }

    return subscribeToBookListRequest(url, pending, signal);
  },

  /** Load one book by its ID (`GET /api/books?id=...`). */
  getById: (bookId: string, signal?: AbortSignal): Promise<ApiResult<BookResponse>> =>
    apiRequest<BookResponse>(bookEndpoints.list({ id: bookId }), { signal }),

  /** Add a title to the inventory (`POST /api/books`). */
  create: (book: Omit<Book, 'id'>): Promise<ApiResult<BookResponse>> =>
    apiRequest<BookResponse>(bookEndpoints.create, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(book),
    }),

  /** Post a review (`POST /api/books/{id}/review`). */
  addReview: (
    bookId: string,
    rating: number,
    comment: string
  ): Promise<ApiResult<BookResponse>> =>
    apiRequest<BookResponse>(bookEndpoints.review(bookId), {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ rating, comment }),
    }),
};
