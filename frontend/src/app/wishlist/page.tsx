'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Alert, Button, Spin } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { useBookStore } from '@/context/BookStoreContext';
import { StoreShell } from '@/components/site/StoreShell';
import { formatPrice } from '@/components/site/SiteBookCard';
import { BookCover } from '@/components/BookCover';

export default function WishlistPage() {
  const { user, authReady, wishlist, books, toggleWishlist, ensureBooksLoaded } = useBookStore();
  const items = books.filter((book) => wishlist.has(book.id));
  const wishlistBookIds = useMemo(() => Array.from(wishlist), [wishlist]);
  const [loadingBooks, setLoadingBooks] = useState(false);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!authReady || !user || wishlistBookIds.length === 0) {
      setLoadingBooks(false);
      setBooksError(null);
      return;
    }

    let active = true;
    setLoadingBooks(true);
    setBooksError(null);
    void ensureBooksLoaded(wishlistBookIds)
      .catch((error) => {
        if (active) {
          setBooksError(
            error instanceof Error ? error.message : 'Could not load wishlist books.'
          );
        }
      })
      .finally(() => {
        if (active) setLoadingBooks(false);
      });

    return () => {
      active = false;
    };
  }, [authReady, ensureBooksLoaded, retryCount, user, wishlistBookIds]);

  if (!authReady) return null;

  if (!user) {
    return (
      <StoreShell crumbs={[{ label: 'My Wishlist' }]}>
        <div className="site-container login-required">
          <h1 className="login-required__title">PLEASE LOG IN</h1>
          <p className="login-required__text">Login to view items in your wishlist.</p>
          <div className="login-required__icon">
            <Image
              src="/wishlist-login.png"
              alt=""
              width={67}
              height={73}
              priority
            />
          </div>
          <div className="login-required__action">
            <Link href="/login" className="btn btn--outline">
              LOGIN/SIGNUP
            </Link>
          </div>
        </div>
      </StoreShell>
    );
  }

  return (
    <StoreShell crumbs={[{ label: 'My Wishlist' }]}>
      <div className="site-container wishlist-page">
        <section className="wishlist-panel">
          <h1 className="wishlist-panel__heading">
            My Wishlist ({String(wishlist.size).padStart(2, '0')})
          </h1>

          {booksError && (
            <Alert
              style={{ marginBottom: '16px' }}
              type="warning"
              showIcon
              message="Some wishlist books could not be loaded."
              description={booksError}
              action={
                <Button size="small" onClick={() => setRetryCount((count) => count + 1)}>
                  Retry
                </Button>
              }
            />
          )}

          {loadingBooks ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
              <Spin />
            </div>
          ) : items.length === 0 && !booksError && wishlist.size === 0 ? (
            <div className="empty-state">
              <div className="empty-state__title">Your wishlist is empty</div>
              <div className="empty-state__text">Tap the heart on any book to save it for later.</div>
              <Link href="/" className="btn btn--maroon">
                Browse books
              </Link>
            </div>
          ) : items.length === 0 && !booksError ? (
            <div className="empty-state">
              <div className="empty-state__title">Wishlist books unavailable</div>
              <div className="empty-state__text">Please try loading your wishlist again.</div>
              <button
                type="button"
                className="btn btn--outline"
                onClick={() => setRetryCount((count) => count + 1)}
              >
                Retry
              </button>
            </div>
          ) : (
            items.map((book) => (
              <article className="wishlist-item" key={book.id}>
                <Link href={`/books/${book.id}`} className="wishlist-item__thumb">
                  <BookCover coverImage={book.coverImage} isbn={book.isbn} alt={book.title} />
                </Link>
                <div className="wishlist-item__details">
                  <Link href={`/books/${book.id}`} className="wishlist-item__title">
                    {book.title}
                  </Link>
                  <div className="wishlist-item__author">by {book.author}</div>
                  <div className="cart-item__price-row">
                    <span className="price price--md">{formatPrice(book.price)}</span>
                    {book.originalPrice ? (
                      <span className="price-original">{formatPrice(book.originalPrice)}</span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className="wishlist-item__remove"
                  onClick={() => toggleWishlist(book.id)}
                  aria-label={`Remove ${book.title} from wishlist`}
                  title="Remove from wishlist"
                >
                  <DeleteOutlined />
                </button>
              </article>
            ))
          )}
        </section>
      </div>
    </StoreShell>
  );
}
