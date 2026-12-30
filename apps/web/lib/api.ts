import { createClient } from '@lilac/api-client';
export const api = createClient('/api/v1', () =>
  typeof window === 'undefined' ? null : localStorage.getItem('lilac-token'),
);
/** `keep` is how many seconds an answer may be reused for; only for things that are the same for everyone. */
export async function serverApi<T>(path: string, keep = 0): Promise<T> {
  const r = await fetch(`${process.env.API_URL || 'http://127.0.0.1:8000'}/api/v1${path}`, {
    ...(keep ? { next: { revalidate: keep } } : { cache: 'no-store' }),
  });
  if (!r.ok) throw new Error('The Nook service is unavailable. Please try again.');
  return r.json() as Promise<T>;
}
export const appName = process.env.NEXT_PUBLIC_APP_NAME || 'nook';
