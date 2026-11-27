
import { NextResponse } from 'next/server';
import {
  getCatalog,
  filterCatalog,
  fallbackCatalog,
  createBook,
} from '@/services/bookService';

// This route runs dynamically for every request
export const dynamic = 'force-dynamic';

// This function handles GET requests to fetch books
export async function GET(request: Request) {
  // Get query parameters from the request URL
  const { searchParams } = new URL(request.url);

  // Get the search keyword and remove extra spaces
  const search = searchParams.get('search')?.trim() || '';

  // Get ISBN, book ID, and genre from the URL
  const isbn = searchParams.get('isbn');
  const id = searchParams.get('id');
  const genre = searchParams.get('genre');

  // Get the sorting option or use none by default
  const sort = searchParams.get('sort') || 'none';

  // Get maximum price and minimum rating from the URL
  const maxPriceParam = searchParams.get('maxPrice');
  const minRatingParam = searchParams.get('minRating');

  // Convert price and rating values into numbers
  const maxPrice = maxPriceParam === null ? undefined : Number(maxPriceParam);
  const minRating = minRatingParam === null ? undefined : Number(minRatingParam);

  // Make sure the page number is at least 1
  const page = Math.max(1, Number(searchParams.get('page')) || 1);

  // Get the number of books to show on one page
  const limit = Number(searchParams.get('limit'));

  // Check whether price and rating values are valid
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
    // Return 400 if the price or rating value is invalid
    return NextResponse.json(
      { error: 'maxPrice must be non-negative and minRating must be between 0 and 5.' },
      { status: 400 }
    );
  }

  try {
    // Get the complete book catalog from the service
    const catalog = await getCatalog();

    // Apply search, filters, sorting, and pagination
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

    // Check if the request is for one specific book
    if (isbn || id) {
      // Return 404 if the requested book is not found
      if (!result.book) {
        return NextResponse.json({ error: 'Book not found' }, { status: 404 });
      }

      // Return the book with a private cache duration of 30 seconds
      return NextResponse.json(
        { book: result.book },
        { headers: { 'Cache-Control': 'private, max-age=30' } }
      );
    }

    // Return the book list with caching settings
    return NextResponse.json(result.list, {
      headers: { 'Cache-Control': 'private, max-age=15, stale-while-revalidate=60' },
    });
  } catch (err) {
    // Log the error if fetching or filtering books fails
    console.error('[books GET error]:', err);

    // Return 503 if a single-book lookup is unavailable
    if (isbn || id) {
      return NextResponse.json(
        { error: 'Book lookup is temporarily unavailable.' },
        { status: 503 }
      );
    }

    // Get fallback books if the database is unavailable
    const fallback = fallbackCatalog(search, genre);

    // Apply filters and pagination to the fallback books
    const result = filterCatalog(fallback, {
      search,
      genre,
      sort,
      maxPrice,
      minRating,
      page,
      limit,
    });

    // Return fallback books with a 503 status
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

// This function handles POST requests to create a new book
export async function POST(request: Request) {
  try {
    // Read the incoming request body as JSON
    const body = await request.json();

    // Send the book data to the service to create a new book
    const result = await createBook(body);

    // Return an error if book creation fails
    if ('error' in result && result.error) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    // Return success with the created book and status 201
    return NextResponse.json({ success: true, book: result.book }, { status: 201 });
  } catch (err) {
    // Log the error if book creation fails unexpectedly
    console.error('[books POST error]:', err);

    // Return 500 if book creation fails
    return NextResponse.json({ error: 'Failed to create book in MongoDB' }, { status: 500 });
  }
}
