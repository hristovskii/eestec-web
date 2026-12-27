import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { AdminTwoStep } from '@/features/auth/admin';
import { getTwoFactorSetup } from '@/features/auth/server';
import { getSiteSettings } from '@/features/settings/server';

export const metadata: Metadata = { title: '2-step login' };

async function TwoStep() {
  const [setup, settings] = await Promise.all([getTwoFactorSetup(), getSiteSettings('en')]);
  if (!setup) redirect('/admin/login');
  return <AdminTwoStep year={settings.currentYear} setup={setup} />;
}

// /admin/login/two-step: a super admin's authenticator and backup codes, between the password and the admin.
export default function TwoStepPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-white" />}>
      <TwoStep />
    </Suspense>
  );
}
