import { afterAll, beforeAll, expect, it } from 'vitest';

import { anonClient, createTestUser } from '../../../../tests/supabase/harness';
import { describeSampleContentRepository } from './sample-content.repository.contract';
import { createSupabaseSampleContentRepository } from './sample-content.supabase';

let superAdmin: Awaited<ReturnType<typeof createTestUser>>;
beforeAll(async () => {
  superAdmin = await createTestUser({ role: 'super_admin' });
});
afterAll(() => superAdmin.cleanup());

describeSampleContentRepository('supabase', () =>
  createSupabaseSampleContentRepository(superAdmin.client('aal2')),
);

it('is a yes or no for visitors, and nothing more', async () => {
  const repo = createSupabaseSampleContentRepository(anonClient());
  expect(await repo.hasSample()).toBe(true);
  await expect(repo.report()).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(repo.keep('committees', null)).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(repo.purge()).rejects.toMatchObject({ kind: 'forbidden' });
});

it('needs the super admin’s 2-step session', async () => {
  const repo = createSupabaseSampleContentRepository(superAdmin.client());
  await expect(repo.purge()).rejects.toMatchObject({ kind: 'forbidden' });
});
