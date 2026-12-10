import { NextRequest, NextResponse } from 'next/server';
import {
  getUserPurchases,
  findUserById,
  sanitizeUser,
  updateUserProfile,
} from '@/lib/authStore';
import { verifyToken } from '@/lib/jwt';
import { getAuthToken } from '@/lib/authCookie';
import { notifyUserForLowStockWishlistAddition } from '@/services/wishlistNotificationService';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const token = getAuthToken(request);
    if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

    const payload = verifyToken(token);
    if (!payload) return NextResponse.json({ error: 'Invalid or expired token.' }, { status: 401 });

    const user = await findUserById(payload.userId);
    if (!user) return NextResponse.json({ error: 'User not found.' }, { status: 404 });

    const purchases = await getUserPurchases(payload.userId);
    return NextResponse.json({ success: true, user: sanitizeUser(user), purchases });
  } catch (err) {
    console.error('[profile]', err);
    return NextResponse.json({ error: 'Internal server error.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const token = getAuthToken(request);
    if (!token) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });

    const payload = verifyToken(token);
    if (!payload) return NextResponse.json({ error: 'Invalid or expired token.' }, { status: 401 });

    const body = await request.json();
    const requestedWishlist: string[] | undefined = Array.isArray(body.wishlist)
      ? Array.from(new Set<string>(
          body.wishlist.filter((id: unknown): id is string => typeof id === 'string')
        ))
      : undefined;
    const currentUser = requestedWishlist
      ? await findUserById(payload.userId)
      : null;
    const addedWishlistBookIds = requestedWishlist?.filter(
      (bookId) => !currentUser?.wishlist.includes(bookId)
    ) || [];
    const updated = await updateUserProfile(payload.userId, {
      name: body.name,
      mobile: body.mobile,
      addresses: body.addresses,
      wishlist: requestedWishlist,
    });

    if (!updated) return NextResponse.json({ error: 'User not found.' }, { status: 404 });

    for (const bookId of addedWishlistBookIds) {
      try {
        await notifyUserForLowStockWishlistAddition(payload.userId, bookId);
      } catch (error) {
        console.error(
          `[wishlist notification] Could not process newly wishlisted book ${bookId}:`,
          error
        );
      }
    }

    return NextResponse.json({ success: true, user: sanitizeUser(updated) });
  } catch (err) {
    console.error('[profile PATCH]', err);
    return NextResponse.json({ error: 'Could not update profile.' }, { status: 500 });
  }
}
