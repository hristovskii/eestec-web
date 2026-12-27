import 'server-only';

import type { DbClient } from './clients';
import { unwrap } from './errors';

// shortcut: 200 files an hour, raise it if the queue ever grows faster than that.
const FILES_PER_RUN = 200;

/**
 * Removes the files nothing uses any more (`storage_cleanup_queue`, migration 0030). SQL cannot delete stored files, so
 * the database says which ones and Storage's API removes them. What could not be removed stays for the next run.
 */
export async function removeUnusedFiles(client: DbClient): Promise<{ removed: number; failed: number }> {
  const files = unwrap(await client.rpc('cleanup_files_take', { p_limit: FILES_PER_RUN }));
  let removed = 0;
  for (const [bucket, group] of Map.groupBy(files, (file) => file.bucket)) {
    const paths = group.map((file) => file.path);
    const { error } = await client.storage.from(bucket).remove(paths);
    if (error) console.error(`[jobs] files of "${bucket}" were not removed:`, error.message);
    removed += unwrap(await client.rpc('cleanup_files_done', { p_bucket: bucket, p_paths: paths }));
  }
  return { removed, failed: files.length - removed };
}
