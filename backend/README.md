# BookHaven backend

Next.js 14 App Router Route Handlers (`src/app/api/**/route.ts`).

```bash
npm install
npm run dev
```

Listens on port 3001. Required env: see `.env.example`.

The low-stock wishlist watcher starts after the backend's first MongoDB
connection. It requires a MongoDB replica set (MongoDB Atlas is supported) and
permission to enable pre/post images on the `books` collection. The backend
must run as a long-lived Node.js process; Vercel functions cannot guarantee a
persistent Change Stream connection. `ENABLE_BOOK_STOCK_CHANGE_WATCHER=false`
disables the watcher. When stock decreases from above `LOW_STOCK_THRESHOLD`
(default `4`) to that value or lower, the watcher creates one notification and
email per user/book/low-stock cycle. It also notifies users who add a book to
their wishlist while that book is already below the threshold.

The watcher persists a resume token and per-book cycle state so a reconnect or
replay does not duplicate the notification or email for the same cycle. Low-stock
books added to a wishlist after startup are checked immediately. The watcher
does not send startup emails for stock changes that happened before its first
start. The backend MongoDB role must be able to run `collMod` on the `books`
collection to enable change-stream pre-images; if that permission is
unavailable, the watcher logs the failure and retries instead of silently
switching to API-only detection.

Google authorized redirect URI:

```
http://localhost:3001/api/auth/social/google/callback
```
