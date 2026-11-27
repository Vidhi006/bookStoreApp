
import connectMongoDB from '@/lib/mongodb';
import BookModel from '@/models/Book';
import { mapBook } from '@/lib/mappers';
import { getCachedCatalog, setCachedCatalog, invalidateCatalogCache } from '@/lib/catalogCache';
import { INITIAL_BOOKS } from '@/data/initialBooks';
import { Book } from '@/types';

// Set the maximum number of books allowed per page
const MAX_LIMIT = 200;

// Track whether initial books have already been checked
let seedChecked = false;

// Add initial books to MongoDB if the collection is empty
async function ensureBaseSeed() {
  // Stop if the initial books have already been checked
  if (seedChecked) return;

  // Get the estimated number of documents in the collection
  const count = await BookModel.estimatedDocumentCount();

  // Insert initial books if the collection is empty
  if (count === 0) {
    await BookModel.insertMany(INITIAL_BOOKS, { ordered: false }).catch(() => {
      // Ignore duplicate-key errors because the collection is already usable
    });
  }

  // Mark the initial book check as completed
  seedChecked = true;
}

// Fetch all books from MongoDB or cache
export async function getCatalog(): Promise<Book[]> {
  // Check whether the catalog is already available in cache
  const cached = getCachedCatalog();

  // Return cached books if available
  if (cached) return cached;

  // Connect to MongoDB
  await connectMongoDB();

  // Make sure initial books are available in the collection
  await ensureBaseSeed();

  // Fetch books and sort them by newest creation date
  const docs = await BookModel.find().sort({ createdAt: -1 }).lean();

  // Convert MongoDB documents into the application's Book format
  const books = docs.map(mapBook);

  // Store the fetched books in cache
  setCachedCatalog(books);

  // Return the books
  return books;
}

// Apply search, filters, sorting, and pagination to the catalog
export function filterCatalog(
  catalog: Book[],
  params: {
    search?: string;
    isbn?: string | null;
    id?: string | null;
    genre?: string | null;
    sort?: string;
    maxPrice?: number;
    minRating?: number;
    page?: number;
    limit?: number;
  }
) {
  // Get the search keyword and remove extra spaces
  const search = params.search?.trim() || '';

  // Get ISBN, book ID, and genre filters
  const isbn = params.isbn;
  const id = params.id;
  const genre = params.genre;

  // Get the sorting option or use none by default
  const sort = params.sort || 'none';

  // Convert the requested page into a number
  const requestedPage = Number(params.page);

  // Make sure the page number is a valid positive integer
  const page =
    Number.isFinite(requestedPage) && requestedPage > 0
      ? Math.floor(requestedPage)
      : 1;

  // Convert the requested limit into a number
  const requestedLimit = Number(params.limit);

  // Validate the limit and prevent it from exceeding MAX_LIMIT
  const limit =
    Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.min(Math.max(1, Math.floor(requestedLimit)), MAX_LIMIT)
      : 0;

  // Find one specific book if ISBN or ID is provided
  if (isbn || id) {
    const book = catalog.find((item) => item.isbn === isbn || item.id === id);

    // Return the matching book
    return { book, list: null as null };
  }

  // Start filtering with the complete catalog
  let result = catalog;

  // Filter books by genre if a specific genre is selected
  if (genre && genre !== 'All') {
    result = result.filter((book) => book.genre === genre);
  }

  // Filter books by title, author, or ISBN
  if (search) {
    const query = search.toLowerCase();
    result = result.filter(
      (book) =>
        book.title.toLowerCase().includes(query) ||
        book.author.toLowerCase().includes(query) ||
        book.isbn.toLowerCase().includes(query)
    );
  }

  // Show books whose price is less than or equal to the maximum price
  const maxPrice = params.maxPrice;
  if (maxPrice !== undefined) {
    result = result.filter((book) => book.price <= maxPrice);
  }

  // Show books whose rating is greater than or equal to the minimum rating
  const minRating = params.minRating;
  if (minRating !== undefined) {
    result = result.filter((book) => book.rating >= minRating);
  }

  // Sort books from lowest to highest price
  if (sort === 'price-asc') {
    result = [...result].sort((a, b) => a.price - b.price);
  // Sort books from highest to lowest price
  } else if (sort === 'price-desc') {
    result = [...result].sort((a, b) => b.price - a.price);
  // Sort books by highest rating first
  } else if (sort === 'rating-desc') {
    result = [...result].sort((a, b) => b.rating - a.rating);
  // Sort books by newest published year first
  } else if (sort === 'newest') {
    result = [...result].sort((a, b) => b.publishedYear - a.publishedYear);
  }

  // Get the total number of books after filtering
  const total = result.length;

  // Calculate the total number of pages
  const totalPages = limit ? Math.max(1, Math.ceil(total / limit)) : 1;

  // Make sure the requested page does not exceed the available pages
  const safePage = Math.min(page, totalPages);

  // Get only the books required for the current page
  const books = limit ? result.slice((safePage - 1) * limit, safePage * limit) : result;

  // Return the filtered books and pagination details
  return {
    book: null as null,
    list: {
      count: books.length,
      total,
      page: safePage,
      limit: limit || total,
      totalPages,
      books,
    },
  };
}

// Return initial books if the database is unavailable
export function fallbackCatalog(search?: string | null, genre?: string | null): Book[] {
  // Start with the initial book list
  let fallback = INITIAL_BOOKS;

  // Filter initial books by genre
  if (genre && genre !== 'All') fallback = fallback.filter((b) => b.genre === genre);

  // Filter initial books by title or author
  if (search) {
    const q = search.toLowerCase();
    fallback = fallback.filter(
      (b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q)
    );
  }

  // Return the filtered fallback books
  return fallback;
}

// Create a new book in MongoDB
export async function createBook(body: Record<string, unknown>) {
  // Connect to MongoDB
  await connectMongoDB();

  // Check whether all required book fields are provided
  if (!body.title || !body.author || !body.isbn || body.price === undefined) {
    return { error: 'Missing required book fields (title, author, isbn, price)', status: 400 as const };
  }

  // Check whether a book with the same ISBN already exists
  const existing = await BookModel.findOne({ isbn: body.isbn });
  if (existing) {
    return { error: 'A book with this ISBN already exists.', status: 409 as const };
  }

  // Create a new book document in MongoDB
  const created = await BookModel.create({
    id: `b${Date.now()}`,
    title: body.title as string,
    author: body.author as string,
    isbn: body.isbn as string,
    price: Number(body.price),
    originalPrice: body.originalPrice ? Number(body.originalPrice) : undefined,
    rating: Number(body.rating) || 4.5,
    reviewCount: Number(body.reviewCount) || 0,
    reviews: (Array.isArray(body.reviews) ? body.reviews : []) as Book['reviews'],
    genre: (body.genre || 'Fiction') as Book['genre'],
    stock: Number(body.stock) || 10,
    description: (body.description || '') as string,
    publishedYear: Number(body.publishedYear) || new Date().getFullYear(),
    language: (body.language || 'English') as string,
    pages: body.pages ? Number(body.pages) : undefined,
    publisher: (body.publisher || undefined) as string | undefined,
    coverImage:
      (body.coverImage as string) ||
      'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=400&q=80',
    badge: (body.badge || 'New') as string,
  });

  // Clear the old catalog cache because a new book has been added
  invalidateCatalogCache();

  // Return the created book in the application's Book format
  return { book: mapBook(created) as Book, status: 201 as const };
}
