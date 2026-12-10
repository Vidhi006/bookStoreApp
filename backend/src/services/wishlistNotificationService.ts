import { randomUUID } from 'crypto';
import { Types } from 'mongoose';
import connectMongoDB from '@/lib/mongodb';
import { getFrontendOrigin } from '@/lib/appUrls';
import { sendLowStockWishlistEmail } from '@/lib/resend';
import { crossedIntoLowStock, LOW_STOCK_THRESHOLD } from '@/config/stock';
import BookModel from '@/models/Book';
import BookLowStockCycleModel from '@/models/BookLowStockCycle';
import NotificationModel, {
  LOW_STOCK_WISHLIST_NOTIFICATION,
} from '@/models/Notification';
import UserModel, { IUser } from '@/models/User';

type BookStock = {
  id: string;
  title: string;
  stock: number;
};

type StockChange = BookStock & {
  previousStock: number;
  cycleId: string;
};

type EmailAttemptStatus = 'sent' | 'failed' | 'sending' | 'uncertain' | 'already-sent';

let notificationStoragePromise: Promise<void> | undefined;

export async function initializeWishlistNotificationStorage(): Promise<void> {
  if (!notificationStoragePromise) {
    notificationStoragePromise = (async () => {
      await NotificationModel.init();
      const indexes = await NotificationModel.collection.indexes();
      const previousUniqueIndex = indexes.find((index) => {
        const keys = Object.keys(index.key || {});
        return (
          index.unique === true &&
          keys.length === 3 &&
          index.key?.userId === 1 &&
          index.key?.bookId === 1 &&
          index.key?.type === 1
        );
      });
      if (previousUniqueIndex?.name) {
        await NotificationModel.collection.dropIndex(previousUniqueIndex.name);
        console.info('[wishlist notification] Replaced the legacy per-book index.');
      }
      await BookLowStockCycleModel.init();
    })().catch((error) => {
      notificationStoragePromise = undefined;
      throw error;
    });
  }
  await notificationStoragePromise;
}

async function getOrStartLowStockCycle(
  bookId: string,
  stock: number,
  proposedCycleId: string
): Promise<string> {
  try {
    const cycle = await BookLowStockCycleModel.findOneAndUpdate(
      { bookId, isLowStock: { $ne: true } },
      {
        $set: { cycleId: proposedCycleId, isLowStock: true, stock },
        $setOnInsert: { bookId },
      },
      { upsert: true, returnDocument: 'after' }
    ).lean();
    if (cycle) return cycle.cycleId;
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) {
      throw error;
    }
  }

  const activeCycle = await BookLowStockCycleModel.findOne({
    bookId,
    isLowStock: true,
  })
    .select('cycleId')
    .lean();
  if (!activeCycle) throw new Error(`Could not establish a low-stock cycle for book ${bookId}.`);
  return activeCycle.cycleId;
}

function lowStockMessage(bookTitle: string, stock: number): string {
  return stock === 0
    ? `${bookTitle} is out of stock.`
    : `Only ${stock} ${stock === 1 ? 'copy' : 'copies'} of ${bookTitle} are left! Hurry up and order now.`;
}

async function createNotificationAndSendEmail(
  userId: Types.ObjectId | string,
  book: BookStock,
  cycleId: string
): Promise<void> {
  const filter = {
    userId,
    bookId: book.id,
    type: LOW_STOCK_WISHLIST_NOTIFICATION,
    cycleId,
  };
  try {
    await NotificationModel.updateOne(
      filter,
      {
        $setOnInsert: {
          bookTitle: book.title,
          stockAtNotification: book.stock,
          message: lowStockMessage(book.title, book.stock),
          isRead: false,
          emailSent: false,
          emailStatus: 'pending',
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );
  } catch (error) {
    if (!(error && typeof error === 'object' && 'code' in error && error.code === 11000)) {
      throw error;
    }
  }

  const notification = await NotificationModel.findOne(filter).select('_id');
  if (notification) await attemptLowStockEmail(notification._id, userId);
}

async function notifyCurrentWishlistUsers(
  book: BookStock,
  cycleId: string
): Promise<void> {
  const users = await UserModel.find({ wishlist: book.id }).select('_id');
  for (const user of users) {
    try {
      await createNotificationAndSendEmail(user._id, book, cycleId);
    } catch (error) {
      console.error(
        `[wishlist notification] Could not notify user ${user._id} about book ${book.id}:`,
        error
      );
      throw error;
    }
  }
}

export async function processBookStockUpdate(change: StockChange): Promise<void> {
  await connectMongoDB();
  await initializeWishlistNotificationStorage();

  if (change.stock > LOW_STOCK_THRESHOLD) {
    await BookLowStockCycleModel.updateOne(
      { bookId: change.id },
      { $set: { isLowStock: false, stock: change.stock } }
    );
    return;
  }

  if (!crossedIntoLowStock(change.previousStock, change.stock)) return;

  const cycleId = await getOrStartLowStockCycle(
    change.id,
    change.stock,
    change.cycleId
  );
  await notifyCurrentWishlistUsers(change, cycleId);
}

export async function notifyUserForLowStockWishlistAddition(
  userId: string,
  bookId: string
): Promise<void> {
  await connectMongoDB();
  await initializeWishlistNotificationStorage();

  const [book, user] = await Promise.all([
    BookModel.findOne({ id: bookId }).select('id title stock').lean(),
    UserModel.findOne({ _id: userId, wishlist: bookId }).select('_id'),
  ]);
  if (!book || !user || book.stock > LOW_STOCK_THRESHOLD) return;

  const cycleId = await getOrStartLowStockCycle(
    book.id,
    book.stock,
    `initial-${randomUUID()}`
  );
  await createNotificationAndSendEmail(user._id, book, cycleId);
}


export async function attemptLowStockEmail(
  notificationId: string | Types.ObjectId,
  userId: string | Types.ObjectId
): Promise<{ sent: boolean; status: EmailAttemptStatus }> {
  await connectMongoDB();
  const claimToken = randomUUID();
  const notification = await NotificationModel.findOneAndUpdate(
    {
      _id: notificationId,
      userId,
      type: LOW_STOCK_WISHLIST_NOTIFICATION,
      emailSent: { $ne: true },
      $or: [
        { emailStatus: { $in: ['pending', 'failed'] } },
        { emailStatus: { $exists: false } },
      ],
    },
    {
      $set: { emailStatus: 'sending', emailClaimToken: claimToken },
      $unset: { emailError: 1 },
    },
    //This tells MongoDB to return the updated notification document, not the document as it was before the update
    { returnDocument: 'after' }
  );

  if (!notification) {
    const current = await NotificationModel.findOne({ _id: notificationId, userId })
      .select('emailSent emailStatus');
    if (!current || current.emailSent || current.emailStatus === 'sent') {
      return { sent: false, status: 'already-sent' };
    }
    if (current.emailStatus === 'uncertain') {
      return { sent: false, status: 'uncertain' };
    }
    return { sent: false, status: 'sending' };
  }

  let user: Pick<IUser, 'name' | 'email'> | null = null;
  let bookTitle = notification.bookTitle;
  let stock = notification.stockAtNotification;
  try {
    user = await UserModel.findById(userId).select('name email');
    if (!user?.email?.trim()) {
      await NotificationModel.updateOne(
        { _id: notification._id, emailClaimToken: claimToken },
        {
          $set: { emailStatus: 'failed', emailError: 'User email is unavailable.' },
          $unset: { emailClaimToken: 1 },
        }
      );
      return { sent: false, status: 'failed' };
    }

    if (!bookTitle || typeof stock !== 'number') {
      const book = await BookModel.findOne({ id: notification.bookId }).select('title stock');
      bookTitle = bookTitle || book?.title;
      stock =
        typeof stock === 'number'
          ? stock
          : Number(notification.message.match(/Only (\d+)/)?.[1] || book?.stock || 0);
    }
    if (!bookTitle || typeof stock !== 'number') {
      await NotificationModel.updateOne(
        { _id: notification._id, emailClaimToken: claimToken },
        {
          $set: { emailStatus: 'failed', emailError: 'Book details are unavailable.' },
          $unset: { emailClaimToken: 1 },
        }
      );
      return { sent: false, status: 'failed' };
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Email could not be prepared.';
    await NotificationModel.updateOne(
      { _id: notification._id, emailClaimToken: claimToken },
      {
        $set: { emailStatus: 'failed', emailError: errorMessage },
        $unset: { emailClaimToken: 1 },
      }
    );
    console.error(`[wishlist notification] Could not prepare email ${notification._id}:`, error);
    return { sent: false, status: 'failed' };
  }

  let delivery;
  try {
    const bookUrl = `${getFrontendOrigin()}/books/${encodeURIComponent(notification.bookId)}`;
    delivery = await sendLowStockWishlistEmail(
      user.email,
      user.name,
      bookTitle,
      stock,
      bookUrl
    );
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Email delivery outcome is unknown.';
    try {
      await NotificationModel.updateOne(
        { _id: notification._id, emailClaimToken: claimToken },
        {
          $set: { emailStatus: 'uncertain', emailError: errorMessage },
          $unset: { emailClaimToken: 1 },
        }
      );
    } catch (updateError) {
      console.error(`[wishlist notification] Could not record uncertain email ${notification._id}:`, updateError);
    }
    console.error(`[wishlist notification] Email outcome is uncertain for ${notification._id}:`, error);
    return { sent: false, status: 'uncertain' };
  }

  if (!delivery.success) {
    try {
      await NotificationModel.updateOne(
        { _id: notification._id, emailClaimToken: claimToken },
        {
          $set: {
            emailStatus: delivery.retryable ? 'failed' : 'uncertain',
            emailError: delivery.error || 'Email delivery failed.',
          },
          $unset: { emailClaimToken: 1 },
        }
      );
    } catch (error) {
      console.error(`[wishlist notification] Could not record email failure ${notification._id}:`, error);
      return { sent: false, status: 'sending' };
    }
    return { sent: false, status: delivery.retryable ? 'failed' : 'uncertain' };
  }

  try {
    await NotificationModel.updateOne(
      { _id: notification._id, emailClaimToken: claimToken },
      {
        $set: {
          emailStatus: 'sent',
          emailSent: true,
          emailSentAt: new Date(),
        },
        $unset: { emailClaimToken: 1, emailError: 1 },
      }
    );
  } catch (error) {
    console.error(
      `[wishlist notification] Email succeeded but status could not be recorded for ${notification._id}:`,
      error
    );
    return { sent: true, status: 'sending' };
  }
  return { sent: true, status: 'sent' };
}
