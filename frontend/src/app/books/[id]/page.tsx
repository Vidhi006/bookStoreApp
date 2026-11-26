import type { Metadata } from 'next';
import { BookDetailClient } from '@/components/site/BookDetailClient';
import { getPublicSiteOrigin, getServerBook } from '@/services/serverBookData';

export const dynamic = 'force-dynamic';

interface BookPageProps {
  params: { id: string };
}

export async function generateMetadata({ params }: BookPageProps): Promise<Metadata> {
  const [bookData, siteOrigin] = await Promise.all([
    getServerBook(params.id),
    getPublicSiteOrigin(),
  ]);
  const canonicalUrl = bookData.book
    ? `${siteOrigin || ''}/books/${encodeURIComponent(params.id)}`
    : undefined;

  if (!bookData.book) {
    return {
      title: bookData.notFound ? 'Book not found | Bookstore' : 'Book unavailable | Bookstore',
      description: bookData.notFound
        ? 'This book could not be found in the Bookstore catalogue.'
        : 'Book details are temporarily unavailable.',
      robots: { index: false, follow: true },
    };
  }

  const { book } = bookData;
  const title = `${book.title} by ${book.author} | Bookstore`;
  const description =
    `${book.description} Buy ${book.title} by ${book.author} from Bookstore.`
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160);

  return {
    metadataBase: siteOrigin ? new URL(siteOrigin) : undefined,
    title,
    description,
    alternates: canonicalUrl ? { canonical: canonicalUrl } : undefined,
    openGraph: {
      type: 'website',
      url: canonicalUrl,
      title,
      description,
      images: book.coverImage ? [book.coverImage] : undefined,
    },
  };
}

export default async function BookDetailPage({ params }: BookPageProps) {
  const result = await getServerBook(params.id);

  return (
    <BookDetailClient
      bookId={params.id}
      initialBook={result.book}
      initialError={result.error}
      initialNotFound={result.notFound}
    />
  );
}
