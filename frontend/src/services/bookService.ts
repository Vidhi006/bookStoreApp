
import { bookEndpoints } from '@/config/apiEndpoints';
import type { BookListQuery } from '@/config/apiEndpoints';
import { apiRequest, JSON_HEADERS } from '@/services/http';
import type { ApiResult } from '@/services/http';
import type { Book } from '@/types';

// Defines the structure of the response received when books are fetched.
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

// Defines the response received for a single book.
export interface BookResponse {
  book?: Book;
  error?: string;
}

// Stores information about an API request that is already running.
interface PendingBookListRequest {
  controller: AbortController;
  promise: Promise<ApiResult<BookListResponse>>;
  subscribers: number;
  abortTimer: ReturnType<typeof setTimeout> | null;
  settled: boolean;
}

// Stores ongoing book list requests using their URL as the key.
// This helps avoid sending the same request multiple times.
const pendingBookListRequests = new Map<string, PendingBookListRequest>();

// Creates an error when an API request is cancelled.
function createAbortError(): Error {
  const error = new Error('The operation was aborted.');
  error.name = 'AbortError';
  return error;
}

// Allows multiple components to use the same ongoing book list request.
function subscribeToBookListRequest(
  url: string,
  pending: PendingBookListRequest,
  signal?: AbortSignal
): Promise<ApiResult<BookListResponse>> {

  // Stop immediately if the request is already cancelled.
  if (signal?.aborted) return Promise.reject(createAbortError());

  // Cancel the pending abort timer because a new subscriber has joined.
  if (pending.abortTimer !== null) {
    clearTimeout(pending.abortTimer);
    pending.abortTimer = null;
  }

  // Increase the number of components using this request.
  pending.subscribers += 1;

  return new Promise((resolve, reject) => {
    let active = true;

    // Remove this subscriber when it finishes or gets cancelled.
    const unsubscribe = () => {
      if (!active) return;
      active = false;

      signal?.removeEventListener('abort', handleAbort);
      pending.subscribers -= 1;

      // If nobody is using this request, schedule its cancellation.
      if (
        pending.subscribers === 0 &&
        !pending.settled &&
        pendingBookListRequests.get(url) === pending
      ) {
        pending.abortTimer = setTimeout(() => {
          pending.abortTimer = null;

          // Cancel the request only if nobody has subscribed again.
          if (pending.subscribers === 0 && !pending.settled) {
            pending.controller.abort();

            // Remove the cancelled request from the map.
            if (pendingBookListRequests.get(url) === pending) {
              pendingBookListRequests.delete(url);
            }
          }
        }, 0);
      }
    };

    // Handle cancellation for this subscriber.
    const handleAbort = () => {
      unsubscribe();
      reject(createAbortError());
    };

    // Listen for cancellation of the current request.
    signal?.addEventListener('abort', handleAbort, { once: true });

    if (signal?.aborted) {
      handleAbort();
      return;
    }

    // Wait for the shared API request to finish.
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

// Contains all book-related API operations.
export const bookService = {

  // Fetches books using search, filters and pagination.
  list: (
    params: BookListQuery = {},
    signal?: AbortSignal
  ): Promise<ApiResult<BookListResponse>> => {

    // Create the API URL using the current filter values.
    const url = bookEndpoints.list(params);

    // Check whether the same API request is already running.
    let pending = pendingBookListRequests.get(url);

    // Create a new request if no matching request is available.
    if (!pending || pending.controller.signal.aborted) {

      // Create a controller to cancel this API request if needed.
      const controller = new AbortController();

      // Send the API request using the shared HTTP function.
      const promise = apiRequest<BookListResponse>(url, { signal: controller.signal });

      // Store the request details.
      const request: PendingBookListRequest = {
        controller,
        promise,
        subscribers: 0,
        abortTimer: null,
        settled: false,
      };

      // Mark the request as finished when it succeeds or fails.
      void promise.then(
        () => {
          request.settled = true;

          // Remove the request from the map after completion.
          if (pendingBookListRequests.get(url) === request) {
            pendingBookListRequests.delete(url);
          }
        },
        () => {
          request.settled = true;

          // Also remove the request if it fails.
          if (pendingBookListRequests.get(url) === request) {
            pendingBookListRequests.delete(url);
          }
        }
      );

      // Save the new request in the map.
      pending = request;
      pendingBookListRequests.set(url, request);
    }

    // Subscribe to the existing or newly created request.
    return subscribeToBookListRequest(url, pending, signal);
  },

  // Fetches one book using its ID.
  getById: (bookId: string, signal?: AbortSignal): Promise<ApiResult<BookResponse>> =>
    apiRequest<BookResponse>(bookEndpoints.list({ id: bookId }), { signal }),

  // Creates a new book in the inventory using a POST request.
  create: (book: Omit<Book, 'id'>): Promise<ApiResult<BookResponse>> =>
    apiRequest<BookResponse>(bookEndpoints.create, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(book),
    }),

  // Sends a new review for a particular book using a POST request.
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
