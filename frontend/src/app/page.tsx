import { HomeCatalogClient } from '@/components/site/HomeCatalogClient';
import { getServerCatalog } from '@/services/serverBookData';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams: Record<string, string | string[] | undefined>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const { state, response } = await getServerCatalog(searchParams);
  return <HomeCatalogClient initialState={state} initialCatalog={response} />;
}
