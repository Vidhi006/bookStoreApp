import mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';
import { NextRequest } from 'next/server';
import connectMongoDB from '@/lib/mongodb';
import OrderModel from '@/models/Order';
import type { IOrder } from '@/models/Order';
import BookModel from '@/models/Book';
import { mapOrder } from '@/lib/mappers';
import { invalidateCatalogCache } from '@/lib/catalogCache';
import { addPurchaseToUser } from '@/lib/authStore';
import { verifyToken } from '@/lib/jwt';
import { Order } from '@/types';
import { getAuthToken } from '@/lib/authCookie';

class StockUnavailableError extends Error {}

async function supportsMongoTransactions(): Promise<boolean> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('MongoDB is not connected.');
  const hello = await db.admin().command({ hello: 1 });
  return Boolean(hello.setName || hello.msg === 'isdbgrid');
}

export async function listOrders(userId: string, isAdmin: boolean) {
  await connectMongoDB();
  const filter = isAdmin ? {} : { userId };
  const orderQueue = await OrderModel.find(filter).sort({ queuePosition: 1 });
  return {
    totalInQueue: orderQueue.length,
    orders: orderQueue.map(mapOrder),
  };
}

export async function createOrder(request: NextRequest, body: Record<string, unknown>) {
  const token = getAuthToken(request);
  const payload = token ? verifyToken(token) : null;
  if (!payload) {
    return {
      error: 'Please login to place an order.',
      status: 401 as const,
    };
  }
  if (!payload.isEmailVerified) {
    return {
      error: 'Please verify your email before placing an order.',
      status: 403 as const,
    };
  }
  await connectMongoDB();
  if (!body.customerName || !Array.isArray(body.items) || body.items.length === 0) {
    return {
      error: 'Customer name and at least one cart item are required.',
      status: 400 as const,
    };
  }

  const items = body.items as { book?: { id?: string }; quantity?: number }[];

  const requested = new Map<string, number>();
  for (const item of items) {
    const bookId = item?.book?.id;
    const quantity = Math.floor(Number(item?.quantity));
    if (!bookId || !Number.isFinite(quantity) || quantity <= 0) {
      return {
        error: 'Every cart item needs a valid book and quantity.',
        status: 400 as const,
      };
    }
    requested.set(bookId, (requested.get(bookId) || 0) + quantity);
  }

  const orderId = `ORD-${Date.now().toString(36).toUpperCase()}`;
  const reserved: { id: string; quantity: number; stock: number }[] = [];
  let created: IOrder | null = null;
  const orderData = (queuePosition: number) => ({
    id: orderId,
    customerName: body.customerName as string,
    customerEmail: (body.customerEmail || 'customer@example.com') as string,
    shippingAddress: (body.shippingAddress || 'Standard Delivery') as string,
    items: body.items as Order['items'],
    totalAmount: Number(body.totalAmount) || 0,
    status: 'Pending' as const,
    createdAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    orderDate: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric' }),
    queuePosition: queuePosition + 1,
    ...(payload?.userId ? { userId: payload.userId } : {}),
  });

  const reserveStock = async (session?: ClientSession) => {
    reserved.length = 0;
    for (const [bookId, quantity] of Array.from(requested.entries())) {
      const update = BookModel.findOneAndUpdate(
        { id: bookId, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      const updated = await update;
      if (!updated) {
        const existingQuery = BookModel.findOne({ id: bookId });
        if (session) existingQuery.session(session);
        const existing = await existingQuery.lean();
        const message = existing
          ? `Only ${existing.stock} ${existing.stock === 1 ? 'copy' : 'copies'} of "${existing.title}" left in stock.`
          : 'One of the books in your cart is no longer available.';
        throw new StockUnavailableError(message);
      }

      reserved.push({ id: updated.id, quantity, stock: updated.stock });
    }
  };

  if (await supportsMongoTransactions()) {
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        await reserveStock(session);
        const count = await OrderModel.countDocuments().session(session);
        const [order] = await OrderModel.create([orderData(count)], { session });
        created = order;
      });
    } catch (error) {
      if (error instanceof StockUnavailableError) {
        return { error: error.message, status: 409 as const };
      }
      throw error;
    } finally {
      await session.endSession();
    }
  } else {
    try {
      await reserveStock();
    } catch (error) {
      if (error instanceof StockUnavailableError) {
        return { error: error.message, status: 409 as const };
      }
      throw error;
    }

    try {
      const count = await OrderModel.countDocuments();
      created = await OrderModel.create(orderData(count));
    } catch (error) {
      await Promise.all(
        reserved.map((line) =>
          BookModel.updateOne({ id: line.id }, { $inc: { stock: line.quantity } })
        )
      );
      invalidateCatalogCache();
      throw error;
    }
  }

  if (!created) throw new Error('The order transaction completed without creating an order.');
  invalidateCatalogCache();

  if (payload?.userId) {
    const purchaseItems = (
      body.items as {
        book: { id: string; title: string; author: string; price: number; coverImage?: string };
        quantity: number;
      }[]
    ).map((i) => ({
      bookId: i.book.id,
      title: i.book.title,
      author: i.book.author,
      price: i.book.price,
      quantity: i.quantity,
      coverImage: i.book.coverImage,
    }));
    await addPurchaseToUser(payload.userId, {
      orderId,
      items: purchaseItems,
      totalAmount: Number(body.totalAmount) || 0,
      shippingAddress: String(body.shippingAddress || 'Standard Delivery'),
    }).catch(() => { });
  }

  const newOrder: Order = mapOrder(created);
  return {
    status: 201 as const,
    success: true,
    order: newOrder,
    stockUpdates: reserved.map((line) => ({ id: line.id, stock: line.stock })),
  };
}

export async function updateOrderStatus(id: string, status: Order['status']) {
  await connectMongoDB();
  const updated = await OrderModel.findOneAndUpdate({ id }, { status }, { new: true });
  if (!updated) {
    return { error: 'Order not found', status: 404 as const };
  }
  return { success: true, order: mapOrder(updated), status: 200 as const };
}
