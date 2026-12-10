import mongoose from 'mongoose';

// Default to local MongoDB if not set in .env.local
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/bookhaven';

// Use a global cache to prevent duplicate connections/watchers during Next.js HMR.
const globalForMongoose = globalThis as unknown as {
  mongoosePromise?: Promise<typeof mongoose>;
  bookStockWatcherStartRequested?: boolean;
};

async function connectMongoDB(): Promise<typeof mongoose> {
  const uri = process.env.MONGODB_URI || MONGODB_URI;

  if (!globalForMongoose.mongoosePromise) {
    globalForMongoose.mongoosePromise = mongoose
      .connect(uri, { bufferCommands: false })
      .then((m) => {
      console.log('MongoDB Connected Successfully!');
      console.log("Database Name:", m.connection.name);
        return m;
      })
      .catch((err) => {
        globalForMongoose.mongoosePromise = undefined;
        console.error('[MongoDB Connection Error]:', err.message);
        throw err;
      });
  }

  const connection = await globalForMongoose.mongoosePromise;
  if (
    !globalForMongoose.bookStockWatcherStartRequested &&
    process.env.NEXT_RUNTIME !== 'edge' &&
    process.env.ENABLE_BOOK_STOCK_CHANGE_WATCHER !== 'false'
  ) {
    if (
      process.env.VERCEL !== '1' ||
      process.env.ENABLE_BOOK_STOCK_CHANGE_WATCHER === 'true'
    ) {
      globalForMongoose.bookStockWatcherStartRequested = true;
      void import('@/lib/bookStockChangeWatcher')
        .then(({ startBookStockChangeWatcher }) => startBookStockChangeWatcher())
        .catch((error) => {
          globalForMongoose.bookStockWatcherStartRequested = false;
          console.error('[book stock watcher] Could not start the watcher:', error);
        });
    } else {
      globalForMongoose.bookStockWatcherStartRequested = true;
      console.error(
        '[book stock watcher] Vercel functions are not persistent; run the watcher on a long-lived Node backend.'
      );
    }
  }

  return connection;
}

export default connectMongoDB;
