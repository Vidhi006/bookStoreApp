'use client';

import React, { Profiler, useLayoutEffect, useState } from 'react';
import { Alert, Button, Spin } from 'antd';
import { useBookStore } from '@/context/BookStoreContext';
import { StoreShell } from '@/components/site/StoreShell';
import { SiteBookCard } from '@/components/site/SiteBookCard';
import { FilterBar } from '@/components/FilterBar';
import type { BookListResponse } from '@/services/bookService';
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
        </div>
      </StoreShell>
    </Profiler>
  );
}
