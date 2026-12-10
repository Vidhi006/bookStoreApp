
/**
 * This file contains all API endpoint paths used by the frontend.
 *
 * It only creates API URLs. It does not send API requests.
 * Actual API requests are handled inside service files.
 */

const API_ROOT = '/api';

// These are the types of values we can pass as URL parameters.
type QueryValue = string | number | undefined | null;

/**
 * This function adds query parameters to an API URL.
 * It skips values that are empty or missing.
 */
function withQuery(path: string, params: Record<string, QueryValue>): string {

  // Create a new object to manage URL query parameters.
  const search = new URLSearchParams();

  // Loop through all keys and values.
  for (const [key, value] of Object.entries(params)) {

    // Skip parameters that have no value.
    if (value === undefined || value === null || value === '') continue;

    // Add the parameter to the URL.
    search.set(key, String(value));
  }

  // Convert all parameters into a query string.
  const query = search.toString();

  // Add the query string to the path if parameters exist.
  return query ? `${path}?${query}` : path;
}

// Authentication API endpoints.
const AUTH_ROOT = `${API_ROOT}/auth`;

export const authEndpoints = {
  login: `${AUTH_ROOT}/login`,
  signup: `${AUTH_ROOT}/signup`,
  verifyEmail: `${AUTH_ROOT}/verify-email`,
  resendCode: `${AUTH_ROOT}/resend-code`,
  forgotPassword: `${AUTH_ROOT}/forgot-password`,
  resetPassword: `${AUTH_ROOT}/reset-password`,
  logout: `${AUTH_ROOT}/logout`,

  // Development endpoint for checking email logs.
  inbox: `${AUTH_ROOT}/inbox`,
  oauthStatus: `${AUTH_ROOT}/oauth-status`,

  // Creates the OAuth bridge URL with the next page as a parameter.
  oauthBridge: (next = '/') =>
    withQuery(`${AUTH_ROOT}/oauth-bridge`, { next }),

  // Creates the Google sign-in URL with the next page as a parameter.
  googleSignIn: (next = '/') =>
    withQuery(`${AUTH_ROOT}/social/google`, { next }),

  // Development utility for creating demo accounts.
  seed: `${AUTH_ROOT}/seed`,
} as const;

// User and profile API endpoints.
export const userEndpoints = {
  // Used to read and update the user's profile.
  profile: `${AUTH_ROOT}/profile`,
} as const;

export const notificationEndpoints = {
  list: `${API_ROOT}/notifications`,
} as const;

// Base path for all book-related API endpoints.
const BOOKS_ROOT = `${API_ROOT}/books`;

// Defines the optional parameters supported by the book listing API.
export interface BookListQuery {
  search?: string;
  isbn?: string;
  id?: string;
  genre?: string;
  sort?: string;
  maxPrice?: number;
  minRating?: number;
  page?: number;
  limit?: number;
}

// Book-related API endpoints.
export const bookEndpoints = {

  // Creates the book listing URL with the given filters and pagination.
  list: (params: BookListQuery = {}) =>
    withQuery(BOOKS_ROOT, { ...params }),

  // URL used to create a new book
  create: BOOKS_ROOT,

  // Creates a URL for adding a review to a particular book
  // encodeURIComponent makes the book ID safe to use inside the URL
  review: (bookId: string) =>
    `${BOOKS_ROOT}/${encodeURIComponent(bookId)}/review`,

} as const;

// Order API endpoint.
// The same path supports GET, POST and PATCH requests.
export const orderEndpoints = {
  base: `${API_ROOT}/orders`,
} as const;

// Base path for external catalogue API routes.
const CATALOG_ROOT = `${API_ROOT}/catalog`;

export const catalogEndpoints = {

  // Creates the Gutendex catalogue URL with optional filters.
  gutendex: (params: {
    search?: string;
    languages?: string;
    page?: string | number;
    next?: string;
  } = {}) => {

    const path = withQuery(`${CATALOG_ROOT}/gutendex`, {
      search: params.search,

      // If language is 'all', do not add a language filter.
      languages:
        params.languages && params.languages !== 'all'
          ? params.languages
          : undefined,

      page: params.page,
      next: params.next,
    });

    // If no filters are given, use English as the default language.
    return path === `${CATALOG_ROOT}/gutendex`
      ? `${CATALOG_ROOT}/gutendex?languages=en`
      : path;
  },

  // Creates the Open Library catalogue URL.
  openlibrary: (params: {
    q?: string;
    page?: string | number;
    limit?: string | number;
  } = {}) =>
    withQuery(`${CATALOG_ROOT}/openlibrary`, {
      // Use fiction as the default search text.
      q: params.q?.trim() || 'fiction',
      page: params.page ?? 1,
      limit: params.limit ?? 20,
    }),

  // Creates the Google Books catalogue URL.
  google: (params: {
    q?: string;
    startIndex?: string | number;
    maxResults?: string | number;
  } = {}) =>
    withQuery(`${CATALOG_ROOT}/google`, {
      // Use fiction if no search text is provided.
      q: params.q?.trim() || 'fiction',
      startIndex: params.startIndex ?? 0,
      maxResults: params.maxResults ?? 20,
    }),

} as const;

/**
 * Cart and Wishlist do not have separate API endpoints in this project.
 *
 * Cart data is stored in localStorage.
 * Wishlist data is stored in localStorage and also saved through
 * the user's profile API. Wishlist low-stock alerts are read from
 * the notifications API.
 *
 * We do not create fake API paths for these features.
 */
