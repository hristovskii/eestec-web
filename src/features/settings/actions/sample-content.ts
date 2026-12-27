'use server';

import { refresh, revalidatePath } from 'next/cache';
import { z } from 'zod';

import { recordActivity } from '@/features/activity/server';
import { authorize } from '@/features/auth/server';
import { type ActionResult, ok } from '@/shared/forms/action-result';

import { sampleContentRepository } from '../data';
import { type KeepResult, type PurgeResult, SAMPLE_CHECK_AREAS } from '../domain/sample-content';

// Admin › Settings › Sample content. Permission: Settings (super admins, D18); the database checks it again.

const keepSchema = z.object({ area: z.enum(SAMPLE_CHECK_AREAS), key: z.string().max(40).nullable() });

/** "Keep as it is". Nothing visible changes, so no page is refreshed but this one. */
export async function keepSampleContent(input: unknown): Promise<ActionResult<KeepResult>> {
  const session = await authorize('edit', 'settings');
  if (!session) return { ok: false, error: 'forbidden' };
  const parsed = keepSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: 'unexpected' };
  const { area, key } = parsed.data;
  const result = await (await sampleContentRepository('session')).keep(area, key);
  if (result === 'kept')
    await recordActivity(session, {
      action: 'updated',
      area: 'settings',
      target: `Sample content kept: ${(key ?? area).replaceAll('_', ' ')}`,
      href: '/admin/settings',
    });
  refresh();
  return ok(result);
}

/** "Remove sample content": all or nothing. The database writes the activity entry. */
export async function purgeSampleContent(): Promise<ActionResult<PurgeResult>> {
  if (!(await authorize('edit', 'settings'))) return { ok: false, error: 'forbidden' };
  const result = await (await sampleContentRepository('session')).purge();
  // Every page can have shown something that is gone now.
  if (result.status === 'purged') revalidatePath('/', 'layout');
  refresh();
  return ok(result);
}
