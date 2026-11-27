'use client';

import React, { createContext, useContext, useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { Address, Book, CartItem, DEFAULT_FILTER_STATE, Order, FilterState, User } from '@/types';
import { message } from 'antd';
import { authService } from '@/services/authService';
import { bookService } from '@/services/bookService';
import type { BookListResponse } from '@/services/bookService';
import { orderService } from '@/services/orderService';
import { userService } from '@/services/userService';
import { cartService } from '@/services/cartService';
import { wishlistService } from '@/services/wishlistService';
import { CATALOG_PAGE_SIZE } from '@/config/catalog';
import { bookEndpoints } from '@/config/apiEndpoints';
import {
  parseCatalogUrlState,
  serializeCatalogUrlState,
  type CatalogUrlState,
} from '@/utils/catalogUrlState';
import { getLocalFallbackPage } from '@/utils/catalogFallback';
import {
  logCatalogueRequest,
  type CatalogueRequestOutcome,
} from '@/utils/devDebug';

export type AuthModalTab = 'login' | 'signup' | 'verify' | 'forgot' | 'reset';

export { CATALOG_PAGE_SIZE } from '@/config/catalog';

const CATALOG_PAGE_CACHE_TTL = 15_000;
const MAX_CACHED_CATALOG_PAGES = 20;

function mergeBooks(current: Book[], incoming: Book[]): Book[] {
  const booksById = new Map<string, Book>();
  for (const book of current) booksById.set(book.id, book);
  for (const book of incoming) booksById.set(book.id, book);
  return Array.from(booksById.values());
}

function writeCatalogBrowserUrl(
  filters: FilterState,
  page: number,
  mode: 'push' | 'replace'
): void {
  if (typeof window === 'undefined' || window.location.pathname !== '/') return;

  const search = serializeCatalogUrlState(filters, page, window.location.search);
  const nextUrl = `/${search}${window.location.hash}`;
  const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (nextUrl === currentUrl) return;

  if (mode === 'push') {
    window.history.pushState(window.history.state, '', nextUrl);
  } else {
    window.history.replaceState(window.history.state, '', nextUrl);
  }
}

interface BookStoreContextType {
  // Books Catalog & Indexing
  books: Book[];
  isbnMap: Map<string, Book>;
  cacheBook: (book: Book) => void;
  ensureBookLoaded: (bookId: string) => Promise<Book | null>;
  ensureBooksLoaded: (bookIds: string[]) => Promise<void>;
  addBook: (newBook: Omit<Book, 'id'>) => Promise<void>;
  selectedBook: Book | null;
  setSelectedBook: (book: Book | null) => void;

  // Cart & Stack (Undo)
  cart: CartItem[];
  addToCart: (book: Book, quantity?: number) => void;
  updateCartQuantity: (bookId: string, quantity: number) => void;
  removeFromCart: (bookId: string) => void;
  undoRemove: () => void;
  canUndo: boolean;
  clearCart: () => void;
  cartTotal: number;
  cartCount: number;

  // Wishlist
  wishlist: Set<string>;
  toggleWishlist: (bookId: string) => void;
  isInWishlist: (bookId: string) => boolean;
  addReview: (bookId: string, rating: number, comment: string) => Promise<boolean>;
  updateProfile: (updates: {
    name?: string;
    mobile?: string;
    addresses?: Address[];
    wishlist?: string[];
  }) => Promise<boolean>;
  saveAddress: (address: Address) => Promise<boolean>;
  deleteAddress: (addressId: string) => Promise<boolean>;

  // Orders Queue
  orders: Order[];
  placeOrder: (customer: { name: string; email: string; address: string; mobile?: string }) => Promise<Order | null>;
  updateOrderStatus: (orderId: string, status: Order['status']) => Promise<void>;
  catalogLoading: boolean;
  catalogError: string | null;
  retryCatalog: () => void;

  // Filter & Search
  filters: FilterState;
  setFilters: React.Dispatch<React.SetStateAction<FilterState>>;
  catalogPageBooks: Book[];
  catalogTotal: number;
  catalogPage: number;
  catalogPageSize: number;
  setCatalogPage: React.Dispatch<React.SetStateAction<number>>;
  catalogTotalPages: number;
  initializeCatalogFromServer: (
    state: CatalogUrlState,
    response: BookListResponse
  ) => void;

  // Navigation & Drawers
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  isWishlistOpen: boolean;
  setIsWishlistOpen: (open: boolean) => void;
  isCheckoutOpen: boolean;
  setIsCheckoutOpen: (open: boolean) => void;
  activeView: 'store' | 'public-archive' | 'admin';
  setActiveView: (view: 'store' | 'public-archive' | 'admin') => void;
  navigateToDashboard: () => void;

  // Authentication State & Actions
  authReady: boolean;
  user: User | null;
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  authModalTab: AuthModalTab;
  setAuthModalTab: (tab: AuthModalTab) => void;
  pendingVerificationEmail: string;
  setPendingVerificationEmail: (email: string) => void;
  latestDispatchedCode: string | null;
  setLatestDispatchedCode: (code: string | null) => void;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string; requireVerification?: boolean }>;
  signup: (name: string, email: string, password: string, mobile?: string) => Promise<{ success: boolean; error?: string; code?: string; emailSent?: boolean }>;
  verifyEmail: (email: string, code: string) => Promise<{ success: boolean; error?: string }>;
  forgotPassword: (email: string) => Promise<{ success: boolean; error?: string; code?: string }>;
  resetPassword: (email: string, code: string, newPass: string) => Promise<{ success: boolean; error?: string }>;
  resendVerificationCode: (email: string) => Promise<{ success: boolean; error?: string; code?: string }>;
  logout: () => Promise<void>;
}

const BookStoreContext = createContext<BookStoreContextType | undefined>(undefined);

export const BookStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  // The shared collection is a cache of books loaded by page or on demand.
  const [books, setBooks] = useState<Book[]>([]);
  const booksRef = useRef<Book[]>([]);
  const bookRequests = useRef(new Map<string, Promise<Book | null>>());
  const [catalogPageBooks, setCatalogPageBooks] = useState<Book[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogPage, setCatalogPageState] = useState(1);
  const catalogPageRef = useRef(1);
  const [catalogTotalPages, setCatalogTotalPages] = useState(1);
  const catalogTotalPagesRef = useRef(1);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [catalogRetryVersion, setCatalogRetryVersion] = useState(0);
  const catalogPageCache = useRef(
    new Map<string, { response: BookListResponse; cachedAt: number }>()
  );
  const catalogRequestSequence = useRef(0);
  const activeCatalogRequest = useRef<AbortController | null>(null);
  const hasCatalogResult = useRef(false);
  const catalogUsesFallback = useRef(false);
  const [selectedBook, setSelectedBook] = useState<Book | null>(null);

  // 2. Hash Map Index for ISBN Fast Lookup
  const isbnMap = useMemo(() => {
    const map = new Map<string, Book>();
    books.forEach((book) => {
      map.set(book.isbn, book);
    });
    return map;
  }, [books]);

  // 3. Cart State & Stack for Undo
  const [cart, setCart] = useState<CartItem[]>([]);
  const [undoStack, setUndoStack] = useState<CartItem[][]>([]);

  // 4. Wishlist State
  const [wishlist, setWishlist] = useState<Set<string>>(new Set());

  // Tracks which signed-in user the cart/wishlist in memory belongs to.
  const [cartOwnerId, setCartOwnerId] = useState<string | null>(null);

  // 5. Orders Queue
  const [orders, setOrders] = useState<Order[]>([]);

  // 6. Navigation Drawers & View
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [isWishlistOpen, setIsWishlistOpen] = useState(false);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [activeView, setActiveView] = useState<'store' | 'public-archive' | 'admin'>('store');

  // 7. Search & Filters State
  const [filters, setFilterState] = useState<FilterState>(DEFAULT_FILTER_STATE);
  const filtersRef = useRef(filters);
  const [catalogUrlReady, setCatalogUrlReady] = useState(false);
  const setFilters = useCallback<React.Dispatch<React.SetStateAction<FilterState>>>((next) => {
    const previous = filtersRef.current;
    const updated = typeof next === 'function' ? next(previous) : next;
    const resetPage = catalogPageRef.current !== 1;
    const changed =
      previous.searchQuery !== updated.searchQuery ||
      previous.selectedGenre !== updated.selectedGenre ||
      previous.maxPrice !== updated.maxPrice ||
      previous.minRating !== updated.minRating ||
      previous.sortBy !== updated.sortBy;

    if (changed || resetPage) {
      activeCatalogRequest.current?.abort();
      catalogRequestSequence.current += 1;
    }

    if (changed || resetPage) {
      setCatalogPageBooks([]);
      setCatalogLoading(true);
      setCatalogError(null);
    }

    if (changed) {
      filtersRef.current = updated;
      setFilterState(updated);
      setCatalogTotal(0);
      setCatalogTotalPages(1);
      catalogTotalPagesRef.current = 1;
    }
    catalogPageRef.current = 1;
    setCatalogPageState(1);
    if (changed || resetPage) {
      writeCatalogBrowserUrl(updated, 1, 'push');
    }
  }, []);

  const setCatalogPage = useCallback<React.Dispatch<React.SetStateAction<number>>>((next) => {
    const requested =
      typeof next === 'function' ? next(catalogPageRef.current) : next;
    const normalized = Number.isFinite(requested) ? Math.floor(requested) : 1;
    const updated = Math.min(
      Math.max(1, normalized),
      Math.max(1, catalogTotalPagesRef.current)
    );
    if (updated === catalogPageRef.current) return;
    catalogPageRef.current = updated;
    activeCatalogRequest.current?.abort();
    catalogRequestSequence.current += 1;
    setCatalogPageState(updated);
    setCatalogPageBooks([]);
    setCatalogLoading(true);
    setCatalogError(null);
    writeCatalogBrowserUrl(filtersRef.current, updated, 'push');
  }, []);

  const cacheBooks = useCallback((incoming: Book[]) => {
    const merged = mergeBooks(booksRef.current, incoming);
    booksRef.current = merged;
    setBooks(merged);
  }, []);

  const cacheBook = useCallback((book: Book) => {
    cacheBooks([book]);
  }, [cacheBooks]);

  const ensureBookLoaded = useCallback((bookId: string): Promise<Book | null> => {
    const cached = booksRef.current.find((book) => book.id === bookId);
    if (cached) return Promise.resolve(cached);

    const pending = bookRequests.current.get(bookId);
    if (pending) return pending;

    const request = bookService.getById(bookId).then(({ ok, status, data }) => {
      if (status === 404) return null;
      if (!ok || !data.book) {
        throw new Error(data.error || `Could not load book ${bookId}.`);
      }
      cacheBooks([data.book]);
      return data.book;
    }).finally(() => {
      bookRequests.current.delete(bookId);
    });

    bookRequests.current.set(bookId, request);
    return request;
  }, [cacheBooks]);

  const ensureBooksLoaded = useCallback(async (bookIds: string[]) => {
    const uniqueIds = Array.from(new Set(bookIds));
    for (let index = 0; index < uniqueIds.length; index += CATALOG_PAGE_SIZE) {
      await Promise.all(
        uniqueIds
          .slice(index, index + CATALOG_PAGE_SIZE)
          .map(ensureBookLoaded)
      );
    }
  }, [ensureBookLoaded]);

  const retryCatalog = useCallback(() => {
    catalogPageCache.current.clear();
    setCatalogRetryVersion((version) => version + 1);
  }, []);

  const syncCatalogStateFromUrl = useCallback((search: string) => {
    const state = parseCatalogUrlState(search);
    const previous = filtersRef.current;
    const filtersChanged =
      previous.searchQuery !== state.filters.searchQuery ||
      previous.selectedGenre !== state.filters.selectedGenre ||
      previous.maxPrice !== state.filters.maxPrice ||
      previous.minRating !== state.filters.minRating ||
      previous.sortBy !== state.filters.sortBy;
    const pageChanged = catalogPageRef.current !== state.page;

    if (filtersChanged || pageChanged) {
      activeCatalogRequest.current?.abort();
      catalogRequestSequence.current += 1;
      filtersRef.current = state.filters;
      catalogPageRef.current = state.page;
      setFilterState(state.filters);
      setCatalogPageState(state.page);
      setCatalogPageBooks([]);
      setCatalogLoading(true);
      setCatalogError(null);

      if (filtersChanged) {
        setCatalogTotal(0);
        setCatalogTotalPages(1);
        catalogTotalPagesRef.current = 1;
      }
    }

    writeCatalogBrowserUrl(state.filters, state.page, 'replace');
  }, []);

  useEffect(() => {
    if (window.location.pathname === '/') {
      syncCatalogStateFromUrl(window.location.search);
    }
    setCatalogUrlReady(true);

    const handlePopState = () => {
      if (window.location.pathname === '/') {
        syncCatalogStateFromUrl(window.location.search);
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [syncCatalogStateFromUrl]);

  useEffect(() => {
    if (catalogUrlReady && pathname === '/') {
      syncCatalogStateFromUrl(window.location.search);
    }
  }, [catalogUrlReady, pathname, syncCatalogStateFromUrl]);

  const catalogQuery = useMemo(
    () => ({
      search: filters.searchQuery.trim(),
      genre: filters.selectedGenre,
      maxPrice: filters.maxPrice,
      minRating: filters.minRating,
      sort: filters.sortBy,
      page: catalogPage,
      limit: CATALOG_PAGE_SIZE,
    }),
    [
      filters.searchQuery,
      filters.selectedGenre,
      filters.maxPrice,
      filters.minRating,
      filters.sortBy,
      catalogPage,
    ]
  );
  const catalogQueryKey = JSON.stringify(catalogQuery);

  const initializeCatalogFromServer = useCallback(
    (state: CatalogUrlState, response: BookListResponse) => {
      if (!Array.isArray(response.books)) {
        throw new Error('The server catalog response did not contain a books array.');
      }

      const pageBooks = response.books;
      const total =
        typeof response.total === 'number' &&
        Number.isFinite(response.total) &&
        response.total >= 0
          ? response.total
          : pageBooks.length;
      const responseTotalPages =
        typeof response.totalPages === 'number' &&
        Number.isFinite(response.totalPages) &&
        response.totalPages > 0
          ? Math.floor(response.totalPages)
          : Math.ceil(total / CATALOG_PAGE_SIZE);
      const totalPages = Math.max(1, responseTotalPages);
      const responsePage =
        typeof response.page === 'number' && Number.isFinite(response.page)
          ? Math.floor(response.page)
          : state.page;
      const page = Math.min(Math.max(1, responsePage), totalPages);
      const query = {
        search: state.filters.searchQuery.trim(),
        genre: state.filters.selectedGenre,
        maxPrice: state.filters.maxPrice,
        minRating: state.filters.minRating,
        sort: state.filters.sortBy,
        page: state.page,
        limit: CATALOG_PAGE_SIZE,
      };
      const responseKeys = new Set([
        JSON.stringify(query),
        JSON.stringify({ ...query, page }),
      ]);

      activeCatalogRequest.current?.abort();
      catalogRequestSequence.current += 1;
      filtersRef.current = state.filters;
      catalogPageRef.current = page;
      catalogTotalPagesRef.current = totalPages;
      setFilterState(state.filters);
      setCatalogPageState(page);
      setCatalogPageBooks(pageBooks);
      setCatalogTotal(total);
      setCatalogTotalPages(totalPages);
      setCatalogLoading(false);
      setCatalogError(
        response.fallback
          ? response.error || 'The catalog is using fallback data.'
          : null
      );
      catalogUsesFallback.current = Boolean(response.fallback);
      hasCatalogResult.current = true;
      cacheBooks(pageBooks);

      responseKeys.forEach((key) => {
        if (catalogPageCache.current.size >= MAX_CACHED_CATALOG_PAGES) {
          const oldestKey = catalogPageCache.current.keys().next().value;
          if (oldestKey) catalogPageCache.current.delete(oldestKey);
        }
        catalogPageCache.current.set(key, {
          response,
          cachedAt: Date.now(),
        });
      });

      if (page !== state.page) {
        writeCatalogBrowserUrl(state.filters, page, 'replace');
      }
    },
    [cacheBooks]
  );

  const applyCatalogPage = useCallback((response: BookListResponse, fallback = false) => {
    if (!Array.isArray(response.books)) {
      throw new Error('The catalog response did not contain a books array.');
    }

    const pageBooks = response.books;
    const total =
      typeof response.total === 'number' &&
      Number.isFinite(response.total) &&
      response.total >= 0
        ? response.total
        : pageBooks.length;
    const responseTotalPages =
      typeof response.totalPages === 'number' &&
      Number.isFinite(response.totalPages) &&
      response.totalPages > 0
        ? Math.floor(response.totalPages)
        : Math.ceil(total / CATALOG_PAGE_SIZE);
    const totalPages =
      Math.max(1, responseTotalPages);
    const responsePage =
      typeof response.page === 'number' && Number.isFinite(response.page)
        ? Math.floor(response.page)
        : catalogPage;
    const page = Math.min(Math.max(1, responsePage), totalPages);

    setCatalogPageBooks(pageBooks);
    setCatalogTotal(total);
    setCatalogTotalPages(totalPages);
    catalogTotalPagesRef.current = totalPages;
    if (page !== catalogPage) {
      catalogPageRef.current = page;
      setCatalogPageState(page);
      writeCatalogBrowserUrl(filtersRef.current, page, 'replace');
    }
    catalogUsesFallback.current = fallback;
    hasCatalogResult.current = true;
    cacheBooks(pageBooks);
  }, [cacheBooks, catalogPage]);

  useEffect(() => {
    if (!catalogUrlReady) return;

    const controller = new AbortController();
    activeCatalogRequest.current = controller;
    const requestId = ++catalogRequestSequence.current;
    const fallbackFilters: FilterState = {
      searchQuery: catalogQuery.search,
      selectedGenre: catalogQuery.genre,
      maxPrice: catalogQuery.maxPrice,
      minRating: catalogQuery.minRating,
      sortBy: catalogQuery.sort,
    };
    if (pathname !== '/') {
      setCatalogLoading(false);
      return () => {
        controller.abort();
        if (activeCatalogRequest.current === controller) activeCatalogRequest.current = null;
      };
    }

    const cached = catalogPageCache.current.get(catalogQueryKey);

    if (cached && Date.now() - cached.cachedAt < CATALOG_PAGE_CACHE_TTL) {
      const isFallback = Boolean(cached.response.fallback);
      applyCatalogPage(cached.response, isFallback);
      setCatalogError(
        isFallback
          ? cached.response.error || 'The catalog is using fallback data.'
          : null
      );
      setCatalogLoading(false);
      return () => {
        controller.abort();
        if (activeCatalogRequest.current === controller) activeCatalogRequest.current = null;
      };
    }
    if (cached) catalogPageCache.current.delete(catalogQueryKey);

    setCatalogLoading(true);
    setCatalogError(null);

    const loadPage = async () => {
      const startedAt = performance.now();
      const requestUrl = bookEndpoints.list(catalogQuery);
      let status: number | null = null;
      let outcome: CatalogueRequestOutcome = 'failed';

      try {
        const result = await bookService.list(catalogQuery, controller.signal);
        status = result.status;
        if (controller.signal.aborted) {
          outcome = 'cancelled';
          return;
        }
        if (requestId !== catalogRequestSequence.current) {
          outcome = 'superseded';
          return;
        }

        if (result.data.fallback && Array.isArray(result.data.books)) {
          outcome = 'fallback';
          applyCatalogPage(result.data, true);
          setCatalogError(result.data.error || 'The catalog is using fallback data.');
          return;
        }
        if (!result.ok) {
          throw new Error(result.data.error || `Catalog request failed (${result.status}).`);
        }
        outcome = 'success';
        applyCatalogPage(result.data);

        const responsePage =
          typeof result.data.page === 'number' &&
          Number.isFinite(result.data.page)
            ? Math.floor(result.data.page)
            : catalogQuery.page;
        const responseKeys = new Set([
          catalogQueryKey,
          JSON.stringify({ ...catalogQuery, page: responsePage }),
        ]);
        Array.from(responseKeys).forEach((responseKey) => {
          if (catalogPageCache.current.has(responseKey)) {
            catalogPageCache.current.delete(responseKey);
          }
          if (catalogPageCache.current.size >= MAX_CACHED_CATALOG_PAGES) {
            const oldestKey = catalogPageCache.current.keys().next().value;
            if (oldestKey) catalogPageCache.current.delete(oldestKey);
          }
          catalogPageCache.current.set(responseKey, {
            response: result.data,
            cachedAt: Date.now(),
          });
        });
      } catch (error) {
        if (controller.signal.aborted) {
          outcome = 'cancelled';
          return;
        }
        if (requestId !== catalogRequestSequence.current) {
          outcome = 'superseded';
          return;
        }
        outcome = 'failed';

        const messageText =
          error instanceof Error ? error.message : 'Could not load the book catalog.';
        if (!hasCatalogResult.current || catalogUsesFallback.current) {
          const fallback = getLocalFallbackPage(fallbackFilters, catalogPage);
          applyCatalogPage(fallback, true);
          setCatalogError(`${messageText} Showing built-in sample books.`);
        } else {
          setCatalogError(messageText);
        }
      } finally {
        logCatalogueRequest(requestId, requestUrl, startedAt, status, outcome);
        if (!controller.signal.aborted && requestId === catalogRequestSequence.current) {
          setCatalogLoading(false);
        }
      }
    };

    void loadPage();
    return () => {
      controller.abort();
      if (activeCatalogRequest.current === controller) activeCatalogRequest.current = null;
    };
  }, [
    applyCatalogPage,
    catalogPage,
    catalogQuery,
    catalogQueryKey,
    catalogRetryVersion,
    catalogUrlReady,
    pathname,
  ]);

  // 8. Auth State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>('login');
  const [pendingVerificationEmail, setPendingVerificationEmail] = useState('');
  const [latestDispatchedCode, setLatestDispatchedCode] = useState<string | null>(null);

  // Load persisted client state and orders.
  useEffect(() => {
    const controller = new AbortController();

    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem('bookhaven_auth_user');
        localStorage.removeItem('bookhaven_jwt_token');
      } catch {
        // ignore
      }
    }

    const loadAuthenticatedUser = async () => {
      try {
        const { status, ok, data } = await userService.getProfile();
        if (status === 401) return;
        if (!ok) throw new Error('Could not restore the authenticated session.');
        setUser(data.user as User);
      } catch (error) {
        console.error('[auth session]', error);
      } finally {
        setAuthReady(true);
      }
    };

    const loadOrders = async () => {
      try {
        const ordersResult = await orderService.list(controller.signal);
        if (controller.signal.aborted || !ordersResult.ok) return;
        if (Array.isArray(ordersResult.data.orders)) setOrders(ordersResult.data.orders);
      } catch (error) {
        if (!controller.signal.aborted) console.error('[orders load]', error);
      }
    };

    void loadAuthenticatedUser();
    void loadOrders();

    return () => controller.abort();
  }, []);

  // Load only the signed-in user's cart/wishlist. Signed-out visitors see an empty cart.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (!user) {
      setCart([]);
      setWishlist(new Set());
      setUndoStack([]);
      setCartOwnerId(null);
      return;
    }

    try {
      setCart(cartService.load(user.id));
      const nextWishlist = new Set<string>(wishlistService.loadLocal(user.id));
      for (const id of user.wishlist || []) nextWishlist.add(id);
      setWishlist(nextWishlist);
    } catch {
      setCart([]);
      setWishlist(new Set(user.wishlist || []));
    }

    setCartOwnerId(user.id);
  }, [user]);

  // Persist each user's cart/wishlist under their own key once it has been loaded.
  useEffect(() => {
    if (typeof window === 'undefined' || !user || cartOwnerId !== user.id) return;
    cartService.save(user.id, cart);
  }, [cart, user, cartOwnerId]);

  useEffect(() => {
    if (typeof window === 'undefined' || !user || cartOwnerId !== user.id) return;
    wishlistService.saveLocal(user.id, Array.from(wishlist));
  }, [wishlist, user, cartOwnerId]);

  useEffect(() => {
    const catalogBookIds = cart
      .filter(({ book }) => !/^(gutendex-|ol-|google-)/.test(book.id))
      .map((item) => item.book.id);
    if (catalogBookIds.length === 0) return;
    let active = true;
    void ensureBooksLoaded(catalogBookIds).catch((error) => {
      if (active) console.error('[cart book refresh]', error);
    });
    return () => {
      active = false;
    };
  }, [cart, ensureBooksLoaded]);

  // Refresh saved cart lines from the live catalogue so prices/stock that were
  // changed in the database (e.g. the USD -> INR conversion) are reflected in
  // carts that were persisted in the browser before the change.
  useEffect(() => {
    if (!books.length || !cart.length) return;
    setCart((previous) => {
      let changed = false;
      const next = previous.map((item) => {
        const live = isbnMap.get(item.book.isbn);
        if (!live) return item;
        if (live.price === item.book.price && live.stock === item.book.stock) return item;
        changed = true;
        return {
          ...item,
          book: {
            ...item.book,
            price: live.price,
            originalPrice: live.originalPrice,
            stock: live.stock,
          },
        };
      });
      return changed ? next : previous;
    });
  }, [books, isbnMap, cart]);

  /* eslint-disable react-hooks/exhaustive-deps */
  const persistProfile = async (updates: {
    name?: string;
    mobile?: string;
    addresses?: Address[];
    wishlist?: string[];
  }): Promise<boolean> => {
    try {
      const { ok, data } = await userService.updateProfile(updates);
      if (!ok) {
        message.error(data.error || 'Could not update your profile.');
        return false;
      }
      setUser(data.user as User);
      return true;
    } catch {
      message.error('Network error while updating your profile.');
      return false;
    }
  };

  const updateProfile = async (updates: {
    name?: string;
    mobile?: string;
    addresses?: Address[];
    wishlist?: string[];
  }) => {
    if (!user) {
      setAuthModalTab('login');
      setIsAuthModalOpen(true);
      message.warning('Please sign in to update your profile.');
      return false;
    }
    const ok = await persistProfile(updates);
    if (ok) message.success('Profile updated successfully.');
    return ok;
  };

  const saveAddress = async (address: Address) => {
    if (!user) {
      setAuthModalTab('login');
      setIsAuthModalOpen(true);
      message.warning('Please sign in to save an address.');
      return false;
    }
    const current = user.addresses || [];
    const exists = current.some((item) => item.id === address.id);
    const addresses = exists
      ? current.map((item) => (item.id === address.id ? address : item))
      : [...current, address];
    return updateProfile({ addresses });
  };

  const deleteAddress = async (addressId: string) => {
    if (!user) return false;
    const addresses = (user.addresses || []).filter((item) => item.id !== addressId);
    return updateProfile({ addresses });
  };

  // Cart Total
  const cartTotal = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.book.price * item.quantity, 0);
  }, [cart]);

  // Total Quantity in Cart
  const cartCount = useMemo(() => {
    return cart.reduce((acc, item) => acc + item.quantity, 0);
  }, [cart]);

  // Add Book Action — persist in SQLite via API
  const addBook = async (newBookData: Omit<Book, 'id'>) => {
    try {
      const { ok, data } = await bookService.create(newBookData);
      const created = data.book;
      if (!ok || !created) {
        message.error(data.error || 'Could not save book to the database.');
        return;
      }
      cacheBooks([created]);
      retryCatalog();
      message.success(`"${created.title}" saved to inventory.`);
    } catch {
      message.error('Network error while saving book.');
    }
  };

  // Add to Cart - Enforces user authentication and email verification!
  const addToCart = (book: Book, requestedQuantity = 1) => {
    if (!user) {
      setAuthModalTab('login');
      setIsAuthModalOpen(true);
      message.warning('Please sign in to add items to your cart.');
      return;
    }

    if (!user.isEmailVerified) {
      setPendingVerificationEmail(user.email);
      setAuthModalTab('verify');
      setIsAuthModalOpen(true);
      message.warning('Please verify your email to unlock purchases.');
      return;
    }

    if (book.stock <= 0) {
      message.warning(`"${book.title}" is out of stock.`);
      return;
    }

    const quantityToAdd = Math.max(1, Math.floor(requestedQuantity));
    const existing = cart.find((item) => item.book.id === book.id);

    if (existing) {
      if (existing.quantity >= book.stock) {
        message.warning(`Only ${book.stock} copies in stock.`);
        return;
      }
      const nextQuantity = Math.min(existing.quantity + quantityToAdd, book.stock);
      setCart((prev) =>
        prev.map((item) =>
          item.book.id === book.id ? { ...item, quantity: nextQuantity } : item
        )
      );
      message.success(`Updated quantity for "${book.title}".`);
      return;
    }

    const initialQuantity = Math.min(quantityToAdd, book.stock);
    setCart((prev) => [...prev, { book, quantity: initialQuantity }]);
    message.success(`Added "${book.title}" to cart.`);
  };

  // Update Cart Quantity
  const updateCartQuantity = (bookId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(bookId);
      return;
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.book.id === bookId) {
          if (quantity > item.book.stock) {
            message.warning(`Maximum available stock is ${item.book.stock}`);
            return { ...item, quantity: item.book.stock };
          }
          return { ...item, quantity };
        }
        return item;
      })
    );
  };

  // Remove from Cart
  const removeFromCart = (bookId: string) => {
    setUndoStack((prevStack) => [...prevStack, cart]);
    setCart((prev) => prev.filter((item) => item.book.id !== bookId));
    message.info('Item removed. You can click Undo to restore it.');
  };

  // Undo Remove from Cart
  const undoRemove = () => {
    if (undoStack.length === 0) {
      message.info('Nothing to undo.');
      return;
    }
    const previousSnapshot = undoStack[undoStack.length - 1];
    setCart(previousSnapshot);
    setUndoStack((prevStack) => prevStack.slice(0, -1));
    message.success('Restored previous item to cart.');
  };

  const clearCart = () => {
    setCart([]);
  };

  // Wishlist toggle
  const toggleWishlist = (bookId: string) => {
    if (!user) {
      setAuthModalTab('login');
      setIsAuthModalOpen(true);
      message.warning('Please log in to use your wishlist.');
      return;
    }

    // Keep side effects out of the state updater: React Strict Mode invokes
    // updaters twice in development, which would duplicate the toast and the
    // profile save request.
    const nextSet = new Set(wishlist);
    if (nextSet.has(bookId)) {
      nextSet.delete(bookId);
      message.info('Removed from wishlist');
    } else {
      nextSet.add(bookId);
      message.success('Added to wishlist');
    }

    setWishlist(nextSet);
    void persistProfile({ wishlist: Array.from(nextSet) });
  };

  const isInWishlist = (bookId: string) => wishlist.has(bookId);

  const addReview = async (bookId: string, rating: number, comment: string) => {
    if (!user) {
      setAuthModalTab('login');
      setIsAuthModalOpen(true);
      message.warning('Please sign in to write a review.');
      return false;
    }
    try {
      const { ok, data } = await bookService.addReview(bookId, rating, comment);
      const updated = data.book;
      if (!ok || !updated) {
        message.error(data.error || 'Could not save your review.');
        return false;
      }
      cacheBooks([updated]);
      setCatalogPageBooks((prev) =>
        prev.map((book) => (book.id === bookId ? updated : book))
      );
      retryCatalog();
      message.success('Thanks! Your review has been posted.');
      return true;
    } catch {
      message.error('Network error while posting your review.');
      return false;
    }
  };

  // Place Order 
  const placeOrder = async (customer: { name: string; email: string; address: string; mobile?: string }): Promise<Order | null> => {
    try {
      const { ok, data } = await orderService.create({
        customerName: customer.name,
        customerEmail: customer.email,
        shippingAddress: customer.address,
        customerMobile: customer.mobile,
        items: cart,
        totalAmount: cartTotal,
        userId: user?.id,
      });
      const created = data.order;
      if (!ok || !created) {
        message.error(data.error || 'Could not save order.');
        return null;
      }
      setOrders((prevQueue) => [...prevQueue, created]);
      if (Array.isArray(data.stockUpdates)) {
        const stocks = new Map<string, number>();
        for (const line of data.stockUpdates as { id: string; stock: number }[]) {
          stocks.set(line.id, line.stock);
        }
        const updatedCachedBooks = booksRef.current
          .filter((book) => stocks.has(book.id))
          .map((book) => ({ ...book, stock: stocks.get(book.id)! }));
        cacheBooks(updatedCachedBooks);
        setCatalogPageBooks((prev) =>
          prev.map((book) =>
            stocks.has(book.id) ? { ...book, stock: stocks.get(book.id)! } : book
          )
        );
        retryCatalog();
      }
      clearCart();
      setUndoStack([]);
      return created;
    } catch {
      message.error('Network error while placing order.');
      return null;
    }
  };

  const updateOrderStatus = async (orderId: string, status: Order['status']) => {
    try {
      const { ok, data } = await orderService.updateStatus(orderId, status);
      if (!ok) {
        message.error(data.error || 'Could not update order.');
        return;
      }
      setOrders((prev) =>
        prev.map((order) => (order.id === orderId ? { ...order, status } : order))
      );
      message.success(`Order ${orderId} status updated to ${status}.`);
    } catch {
      message.error('Network error while updating order.');
    }
  };  

  // Auth Operations
  const login = async (email: string, password: string) => {
    try {
      const { ok, data } = await authService.login(email, password);

      if (!ok) {
        if (data.requireVerification) {
          setPendingVerificationEmail(email);
          if (data.verificationCode) {
            setLatestDispatchedCode(data.verificationCode);
          }
          setAuthModalTab('verify');
          setIsAuthModalOpen(true);
          message.warning('Email verification required before accessing your account.');
          return { success: false, requireVerification: true, error: data.message };
        }
        message.error(data.error || 'Login failed.');
        return { success: false, error: data.error };
      }

      const loggedInUser = data.user as User;
      setUser(loggedInUser);
      message.success(`Welcome, ${loggedInUser.name}!`);
      setIsAuthModalOpen(false);
      return { success: true };
    } catch {
      message.error('Network error during login.');
      return { success: false, error: 'Network error' };
    }
  };

  const signup = async (name: string, email: string, password: string, mobile?: string) => {
    try {
      const { ok, data } = await authService.signup(name, email, password, mobile);

      if (!ok) {
        message.error(data.error || 'Signup failed.');
        return { success: false, error: data.error };
      }

      setPendingVerificationEmail(email);
      setAuthModalTab('verify');
      if (data.emailSent) {
        message.success('Account created! A 6-digit verification code was sent to your email.');
      } else {
        message.error('Account created, but the verification email could not be sent. Use Resend Code to try again.');
      }
      return { success: true, emailSent: data.emailSent };
    } catch {
      message.error('Network error during signup.');
      return { success: false, error: 'Network error' };
    }
  };

  const verifyEmail = async (email: string, code: string) => {
    try {
      const { ok, data } = await authService.verifyEmail(email, code);

      if (!ok) {
        message.error(data.error || 'Verification failed.');
        return { success: false, error: data.error };
      }

      setUser(data.user as User);
      message.success('Email successfully verified! Welcome to BookHaven.');
      setIsAuthModalOpen(false);
      return { success: true };
    } catch {
      message.error('Network error during verification.');
      return { success: false, error: 'Network error' };
    }
  };

  const forgotPassword = async (email: string) => {
    try {
      const { ok, data } = await authService.forgotPassword(email);

      if (!ok) {
        message.error(data.error || 'Failed to send reset code.');
        return { success: false, error: data.error };
      }

      setPendingVerificationEmail(email);
      setAuthModalTab('reset');
      message.success('Password reset code sent to your email.');
      return { success: true };
    } catch {
      message.error('Network error during forgot password.');
      return { success: false, error: 'Network error' };
    }
  };

  const resetPassword = async (email: string, code: string, newPass: string) => {
    try {
      const { ok, data } = await authService.resetPassword(email, code, newPass);

      if (!ok) {
        message.error(data.error || 'Failed to reset password.');
        return { success: false, error: data.error };
      }

      message.success('Password successfully reset! You can now log in.');
      setAuthModalTab('login');
      return { success: true };
    } catch {
      message.error('Network error during password reset.');
      return { success: false, error: 'Network error' };
    }
  };

  const resendVerificationCode = async (email: string) => {
    try {
      const { ok, data } = await authService.resendCode(email);

      if (!ok) {
        message.error(data.error || 'Failed to resend code.');
        return { success: false, error: data.error };
      }

      if (data.verificationCode) {
        setLatestDispatchedCode(data.verificationCode);
      }
      message.success('A fresh verification code has been dispatched to your email.');
      return { success: true, code: data.verificationCode };
    } catch {
      message.error('Network error while resending code.');
      return { success: false, error: 'Network error' };
    }
  };

  const logout = async () => {
    try {
      const { ok } = await authService.logout();
      if (!ok) throw new Error('Could not clear the authentication cookie.');
    } catch (error) {
      console.error('[auth logout]', error);
      message.error('Could not complete sign out. Please try again.');
      return;
    }
    setUser(null);
    setCart([]);
    setWishlist(new Set());
    setUndoStack([]);
    setIsCartOpen(false);
    setIsWishlistOpen(false);
    if (activeView === 'admin') {
      setActiveView('store');
    }
    message.info('You have been signed out.');
  };

  const navigateToDashboard = useCallback(() => {
    if (!user) {
      setAuthModalTab('login');
      setIsAuthModalOpen(true);
      message.warning('Please log in with an administrator account to access the dashboard.');
      return;
    }

    if (!user.isEmailVerified) {
      setPendingVerificationEmail(user.email);
      setAuthModalTab('verify');
      setIsAuthModalOpen(true);
      message.warning('Please verify your email before accessing the dashboard.');
      return;
    }

    setActiveView('admin');
  }, [user]);

  // Action identities are allowed to invalidate the provider value because
  // the shared provider owns stateful cart, auth and catalogue operations.
  const providerValue = useMemo<BookStoreContextType>(() => ({
    books,
    catalogLoading,
    catalogError,
    retryCatalog,
    catalogPageBooks,
    catalogTotal,
    catalogPage,
    catalogPageSize: CATALOG_PAGE_SIZE,
    setCatalogPage,
    catalogTotalPages,
    initializeCatalogFromServer,
    isbnMap,
    cacheBook,
    ensureBookLoaded,
    ensureBooksLoaded,
    addBook,
    selectedBook,
    setSelectedBook,
    cart,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    undoRemove,
    canUndo: undoStack.length > 0,
    clearCart,
    cartTotal,
    cartCount,
    wishlist,
    toggleWishlist,
    isInWishlist,
    addReview,
    updateProfile,
    saveAddress,
    deleteAddress,
    orders,
    placeOrder,
    updateOrderStatus,
    filters,
    setFilters,
    isCartOpen,
    setIsCartOpen,
    isWishlistOpen,
    setIsWishlistOpen,
    isCheckoutOpen,
    setIsCheckoutOpen,
    activeView,
    setActiveView,
    navigateToDashboard,
    authReady,
    user,
    isAuthModalOpen,
    setIsAuthModalOpen,
    authModalTab,
    setAuthModalTab,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    latestDispatchedCode,
    setLatestDispatchedCode,
    login,
    signup,
    verifyEmail,
    forgotPassword,
    resetPassword,
    resendVerificationCode,
    logout,
  }), [
    books,
    catalogLoading,
    catalogError,
    retryCatalog,
    catalogPageBooks,
    catalogTotal,
    catalogPage,
    catalogTotalPages,
    initializeCatalogFromServer,
    isbnMap,
    cacheBook,
    ensureBookLoaded,
    ensureBooksLoaded,
    addBook,
    selectedBook,
    setSelectedBook,
    cart,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    undoRemove,
    undoStack.length,
    clearCart,
    cartTotal,
    cartCount,
    wishlist,
    toggleWishlist,
    isInWishlist,
    addReview,
    updateProfile,
    saveAddress,
    deleteAddress,
    orders,
    placeOrder,
    updateOrderStatus,
    filters,
    setFilters,
    setCatalogPage,
    isCartOpen,
    setIsCartOpen,
    isWishlistOpen,
    setIsWishlistOpen,
    isCheckoutOpen,
    setIsCheckoutOpen,
    activeView,
    setActiveView,
    navigateToDashboard,
    authReady,
    user,
    isAuthModalOpen,
    setIsAuthModalOpen,
    authModalTab,
    setAuthModalTab,
    pendingVerificationEmail,
    setPendingVerificationEmail,
    latestDispatchedCode,
    setLatestDispatchedCode,
    login,
    signup,
    verifyEmail,
    forgotPassword,
    resetPassword,
    resendVerificationCode,
    logout,
  ]);
  /* eslint-enable react-hooks/exhaustive-deps */

  return (
    <BookStoreContext.Provider value={providerValue}>
      {children}
    </BookStoreContext.Provider>
  );
};

export const useBookStore = () => {
  const context = useContext(BookStoreContext);
  if (!context) {
    throw new Error('useBookStore must be used within a BookStoreProvider');
  }
  return context;
};
