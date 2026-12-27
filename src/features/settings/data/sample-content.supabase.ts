import 'server-only';

import type { DbClient } from '@/shared/data/supabase/clients';
import { unwrap } from '@/shared/data/supabase/errors';

import type { KeepResult, PurgeResult, SampleReport } from '../domain/sample-content';
import type { SampleContentRepository } from './sample-content.repository';

export function createSupabaseSampleContentRepository(client: DbClient): SampleContentRepository {
  return {
    async hasSample() {
      return unwrap(await client.rpc('has_sample_data'));
    },
    async report() {
      return unwrap(await client.rpc('sample_content_report')) as SampleReport;
    },
    async keep(area, key) {
      return unwrap(
        await client.rpc('keep_sample_content', { p_area: area, ...(key ? { p_key: key } : {}) }),
      ) as KeepResult;
    },
    async purge() {
      return unwrap(await client.rpc('purge_sample_data')) as PurgeResult;
    },
  };
}
