'use client';

import React from 'react';
import { Alert, Button, Spin } from 'antd';
import { useBookStore } from '@/context/BookStoreContext';
import { StoreShell } from '@/components/site/StoreShell';
import { SiteBookCard } from '@/components/site/SiteBookCard';
import { FilterBar } from '@/components/FilterBar';

const PAGE_WINDOW = 4;

export default function HomePage() {
  const {
    catalogPageBooks,
    catalogTotal,
    catalogPage,
    setCatalogPage,
    catalogTotalPages,
    catalogLoading,
    catalogError,
    retryCatalog,
  } = useBookStore();
  const totalPages = Math.max(1, catalogTotalPages);
  const safePage = Math.min(catalogPage, totalPages);
  const windowStart = Math.min(
    Math.max(1, safePage),
    Math.max(1, totalPages - PAGE_WINDOW + 1)
  );
  const pageNumbers = Array.from(
    { length: Math.min(PAGE_WINDOW, totalPages) },
    (_, index) => windowStart + index
  );

  return (
    <StoreShell>
      <div className="site-container">
        <div className="home-toolbar">
          <div className="home-toolbar__left">
            <h1 className="home-toolbar__title">Books</h1>
            <span className="home-toolbar__count">({catalogTotal} Items)</span>
          </div>
        </div>

        <FilterBar />

        {catalogError && (
          <Alert
            style={{ marginBottom: '16px' }}
            message="Catalog notice"
            description={catalogError}
            type="warning"
            showIcon
            action={
              <Button size="small" onClick={retryCatalog} disabled={catalogLoading}>
                Retry
              </Button>
            }
          />
        )}

        {catalogLoading ? (
          <div style={{ display: 'flex', justifyContent: 'center', padding: '90px 0' }}>
            <Spin size="large" />
          </div>
        ) : catalogPageBooks.length === 0 && !catalogError ? (
          <div className="empty-state">
            <div className="empty-state__title">No books found</div>
            <div className="empty-state__text">Try a different search or filter.</div>
          </div>
        ) : catalogPageBooks.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state__title">Catalog unavailable</div>
            <div className="empty-state__text">Please retry in a moment.</div>
          </div>
        ) : (
          <div className="book-grid book-grid--home">
            {catalogPageBooks.map((book) => (
              <SiteBookCard key={book.id} book={book} />
            ))}
          </div>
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
  );
}
