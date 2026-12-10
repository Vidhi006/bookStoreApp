import { createHash, randomUUID } from 'crypto';
import mongoose from 'mongoose';
import BookModel from '@/models/Book';
import BookStockWatcherStateModel, {
  BOOK_STOCK_WATCHER_STATE_ID,
} from '@/models/BookStockWatcherState';
import connectMongoDB from '@/lib/mongodb';
import {
  initializeWishlistNotificationStorage,
  processBookStockUpdate,
} from '@/services/wishlistNotificationService';

const LEASE_DURATION_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 10_000;
const MAX_RECONNECT_DELAY_MS = 30_000;

type WatcherGlobal = typeof globalThis & {
  bookStockChangeWatcher?: { runPromise?: Promise<void> };
};

const watcherGlobal = globalThis as WatcherGlobal;

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function errorCode(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined;
  return typeof error.code === 'number' ? error.code : undefined;
}

function isResumeHistoryLost(error: unknown): boolean {
  return errorCode(error) === 286;
}

function isTimestamp(value: unknown): value is mongoose.mongo.Timestamp {
  return value instanceof mongoose.mongo.Timestamp;
}

async function enableBookPreImages(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected.');

  const collectionName = BookModel.collection.collectionName;
  const collectionExists = await db.listCollections({ name: collectionName }).hasNext();
  if (!collectionExists) {
    try {
      await db.createCollection(collectionName);
    } catch (error) {
      if (errorCode(error) !== 48) throw error;
    }
  }

  await db.command({
    collMod: collectionName,
    changeStreamPreAndPostImages: { enabled: true },
  });
}

async function acquireLease(ownerId: string): Promise<boolean> {
  const now = new Date();
  try {
    const state = await BookStockWatcherStateModel.findOneAndUpdate(
      {
        key: BOOK_STOCK_WATCHER_STATE_ID,
        $or: [
          { ownerId },
          { leaseUntil: { $lte: now } },
          { leaseUntil: { $exists: false } },
        ],
      },
      {
        $set: {
          ownerId,
          leaseUntil: new Date(now.getTime() + LEASE_DURATION_MS),
        },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean();
    return state?.ownerId === ownerId;
  } catch (error) {
    if (errorCode(error) === 11000) return false;
    throw error;
  }
}

async function renewLease(ownerId: string): Promise<boolean> {
  const result = await BookStockWatcherStateModel.updateOne(
    { key: BOOK_STOCK_WATCHER_STATE_ID, ownerId },
    { $set: { leaseUntil: new Date(Date.now() + LEASE_DURATION_MS) } }
  );
  return result.matchedCount === 1;
}

async function releaseLease(ownerId: string): Promise<void> {
  await BookStockWatcherStateModel.updateOne(
    { key: BOOK_STOCK_WATCHER_STATE_ID, ownerId },
    {
      $set: { leaseUntil: new Date(0) },
      $unset: { ownerId: 1 },
    }
  );
}

async function processStockChange(change: mongoose.mongo.ChangeStreamDocument): Promise<void> {
  // Sirf update aur replace events ko process karna hai
  if (change.operationType !== 'update' && change.operationType !== 'replace') return;

  // Stock update hone se pehle ki value
  const previousStock = change.fullDocumentBeforeChange?.stock;

  // Update event mein updatedFields se aur replace event mein fullDocument se new stock lena
  const updatedStock =
    change.operationType === 'update'
      ? change.updateDescription.updatedFields?.stock
      : change.fullDocument?.stock;

  // Agar stock values number nahi hain ya stock change nahi hua toh aage process nahi karna
  if (
    typeof updatedStock !== 'number' ||
    typeof previousStock !== 'number' ||
    updatedStock === previousStock
  ) {
    return;
  }

  // Updated book document lena, agar fullDocument nahi mila toh database se find karna
  const book = change.fullDocument || (await BookModel.findById(change.documentKey._id));

  // Book ki id ya title nahi mili toh process stop kar dena
  if (!book?.id || !book.title) return;

  // Stock update ki details notification service ko bhejna
  await processBookStockUpdate({
    id: book.id,
    title: book.title,
    previousStock,
    stock: updatedStock,

    // Change Stream event ki unique id se cycleId generate karna
    cycleId: createHash('sha256')
      .update(JSON.stringify(change._id))
      .digest('hex'),
  });
}

async function runWatcher(): Promise<void> {
  const ownerId = randomUUID();
  let reconnectDelay = 1_000;

  while (true) {
    let stream: ReturnType<typeof BookModel.watch> | undefined;
    let heartbeat: NodeJS.Timeout | undefined;
    let ownsLease = false;
    let leaseLost = false;

    try {
      await connectMongoDB();
      await BookStockWatcherStateModel.init();

      ownsLease = await acquireLease(ownerId);
      if (!ownsLease) {
        await sleep(reconnectDelay);
        reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
        continue;
      }

      heartbeat = setInterval(() => {
        void renewLease(ownerId)
          .then((renewed) => {
            if (!renewed) {
              leaseLost = true;
              void stream?.close();
            }
          })
          .catch((error) => {
            console.error('[book stock watcher] Lease renewal failed:', error);
            leaseLost = true;
            void stream?.close();
          });
      }, HEARTBEAT_INTERVAL_MS);

      await initializeWishlistNotificationStorage();
      await enableBookPreImages();

      const state = await BookStockWatcherStateModel.findOne({
        key: BOOK_STOCK_WATCHER_STATE_ID,
      })
        .select('resumeToken startAtOperationTime')
        .lean();
      const options: mongoose.mongo.ChangeStreamOptions = {
        fullDocument: 'updateLookup',
        fullDocumentBeforeChange: 'required',
      };
      if (state?.resumeToken !== undefined) {
        options.resumeAfter = state.resumeToken;
      } else {
        let startAtOperationTime = state?.startAtOperationTime;
        if (startAtOperationTime === undefined) {
          const db = mongoose.connection.db;
          if (!db) throw new Error('MongoDB is not connected.');
          const hello = await db.admin().command({ hello: 1 });
          startAtOperationTime = hello.operationTime || hello.$clusterTime?.clusterTime;
          if (!isTimestamp(startAtOperationTime)) {
            throw new Error('MongoDB did not provide an operation time for the Change Stream.');
          }
          await BookStockWatcherStateModel.updateOne(
            { key: BOOK_STOCK_WATCHER_STATE_ID, ownerId },
            { $set: { startAtOperationTime } }
          );
        }
        if (!isTimestamp(startAtOperationTime)) {
          throw new Error('The saved Change Stream operation time is invalid.');
        }
        options.startAtOperationTime = startAtOperationTime;
      }

      stream = BookModel.watch([], options);
      if (leaseLost) throw new Error('The Book Change Stream lease was lost during startup.');

      console.info('[book stock watcher] Change Stream started.');
      while (!leaseLost) {
        const change = await stream.next();
        if (!change) {
          throw new Error('The Book Change Stream closed unexpectedly.');
        }
        if (leaseLost) break;

        await processStockChange(change);
        const checkpoint = await BookStockWatcherStateModel.updateOne(
          { key: BOOK_STOCK_WATCHER_STATE_ID, ownerId },
          {
            $set: {
              resumeToken: change._id,
              leaseUntil: new Date(Date.now() + LEASE_DURATION_MS),
            },
            $unset: { startAtOperationTime: 1 },
          }
        );
        if (checkpoint.matchedCount !== 1) {
          leaseLost = true;
          break;
        }
        reconnectDelay = 1_000;
      }

      if (!leaseLost) throw new Error('The Book Change Stream closed unexpectedly.');
    } catch (error) {
      console.error('[book stock watcher] Change Stream failed; reconnecting:', error);
      if (ownsLease && isResumeHistoryLost(error)) {
        console.error(
          '[book stock watcher] The saved resume token expired; restarting from the current MongoDB operation time.'
        );
        await BookStockWatcherStateModel.updateOne(
          { key: BOOK_STOCK_WATCHER_STATE_ID, ownerId },
          { $unset: { resumeToken: 1, startAtOperationTime: 1 } }
        );
      }
    } finally {
      if (heartbeat) clearInterval(heartbeat);
      if (stream) await stream.close().catch(() => undefined);
      if (ownsLease) {
        await releaseLease(ownerId).catch((error) => {
          console.error('[book stock watcher] Could not release its lease:', error);
        });
      }
    }

    await sleep(reconnectDelay);
    reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
  }
}

export function startBookStockChangeWatcher(): void {
  if (watcherGlobal.bookStockChangeWatcher?.runPromise) return;

  const state = watcherGlobal.bookStockChangeWatcher || {};
  watcherGlobal.bookStockChangeWatcher = state;
  state.runPromise = runWatcher().catch((error) => {
    console.error('[book stock watcher] Watcher stopped unexpectedly:', error);
    state.runPromise = undefined;
  });
}
