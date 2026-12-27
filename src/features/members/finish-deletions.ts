import 'server-only';

import { accountDeletion } from './data';

/** The hourly job's part for accounts (see /api/jobs). */
export async function finishInterruptedDeletions(): Promise<number> {
  return (await accountDeletion()).finishInterrupted();
}
