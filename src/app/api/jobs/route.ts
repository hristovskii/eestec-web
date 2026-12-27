import { createHash, timingSafeEqual } from 'node:crypto';

import { finishInterruptedDeletions } from '@/features/members/server';
import { env } from '@/shared/config/env';
import { serviceClient } from '@/shared/data/supabase/clients';
import { removeUnusedFiles } from '@/shared/data/supabase/storage-cleanup';

export const maxDuration = 60;

const digest = (value: string) => createHash('sha256').update(value).digest();

// The hourly work SQL cannot do (files and accounts, D49). Only the database's timer knows the secret.
export async function POST(request: Request) {
  if (!env.JOBS_SECRET || env.DATA_SOURCE !== 'supabase') return new Response('Not found', { status: 404 });
  const given = request.headers.get('authorization') ?? '';
  if (!timingSafeEqual(digest(given), digest(`Bearer ${env.JOBS_SECRET}`)))
    return new Response('Unauthorized', { status: 401 });

  // One failing must not stop the other.
  const [accounts, files] = await Promise.allSettled([
    finishInterruptedDeletions(),
    removeUnusedFiles(serviceClient()),
  ]);
  for (const job of [accounts, files]) if (job.status === 'rejected') console.error('[jobs]', job.reason);
  const ok = accounts.status === 'fulfilled' && files.status === 'fulfilled';
  return Response.json(
    {
      accounts: accounts.status === 'fulfilled' ? accounts.value : 'failed',
      files: files.status === 'fulfilled' ? files.value : 'failed',
    },
    { status: ok ? 200 : 500 },
  );
}
