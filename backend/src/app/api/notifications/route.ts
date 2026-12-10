import mongoose from 'mongoose';
import { NextRequest, NextResponse } from 'next/server';
import connectMongoDB from '@/lib/mongodb';
import { getAuthToken } from '@/lib/authCookie';
import { verifyToken } from '@/lib/jwt';
import { attemptLowStockEmail } from '@/services/wishlistNotificationService';
import BookModel from '@/models/Book';
import BookLowStockCycleModel from '@/models/BookLowStockCycle';
import UserModel from '@/models/User';
import NotificationModel, {
  LOW_STOCK_WISHLIST_NOTIFICATION,
} from '@/models/Notification';
import { isActiveLowStock, LOW_STOCK_THRESHOLD } from '@/config/stock';

export const dynamic = 'force-dynamic';

function getAuthenticatedUserId(request: NextRequest): string | null {
  const token = getAuthToken(request);
  if (!token) return null;
  return verifyToken(token)?.userId || null;
}

export async function GET(request: NextRequest) {
  try {
    const userId = getAuthenticatedUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    await connectMongoDB();
    const user = await UserModel.findById(userId).select('_id wishlist');
    if (!user) {
      return NextResponse.json({ error: 'User not found.' }, { status: 404 });
    }

    const wishlistBookIds = Array.from(new Set(user.wishlist));
    if (wishlistBookIds.length === 0) {
      return NextResponse.json({ success: true, notifications: [] });
    }

    const books = await BookModel.find({
      id: { $in: wishlistBookIds },
      stock: { $gt: 0, $lte: LOW_STOCK_THRESHOLD },
    })
      .select('id title stock')
      .lean();
    if (books.length === 0) {
      return NextResponse.json({ success: true, notifications: [] });
    }

    const activeCycles = await BookLowStockCycleModel.find({
      bookId: { $in: books.map((book) => book.id) },
      isLowStock: true,
    })
      .select('bookId cycleId')
      .lean();
    if (activeCycles.length === 0) {
      return NextResponse.json({ success: true, notifications: [] });
    }

    const notifications = await NotificationModel.find({
      userId: user._id,
      type: LOW_STOCK_WISHLIST_NOTIFICATION,
      bookId: { $in: activeCycles.map((cycle) => cycle.bookId) },
      cycleId: { $in: activeCycles.map((cycle) => cycle.cycleId) },
    })
      .sort({ createdAt: -1 })
      .lean();
    const booksById = new Map(books.map((book) => [book.id, book]));
    const activeCycleByBookId = new Map(
      activeCycles.map((cycle) => [cycle.bookId, cycle.cycleId])
    );
    //flatMap() in sab results ko combine karke ek simple array bana deta h
    const currentWishlistNotifications = notifications.flatMap((notification) => {
      const book = booksById.get(notification.bookId);
      if (
        !book ||
        !isActiveLowStock(book.stock) ||
        activeCycleByBookId.get(book.id) !== notification.cycleId
      ) {
        return [];
      }

      const bookTitle = book.title;
      const stock = book.stock;
      return [
        {
          id: String(notification._id),
          bookId: book.id,
          bookTitle,
          stock,
          cycleId: notification.cycleId,
          type: notification.type,
          message: `Only ${stock} ${stock === 1 ? 'copy' : 'copies'} of ${bookTitle} are left! Hurry up and order now.`,
          isRead: notification.isRead,
          emailStatus: notification.emailStatus || (notification.emailSent ? 'sent' : 'failed'),
          emailError: notification.emailError,
          createdAt: notification.createdAt.toISOString(),
        },
      ];
    });

    return NextResponse.json({
      success: true,
      notifications: currentWishlistNotifications,
    });
  } catch (error) {
    console.error('[notifications GET]', error);
    return NextResponse.json({ error: 'Could not load notifications.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const userId = getAuthenticatedUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    await connectMongoDB();
    const body = await request.json();
    if (typeof body.notificationId !== 'string' || !mongoose.isValidObjectId(body.notificationId)) {
      return NextResponse.json({ error: 'A valid notificationId is required.' }, { status: 400 });
    }

    const notification = await NotificationModel.findOneAndUpdate(
      {
        _id: body.notificationId,
        userId,
        type: LOW_STOCK_WISHLIST_NOTIFICATION,
      },
      { $set: { isRead: true } },
      { returnDocument: 'after' }
    );
    if (!notification) {
      return NextResponse.json({ error: 'Notification not found.' }, { status: 404 });
    }

    return NextResponse.json({ success: true, isRead: notification.isRead });
  } catch (error) {
    console.error('[notifications PATCH]', error);
    return NextResponse.json({ error: 'Could not mark notification as read.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = getAuthenticatedUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }

    await connectMongoDB();
    const body = await request.json();
    if (typeof body.notificationId !== 'string' || !mongoose.isValidObjectId(body.notificationId)) {
      return NextResponse.json({ error: 'A valid notificationId is required.' }, { status: 400 });
    }

    const exists = await NotificationModel.exists({
      _id: body.notificationId,
      userId,
      type: LOW_STOCK_WISHLIST_NOTIFICATION,
    });
    if (!exists) {
      return NextResponse.json({ error: 'Notification not found.' }, { status: 404 });
    }

    const attempt = await attemptLowStockEmail(body.notificationId, userId);
    const notification = await NotificationModel.findOne({
      _id: body.notificationId,
      userId,
    }).select('emailStatus emailError');

    return NextResponse.json({
      success: attempt.sent,
      emailStatus: notification?.emailStatus,
      status: attempt.status,
      error: notification?.emailError,
    });
  } catch (error) {
    console.error('[notifications POST]', error);
    return NextResponse.json({ error: 'Could not retry notification email.' }, { status: 500 });
  }
}
