import { NextResponse } from 'next/server';
import {
  getCatalog,
  filterCatalog,
  fallbackCatalog,
  createBook,
} from '@/services/bookService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const search = searchParams.get('search')?.trim() || '';
  const isbn = searchParams.get('isbn');
  const id = searchParams.get('id');
  const genre = searchParams.get('genre');
  const sort = searchParams.get('sort') || 'none';
  const maxPriceParam = searchParams.get('maxPrice');
  const minRatingParam = searchParams.get('minRating');
  const maxPrice = maxPriceParam === null ? undefined : Number(maxPriceParam);
  const minRating = minRatingParam === null ? undefined : Number(minRatingParam);
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const limit = Number(searchParams.get('limit'));

  if (
    (maxPriceParam !== null &&
      (maxPriceParam.trim() === '' ||
        !Number.isFinite(Number(maxPriceParam)) ||
        Number(maxPriceParam) < 0)) ||
    (minRatingParam !== null &&
      (minRatingParam.trim() === '' ||
        !Number.isFinite(Number(minRatingParam)) ||
        Number(minRatingParam) < 0 ||
        Number(minRatingParam) > 5))
  ) {
    return NextResponse.json(
      { error: 'maxPrice must be non-negative and minRating must be between 0 and 5.' },
      { status: 400 }
    );
  }

  try {
    const catalog = await getCatalog();
    const result = filterCatalog(catalog, {
      search,
      isbn,
      id,
      genre,
      sort,
      maxPrice,
      minRating,
      page,
      limit,
    });

    if (isbn || id) {
      if (!result.book) {
        return NextResponse.json({ error: 'Book not found' }, { status: 404 });
      }
      return NextResponse.json(
        { book: result.book },
        { headers: { 'Cache-Control': 'private, max-age=30' } }
      );
    }

    return NextResponse.json(result.list, {
      headers: { 'Cache-Control': 'private, max-age=15, stale-while-revalidate=60' },
    });
  } catch (err) {
    console.error('[books GET error]:', err);
    if (isbn || id) {
      return NextResponse.json(
        { error: 'Book lookup is temporarily unavailable.' },
        { status: 503 }
      );
    }

    const fallback = fallbackCatalog(search, genre);
    const result = filterCatalog(fallback, {
      search,
      genre,
      sort,
      maxPrice,
      minRating,
      page,
      limit,
    });
    return NextResponse.json(
      {
        ...result.list,
        fallback: true,
        error: 'Database unavailable; returning the filtered fallback catalog.',
      },
      { status: 503 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const result = await createBook(body);
    if ('error' in result && result.error) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({ success: true, book: result.book }, { status: 201 });
  } catch (err) {
    console.error('[books POST error]:', err);
    return NextResponse.json({ error: 'Failed to create book in MongoDB' }, { status: 500 });
  }
}
