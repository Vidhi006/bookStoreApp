'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { Alert, Button, message, Spin } from 'antd';
import { DeleteOutlined } from '@ant-design/icons';
import { useBookStore } from '@/context/BookStoreContext';
import { StoreShell } from '@/components/site/StoreShell';
import { formatPrice } from '@/components/site/SiteBookCard';
import { BookCover } from '@/components/BookCover';
import { notificationService } from '@/services/notificationService';
import type { WishlistNotification } from '@/types';

export default function WishlistPage() {
  const { user, authReady, wishlist, books, toggleWishlist, ensureBooksLoaded } = useBookStore();
  const items = books.filter((book) => wishlist.has(book.id));
  const wishlistBookIds = useMemo(() => Array.from(wishlist), [wishlist]);
  const [loadingBooks, setLoadingBooks] = useState(false);
  const [booksError, setBooksError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [lowStockNotifications, setLowStockNotifications] = useState<WishlistNotification[]>([]);
  const [notificationActionId, setNotificationActionId] = useState<string | null>(null);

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

  useEffect(() => {
    if (!authReady || !user) {
      setLowStockNotifications([]);
      return;
    }

    const controller = new AbortController();
    const loadNotifications = async () => {
      try {
        const { ok, data } = await notificationService.getNotifications(controller.signal);
        if (controller.signal.aborted) return;
        if (!ok) {
          console.error('[wishlist notifications]', data.error || 'Could not load notifications.');
          return;
        }
        setLowStockNotifications(data.notifications || []);
      } catch (error) {
        if (!controller.signal.aborted) {
          console.error('[wishlist notifications]', error);
        }
      }
    };

    void loadNotifications();
    const refreshTimer = window.setInterval(() => {
      void loadNotifications();
    }, 30_000);

    return () => {
      window.clearInterval(refreshTimer);
      controller.abort();
    };
  }, [authReady, user, wishlistBookIds]);

  const retryNotificationEmail = async (notificationId: string) => {
    setNotificationActionId(notificationId);
    try {
      const { ok, data } = await notificationService.retryEmail(notificationId);
      if (!ok) {
        message.error(data.error || 'Could not retry the notification email.');
      } else if (data.status === 'sent' || data.emailStatus === 'sent') {
        message.success('Low-stock email sent.');
      } else if (data.status === 'sending') {
        message.info('The notification email is already being processed.');
      } else if (data.status === 'already-sent') {
        message.info('This notification email was already sent.');
      } else if (data.status === 'uncertain') {
        message.warning('Email delivery could not be confirmed; retry is disabled to prevent duplicates.');
      } else {
        message.error(data.emailError || 'Email delivery failed. You can try again.');
      }

      const refreshed = await notificationService.getNotifications();
      if (refreshed.ok) setLowStockNotifications(refreshed.data.notifications || []);
    } catch (error) {
      console.error('[wishlist notification email retry]', error);
      message.error('Could not retry the notification email.');
    } finally {
      setNotificationActionId(null);
    }
  };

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

          {lowStockNotifications.map((notification) => (
            <Alert
              key={notification.id}
              style={{ marginBottom: '16px' }}
              type="warning"
              showIcon
              message={
                <span>
                  Low stock — {notification.bookTitle}{' '}
                  <strong>{notification.isRead ? '(Read)' : '(Unread)'}</strong>
                </span>
              }
              description={notification.message}
              action={
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <Link
                    href={`/books/${encodeURIComponent(notification.bookId)}`}
                    className="btn btn--outline"
                  >
                    View book
                  </Link>
                  {(notification.emailStatus === 'failed' || notification.emailStatus === 'pending') && (
                    <Button
                      size="small"
                      danger
                      loading={notificationActionId === notification.id}
                      disabled={notificationActionId !== null}
                      onClick={() => void retryNotificationEmail(notification.id)}
                    >
                      Retry email
                    </Button>
                  )}
                  {notification.emailStatus === 'uncertain' && (
                    <span role="status">Email delivery could not be confirmed.</span>
                  )}
                </div>
              }
            />
          ))}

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
