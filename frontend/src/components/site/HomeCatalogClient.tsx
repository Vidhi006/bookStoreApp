'use client';

import React, {
  Profiler,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, Button, Spin } from 'antd';
import { useBookStore } from '@/context/BookStoreContext';
import { StoreShell } from '@/components/site/StoreShell';
import { SiteBookCard } from '@/components/site/SiteBookCard';
import { FilterBar } from '@/components/FilterBar';
import { bookService, type BookListResponse } from '@/services/bookService';
import type { BookListQuery } from '@/config/apiEndpoints';
import { CATALOG_PAGE_SIZE } from '@/config/catalog';
import type { CatalogUrlState } from '@/utils/catalogUrlState';
import type { Book } from '@/types';
import { homepageProfilerCallback } from '@/utils/devDebug';

const PAGE_WINDOW = 4;

const CatalogBookGrid = React.memo<{ books: Book[] }>(({ books }) => (
  <div className="book-grid book-grid--home">
    {books.map((book) => (
      <SiteBookCard key={book.id} book={book} />
    ))}
  </div>
));

CatalogBookGrid.displayName = 'CatalogBookGrid';

interface SearchResultsState {
  queryKey: string;
  books: Book[];
  total: number;
  page: number;
  hasMore: boolean;
  loading: boolean;
  error: string | null;
}

function uniqueBooks(books: Book[]): Book[] {
  const seen = new Set<string>();
  return books.filter((book) => {
    if (seen.has(book.id)) return false;
    seen.add(book.id);
    return true;
  });
}

function SearchResults({
  query,
  queryKey,
  initialQueryKey,
  initialCatalog,
  canSeedInitial,
}: {
  query: BookListQuery;
  queryKey: string;
  initialQueryKey: string;
  initialCatalog: BookListResponse;
  canSeedInitial: boolean;
}) {
  const initialPage =
    typeof initialCatalog.page === 'number' ? initialCatalog.page : 1;
  const initialTotal =
    typeof initialCatalog.total === 'number'
      ? initialCatalog.total
      : initialCatalog.books?.length ?? 0;
  const initialTotalPages =
    typeof initialCatalog.totalPages === 'number'
      ? initialCatalog.totalPages
      : Math.max(1, Math.ceil(initialTotal / CATALOG_PAGE_SIZE));
  const [results, setResults] = useState<SearchResultsState>(() => ({
    queryKey: canSeedInitial ? initialQueryKey : '',
    books: canSeedInitial ? uniqueBooks(initialCatalog.books ?? []) : [],
    total: canSeedInitial ? initialTotal : 0,
    page: canSeedInitial ? initialPage : 0,
    hasMore: canSeedInitial ? initialPage < initialTotalPages : true,
    loading: !canSeedInitial,
    error:
      canSeedInitial && initialCatalog.fallback
        ? initialCatalog.error || 'The catalog is using fallback data.'
        : null,
  }));
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const loadingRef = useRef(false);
  const pageRef = useRef(canSeedInitial ? initialPage : 0);
  const hasMoreRef = useRef(canSeedInitial ? initialPage < initialTotalPages : true);
  const queryKeyRef = useRef(queryKey);
  const initializedQueryKeyRef = useRef(canSeedInitial ? initialQueryKey : '');
  queryKeyRef.current = queryKey;

  const fetchPage = useCallback(
    async (page: number, replace: boolean, requestedQueryKey: string) => {
      if (loadingRef.current || queryKeyRef.current !== requestedQueryKey) return;

      loadingRef.current = true;
      const controller = new AbortController();
      requestRef.current = controller;
      setResults((previous) => ({
        queryKey: requestedQueryKey,
        books: replace ? [] : previous.queryKey === requestedQueryKey ? previous.books : [],
        total: replace ? 0 : previous.queryKey === requestedQueryKey ? previous.total : 0,
        page: replace ? 0 : previous.queryKey === requestedQueryKey ? previous.page : 0,
        hasMore: true,
        loading: true,
        error: null,
      }));

      try {
        const response = await bookService.list(
          { ...query, page, limit: CATALOG_PAGE_SIZE },
          controller.signal
        );
        if (controller.signal.aborted || queryKeyRef.current !== requestedQueryKey) {
          return;
        }
        if ((!response.ok && !response.data.fallback) || !Array.isArray(response.data.books)) {
          throw new Error(
            response.data.error || `Search request failed (${response.status}).`
          );
        }

        const books = response.data.books;
        const receivedPage =
          typeof response.data.page === 'number' ? response.data.page : page;
        const total =
          typeof response.data.total === 'number'
            ? response.data.total
            : books.length;
        const totalPages =
          typeof response.data.totalPages === 'number'
            ? response.data.totalPages
            : Math.max(1, Math.ceil(total / CATALOG_PAGE_SIZE));
        const hasMore = receivedPage < totalPages;
        pageRef.current = receivedPage;
        hasMoreRef.current = hasMore;
        setResults((previous) => {
          const currentBooks =
            !replace && previous.queryKey === requestedQueryKey
              ? previous.books
              : [];
          return {
            queryKey: requestedQueryKey,
            books: uniqueBooks([...currentBooks, ...books]),
            total,
            page: receivedPage,
            hasMore,
            loading: false,
            error: response.data.fallback
              ? response.data.error || 'The catalog is using fallback data.'
              : null,
          };
        });
      } catch (error) {
        if (controller.signal.aborted || queryKeyRef.current !== requestedQueryKey) {
          return;
        }
        setResults((previous) => ({
          ...previous,
          queryKey: requestedQueryKey,
          loading: false,
          error:
            error instanceof Error ? error.message : 'Could not load search results.',
        }));
      } finally {
        if (requestRef.current === controller) {
          requestRef.current = null;
          loadingRef.current = false;
        }
      }
    },
    [query]
  );

  useEffect(() => {
    if (canSeedInitial && queryKey === initialQueryKey) return;
    if (queryKey === initializedQueryKeyRef.current) return;
    initializedQueryKeyRef.current = queryKey;
    requestRef.current?.abort();
    requestRef.current = null;
    loadingRef.current = false;
    pageRef.current = 0;
    hasMoreRef.current = true;
    setResults({
      queryKey,
      books: [],
      total: 0,
      page: 0,
      hasMore: true,
      loading: true,
      error: null,
    });
    void fetchPage(1, true, queryKey);
    return () => {
      const activeRequest = requestRef.current;
      activeRequest?.abort();
      if (requestRef.current === activeRequest) requestRef.current = null;
      loadingRef.current = false;
      initializedQueryKeyRef.current = '';
    };
  }, [canSeedInitial, fetchPage, initialQueryKey, query, queryKey]);

  const loadNextPage = useCallback(() => {
    if (!hasMoreRef.current || loadingRef.current) return;
    void fetchPage(pageRef.current + 1, false, queryKey);
  }, [fetchPage, queryKey]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !results.hasMore || results.loading || results.error) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) loadNextPage();
      },
      { rootMargin: '300px' }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [loadNextPage, results.error, results.hasMore, results.loading, results.books.length]);

  const retry = () => {
    const nextPage = pageRef.current > 0 ? pageRef.current + 1 : 1;
    void fetchPage(nextPage, pageRef.current === 0, queryKey);
  };
  const visibleResults = results.queryKey === queryKey ? results : null;
  const books = visibleResults?.books ?? [];

  return (
    <>
      {visibleResults?.error && (
        <Alert
          style={{ marginBottom: 16 }}
          message="Search notice"
          description={visibleResults.error}
          type="warning"
          showIcon
          action={
            <Button size="small" onClick={retry} disabled={visibleResults.loading}>
              Retry
            </Button>
          }
        />
      )}

      {(visibleResults === null || visibleResults.loading) && books.length === 0 ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: '90px 0' }}>
          <Spin size="large" />
        </div>
      ) : books.length === 0 ? (
        <div className="empty-state">
          <div className="empty-state__title">
            {visibleResults?.error ? 'Search unavailable' : 'No books found'}
          </div>
          <div className="empty-state__text">
            {visibleResults?.error
              ? 'Please retry in a moment.'
              : 'Try a different search or filter.'}
          </div>
        </div>
      ) : (
        <CatalogBookGrid books={books} />
      )}

      {books.length > 0 && (
        <div className="filter-bar__stats" aria-live="polite">
          Showing <strong>{books.length}</strong> of {visibleResults?.total ?? 0} titles
        </div>
      )}
      <div ref={sentinelRef} style={{ height: 1, marginTop: 24 }} />
      <div aria-live="polite" style={{ textAlign: 'center', padding: '12px 0 24px' }}>
        {visibleResults?.loading && books.length > 0 && <Spin tip="Loading more books..." />}
        {visibleResults && !visibleResults.hasMore && !visibleResults.loading && (
          <p style={{ color: '#8c8072' }}>You have reached the end of the search results.</p>
        )}
      </div>
    </>
  );
}

interface HomeCatalogClientProps {
  initialState: CatalogUrlState;
  initialCatalog: BookListResponse;
}

export function HomeCatalogClient({
  initialState,
  initialCatalog,
}: HomeCatalogClientProps) {
  const {
    initializeCatalogFromServer,
    filters,
    catalogPageBooks,
    catalogTotal,
    catalogPage,
    setCatalogPage,
    catalogTotalPages,
    catalogLoading,
    catalogError,
    retryCatalog,
  } = useBookStore();
  const initialBooks: Book[] = Array.isArray(initialCatalog.books)
    ? initialCatalog.books
    : [];
  const initialPage =
    typeof initialCatalog.page === 'number' ? initialCatalog.page : initialState.page;
  const initialTotal =
    typeof initialCatalog.total === 'number' ? initialCatalog.total : initialBooks.length;
  const initialTotalPages =
    typeof initialCatalog.totalPages === 'number'
      ? initialCatalog.totalPages
      : Math.max(1, Math.ceil(initialTotal / 12));
  const seedKey = JSON.stringify({
    filters: initialState.filters,
    requestedPage: initialState.page,
    page: initialPage,
    total: initialTotal,
    bookData: initialBooks.map((book) => [
      book.id,
      book.price,
      book.stock,
      book.rating,
      book.reviewCount,
    ]),
  });
  const [seededKey, setSeededKey] = useState<string | null>(null);
  const isSeeded = seededKey === seedKey;

  useLayoutEffect(() => {
    initializeCatalogFromServer(initialState, initialCatalog);
    setSeededKey(seedKey);
  }, [initialCatalog, initialState, initializeCatalogFromServer, seedKey]);

  const visibleBooks = isSeeded ? catalogPageBooks : initialBooks;
  const visibleFilters = isSeeded ? filters : initialState.filters;
  const visibleTotal = isSeeded ? catalogTotal : initialTotal;
  const visiblePage = isSeeded ? catalogPage : initialPage;
  const visibleTotalPages = isSeeded ? catalogTotalPages : initialTotalPages;
  const visibleLoading = isSeeded ? catalogLoading : false;
  const visibleError = isSeeded
    ? catalogError
    : initialCatalog.fallback
      ? initialCatalog.error || 'The catalog is using fallback data.'
      : null;
  const totalPages = Math.max(1, visibleTotalPages);
  const safePage = Math.min(Math.max(1, visiblePage), totalPages);
  const windowStart = Math.min(
    Math.max(1, safePage),
    Math.max(1, totalPages - PAGE_WINDOW + 1)
  );
  const pageNumbers = Array.from(
    { length: Math.min(PAGE_WINDOW, totalPages) },
    (_, index) => windowStart + index
  );
  const searchQuery = visibleFilters.searchQuery.trim();
  const searchMode = searchQuery.length > 0;
  const searchQueryParams = useMemo<BookListQuery>(
    () => ({
      search: searchQuery,
      genre: visibleFilters.selectedGenre,
      maxPrice: visibleFilters.maxPrice,
      minRating: visibleFilters.minRating,
      sort: visibleFilters.sortBy,
    }),
    [
      searchQuery,
      visibleFilters.selectedGenre,
      visibleFilters.maxPrice,
      visibleFilters.minRating,
      visibleFilters.sortBy,
    ]
  );
  const searchQueryKey = JSON.stringify(searchQueryParams);
  const initialSearchQueryParams: BookListQuery = {
    search: initialState.filters.searchQuery.trim(),
    genre: initialState.filters.selectedGenre,
    maxPrice: initialState.filters.maxPrice,
    minRating: initialState.filters.minRating,
    sort: initialState.filters.sortBy,
  };
  const initialSearchQueryKey = JSON.stringify(initialSearchQueryParams);
  const canSeedSearchResults =
    searchMode &&
    searchQueryKey === initialSearchQueryKey &&
    initialState.page === 1 &&
    initialPage === 1;

  return (
    <Profiler id="HomeCatalogClient" onRender={homepageProfilerCallback}>
      <StoreShell>
        <div className="site-container">
        <div className="home-toolbar">
          <div className="home-toolbar__left">
            <h1 className="home-toolbar__title">Books</h1>
            <span className="home-toolbar__count">({visibleTotal} Items)</span>
          </div>
        </div>

        <FilterBar
          initialView={
            isSeeded
              ? undefined
              : {
                  filters: initialState.filters,
                  books: initialBooks,
                  total: initialTotal,
                }
          }
        />

        {searchMode ? (
          <SearchResults
            query={searchQueryParams}
            queryKey={searchQueryKey}
            initialQueryKey={initialSearchQueryKey}
            initialCatalog={initialCatalog}
            canSeedInitial={canSeedSearchResults}
          />
        ) : (
          <>
            {visibleError && (
              <Alert
                style={{ marginBottom: '16px' }}
                message="Catalog notice"
                description={visibleError}
                type="warning"
                showIcon
                action={
                  <Button size="small" onClick={retryCatalog} disabled={visibleLoading}>
                    Retry
                  </Button>
                }
              />
            )}

            {visibleLoading ? (
              <div style={{ display: 'flex', justifyContent: 'center', padding: '90px 0' }}>
                <Spin size="large" />
              </div>
            ) : visibleBooks.length === 0 && !visibleError ? (
              <div className="empty-state">
                <div className="empty-state__title">No books found</div>
                <div className="empty-state__text">Try a different search or filter.</div>
              </div>
            ) : visibleBooks.length === 0 ? (
              <div className="empty-state">
                <div className="empty-state__title">Catalog unavailable</div>
                <div className="empty-state__text">Please retry in a moment.</div>
              </div>
            ) : (
              <Profiler id="CatalogBookGrid" onRender={homepageProfilerCallback}>
                <CatalogBookGrid books={visibleBooks} />
              </Profiler>
            )}

            {totalPages > 1 && (
              <nav className="pagination" aria-label="Pagination">
                <button
                  type="button"
                  className="pagination__btn"
                  onClick={() => setCatalogPage((prev) => Math.max(1, prev - 1))}
                  disabled={safePage === 1}
                  aria-label="Previous page"
                >
                  ‹
                </button>
                {pageNumbers.map((pageNumber) => (
                  <button
                    key={pageNumber}
                    type="button"
                    className={`pagination__btn ${safePage === pageNumber ? 'is-active' : ''}`}
                    onClick={() => setCatalogPage(pageNumber)}
                  >
                    {pageNumber}
                  </button>
                ))}
                <button
                  type="button"
                  className="pagination__btn"
                  onClick={() => setCatalogPage((prev) => Math.min(totalPages, prev + 1))}
                  disabled={safePage === totalPages}
                  aria-label="Next page"
                >
                  ›
                </button>
              </nav>
            )}
          </>
        )}
        </div>
      </StoreShell>
    </Profiler>
  );
}
