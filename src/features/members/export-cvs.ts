import 'server-only';

import { recordActivity } from '@/features/activity/server';
import { authorize } from '@/features/auth/server';
import { listMainPartners } from '@/features/partners/server';
import { now } from '@/shared/lib/now';

import { membersRepository } from './data';
import { cvZipStream } from './domain/cv-export';
import type { CvExportOptions } from './types';

/** What the "Export CVs" dialog shows; null for a role that may not export. The CVs and the log need the service role. */
export async function getCvExportOptions(): Promise<CvExportOptions | null> {
  if (!(await authorize('view', 'cvExport'))) return null;
  const repo = await membersRepository('service');
  const [partners, shared, log] = await Promise.all([
    listMainPartners(),
    repo.listSharedCvs(),
    repo.listCvExports(5),
  ]);
  return { partners, members: shared.length, log };
}

/**
 * Admin › Members › Export CVs (D9): a ZIP with the CVs of everyone who shares theirs, for one Main-package partner.
 * It is logged before the first byte goes out: no CV leaves without a line in the log.
 */
export async function cvExportResponse(request: Request): Promise<Response> {
  const session = await authorize('view', 'cvExport');
  if (!session) return new Response('Forbidden', { status: 403 });
  const partnerId = (await request.formData()).get('partner');
  const partner = (await listMainPartners()).find(({ id }) => id === partnerId);
  if (!partner) return new Response('Not a Main-package partner', { status: 400 });
  const repo = await membersRepository('service');
  const shared = await repo.listSharedCvs();
  if (shared.length === 0) return new Response('Nobody shares a CV', { status: 409 });

  const at = now();
  await repo.logCvExport({
    by: { userId: session.userId, name: session.name },
    partner,
    userIds: shared.map(({ userId }) => userId),
    at,
  });
  await recordActivity(session, {
    action: 'exported',
    area: 'members',
    target: `${shared.length} ${shared.length === 1 ? 'CV' : 'CVs'} for ${partner.name} (ZIP)`,
    href: '/admin/members',
  });
  const cvs = shared.map(({ userId, name }) => ({
    name,
    read: async () => (await repo.getCvFile(userId))?.bytes ?? null,
  }));
  return new Response(cvZipStream(partner.name, at, cvs), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="eestec-cvs-${at.toISOString().slice(0, 10)}.zip"`,
      'Cache-Control': 'no-store',
    },
  });
}
