import { connection } from 'next/server';
import { serverApi } from '@/lib/api';
import { Discover } from '@/components/discover';
import type { Product, Shop } from '@lilac/api-client';

/**
 * Kept ready-made and refreshed in the background, so it opens without waiting for the database.
 * Discover then checks for anything newer once it is on screen.
 */
export const revalidate = 30;

type Feed = { shops: Shop[]; products: Product[]; categories: string[] };

export default async function Page() {
  let data: Feed | null = null;
  try {
    data = await serverApi<Feed>('/discover', revalidate);
  } catch (e) {
    if (process.env.NEXT_PHASE !== 'phase-production-build') throw e;
  }
  if (!data) {
    // Built somewhere without the API, such as CI: make the page on each visit instead.
    await connection();
    data = await serverApi<Feed>('/discover');
  }
  return <Discover initial={data} />;
}
