import 'server-only';

import { createHash } from 'node:crypto';

import { rateLimiter } from '@/shared/data/rate-limit';

/**
 * At most 5 e-mails with a link an hour to one address (D49), so nobody can fill a stranger's inbox. Over the limit
 * nothing is sent and the last link keeps working; the answer on the page stays the same. Only a hash is kept, for an hour.
 */
export async function mayMailLink(email: string): Promise<boolean> {
  const key = createHash('sha256').update(`mail|${email.trim().toLowerCase()}`).digest('hex');
  return (await (await rateLimiter()).hit(key, new Date())).allowed;
}
