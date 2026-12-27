import { expect, it } from 'vitest';

import { serviceClient } from '../../../../tests/supabase/harness';
import { removeUnusedFiles } from './storage-cleanup';

const service = serviceClient();
const names = async () =>
  ((await service.storage.from('submissions').list('jobs-test')).data ?? []).map((file) => file.name);

it('removes the queued files through Storage and forgets them, also one that is gone already', async () => {
  const loose = `jobs-test/${crypto.randomUUID()}`;
  await service.storage
    .from('submissions')
    .upload(loose, new Uint8Array([37, 80, 68, 70]), { contentType: 'application/pdf' });
  expect(await names()).toHaveLength(1);
  const queue = service.from('storage_cleanup_queue');
  await queue.insert([
    { bucket: 'submissions', path: loose, reason: 'test' },
    { bucket: 'cvs', path: 'jobs-test/gone.pdf', reason: 'test' },
  ]);

  const result = await removeUnusedFiles(service);
  expect(result.failed).toBe(0);
  expect(result.removed).toBeGreaterThanOrEqual(2);
  expect(await names()).toHaveLength(0);
  const left = await service.from('storage_cleanup_queue').select('path').like('path', 'jobs-test/%');
  expect(left.data).toEqual([]);
});
