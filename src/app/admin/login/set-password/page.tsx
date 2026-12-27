import type { Metadata } from 'next';
import { Suspense } from 'react';

import { AdminSetPassword } from '@/features/auth/admin';
import { peekToken } from '@/features/auth/server';
import { getSiteSettings } from '@/features/settings/server';

export const metadata: Metadata = { title: 'Choose your password' };

async function SetPassword({ searchParams }: PageProps<'/admin/login/set-password'>) {
  const [params, settings] = await Promise.all([searchParams, getSiteSettings('en')]);
  const token = typeof params.token === 'string' ? params.token : '';
  const link = await peekToken(token, 'reset');
  return (
    <AdminSetPassword
      year={settings.currentYear}
      token={token}
      person={link.state === 'valid' ? { email: link.email, name: link.name } : null}
    />
  );
}

// /admin/login/set-password?token=: an invite (7 days) or a reset link of a board account (30 minutes).
export default function SetPasswordPage(props: PageProps<'/admin/login/set-password'>) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-white" />}>
      <SetPassword {...props} />
    </Suspense>
  );
}
