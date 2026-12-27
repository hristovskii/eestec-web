import type { Metadata } from 'next';
import { Suspense } from 'react';

import { requirePermission } from '@/features/auth/server';
import { SampleContentAdmin } from '@/features/settings/admin';
import { getSampleReport } from '@/features/settings/server';
import { isEnabled } from '@/shared/config/flags';

export const metadata: Metadata = { title: 'Sample content' };

async function SampleContent() {
  await requirePermission('edit', 'settings');
  return <SampleContentAdmin report={await getSampleReport()} phase2={isEnabled('phase2')} />;
}

// Super admins only (D18). Reads the session: dynamic, so inside Suspense.
export default function SampleContentPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh" aria-busy="true" />}>
      <SampleContent />
    </Suspense>
  );
}
