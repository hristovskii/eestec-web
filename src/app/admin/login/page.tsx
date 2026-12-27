import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';

import { isStaff } from '@/features/auth';
import { AdminLogin } from '@/features/auth/admin';
import { adminSignInAvailable, getSession } from '@/features/auth/server';
import { getSiteSettings } from '@/features/settings/server';

export const metadata: Metadata = { title: 'Sign in' };

async function LoginGate({ searchParams }: PageProps<'/admin/login'>) {
  const [session, settings, { forgot }] = await Promise.all([
    getSession(),
    getSiteSettings('en'),
    searchParams,
  ]);
  if (session && isStaff(session)) redirect('/admin');
  return (
    <AdminLogin year={settings.currentYear} available={adminSignInAvailable()} forgot={forgot === '1'} />
  );
}

// Reads the session cookie (dynamic), so it renders inside Suspense.
export default function AdminLoginPage(props: PageProps<'/admin/login'>) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-white" />}>
      <LoginGate {...props} />
    </Suspense>
  );
}
