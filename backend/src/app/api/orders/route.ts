import { NextRequest, NextResponse } from 'next/server';
import { listOrders, createOrder, updateOrderStatus } from '@/services/orderService';
import { Order } from '@/types';
import { getAuthToken } from '@/lib/authCookie';
import { verifyToken } from '@/lib/jwt';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const token = getAuthToken(request);
    const payload = token ? verifyToken(token) : null;
    if (!payload || !payload.isEmailVerified) {
      return NextResponse.json(
        { error: 'Unauthorized. Please login.' },
        { status: 401 }
      );
    }
    const result = await listOrders(
      payload.userId,
      payload.role === 'admin'
    );
    return NextResponse.json(result);
  } catch (err) {
    console.error('[orders GET error]:', err);
    return NextResponse.json(
      { error: 'Failed to fetch orders.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const result = await createOrder(request, body);
    if ('error' in result && result.error) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json(
      {
        success: true,
        order: result.order,
        stockUpdates: result.stockUpdates,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[orders POST error]:', err);
    return NextResponse.json({ error: 'Failed to process order in MongoDB' }, { status: 500 });
  }
}


export async function PATCH(request: NextRequest) {
  try {
    //Read and verify authentication token
    const token = getAuthToken(request);
    const payload = token ? verifyToken(token) : null;
    //Check whether user is logged in
    if (!payload || !payload.isEmailVerified) {
      return NextResponse.json(
        { error: 'Unauthorized. Please login.' },
        { status: 401 }
      );
    }
    //Only admin can update order status
    if (payload.role !== 'admin') {
      return NextResponse.json(
        { error: 'Forbidden. Admin access required.' },
        { status: 403 }
      );
    }
    //Read request body
    const body = await request.json();
    if (!body.id || !body.status) {
      return NextResponse.json(
        { error: 'Order id and status are required.' },
        { status: 400 }
      );
    }
    //Update order status
    const result = await updateOrderStatus(
      body.id,
      body.status as Order['status']
    );
    if ('error' in result && result.error) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status }
      );
    }
    return NextResponse.json({
      success: true,
      order: result.order,
    });
  } catch (err) {
    console.error('[orders PATCH error]:', err);
    return NextResponse.json(
      { error: 'Failed to update order in MongoDB' },
      { status: 500 }
    );
  }
}

